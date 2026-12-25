import type { ConvexReactClient } from "convex/react";
import { api } from "convex/_generated/api";
import type { Id } from "convex/_generated/dataModel";
import {
  pruneExpiredCacheEntries,
  saveStoredPackSummary,
  writeCache,
  writeCacheBatch,
  type CachedUserSnapshot,
  type OfflinePackSummary,
} from "@/lib/offlineCache";
import { requestPersistentStorage } from "@/lib/nativeBridge";
import type { OfflinePropertyTemplateBundleItem } from "@/lib/offlineProvisionalChecklist";

const DAY_MS = 24 * 60 * 60 * 1000;
const PHOTO_CACHE_NAME = "dazzle-proof-photos-cors-v2";
const MAX_PREWARM_JOB_DETAILS = 20;
const MAX_PREWARM_PHOTOS = 36;

type PrewarmClient = Pick<ConvexReactClient, "query">;

function startOfTodayLocalMs() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  return now.getTime();
}

function endOfDayLocalMs(baseMs: number, offsetDays: number) {
  const date = new Date(baseMs + offsetDays * DAY_MS);
  date.setHours(23, 59, 59, 999);
  return date.getTime();
}

async function runInBatches<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  for (let i = 0; i < items.length; i += concurrency) {
    const slice = items.slice(i, i + concurrency);
    const batchResults = await Promise.all(slice.map(worker));
    results.push(...batchResults);
  }
  return results;
}

/**
 * Quietly caches already-uploaded server photo URLs in the browser Cache API
 * so proof thumbnails on active checklists render instantaneously offline too.
 */
async function warmProofPhotoCache(urls: string[]) {
  if (typeof caches === "undefined" || urls.length === 0) return;
  const uniqueUrls = [...new Set(urls.filter(Boolean))].slice(0, MAX_PREWARM_PHOTOS);
  try {
    const cache = await caches.open(PHOTO_CACHE_NAME);
    await runInBatches(uniqueUrls, 4, async (url) => {
      try {
        const existing = await cache.match(url);
        if (existing) return;
        const response = await fetch(url, { mode: "cors", credentials: "omit" });
        if (response.ok && response.status === 200 && response.type !== "opaque") {
          await cache.put(url, response);
        }
      } catch {
        // Ignore individual image prewarm misses.
      }
    });
  } catch {
    // CacheStorage unavailable.
  }
}

export function getOfflineScheduleWindow() {
  const todayStart = startOfTodayLocalMs();
  return {
    todayStart,
    from: todayStart - 7 * DAY_MS,
    to: endOfDayLocalMs(todayStart, 13),
  };
}

export const OFFLINE_CACHE_KEYS = {
  upcomingJobs: "jobs.listMyUpcoming:default",
  activeInspections: "inspections.listActive",
  assignedProperties: "propertyAssignments.listMine",
  userProperties: "properties.listForCurrentUser",
  templateBundle: "templates.offlineBundle",
  baseTemplates: "templates.baseRooms",
  jobDetail: (jobId: string) => `jobs.getById:${jobId}`,
  inspection: (inspectionId: string) => `inspections.getById:${inspectionId}`,
  inspectionFull: (inspectionId: string) => `inspections.getFullById:${inspectionId}`,
  roomDetail: (roomInspectionId: string) => `roomInspections.getById:${roomInspectionId}`,
  adminStats: "admin.stats",
  adminDispatchWeek: "jobs.listAdminDispatch:week",
  activeStaff: "users.listActiveStaff",
  workOrderToday: "workOrderUpdates.list:today",
  workOrderPending: "workOrderUpdates.list:pending",
  gmailStatus: "workOrderUpdates.gmailStatus",
  payHistoryYear: (year: number) => `finance.getMyPayHistory:${year}`,
} as const;

/**
 * Pre-downloads and caches the entire shift pack for the signed-in user:
 * - Schedule (7 days back through 14 days ahead) + every upcoming job's detail
 * - Every active checklist + ALL of its rooms, tasks, and proof photo URLs
 * - Effective property checklist templates (for starting checklists offline!)
 * - Role-specific essentials (My Pay for workers; Today dispatch & staff for admins)
 */
export async function prewarmOfflineShiftPack(
  client: PrewarmClient,
  user: CachedUserSnapshot
): Promise<OfflinePackSummary> {
  const userId = user._id;
  await pruneExpiredCacheEntries();

  const storageInfo = await requestPersistentStorage();
  const scheduleWindow = getOfflineScheduleWindow();

  let jobCount = 0;
  let activeChecklistCount = 0;
  let roomCount = 0;
  let templateCount = 0;
  let hadPartialError = false;

  const propertyIds = new Set<string>();
  const photoUrlsToWarm: string[] = [];

  // 1. Parallel top-level shift fetch (schedule, active checklists, assigned/user properties)
  const [jobsResult, activeResult, propertiesResult] = await Promise.allSettled([
    client.query(api.jobs.listMyUpcoming, {
      from: scheduleWindow.from,
      to: scheduleWindow.to,
    }),
    client.query(api.inspections.listActive, {}),
    user.role === "ADMIN"
      ? client.query(api.properties.listForCurrentUser, {})
      : client.query(api.propertyAssignments.listMine, {}),
  ]);

  const upcomingJobs =
    jobsResult.status === "fulfilled" && Array.isArray(jobsResult.value)
      ? (jobsResult.value as Array<{ _id: string; propertyId: string; status: string }>)
      : [];
  if (jobsResult.status === "fulfilled") {
    jobCount = upcomingJobs.filter((j) => j.status !== "CANCELLED").length;
    await writeCache(OFFLINE_CACHE_KEYS.upcomingJobs, upcomingJobs, {
      category: "schedule",
      userId,
    });
    for (const job of upcomingJobs) {
      if (job.propertyId) propertyIds.add(String(job.propertyId));
    }
  } else {
    hadPartialError = true;
  }

  const activeInspections =
    activeResult.status === "fulfilled" && Array.isArray(activeResult.value)
      ? (activeResult.value as Array<{ _id: string; propertyId?: string }>)
      : [];
  if (activeResult.status === "fulfilled") {
    activeChecklistCount = activeInspections.length;
    await writeCache(OFFLINE_CACHE_KEYS.activeInspections, activeInspections, {
      category: "inspection",
      userId,
    });
    for (const insp of activeInspections) {
      if (insp.propertyId) propertyIds.add(String(insp.propertyId));
    }
  } else {
    hadPartialError = true;
  }

  if (propertiesResult.status === "fulfilled" && Array.isArray(propertiesResult.value)) {
    const cacheKey =
      user.role === "ADMIN"
        ? OFFLINE_CACHE_KEYS.userProperties
        : OFFLINE_CACHE_KEYS.assignedProperties;
    await writeCache(cacheKey, propertiesResult.value, {
      category: "properties",
      userId,
    });
    for (const item of propertiesResult.value as Array<{
      _id?: string;
      propertyId?: string;
    }>) {
      const pid = item.propertyId ?? item._id;
      if (pid) propertyIds.add(String(pid));
    }
  }

  // 2. Hydrate job details (door codes, access notes, addresses) for active/upcoming jobs
  const jobsToHydrate = upcomingJobs
    .filter((job) => job.status !== "CANCELLED" && job.status !== "COMPLETED")
    .slice(0, MAX_PREWARM_JOB_DETAILS);

  if (jobsToHydrate.length > 0) {
    const jobDetails = await runInBatches(jobsToHydrate, 4, async (job) => {
      try {
        const detail = await client.query(api.jobs.getById, {
          jobId: job._id as Id<"jobs">,
        });
        return detail ? { jobId: job._id, detail } : null;
      } catch {
        hadPartialError = true;
        return null;
      }
    });

    await writeCacheBatch(
      jobDetails
        .filter((entry): entry is NonNullable<typeof entry> => entry !== null)
        .map((entry) => ({
          cacheKey: OFFLINE_CACHE_KEYS.jobDetail(entry.jobId),
          data: entry.detail,
          category: "jobDetail" as const,
        })),
      userId
    );
  }

  // 3. Hydrate EVERY active inspection + ALL of its rooms, tasks, and photo URLs!
  if (activeInspections.length > 0) {
    await runInBatches(activeInspections, 3, async (active) => {
      const inspectionId = active._id as Id<"inspections">;
      try {
        // Fast single-shot query (when backend has `getFullById`)
        const full = (await client.query(api.inspections.getFullById, {
          inspectionId,
        })) as
          | ({
              _id: string;
              roomInspections: Array<{ _id: string }>;
              roomDetails?: Array<{
                _id: string;
                photos?: Array<{ url?: string | null }>;
              }>;
            } & Record<string, unknown>)
          | null;

        if (full) {
          const { roomDetails = [], ...summaryInspection } = full;
          roomCount += roomDetails.length;
          const batchEntries: Array<{
            cacheKey: string;
            data: unknown;
            category: "inspection" | "room";
          }> = [
            {
              cacheKey: OFFLINE_CACHE_KEYS.inspectionFull(active._id),
              data: full,
              category: "inspection",
            },
            {
              cacheKey: OFFLINE_CACHE_KEYS.inspection(active._id),
              data: summaryInspection,
              category: "inspection",
            },
          ];

          for (const room of roomDetails) {
            batchEntries.push({
              cacheKey: OFFLINE_CACHE_KEYS.roomDetail(room._id),
              data: room,
              category: "room",
            });
            for (const photo of room.photos ?? []) {
              if (photo.url) photoUrlsToWarm.push(photo.url);
            }
          }
          await writeCacheBatch(batchEntries, userId);
          return;
        }
      } catch {
        // Graceful fallback when running against an older backend deployment.
        try {
          const summary = (await client.query(api.inspections.getById, {
            inspectionId,
          })) as { _id: string; roomInspections?: Array<{ _id: string }> } | null;
          if (!summary) return;
          await writeCache(OFFLINE_CACHE_KEYS.inspection(active._id), summary, {
            category: "inspection",
            userId,
          });
          const rooms = summary.roomInspections ?? [];
          const details = await runInBatches(rooms, 4, async (room) => {
            try {
              return (await client.query(api.roomInspections.getById, {
                roomInspectionId: room._id as Id<"roomInspections">,
              })) as { _id: string; photos?: Array<{ url?: string | null }> } | null;
            } catch {
              hadPartialError = true;
              return null;
            }
          });
          const validDetails = details.filter(
            (room): room is NonNullable<typeof room> => room !== null
          );
          roomCount += validDetails.length;
          await writeCacheBatch(
            validDetails.map((room) => ({
              cacheKey: OFFLINE_CACHE_KEYS.roomDetail(room._id),
              data: room,
              category: "room" as const,
            })),
            userId
          );
          for (const room of validDetails) {
            for (const photo of room.photos ?? []) {
              if (photo.url) photoUrlsToWarm.push(photo.url);
            }
          }
        } catch {
          hadPartialError = true;
        }
      }
    });
  }

  // 4. Hydrate effective property templates so new checklists can be started 100% offline!
  const uniquePropertyIds = [...propertyIds].slice(0, 40) as Array<Id<"properties">>;
  if (uniquePropertyIds.length > 0) {
    try {
      const bundle = (await client.query(api.templates.getOfflineBundle, {
        propertyIds: uniquePropertyIds,
      })) as OfflinePropertyTemplateBundleItem[];
      if (Array.isArray(bundle)) {
        templateCount = bundle.length;
        await writeCache(OFFLINE_CACHE_KEYS.templateBundle, bundle, {
          category: "template",
          userId,
        });
      }
    } catch {
      // Fallback: cache base templates so offline provisional checklists still have rooms/tasks!
      try {
        const baseRooms = await client.query(api.templates.listWithTasks, {
          includeInactive: false,
        });
        if (Array.isArray(baseRooms)) {
          templateCount = baseRooms.length;
          await writeCache(OFFLINE_CACHE_KEYS.baseTemplates, baseRooms, {
            category: "template",
            userId,
          });
        }
      } catch {
        hadPartialError = true;
      }
    }
  }

  // 5. Role-specific prewarm (Admin Today dispatch/staff vs Worker current-year Pay)
  if (user.role === "ADMIN") {
    const todayStart = scheduleWindow.todayStart;
    const weekEnd = endOfDayLocalMs(todayStart, 6);
    const adminResults = await Promise.allSettled([
      client.query(api.admin.stats, {}),
      client.query(api.jobs.listAdminDispatch, { from: todayStart, to: weekEnd }),
      client.query(api.users.listActiveStaff, {}),
      client.query(api.workOrderUpdates.list, { view: "today" }),
      client.query(api.workOrderUpdates.list, { view: "pending" }),
      client.query(api.workOrderUpdates.gmailStatus, {}),
    ]);
    const adminKeys = [
      OFFLINE_CACHE_KEYS.adminStats,
      OFFLINE_CACHE_KEYS.adminDispatchWeek,
      OFFLINE_CACHE_KEYS.activeStaff,
      OFFLINE_CACHE_KEYS.workOrderToday,
      OFFLINE_CACHE_KEYS.workOrderPending,
      OFFLINE_CACHE_KEYS.gmailStatus,
    ] as const;

    const batch: Array<{ cacheKey: string; data: unknown; category: "admin" }> = [];
    adminResults.forEach((res, idx) => {
      if (res.status === "fulfilled" && res.value !== undefined) {
        batch.push({ cacheKey: adminKeys[idx]!, data: res.value, category: "admin" });
      }
    });
    if (batch.length > 0) {
      await writeCacheBatch(batch, userId);
    }
  } else {
    const year = new Date().getFullYear();
    const from = new Date(year, 0, 1).getTime() - 7 * DAY_MS;
    const to = new Date(year + 1, 0, 1).getTime() + 7 * DAY_MS;
    try {
      const payHistory = await client.query(api.finance.getMyPayHistory, { from, to });
      if (payHistory) {
        await writeCache(OFFLINE_CACHE_KEYS.payHistoryYear(year), payHistory, {
          category: "pay",
          userId,
        });
      }
    } catch {
      // Non-fatal.
    }
  }

  // 6. Quietly cache active proof photos for instant offline viewing
  if (photoUrlsToWarm.length > 0) {
    void warmProofPhotoCache(photoUrlsToWarm);
  }

  const summary: OfflinePackSummary = {
    status: hadPartialError ? "partial" : "ready",
    jobCount,
    activeChecklistCount,
    roomCount,
    templateCount,
    lastSyncedAt: Date.now(),
    storagePersisted: storageInfo.persisted,
    storageUsageBytes: storageInfo.usageBytes,
  };
  saveStoredPackSummary(summary, userId);
  return summary;
}

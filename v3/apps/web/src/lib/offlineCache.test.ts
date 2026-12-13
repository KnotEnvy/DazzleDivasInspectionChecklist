import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearAllOfflineCachesOnSignOut,
  getCachedHotUserSync,
  readCacheSync,
  resetOfflineCacheForTests,
  syncOfflineCacheIdentity,
  writeCache,
  writeCacheBatch,
} from "@/lib/offlineCache";

describe("offlineCache user scoping and TTL isolation", () => {
  beforeEach(() => {
    resetOfflineCacheForTests();
  });

  it("isolates cached data per signed-in user and wipes previous user on account switch", async () => {
    await syncOfflineCacheIdentity({
      _id: "user-a",
      name: "Alice Cleaner",
      email: "alice@example.test",
      role: "CLEANER",
      isActive: true,
    });

    await writeCache("jobs.listMyUpcoming:default", [{ _id: "job-a" }], {
      category: "schedule",
      userId: "user-a",
    });

    expect(getCachedHotUserSync()?._id).toBe("user-a");
    expect(readCacheSync("jobs.listMyUpcoming:default")?.data).toEqual([{ _id: "job-a" }]);

    // Switch to account B on the same phone
    await syncOfflineCacheIdentity({
      _id: "user-b",
      name: "Bob Inspector",
      email: "bob@example.test",
      role: "INSPECTOR",
      isActive: true,
    });

    expect(getCachedHotUserSync()?._id).toBe("user-b");
    // Account A's schedule is completely gone and never visible to Account B
    expect(readCacheSync("jobs.listMyUpcoming:default")).toBeNull();
    expect(readCacheSync("jobs.listMyUpcoming:default", { userId: "user-a" })).toBeNull();
  });

  it("expires sensitive cached job details once their TTL elapses", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-10-01T10:00:00Z"));
      await syncOfflineCacheIdentity({
        _id: "user-a",
        name: "Alice Cleaner",
        email: "alice@example.test",
        role: "CLEANER",
        isActive: true,
      });

      await writeCache(
        "jobs.getById:job-1",
        { _id: "job-1", accessInstructions: "Lockbox 1234" },
        { category: "jobDetail", ttlMs: 5_000, userId: "user-a" }
      );

      expect(readCacheSync("jobs.getById:job-1")?.data).toEqual({
        _id: "job-1",
        accessInstructions: "Lockbox 1234",
      });

      vi.advanceTimersByTime(6_000);
      expect(readCacheSync("jobs.getById:job-1")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("supports batch writes and clears everything on sign out", async () => {
    await syncOfflineCacheIdentity({
      _id: "user-a",
      name: "Alice",
      email: "alice@example.test",
      role: "CLEANER",
      isActive: true,
    });

    await writeCacheBatch(
      [
        { cacheKey: "k1", data: { a: 1 }, category: "inspection" },
        { cacheKey: "k2", data: { b: 2 }, category: "room" },
      ],
      "user-a"
    );

    expect(readCacheSync("k1")?.data).toEqual({ a: 1 });
    expect(readCacheSync("k2")?.data).toEqual({ b: 2 });

    await clearAllOfflineCachesOnSignOut();
    expect(getCachedHotUserSync()).toBeNull();
    expect(readCacheSync("k1", { userId: "user-a" })).toBeNull();
    expect(readCacheSync("k2", { userId: "user-a" })).toBeNull();
  });
});

/**
 * Pure helpers for the public, tokenized "Completion & Photo Report" link.
 *
 * Everything a signed-out client can see is assembled here, field by field.
 * Never spread a database document into the public DTO: finance, pay, worker
 * identity, property access details, private notes, and internal IDs must stay
 * out of the report even when new fields are added to those tables later.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** 32 random bytes = 256 bits of entropy, encoded as 43 base64url characters. */
export const PROOF_SHARE_TOKEN_BYTES = 32;
export const PROOF_SHARE_TOKEN_LENGTH = 43;
const PROOF_SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export const PROOF_SHARE_EXPIRY_OPTIONS = ["7d", "30d", "never"] as const;
export type ProofShareExpiryOption = (typeof PROOF_SHARE_EXPIRY_OPTIONS)[number];
export const DEFAULT_PROOF_SHARE_EXPIRY: ProofShareExpiryOption = "30d";

/** Upper bounds for one public report read. */
export const PROOF_REPORT_MAX_ROOMS = 200;
export const PROOF_REPORT_MAX_PHOTOS = 1000;
export const PROOF_SHARE_LOOKUP_LIMIT = 25;

const BASE64URL_ALPHABET =
  "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function toBase64Url(bytes: Uint8Array) {
  let output = "";

  for (let index = 0; index < bytes.length; index += 3) {
    const first = bytes[index]!;
    const second = bytes[index + 1];
    const third = bytes[index + 2];

    output += BASE64URL_ALPHABET[first >> 2];
    output += BASE64URL_ALPHABET[((first & 0x03) << 4) | ((second ?? 0) >> 4)];
    if (second === undefined) {
      break;
    }
    output += BASE64URL_ALPHABET[((second & 0x0f) << 2) | ((third ?? 0) >> 6)];
    if (third === undefined) {
      break;
    }
    output += BASE64URL_ALPHABET[third & 0x3f];
  }

  return output;
}

/**
 * Creates an unguessable share token from the platform CSPRNG. The token is
 * random only: it is never derived from an inspection, property, or user ID.
 */
export function generateProofShareToken(
  fillRandom: (bytes: Uint8Array) => unknown = (bytes) => crypto.getRandomValues(bytes)
) {
  const bytes = new Uint8Array(PROOF_SHARE_TOKEN_BYTES);
  fillRandom(bytes);
  return toBase64Url(bytes);
}

/** Cheap shape check so malformed tokens never reach the database. */
export function isProofShareTokenFormat(token: unknown): token is string {
  return typeof token === "string" && PROOF_SHARE_TOKEN_PATTERN.test(token);
}

export function resolveProofShareExpiresAt(
  option: ProofShareExpiryOption,
  now: number
): number | undefined {
  if (option === "7d") {
    return now + 7 * DAY_MS;
  }
  if (option === "30d") {
    return now + 30 * DAY_MS;
  }
  return undefined;
}

type ProofShareLike = {
  token: string;
  createdAt: number;
  expiresAt?: number;
  revokedAt?: number;
};

export function isProofShareActive(
  share: Pick<ProofShareLike, "expiresAt" | "revokedAt">,
  now: number
) {
  if (share.revokedAt !== undefined) {
    return false;
  }
  return share.expiresAt === undefined || share.expiresAt > now;
}

export function findActiveProofShare<T extends ProofShareLike>(shares: T[], now: number) {
  return (
    [...shares]
      .filter((share) => isProofShareActive(share, now))
      .sort((left, right) => right.createdAt - left.createdAt)[0] ?? null
  );
}

/** Admin-only view of a share. Internal IDs and the creator stay out of it. */
export function buildProofShareAdminState(share: ProofShareLike | null) {
  if (!share) {
    return null;
  }

  return {
    token: share.token,
    createdAt: share.createdAt,
    expiresAt: share.expiresAt ?? null,
  };
}

/** Normalizes the configured web app origin used for links made in the native app. */
export function normalizePublicWebOrigin(rawValue: string | undefined | null) {
  const value = rawValue?.trim();
  if (!value) {
    return null;
  }

  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return null;
    }
    return url.origin;
  } catch {
    return null;
  }
}

type ChecklistType = "CLEANING" | "INSPECTION";
type PhotoKind = "BEFORE" | "AFTER" | "ISSUE" | "GENERAL";

/*
 * Structural inputs: real documents carry many more fields than these, and the
 * builder below reads only the ones named here.
 */
type SharedReportInspectionLike = {
  _creationTime: number;
  propertyName: string;
  type: ChecklistType;
  status: "IN_PROGRESS" | "COMPLETED";
  completedAt?: number;
};

type SharedReportPropertyLike = {
  address?: string;
  timezone?: string;
};

type SharedReportRoomLike = {
  _id: string;
  _creationTime: number;
  roomName: string;
};

type SharedReportTaskLike = {
  roomInspectionId: string;
  taskDescription: string;
  completed: boolean;
  hasIssue?: boolean;
  issueNotes?: string;
  _creationTime?: number;
};

type SharedReportPhotoLike = {
  roomInspectionId: string;
  kind?: PhotoKind;
  url: string | null;
  _creationTime: number;
};

const CHECKLIST_LABELS: Record<ChecklistType, string> = {
  CLEANING: "Cleaning",
  INSPECTION: "Inspection",
};

function groupByRoom<T extends { roomInspectionId: string; _creationTime?: number }>(items: T[]) {
  const grouped = new Map<string, T[]>();

  for (const item of items) {
    const existing = grouped.get(item.roomInspectionId);
    if (existing) {
      existing.push(item);
    } else {
      grouped.set(item.roomInspectionId, [item]);
    }
  }

  for (const group of grouped.values()) {
    group.sort((left, right) => (left._creationTime ?? 0) - (right._creationTime ?? 0));
  }

  return grouped;
}

const ACCESS_CODE_PATTERN =
  /\b(lock\s*box|lockbox|key\s*pad|keypad|gate|door|garage|pass\s*code|passcode|access|entry|key|pin|combo|combination|code)(\s*(?:code|#|no\.?|number|is|:|=|-)?\s*(?:code|is|:|#)?\s*)([A-Za-z0-9#*-]*\d[A-Za-z0-9#*-]{2,11})/gi;

/**
 * Cleaner-written issue notes are free text, so an entry code typed into one
 * ("lockbox code 4821 sticks") must never reach the public report.
 */
export function redactAccessCodes(text: string) {
  return text.replace(ACCESS_CODE_PATTERN, (_match, label: string, glue: string) => `${label}${glue}[redacted]`);
}

function cleanText(value: string | undefined) {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function cleanIssueText(value: string | undefined) {
  const text = cleanText(value);
  return text ? redactAccessCodes(text) : null;
}

/**
 * Builds the complete public payload for a shared proof report.
 *
 * This is the allowlist. Every returned property is written out explicitly, so
 * a field that is not named in this function cannot reach a signed-out client.
 * Left out on purpose: worker names, checklist and room notes, property notes
 * and access details, finance and pay data, document IDs, and storage IDs.
 */
export function buildSharedProofReport(params: {
  inspection: SharedReportInspectionLike;
  property: SharedReportPropertyLike | null;
  roomInspections: SharedReportRoomLike[];
  taskResults: SharedReportTaskLike[];
  photos: SharedReportPhotoLike[];
  expiresAt?: number;
  photoRetentionDays: number;
  now: number;
}) {
  const tasksByRoom = groupByRoom(params.taskResults);
  const photosByRoom = groupByRoom(params.photos);
  const orderedRooms = [...params.roomInspections].sort(
    (left, right) => left._creationTime - right._creationTime
  );
  const completedAt = params.inspection.completedAt ?? params.inspection._creationTime;

  const rooms = orderedRooms.map((room) => {
    const roomTasks = tasksByRoom.get(room._id) ?? [];
    const roomPhotos = photosByRoom.get(room._id) ?? [];

    return {
      name: room.roomName,
      tasksCompleted: roomTasks.filter((task) => task.completed).length,
      tasksTotal: roomTasks.length,
      photos: roomPhotos.map((photo) => ({
        url: photo.url,
        kind: photo.kind ?? ("GENERAL" as const),
        capturedAt: photo._creationTime,
      })),
      issues: roomTasks
        .filter((task) => task.hasIssue === true)
        .map((task) => ({
          task: task.taskDescription,
          details: cleanIssueText(task.issueNotes),
        })),
    };
  });

  const photoCount = rooms.reduce((sum, room) => sum + room.photos.length, 0);

  return {
    propertyName: params.inspection.propertyName,
    propertyAddress: cleanText(params.property?.address),
    // IANA zone of the property, so the completion time reads in local time.
    propertyTimeZone: cleanText(params.property?.timezone),
    checklistType: params.inspection.type,
    checklistLabel: CHECKLIST_LABELS[params.inspection.type],
    completedAt,
    expiresAt: params.expiresAt ?? null,
    photoRetentionDays: params.photoRetentionDays,
    photosExpired:
      photoCount === 0 && params.now - completedAt > params.photoRetentionDays * DAY_MS,
    totals: {
      rooms: rooms.length,
      photos: photoCount,
      tasksCompleted: rooms.reduce((sum, room) => sum + room.tasksCompleted, 0),
      tasksTotal: rooms.reduce((sum, room) => sum + room.tasksTotal, 0),
      issues: rooms.reduce((sum, room) => sum + room.issues.length, 0),
    },
    rooms,
  };
}

export type SharedProofReport = ReturnType<typeof buildSharedProofReport>;

import { describe, expect, it } from "vitest";
import {
  buildProofShareAdminState,
  buildSharedProofReport,
  findActiveProofShare,
  generateProofShareToken,
  isProofShareActive,
  isProofShareTokenFormat,
  normalizePublicWebOrigin,
  redactAccessCodes,
  PROOF_SHARE_TOKEN_BYTES,
  PROOF_SHARE_TOKEN_LENGTH,
  resolveProofShareExpiresAt,
} from "./proofReportShare";

const DAY_MS = 24 * 60 * 60 * 1000;
const COMPLETED_AT = Date.UTC(2026, 11, 1, 15, 30);
const NOW = Date.UTC(2026, 11, 14);

/**
 * Full-fat documents, the way the Convex query hands them over: every private
 * field is populated with a recognizable sentinel so a leak is easy to spot.
 */
function buildPrivateFixture() {
  const inspection = {
    _id: "inspection-secret-id",
    _creationTime: COMPLETED_AT - 3 * 60 * 60 * 1000,
    propertyId: "property-secret-id",
    propertyName: "Palm House",
    type: "CLEANING" as const,
    assigneeId: "worker-secret-id",
    assigneeName: "SECRET Worker Name",
    createdById: "admin-secret-id",
    status: "COMPLETED" as const,
    notes: "SECRET checklist note",
    issueCount: 1,
    startedAt: COMPLETED_AT - 2 * 60 * 60 * 1000,
    completedAt: COMPLETED_AT,
    sourceInspectionId: "source-inspection-secret-id",
  };

  const property = {
    _id: "property-secret-id",
    _creationTime: 1,
    name: "Palm House",
    address: "12 Ocean Ave, Miami FL",
    clientLabel: "SECRET client label",
    description: "SECRET description",
    propertyType: "RESIDENTIAL" as const,
    timezone: "America/New_York",
    notes: "SECRET property note",
    accessInstructions: "SECRET lockbox 4821",
    entryMethod: "SECRET keypad",
    serviceNotes: "SECRET service note",
    billingMode: "SECRET_BILLING",
    isActive: true,
  };

  const roomInspections = [
    {
      _id: "room-secret-2",
      _creationTime: 200,
      inspectionId: "inspection-secret-id",
      roomId: "room-template-secret-id",
      roomName: "Kitchen",
      status: "COMPLETED" as const,
      notes: "SECRET room note",
      requiredPhotoMin: 2,
    },
    {
      _id: "room-secret-1",
      _creationTime: 100,
      inspectionId: "inspection-secret-id",
      roomName: "Entry",
      status: "COMPLETED" as const,
      notes: "SECRET entry note",
      requiredPhotoMin: 1,
    },
  ];

  const taskResults = [
    {
      _id: "task-secret-1",
      _creationTime: 10,
      taskId: "task-template-secret-id",
      inspectionId: "inspection-secret-id",
      roomInspectionId: "room-secret-2",
      taskDescription: "Wipe counters",
      completed: true,
    },
    {
      _id: "task-secret-2",
      _creationTime: 20,
      inspectionId: "inspection-secret-id",
      roomInspectionId: "room-secret-2",
      taskDescription: "Check dishwasher",
      completed: false,
      hasIssue: true,
      issueNotes: "  Door seal is torn  ",
    },
    {
      _id: "task-secret-3",
      _creationTime: 5,
      inspectionId: "inspection-secret-id",
      roomInspectionId: "room-secret-1",
      taskDescription: "Sweep entry",
      completed: true,
      hasIssue: false,
      issueNotes: "SECRET stale issue note",
    },
  ];

  const photos = [
    {
      _id: "photo-secret-2",
      _creationTime: 400,
      storageId: "storage-secret-2",
      roomInspectionId: "room-secret-2",
      inspectionId: "inspection-secret-id",
      uploadedById: "worker-secret-id",
      localPhotoId: "local-secret-2",
      fileName: "SECRET-IMG_0002.jpg",
      fileSize: 2048,
      mimeType: "image/jpeg",
      kind: "AFTER" as const,
      url: "https://files.example/after.jpg",
    },
    {
      _id: "photo-secret-1",
      _creationTime: 300,
      storageId: "storage-secret-1",
      roomInspectionId: "room-secret-2",
      inspectionId: "inspection-secret-id",
      uploadedById: "worker-secret-id",
      fileName: "SECRET-IMG_0001.jpg",
      fileSize: 1024,
      mimeType: "image/jpeg",
      url: null,
    },
  ];

  // Rows from other tables that a careless join could drag along.
  const jobFinancial = {
    revenueAmountSnapshot: 98765.43,
    payrollAmountSnapshot: 54321.09,
    perRoomComboRateSnapshot: 31.17,
    adminNotes: "SECRET admin note",
  };

  return { inspection, property, roomInspections, taskResults, photos, jobFinancial };
}

function buildReport(overrides?: { now?: number; expiresAt?: number; photos?: never[] }) {
  const fixture = buildPrivateFixture();
  return buildSharedProofReport({
    inspection: fixture.inspection,
    property: fixture.property,
    roomInspections: fixture.roomInspections,
    taskResults: fixture.taskResults,
    photos: overrides?.photos ?? fixture.photos,
    expiresAt: overrides?.expiresAt,
    photoRetentionDays: 60,
    now: overrides?.now ?? NOW,
  });
}

function collectKeys(value: unknown, keys = new Set<string>()) {
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectKeys(entry, keys);
    }
  } else if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) {
      keys.add(key);
      collectKeys(entry, keys);
    }
  }
  return keys;
}

describe("generateProofShareToken", () => {
  it("encodes 256 bits from the CSPRNG as a URL-safe token", () => {
    const token = generateProofShareToken();

    expect(PROOF_SHARE_TOKEN_BYTES).toBeGreaterThanOrEqual(16);
    expect(token).toHaveLength(PROOF_SHARE_TOKEN_LENGTH);
    expect(token).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(isProofShareTokenFormat(token)).toBe(true);
  });

  it("asks the random source for every byte and never repeats", () => {
    let requestedBytes = 0;
    generateProofShareToken((bytes) => {
      requestedBytes = bytes.length;
      bytes.fill(255);
    });
    expect(requestedBytes).toBe(PROOF_SHARE_TOKEN_BYTES);

    const tokens = new Set(Array.from({ length: 500 }, () => generateProofShareToken()));
    expect(tokens.size).toBe(500);
  });

  it("matches standard base64url encoding", () => {
    const token = generateProofShareToken((bytes) => {
      bytes.forEach((_, index) => {
        bytes[index] = (index * 37 + 11) % 256;
      });
    });
    const expected = Buffer.from(
      Uint8Array.from({ length: PROOF_SHARE_TOKEN_BYTES }, (_, index) => (index * 37 + 11) % 256)
    ).toString("base64url");

    expect(token).toBe(expected);
  });

  it("rejects malformed tokens before any lookup", () => {
    expect(isProofShareTokenFormat("")).toBe(false);
    expect(isProofShareTokenFormat("short")).toBe(false);
    expect(isProofShareTokenFormat("a".repeat(PROOF_SHARE_TOKEN_LENGTH + 1))).toBe(false);
    expect(isProofShareTokenFormat(`${"a".repeat(PROOF_SHARE_TOKEN_LENGTH - 1)}/`)).toBe(false);
    expect(isProofShareTokenFormat(undefined)).toBe(false);
  });
});

describe("proof share lifecycle", () => {
  it("resolves the expiry choices", () => {
    expect(resolveProofShareExpiresAt("7d", NOW)).toBe(NOW + 7 * DAY_MS);
    expect(resolveProofShareExpiresAt("30d", NOW)).toBe(NOW + 30 * DAY_MS);
    expect(resolveProofShareExpiresAt("never", NOW)).toBeUndefined();
  });

  it("treats revoked and expired shares as inactive", () => {
    expect(isProofShareActive({}, NOW)).toBe(true);
    expect(isProofShareActive({ expiresAt: NOW + 1 }, NOW)).toBe(true);
    expect(isProofShareActive({ expiresAt: NOW }, NOW)).toBe(false);
    expect(isProofShareActive({ revokedAt: NOW - 1 }, NOW)).toBe(false);
    expect(isProofShareActive({ revokedAt: NOW - 1, expiresAt: NOW + DAY_MS }, NOW)).toBe(false);
  });

  it("picks the newest active share and hides internal fields from admins", () => {
    const shares = [
      { _id: "share-1", createdById: "admin-1", token: "old", createdAt: 1, revokedAt: 5 },
      { _id: "share-2", createdById: "admin-1", token: "live", createdAt: 2, expiresAt: NOW + 1 },
      { _id: "share-3", createdById: "admin-1", token: "expired", createdAt: 3, expiresAt: NOW - 1 },
    ];

    const active = findActiveProofShare(shares, NOW);
    expect(active?.token).toBe("live");
    expect(buildProofShareAdminState(active)).toEqual({
      token: "live",
      createdAt: 2,
      expiresAt: NOW + 1,
    });
    expect(findActiveProofShare(shares, NOW + 10)).toBeNull();
    expect(buildProofShareAdminState(null)).toBeNull();
  });

  it("normalizes the public web origin and rejects unusable values", () => {
    expect(normalizePublicWebOrigin(" https://hub.example.com/app/ ")).toBe(
      "https://hub.example.com"
    );
    expect(normalizePublicWebOrigin(undefined)).toBeNull();
    expect(normalizePublicWebOrigin("")).toBeNull();
    expect(normalizePublicWebOrigin("not a url")).toBeNull();
    expect(normalizePublicWebOrigin("capacitor://localhost")).toBeNull();
  });
});

describe("buildSharedProofReport", () => {
  it("returns the client-facing report with rooms and photos in order", () => {
    const report = buildReport({ expiresAt: NOW + DAY_MS });

    expect(report).toEqual({
      propertyName: "Palm House",
      propertyAddress: "12 Ocean Ave, Miami FL",
      propertyTimeZone: "America/New_York",
      checklistType: "CLEANING",
      checklistLabel: "Cleaning",
      completedAt: COMPLETED_AT,
      expiresAt: NOW + DAY_MS,
      photoRetentionDays: 60,
      photosExpired: false,
      totals: { rooms: 2, photos: 2, tasksCompleted: 2, tasksTotal: 3, issues: 1 },
      rooms: [
        {
          name: "Entry",
          tasksCompleted: 1,
          tasksTotal: 1,
          photos: [],
          issues: [],
        },
        {
          name: "Kitchen",
          tasksCompleted: 1,
          tasksTotal: 2,
          photos: [
            { url: null, kind: "GENERAL", capturedAt: 300 },
            { url: "https://files.example/after.jpg", kind: "AFTER", capturedAt: 400 },
          ],
          issues: [{ task: "Check dishwasher", details: "Door seal is torn" }],
        },
      ],
    });
  });

  it("exposes only allowlisted keys", () => {
    const keys = [...collectKeys(buildReport({ expiresAt: NOW + DAY_MS }))].sort();

    expect(keys).toEqual(
      [
        "capturedAt",
        "checklistLabel",
        "checklistType",
        "completedAt",
        "details",
        "expiresAt",
        "issues",
        "kind",
        "name",
        "photoRetentionDays",
        "photos",
        "photosExpired",
        "propertyAddress",
        "propertyName",
        "propertyTimeZone",
        "rooms",
        "task",
        "tasksCompleted",
        "tasksTotal",
        "totals",
        "url",
      ].sort()
    );
  });

  it("never leaks private values, identities, or internal IDs", () => {
    const fixture = buildPrivateFixture();
    const serialized = JSON.stringify(buildReport({ expiresAt: NOW + DAY_MS }));

    expect(serialized).not.toMatch(/secret/i);
    for (const forbidden of [
      fixture.inspection.assigneeName,
      fixture.inspection.notes,
      fixture.property.notes,
      fixture.property.serviceNotes,
      fixture.property.accessInstructions,
      fixture.property.entryMethod,
      fixture.property.clientLabel,
      fixture.jobFinancial.adminNotes,
      String(fixture.jobFinancial.revenueAmountSnapshot),
      String(fixture.jobFinancial.payrollAmountSnapshot),
      String(fixture.jobFinancial.perRoomComboRateSnapshot),
      "storage-",
      "IMG_",
    ]) {
      expect(serialized).not.toContain(forbidden);
    }

    const keys = collectKeys(JSON.parse(serialized));
    for (const forbiddenKey of [
      "_id",
      "_creationTime",
      "inspectionId",
      "propertyId",
      "roomInspectionId",
      "storageId",
      "photo_id",
      "assigneeId",
      "assigneeName",
      "assignee_name",
      "createdById",
      "uploadedById",
      "notes",
      "serviceNotes",
      "accessInstructions",
      "entryMethod",
      "clientLabel",
      "adminNotes",
      "billingMode",
      "revenueAmountSnapshot",
      "payrollAmountSnapshot",
      "fileName",
      "token",
    ]) {
      expect(keys.has(forbiddenKey)).toBe(false);
    }
  });

  it("flags purged photos once the retention window has passed", () => {
    const withinRetention = buildReport({ photos: [], now: COMPLETED_AT + 59 * DAY_MS });
    expect(withinRetention.photosExpired).toBe(false);

    const afterRetention = buildReport({ photos: [], now: COMPLETED_AT + 61 * DAY_MS });
    expect(afterRetention.photosExpired).toBe(true);
    expect(afterRetention.totals.photos).toBe(0);
    expect(afterRetention.expiresAt).toBeNull();

    const stillHasPhotos = buildReport({ now: COMPLETED_AT + 61 * DAY_MS });
    expect(stillHasPhotos.photosExpired).toBe(false);
  });

  it("handles a missing property and a legacy checklist without completedAt", () => {
    const fixture = buildPrivateFixture();
    const report = buildSharedProofReport({
      inspection: { ...fixture.inspection, completedAt: undefined, type: "INSPECTION" },
      property: null,
      roomInspections: [],
      taskResults: [],
      photos: [],
      photoRetentionDays: 60,
      now: NOW,
    });

    expect(report.propertyAddress).toBeNull();
    expect(report.propertyTimeZone).toBeNull();
    expect(report.completedAt).toBe(fixture.inspection._creationTime);
    expect(report.checklistLabel).toBe("Inspection");
    expect(report.rooms).toEqual([]);
  });
});

describe("redactAccessCodes", () => {
  it.each([
    ["Lockbox code 4821 sticks", "Lockbox code [redacted] sticks"],
    ["gate code: 1234#", "gate code: [redacted]"],
    ["Keypad 9087 was dead", "Keypad [redacted] was dead"],
    ["door code is A12B3", "door code is [redacted]"],
    ["used the pin 0000 to get in", "used the pin [redacted] to get in"],
  ])("redacts %s", (input, expected) => {
    expect(redactAccessCodes(input)).toBe(expected);
  });

  it("leaves ordinary issue text alone", () => {
    for (const text of ["Stain on 2 pillows", "Bedroom 3 lamp broken", "Missing 4 towels"]) {
      expect(redactAccessCodes(text)).toBe(text);
    }
  });
});

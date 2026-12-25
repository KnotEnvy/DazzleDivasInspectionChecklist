import { describe, expect, it } from "vitest";
import { hasStoredConvexSession, shouldRenderOfflineShell } from "./offlineSession";

function makeStorage(entries: Record<string, string>) {
  const keys = Object.keys(entries);
  return {
    length: keys.length,
    key: (index: number) => keys[index] ?? null,
    getItem: (key: string) => entries[key] ?? null,
  };
}

describe("hasStoredConvexSession", () => {
  it("detects a namespaced Convex Auth JWT", () => {
    expect(hasStoredConvexSession(makeStorage({ __convexAuthJWT_httpsfestivecrocodile100convexcloud: "jwt" }))).toBe(true);
  });

  it("ignores empty tokens, other keys, and missing storage", () => {
    expect(hasStoredConvexSession(makeStorage({ __convexAuthJWT_ns: "" }))).toBe(false);
    expect(hasStoredConvexSession(makeStorage({ dazzle_v3_ux_edition: "edition-2" }))).toBe(false);
    expect(hasStoredConvexSession(null)).toBe(false);
  });

  it("treats throwing storage as no session", () => {
    const throwing = {
      get length(): number {
        throw new Error("SecurityError");
      },
      key: () => null,
      getItem: () => null,
    };
    expect(hasStoredConvexSession(throwing)).toBe(false);
  });
});

describe("shouldRenderOfflineShell", () => {
  it("only bypasses the loading gate while offline with a stored session", () => {
    expect(shouldRenderOfflineShell({ isOnline: false, isAuthLoading: true, hasStoredSession: true })).toBe(true);
    expect(shouldRenderOfflineShell({ isOnline: true, isAuthLoading: true, hasStoredSession: true })).toBe(false);
    expect(shouldRenderOfflineShell({ isOnline: false, isAuthLoading: true, hasStoredSession: false })).toBe(false);
    expect(shouldRenderOfflineShell({ isOnline: false, isAuthLoading: false, hasStoredSession: true })).toBe(false);
  });
});

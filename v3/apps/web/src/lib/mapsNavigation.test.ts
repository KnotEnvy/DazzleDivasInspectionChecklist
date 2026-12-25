import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildNavigationUrl,
  detectMapsProvider,
  getNavigationHref,
  isIosLikeDevice,
  normalizeNavigationAddress,
} from "@/lib/mapsNavigation";

const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1";
const IPAD_DESKTOP_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const ANDROID_UA =
  "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const WINDOWS_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("detectMapsProvider", () => {
  it("uses Apple Maps in the native iOS app regardless of user agent", () => {
    expect(detectMapsProvider({ nativePlatform: "ios", userAgent: "" })).toBe("apple");
    expect(detectMapsProvider({ nativePlatform: "ios", userAgent: ANDROID_UA })).toBe("apple");
  });

  it("uses Apple Maps for iPhone browsers, including Chrome on iOS", () => {
    expect(detectMapsProvider({ nativePlatform: "web", userAgent: IPHONE_UA })).toBe("apple");
    expect(detectMapsProvider({ nativePlatform: "web", userAgent: IPHONE_CHROME_UA })).toBe("apple");
  });

  it("treats iPadOS desktop-class Safari as iOS only when it has a touch screen", () => {
    expect(
      isIosLikeDevice({ nativePlatform: "web", userAgent: IPAD_DESKTOP_UA, platform: "MacIntel", maxTouchPoints: 5 })
    ).toBe(true);
    expect(
      isIosLikeDevice({ nativePlatform: "web", userAgent: IPAD_DESKTOP_UA, platform: "MacIntel", maxTouchPoints: 0 })
    ).toBe(false);
  });

  it("uses Google Maps on Android, in the browser and the native app", () => {
    expect(detectMapsProvider({ nativePlatform: "web", userAgent: ANDROID_UA })).toBe("google");
    expect(detectMapsProvider({ nativePlatform: "android", userAgent: IPHONE_UA })).toBe("google");
  });

  it("uses Google Maps on desktop and when nothing is known", () => {
    expect(detectMapsProvider({ nativePlatform: "web", userAgent: WINDOWS_UA, maxTouchPoints: 10 })).toBe("google");
    expect(detectMapsProvider({ nativePlatform: "web", userAgent: IPAD_DESKTOP_UA, maxTouchPoints: 0 })).toBe("google");
    expect(detectMapsProvider({})).toBe("google");
  });
});

describe("buildNavigationUrl", () => {
  it("builds an Apple Maps driving-directions link", () => {
    expect(buildNavigationUrl("14 Juniper Walk, Orlando, FL", "apple")).toBe(
      "https://maps.apple.com/?daddr=14%20Juniper%20Walk%2C%20Orlando%2C%20FL&dirflg=d"
    );
  });

  it("builds a Google Maps driving-directions link", () => {
    expect(buildNavigationUrl("14 Juniper Walk, Orlando, FL", "google")).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=14%20Juniper%20Walk%2C%20Orlando%2C%20FL&travelmode=driving"
    );
  });

  it("encodes characters that would otherwise break the query string", () => {
    const address = "77 Magnolia Crest Rd #4 & Annex, Davenport, FL 33837 — Côte d'Azur?";
    for (const provider of ["apple", "google"] as const) {
      const url = new URL(buildNavigationUrl(address, provider)!);
      const key = provider === "apple" ? "daddr" : "destination";
      expect(url.searchParams.get(key)).toBe(address);
      expect(url.hash).toBe("");
    }
    expect(buildNavigationUrl("Unit #4 & 5", "google")).toContain("destination=Unit%20%234%20%26%205&");
  });

  it("returns null when there is no address, so no button is rendered", () => {
    for (const empty of [undefined, null, "", "   ", "\n\t "]) {
      expect(buildNavigationUrl(empty, "apple")).toBeNull();
      expect(buildNavigationUrl(empty, "google")).toBeNull();
    }
  });
});

describe("normalizeNavigationAddress", () => {
  it("flattens multi-line addresses and collapses whitespace", () => {
    expect(normalizeNavigationAddress("  208 Cypress View Dr,\n  Kissimmee,   FL \r\n")).toBe(
      "208 Cypress View Dr, Kissimmee, FL"
    );
  });

  it("rejects non-string and blank values", () => {
    expect(normalizeNavigationAddress(undefined)).toBeNull();
    expect(normalizeNavigationAddress(42 as unknown as string)).toBeNull();
    expect(normalizeNavigationAddress(" , ")).toBeNull();
  });
});

describe("getNavigationHref", () => {
  it("falls back to Google Maps outside a browser", () => {
    expect(getNavigationHref("912 Lakeview Preserve Blvd")).toBe(
      "https://www.google.com/maps/dir/?api=1&destination=912%20Lakeview%20Preserve%20Blvd&travelmode=driving"
    );
  });

  it("uses Apple Maps on an iPhone browser", () => {
    vi.stubGlobal("navigator", { userAgent: IPHONE_UA, platform: "iPhone", maxTouchPoints: 5 });
    expect(getNavigationHref("912 Lakeview Preserve Blvd")).toBe(
      "https://maps.apple.com/?daddr=912%20Lakeview%20Preserve%20Blvd&dirflg=d"
    );
  });

  it("uses Apple Maps inside the native iOS shell and Google Maps inside the Android shell", () => {
    vi.stubGlobal("navigator", { userAgent: ANDROID_UA, platform: "Linux armv81", maxTouchPoints: 5 });
    vi.stubGlobal("window", { Capacitor: { isNativePlatform: () => true, getPlatform: () => "ios" } });
    expect(getNavigationHref("1 Main St")).toBe("https://maps.apple.com/?daddr=1%20Main%20St&dirflg=d");

    vi.stubGlobal("navigator", { userAgent: IPHONE_UA, platform: "iPhone", maxTouchPoints: 5 });
    vi.stubGlobal("window", { Capacitor: { isNativePlatform: () => true, getPlatform: () => "android" } });
    expect(getNavigationHref("1 Main St")).toContain("https://www.google.com/maps/dir/?api=1&destination=1%20Main%20St");
  });

  it("returns null without an address", () => {
    expect(getNavigationHref("")).toBeNull();
    expect(getNavigationHref(null)).toBeNull();
  });
});

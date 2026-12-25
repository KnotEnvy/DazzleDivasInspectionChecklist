import { getAppPlatform, type NativePlatform } from "@/lib/nativeBridge";

/**
 * 1-tap turn-by-turn navigation links for worker job cards.
 *
 * iOS (native app or any iOS/iPadOS browser) opens Apple Maps; Android and
 * desktop open Google Maps. Both are plain https URLs so they work from a
 * normal `<a target="_blank">`: the browser hands them to the installed maps
 * app (universal link / app link), and the Capacitor webview hands every
 * non-app https navigation to the OS.
 */

export type MapsProvider = "apple" | "google";

export type MapsPlatformHints = {
  /** `getAppPlatform()` — "ios" / "android" inside the native shell, else "web". */
  nativePlatform?: NativePlatform | null;
  userAgent?: string | null;
  /** `navigator.platform` — "MacIntel" on iPadOS when it requests desktop sites. */
  platform?: string | null;
  maxTouchPoints?: number | null;
};

const IOS_DEVICE_PATTERN = /\b(iPhone|iPad|iPod)\b/i;

export function isIosLikeDevice(hints: MapsPlatformHints): boolean {
  if (hints.nativePlatform === "ios") return true;
  if (hints.nativePlatform === "android") return false;

  const userAgent = hints.userAgent ?? "";
  if (/android/i.test(userAgent)) return false;
  if (IOS_DEVICE_PATTERN.test(userAgent)) return true;

  // iPadOS 13+ reports a desktop Mac user agent; a touch screen gives it away.
  const looksLikeMac = /Macintosh/i.test(userAgent) || /^Mac/i.test(hints.platform ?? "");
  return looksLikeMac && (hints.maxTouchPoints ?? 0) > 1;
}

export function detectMapsProvider(hints: MapsPlatformHints): MapsProvider {
  return isIosLikeDevice(hints) ? "apple" : "google";
}

/** Trims and flattens a stored address (multi-line, doubled spaces) to one line. */
export function normalizeNavigationAddress(address?: string | null): string | null {
  if (typeof address !== "string") return null;
  const flattened = address
    .split(/[\r\n]+/)
    .map((line) => line.trim().replace(/,+$/, ""))
    .filter(Boolean)
    .join(", ")
    .replace(/\s+/g, " ")
    .trim();
  return flattened.length > 0 ? flattened : null;
}

/** Returns null when there is no usable address, so callers render no button. */
export function buildNavigationUrl(
  address: string | null | undefined,
  provider: MapsProvider
): string | null {
  const destination = normalizeNavigationAddress(address);
  if (!destination) return null;
  const encoded = encodeURIComponent(destination);
  return provider === "apple"
    ? `https://maps.apple.com/?daddr=${encoded}&dirflg=d`
    : `https://www.google.com/maps/dir/?api=1&destination=${encoded}&travelmode=driving`;
}

export function readMapsPlatformHints(): MapsPlatformHints {
  const nav = typeof navigator === "undefined" ? undefined : navigator;
  return {
    nativePlatform: getAppPlatform(),
    userAgent: nav?.userAgent ?? null,
    platform: nav?.platform ?? null,
    maxTouchPoints: nav?.maxTouchPoints ?? null,
  };
}

/** Navigation link for the device this code is running on. */
export function getNavigationHref(address?: string | null): string | null {
  return buildNavigationUrl(address, detectMapsProvider(readMapsPlatformHints()));
}

/**
 * Builds the public "Completion & Photo Report" link an admin sends to a client.
 *
 * In a browser or installed PWA the link uses the page's own origin. The native
 * Capacitor app serves its bundle from https://localhost (or capacitor://), which
 * a client can't open, so there the link must use the deployed web app origin:
 * `VITE_PUBLIC_WEB_URL` when the build sets it, otherwise the backend's
 * `SITE_URL` (the same origin Convex Auth uses for staff invite links).
 */

export const PROOF_REPORT_ROUTE_PREFIX = "/r";

function toHttpOrigin(rawValue: string | null | undefined) {
  const value = rawValue?.trim();
  if (!value) return null;

  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function resolveProofReportOrigin(params: {
  locationOrigin: string | null | undefined;
  isNative: boolean;
  configuredWebUrl?: string | null;
  serverWebOrigin?: string | null;
}): string | null {
  if (!params.isNative) {
    return toHttpOrigin(params.locationOrigin);
  }

  return toHttpOrigin(params.configuredWebUrl) ?? toHttpOrigin(params.serverWebOrigin);
}

export function buildProofReportPath(token: string) {
  return `${PROOF_REPORT_ROUTE_PREFIX}/${encodeURIComponent(token)}`;
}

export function buildProofReportUrl(origin: string, token: string) {
  return `${origin.replace(/\/+$/, "")}${buildProofReportPath(token)}`;
}

function copyWithHiddenField(text: string) {
  if (typeof document === "undefined") return false;

  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  document.body.appendChild(field);
  field.select();

  try {
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
  }
}

/**
 * Copies text that may still be loading. Safari only allows a clipboard write
 * inside the tap that asked for it, so the pending text is handed over as a
 * promise-backed ClipboardItem first; other paths wait for the text.
 */
export async function copyLinkToClipboard(text: string | Promise<string>): Promise<boolean> {
  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;

  if (clipboard && typeof clipboard.write === "function" && typeof ClipboardItem !== "undefined") {
    try {
      const pending = Promise.resolve(text).then(
        (value) => new Blob([value], { type: "text/plain" })
      );
      // A failed link is reported by the caller's own await, not as an unhandled rejection here.
      pending.catch(() => undefined);
      await clipboard.write([new ClipboardItem({ "text/plain": pending })]);
      return true;
    } catch {
      // Fall through to the plain-text paths below.
    }
  }

  let resolved: string;
  try {
    resolved = await text;
  } catch {
    return false;
  }

  if (clipboard && typeof clipboard.writeText === "function") {
    try {
      await clipboard.writeText(resolved);
      return true;
    } catch {
      // Fall through to the legacy copy path.
    }
  }

  return copyWithHiddenField(resolved);
}

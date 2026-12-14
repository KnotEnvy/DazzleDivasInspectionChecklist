/**
 * Copies text without needing the network. Uses the async Clipboard API when
 * the browser / webview allows it, and falls back to a hidden textarea +
 * `execCommand("copy")` for older Android webviews and non-secure contexts.
 * Must be called from a user gesture (tap). Resolves `false` if nothing worked.
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof text !== "string" || text.length === 0) return false;

  const clipboard = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  if (clipboard && typeof clipboard.writeText === "function") {
    try {
      await clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied or unsupported — try the legacy path below.
    }
  }

  return copyWithHiddenTextarea(text);
}

function copyWithHiddenTextarea(text: string): boolean {
  if (typeof document === "undefined" || !document.body) return false;

  const previousFocus = document.activeElement as { focus?: (options?: FocusOptions) => void } | null;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  // Read-only and off-screen: no keyboard pop-up, no scroll jump, no iOS zoom.
  textarea.setAttribute("readonly", "");
  textarea.setAttribute("aria-hidden", "true");
  textarea.tabIndex = -1;
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  textarea.style.fontSize = "16px";
  document.body.appendChild(textarea);

  let copied = false;
  try {
    textarea.focus({ preventScroll: true });
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    copied = document.execCommand("copy") === true;
  } catch {
    copied = false;
  } finally {
    textarea.remove();
    try {
      previousFocus?.focus?.({ preventScroll: true });
    } catch {
      // Focus restore is best-effort.
    }
  }
  return copied;
}

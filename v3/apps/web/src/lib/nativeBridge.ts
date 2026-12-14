/**
 * Runtime native bridge for the downloadable Capacitor phone app (iOS & Android),
 * with zero-bloat graceful fallbacks when running in a standard browser or PWA.
 *
 * Capacitor injects `window.Capacitor` and registered native plugins directly
 * into the native WebView before app bootstrap, so the web bundle stays tiny
 * while the downloadable phone app gets full native Camera, Filesystem,
 * Haptics, Network, StatusBar, SplashScreen, Share, and App lifecycle powers.
 */

export type NativePlatform = "ios" | "android" | "web";
export type NativeConnectionType = "wifi" | "cellular" | "none" | "unknown";
export type HapticKind = "light" | "medium" | "heavy" | "success" | "warning" | "error" | "selection";

type ListenerHandle = { remove: () => Promise<void> | void };

type CapacitorRuntime = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => NativePlatform;
  isPluginAvailable?: (name: string) => boolean;
  convertFileSrc?: (filePath: string) => string;
  Plugins?: {
    Camera?: {
      getPhoto: (options: Record<string, unknown>) => Promise<{
        webPath?: string;
        path?: string;
        base64String?: string;
        format?: string;
      }>;
      pickImages?: (options: Record<string, unknown>) => Promise<{
        photos: Array<{
          webPath?: string;
          path?: string;
          format?: string;
        }>;
      }>;
    };
    Filesystem?: {
      writeFile: (options: {
        path: string;
        data: string;
        directory?: string;
        recursive?: boolean;
      }) => Promise<{ uri: string }>;
      readFile: (options: {
        path: string;
        directory?: string;
      }) => Promise<{ data: string | Blob }>;
      deleteFile: (options: { path: string; directory?: string }) => Promise<void>;
      getUri: (options: { path: string; directory?: string }) => Promise<{ uri: string }>;
    };
    Network?: {
      getStatus: () => Promise<{ connected: boolean; connectionType: NativeConnectionType }>;
      addListener: (
        event: "networkStatusChange",
        listener: (status: { connected: boolean; connectionType: NativeConnectionType }) => void
      ) => Promise<ListenerHandle> | ListenerHandle;
    };
    Haptics?: {
      impact: (options: { style: "LIGHT" | "MEDIUM" | "HEAVY" }) => Promise<void>;
      notification: (options: { type: "SUCCESS" | "WARNING" | "ERROR" }) => Promise<void>;
      selectionChanged: () => Promise<void>;
    };
    App?: {
      addListener: (
        event: "appStateChange" | "backButton",
        listener: (payload: { isActive?: boolean; canGoBack?: boolean }) => void
      ) => Promise<ListenerHandle> | ListenerHandle;
      exitApp?: () => Promise<void>;
    };
    StatusBar?: {
      setStyle: (options: { style: "LIGHT" | "DARK" | "DEFAULT" }) => Promise<void>;
      setBackgroundColor?: (options: { color: string }) => Promise<void>;
    };
    SplashScreen?: {
      hide: (options?: { fadeOutDuration?: number }) => Promise<void>;
    };
    Share?: {
      share: (options: {
        title?: string;
        text?: string;
        url?: string;
        files?: string[];
        dialogTitle?: string;
      }) => Promise<void>;
    };
    Preferences?: {
      get: (options: { key: string }) => Promise<{ value: string | null }>;
      set: (options: { key: string; value: string }) => Promise<void>;
      remove: (options: { key: string }) => Promise<void>;
    };
  };
};

function getCapacitor(): CapacitorRuntime | undefined {
  if (typeof window === "undefined") return undefined;
  return (window as Window & { Capacitor?: CapacitorRuntime }).Capacitor;
}

export function isNativeApp(): boolean {
  const cap = getCapacitor();
  return Boolean(cap?.isNativePlatform?.());
}

export function getAppPlatform(): NativePlatform {
  const cap = getCapacitor();
  if (cap?.isNativePlatform?.()) {
    return cap.getPlatform?.() ?? "web";
  }
  return "web";
}

export function isStandalonePwa(): boolean {
  if (typeof window === "undefined") return false;
  if (isNativeApp()) return true;
  const nav = navigator as Navigator & { standalone?: boolean };
  return (
    nav.standalone === true ||
    window.matchMedia?.("(display-mode: standalone)").matches === true ||
    window.matchMedia?.("(display-mode: window-controls-overlay)").matches === true
  );
}

export function isPluginAvailable(name: string): boolean {
  const cap = getCapacitor();
  if (!cap?.isNativePlatform?.()) return false;
  if (typeof cap.isPluginAvailable === "function") {
    return cap.isPluginAvailable(name);
  }
  return Boolean(cap.Plugins && name in cap.Plugins);
}

export function getAppRuntimeLabel(): string {
  const platform = getAppPlatform();
  if (platform === "ios") return "Dazzle iOS App";
  if (platform === "android") return "Dazzle Android App";
  if (isStandalonePwa()) return "Installed App";
  return "Web Browser";
}

/* ─────────────────────────────  Haptics  ───────────────────────────── */

const WEB_VIBRATE_PATTERN: Record<HapticKind, number | number[]> = {
  light: 8,
  selection: 6,
  medium: 14,
  heavy: 22,
  success: [10, 40, 18],
  warning: [16, 45, 16],
  error: [24, 40, 24, 40, 24],
};

export function triggerHaptic(kind: HapticKind = "light") {
  const haptics = getCapacitor()?.Plugins?.Haptics;
  if (isNativeApp() && haptics) {
    try {
      if (kind === "selection") {
        void haptics.selectionChanged().catch(() => undefined);
      } else if (kind === "light" || kind === "medium" || kind === "heavy") {
        void haptics.impact({ style: kind.toUpperCase() as "LIGHT" | "MEDIUM" | "HEAVY" }).catch(() => undefined);
      } else {
        void haptics
          .notification({ type: kind.toUpperCase() as "SUCCESS" | "WARNING" | "ERROR" })
          .catch(() => undefined);
      }
      return;
    } catch {
      // Fall through to web vibration if available.
    }
  }

  if (typeof navigator !== "undefined" && typeof navigator.vibrate === "function") {
    try {
      navigator.vibrate(WEB_VIBRATE_PATTERN[kind]);
    } catch {
      // Ignore vibration failures in restricted environments.
    }
  }
}

/* ───────────────────────────  Native Camera  ─────────────────────────── */

export function hasNativeCamera(): boolean {
  return isNativeApp() && isPluginAvailable("Camera");
}

function base64ToBlob(base64: string, mimeType: string): Blob {
  const binary = atob(base64);
  const length = binary.length;
  const bytes = new Uint8Array(length);
  for (let i = 0; i < length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function formatToMimeType(format?: string): string {
  const normalized = (format ?? "jpeg").toLowerCase();
  if (normalized === "png") return "image/png";
  if (normalized === "webp") return "image/webp";
  if (normalized === "gif") return "image/gif";
  if (normalized === "heic" || normalized === "heif") return "image/heic";
  return "image/jpeg";
}

function formatToExtension(format?: string): string {
  const normalized = (format ?? "jpeg").toLowerCase();
  return normalized === "jpeg" ? "jpg" : normalized;
}

async function nativePhotoEntryToFile(entry: {
  webPath?: string;
  base64String?: string;
  format?: string;
}): Promise<File | null> {
  const mimeType = formatToMimeType(entry.format);
  const ext = formatToExtension(entry.format);
  const fileName = `dazzle-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.${ext}`;

  if (entry.webPath) {
    const response = await fetch(entry.webPath);
    if (response.ok) {
      const blob = await response.blob();
      if (blob.size > 0) {
        return new File([blob], fileName, {
          type: blob.type || mimeType,
          lastModified: Date.now(),
        });
      }
    }
  }

  if (entry.base64String) {
    const blob = base64ToBlob(entry.base64String, mimeType);
    if (blob.size > 0) {
      return new File([blob], fileName, { type: mimeType, lastModified: Date.now() });
    }
  }

  return null;
}

/**
 * Captures a photo via the native OS camera (zero WebView memory eviction)
 * or opens the native multi-photo library picker. Returns `null` if cancelled.
 */
export async function captureNativePhotos(
  mode: "camera" | "gallery"
): Promise<File[] | null> {
  const camera = getCapacitor()?.Plugins?.Camera;
  if (!isNativeApp() || !camera) {
    return null;
  }

  try {
    if (mode === "gallery" && typeof camera.pickImages === "function") {
      const picked = await camera.pickImages({
        quality: 85,
        width: 1800,
        height: 1800,
        limit: 12,
        correctOrientation: true,
      });
      const files = (
        await Promise.all((picked.photos ?? []).map((photo) => nativePhotoEntryToFile(photo)))
      ).filter((file): file is File => file !== null);
      return files;
    }

    const photo = await camera.getPhoto({
      quality: 85,
      allowEditing: false,
      resultType: "uri",
      source: mode === "camera" ? "CAMERA" : "PHOTOS",
      correctOrientation: true,
      width: 1800,
      height: 1800,
      saveToGallery: false,
    });
    const file = await nativePhotoEntryToFile(photo);
    return file ? [file] : [];
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/cancel|dismiss|no image/i.test(message)) {
      return [];
    }
    throw error;
  }
}

/* ────────────────────────  Native Filesystem Vault  ──────────────────────── */

const NATIVE_PHOTO_DIR = "dazzle-photos";

export function hasNativeFilesystem(): boolean {
  return isNativeApp() && isPluginAvailable("Filesystem");
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, Math.min(i + chunkSize, bytes.length));
    binary += String.fromCharCode(...sub);
  }
  return btoa(binary);
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const clean = base64.includes(",") ? base64.slice(base64.indexOf(",") + 1) : base64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

function sanitizeVaultFileName(localPhotoId: string): string {
  return localPhotoId.replace(/[^a-zA-Z0-9._-]/g, "_");
}

export async function writeNativePhotoBytes(
  localPhotoId: string,
  bytes: ArrayBuffer
): Promise<{ path: string; previewUrl: string | null } | null> {
  const fs = getCapacitor()?.Plugins?.Filesystem;
  if (!hasNativeFilesystem() || !fs) return null;

  const path = `${NATIVE_PHOTO_DIR}/${sanitizeVaultFileName(localPhotoId)}.bin`;
  const written = await fs.writeFile({
    path,
    data: arrayBufferToBase64(bytes),
    directory: "DATA",
    recursive: true,
  });
  const previewUrl = written.uri && getCapacitor()?.convertFileSrc
    ? getCapacitor()!.convertFileSrc!(written.uri)
    : null;
  return { path, previewUrl };
}

export async function readNativePhotoBytes(localPhotoId: string): Promise<ArrayBuffer | null> {
  const fs = getCapacitor()?.Plugins?.Filesystem;
  if (!hasNativeFilesystem() || !fs) return null;

  try {
    const path = `${NATIVE_PHOTO_DIR}/${sanitizeVaultFileName(localPhotoId)}.bin`;
    const result = await fs.readFile({ path, directory: "DATA" });
    if (typeof result.data === "string") {
      return base64ToArrayBuffer(result.data);
    }
    if (result.data && typeof result.data.arrayBuffer === "function") {
      return await result.data.arrayBuffer();
    }
    return null;
  } catch {
    return null;
  }
}

export async function getNativePhotoPreviewUrl(localPhotoId: string): Promise<string | null> {
  const cap = getCapacitor();
  const fs = cap?.Plugins?.Filesystem;
  if (!hasNativeFilesystem() || !fs || !cap?.convertFileSrc) return null;

  try {
    const path = `${NATIVE_PHOTO_DIR}/${sanitizeVaultFileName(localPhotoId)}.bin`;
    const { uri } = await fs.getUri({ path, directory: "DATA" });
    return uri ? cap.convertFileSrc(uri) : null;
  } catch {
    return null;
  }
}

export async function deleteNativePhotoBytes(localPhotoId: string): Promise<void> {
  const fs = getCapacitor()?.Plugins?.Filesystem;
  if (!hasNativeFilesystem() || !fs) return;
  try {
    const path = `${NATIVE_PHOTO_DIR}/${sanitizeVaultFileName(localPhotoId)}.bin`;
    await fs.deleteFile({ path, directory: "DATA" });
  } catch {
    // Already deleted or missing.
  }
}

/* ────────────────────────  Native Share  ──────────────────────── */

export async function sharePhotoNative(params: {
  blob: Blob;
  fileName: string;
}): Promise<boolean> {
  const cap = getCapacitor();
  const share = cap?.Plugins?.Share;
  const fs = cap?.Plugins?.Filesystem;
  if (!isNativeApp() || !share || !fs) return false;

  try {
    const bytes = await params.blob.arrayBuffer();
    const safeName = sanitizeVaultFileName(params.fileName || `photo-${Date.now()}.jpg`);
    const path = `dazzle-share/${Date.now()}-${safeName}`;
    const { uri } = await fs.writeFile({
      path,
      data: arrayBufferToBase64(bytes),
      directory: "CACHE",
      recursive: true,
    });
    await share.share({
      title: params.fileName,
      text: "Dazzle Divas checklist photo backup",
      files: [uri],
      dialogTitle: "Save or share photo",
    });
    return true;
  } catch (error) {
    if (error instanceof Error && /cancel|dismiss/i.test(error.message)) {
      return true;
    }
    return false;
  }
}

/* ────────────────────────  Native Network  ──────────────────────── */

export async function getNativeNetworkStatus(): Promise<{
  connected: boolean;
  connectionType: NativeConnectionType;
} | null> {
  const net = getCapacitor()?.Plugins?.Network;
  if (!isNativeApp() || !net) return null;
  try {
    return await net.getStatus();
  } catch {
    return null;
  }
}

export function subscribeNativeNetwork(
  onChange: (status: { connected: boolean; connectionType: NativeConnectionType }) => void
): () => void {
  const net = getCapacitor()?.Plugins?.Network;
  if (!isNativeApp() || !net) return () => undefined;

  let disposed = false;
  let handle: ListenerHandle | null = null;

  void Promise.resolve(net.addListener("networkStatusChange", onChange))
    .then((resolved) => {
      if (disposed) {
        void resolved.remove();
      } else {
        handle = resolved;
      }
    })
    .catch(() => undefined);

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
    }
  };
}

/* ───────────────────  Native App Lifecycle & Chrome  ─────────────────── */

export function subscribeNativeAppResume(onResume: () => void): () => void {
  const app = getCapacitor()?.Plugins?.App;
  if (!isNativeApp() || !app) return () => undefined;

  let disposed = false;
  let handle: ListenerHandle | null = null;

  void Promise.resolve(
    app.addListener("appStateChange", (state) => {
      if (state.isActive) onResume();
    })
  )
    .then((resolved) => {
      if (disposed) {
        void resolved.remove();
      } else {
        handle = resolved;
      }
    })
    .catch(() => undefined);

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
    }
  };
}

export function subscribeNativeBackButton(onBack: (canGoBack: boolean) => void): () => void {
  const app = getCapacitor()?.Plugins?.App;
  if (!isNativeApp() || !app) return () => undefined;

  let disposed = false;
  let handle: ListenerHandle | null = null;

  void Promise.resolve(
    app.addListener("backButton", (event) => {
      onBack(Boolean(event.canGoBack));
    })
  )
    .then((resolved) => {
      if (disposed) {
        void resolved.remove();
      } else {
        handle = resolved;
      }
    })
    .catch(() => undefined);

  return () => {
    disposed = true;
    if (handle) {
      void handle.remove();
    }
  };
}

export function exitNativeApp() {
  void getCapacitor()?.Plugins?.App?.exitApp?.().catch(() => undefined);
}

/**
 * Configures native status bar styling and smoothly hides the native splash
 * screen once React has painted its first frame.
 */
export function initializeNativeChrome() {
  if (!isNativeApp()) return;
  const plugins = getCapacitor()?.Plugins;
  if (plugins?.StatusBar) {
    void plugins.StatusBar.setStyle({ style: "LIGHT" }).catch(() => undefined);
    if (getAppPlatform() === "android" && plugins.StatusBar.setBackgroundColor) {
      void plugins.StatusBar.setBackgroundColor({ color: "#fdf2f8" }).catch(() => undefined);
    }
  }
  if (plugins?.SplashScreen) {
    requestAnimationFrame(() => {
      void plugins.SplashScreen?.hide({ fadeOutDuration: 220 }).catch(() => undefined);
    });
  }
}

/* ───────────────────  App Badging & Persistent Storage  ─────────────────── */

export function updateAppBadge(count: number) {
  if (typeof navigator === "undefined") return;
  const nav = navigator as Navigator & {
    setAppBadge?: (count?: number) => Promise<void>;
    clearAppBadge?: () => Promise<void>;
  };
  try {
    if (count > 0 && typeof nav.setAppBadge === "function") {
      void nav.setAppBadge(count).catch(() => undefined);
    } else if (count <= 0 && typeof nav.clearAppBadge === "function") {
      void nav.clearAppBadge().catch(() => undefined);
    }
  } catch {
    // Ignore unsupported badge contexts.
  }
}

export async function requestPersistentStorage(): Promise<{
  persisted: boolean;
  usageBytes: number | null;
  quotaBytes: number | null;
}> {
  if (typeof navigator === "undefined" || !navigator.storage) {
    return { persisted: false, usageBytes: null, quotaBytes: null };
  }
  let persisted = false;
  try {
    if (typeof navigator.storage.persisted === "function") {
      persisted = await navigator.storage.persisted();
    }
    if (!persisted && typeof navigator.storage.persist === "function") {
      persisted = await navigator.storage.persist();
    }
  } catch {
    persisted = false;
  }

  let usageBytes: number | null = null;
  let quotaBytes: number | null = null;
  try {
    if (typeof navigator.storage.estimate === "function") {
      const estimate = await navigator.storage.estimate();
      usageBytes = typeof estimate.usage === "number" ? estimate.usage : null;
      quotaBytes = typeof estimate.quota === "number" ? estimate.quota : null;
    }
  } catch {
    // Ignore quota estimate errors.
  }

  return { persisted, usageBytes, quotaBytes };
}

/* ────────────────────────  Link Sharing  ──────────────────────── */

export type ShareLinkResult = "shared" | "cancelled" | "unavailable";

/**
 * Opens the OS share sheet for a link: the Capacitor Share plugin in the native
 * app, the Web Share API in browsers that have it. Returns "unavailable" when
 * neither can run so the caller can fall back to copying the link.
 */
export async function shareLink(params: {
  url: string;
  title?: string;
  text?: string;
}): Promise<ShareLinkResult> {
  const isCancel = (error: unknown) =>
    error instanceof Error &&
    (error.name === "AbortError" || /cancel|dismiss|abort/i.test(error.message));

  const nativeShare = getCapacitor()?.Plugins?.Share;
  if (isNativeApp() && nativeShare) {
    try {
      await nativeShare.share({
        title: params.title,
        text: params.text,
        url: params.url,
        dialogTitle: params.title,
      });
      return "shared";
    } catch (error) {
      return isCancel(error) ? "cancelled" : "unavailable";
    }
  }

  if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
    try {
      await navigator.share({ title: params.title, text: params.text, url: params.url });
      return "shared";
    } catch (error) {
      return isCancel(error) ? "cancelled" : "unavailable";
    }
  }

  return "unavailable";
}

import { afterEach, describe, expect, it, vi } from "vitest";
import {
  captureNativePhotos,
  getAppPlatform,
  getAppRuntimeLabel,
  hasNativeCamera,
  isNativeApp,
  readNativePhotoBytes,
  triggerHaptic,
  writeNativePhotoBytes,
} from "@/lib/nativeBridge";

describe("nativeBridge", () => {
  afterEach(() => {
    delete (globalThis as Record<string, unknown>).window;
    vi.restoreAllMocks();
  });

  it("gracefully falls back when running outside a native Capacitor container", async () => {
    expect(isNativeApp()).toBe(false);
    expect(getAppPlatform()).toBe("web");
    expect(hasNativeCamera()).toBe(false);
    expect(getAppRuntimeLabel()).toBe("Web Browser");
    expect(await captureNativePhotos("camera")).toBeNull();
  });

  it("uses native Capacitor Haptics and Filesystem photo vault when present", async () => {
    const storedFiles = new Map<string, string>();
    const impact = vi.fn(async () => undefined);
    const notification = vi.fn(async () => undefined);

    (globalThis as Record<string, unknown>).window = {
      Capacitor: {
        isNativePlatform: () => true,
        getPlatform: () => "ios",
        isPluginAvailable: () => true,
        convertFileSrc: (uri: string) => `capacitor://localhost/_capacitor_file_${uri}`,
        Plugins: {
          Haptics: { impact, notification, selectionChanged: vi.fn(async () => undefined) },
          Filesystem: {
            writeFile: vi.fn(async ({ path, data }: { path: string; data: string }) => {
              storedFiles.set(path, data);
              return { uri: `/${path}` };
            }),
            readFile: vi.fn(async ({ path }: { path: string }) => ({
              data: storedFiles.get(path) ?? "",
            })),
          },
        },
      },
    };

    expect(isNativeApp()).toBe(true);
    expect(getAppPlatform()).toBe("ios");
    expect(hasNativeCamera()).toBe(true);
    expect(getAppRuntimeLabel()).toBe("Dazzle iOS App");

    triggerHaptic("light");
    triggerHaptic("success");
    expect(impact).toHaveBeenCalledWith({ style: "LIGHT" });
    expect(notification).toHaveBeenCalledWith({ type: "SUCCESS" });

    const original = new TextEncoder().encode("hello-native-photo").buffer as ArrayBuffer;
    const written = await writeNativePhotoBytes("local-photo:abc", original);
    expect(written?.previewUrl).toContain("_capacitor_file_/dazzle-photos/local-photo_abc.bin");

    const readBack = await readNativePhotoBytes("local-photo:abc");
    expect(readBack).not.toBeNull();
    expect(new TextDecoder().decode(readBack!)).toBe("hello-native-photo");
  });
});

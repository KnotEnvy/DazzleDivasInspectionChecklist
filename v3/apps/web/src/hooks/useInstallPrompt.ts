import { useCallback, useEffect, useState } from "react";
import { getAppRuntimeLabel, isNativeApp, isStandalonePwa } from "@/lib/nativeBridge";

type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

const DISMISS_STORAGE_KEY = "dazzle:install-banner-dismissed-until";
const DISMISS_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

let deferredPromptEvent: BeforeInstallPromptEvent | null = null;
const promptListeners = new Set<() => void>();
let promptHooked = false;

function hookInstallPrompt() {
  if (promptHooked || typeof window === "undefined") return;
  promptHooked = true;
  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPromptEvent = event as BeforeInstallPromptEvent;
    for (const listener of promptListeners) listener();
  });
  window.addEventListener("appinstalled", () => {
    deferredPromptEvent = null;
    for (const listener of promptListeners) listener();
  });
}

function detectIosSafari() {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  const isIos = /iPad|iPhone|iPod/i.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const isWebKit = /WebKit/i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua);
  return isIos && isWebKit;
}

function isDismissed(): boolean {
  try {
    const until = Number(window.localStorage.getItem(DISMISS_STORAGE_KEY) ?? "0");
    return Number.isFinite(until) && until > Date.now();
  } catch {
    return false;
  }
}

export function useInstallPrompt() {
  const [, setTick] = useState(0);
  const [installed, setInstalled] = useState(() => isStandalonePwa());
  const [dismissed, setDismissed] = useState(() => isDismissed());

  useEffect(() => {
    hookInstallPrompt();
    const bump = () => {
      setInstalled(isStandalonePwa());
      setTick((v) => v + 1);
    };
    promptListeners.add(bump);
    return () => {
      promptListeners.delete(bump);
    };
  }, []);

  const triggerInstall = useCallback(async (): Promise<"accepted" | "dismissed" | "unavailable"> => {
    if (!deferredPromptEvent) return "unavailable";
    try {
      await deferredPromptEvent.prompt();
      const choice = await deferredPromptEvent.userChoice;
      deferredPromptEvent = null;
      for (const listener of promptListeners) listener();
      if (choice.outcome === "accepted") {
        setInstalled(true);
      }
      return choice.outcome;
    } catch {
      return "unavailable";
    }
  }, []);

  const dismissBanner = useCallback(() => {
    setDismissed(true);
    try {
      window.localStorage.setItem(DISMISS_STORAGE_KEY, String(Date.now() + DISMISS_DURATION_MS));
    } catch {
      // Ignore storage errors.
    }
  }, []);

  const native = isNativeApp();
  const canPromptNativeInstall = !installed && !native && deferredPromptEvent !== null;
  const isIosBrowser = !installed && !native && detectIosSafari();
  const showInstallBanner = !installed && !native && !dismissed && (canPromptNativeInstall || isIosBrowser);

  return {
    isNative: native,
    isInstalled: installed,
    runtimeLabel: getAppRuntimeLabel(),
    canPromptNativeInstall,
    isIosBrowser,
    showInstallBanner,
    triggerInstall,
    dismissBanner,
  };
}

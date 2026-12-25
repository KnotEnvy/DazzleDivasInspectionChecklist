import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { ConvexReactClient } from "convex/react";
import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { Toaster } from "react-hot-toast";
import { registerSW } from "virtual:pwa-register";
import App from "./App";
import { getValidatedConvexUrl } from "@/lib/runtimeConfig";
import "./index.css";
import { stashPasswordSetupCodeFromUrl } from "@/lib/passwordSetupCode";
import { initializeNativeChrome, isNativeApp } from "@/lib/nativeBridge";

/**
 * Installed PWAs check for a new build when reopened, at most once a minute.
 * With autoUpdate a found build reloads the page, so only check after the app
 * was really in the background (not a quick camera trip) and never while the
 * user is typing.
 */
const SW_UPDATE_CHECK_INTERVAL_MS = 60_000;
const SW_UPDATE_MIN_HIDDEN_MS = 60_000;

function isEditingField() {
  const active = document.activeElement as HTMLElement | null;
  if (!active) return false;
  return (
    active.tagName === "INPUT" ||
    active.tagName === "TEXTAREA" ||
    active.tagName === "SELECT" ||
    active.isContentEditable
  );
}

// Purge legacy v1 photo cache that could contain opaque (status 0) responses
// from no-cors <img> loads before upgrading to the CORS-only v2 photo cache.
if (typeof caches !== "undefined") {
  void caches.delete("dazzle-proof-photos-v1").catch(() => undefined);
}

// Native Capacitor apps load bundled assets locally from disk, so only register
// the Workbox service worker in browser / PWA contexts. Public shared proof
// reports (/r/:token) are opened by clients, who should not precache the app.
const isPublicProofReport = window.location.pathname.startsWith("/r/");
if (!isNativeApp() && !isPublicProofReport) {
  registerSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      if (!registration) return;
      let lastCheckAt = Date.now();
      let hiddenAt: number | null = null;
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden") {
          hiddenAt = Date.now();
          return;
        }
        const now = Date.now();
        const hiddenForMs = hiddenAt === null ? 0 : now - hiddenAt;
        hiddenAt = null;
        if (hiddenForMs < SW_UPDATE_MIN_HIDDEN_MS) return;
        if (now - lastCheckAt < SW_UPDATE_CHECK_INTERVAL_MS) return;
        if (navigator.onLine === false || isEditingField()) return;
        lastCheckAt = now;
        void registration.update().catch(() => undefined);
      });
    },
  });
}
initializeNativeChrome();
stashPasswordSetupCodeFromUrl();

function BootstrapError({ message }: { message: string }) {
  return (
    <div className="min-h-screen bg-slate-950 px-6 py-16 text-slate-100">
      <div className="mx-auto max-w-2xl rounded-3xl border border-white/10 bg-white/5 p-8 shadow-2xl">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-300">
          Deployment Configuration Error
        </p>
        <h1 className="mt-3 text-3xl font-bold">Frontend environment is not ready</h1>
        <p className="mt-4 text-sm leading-6 text-slate-300">{message}</p>
        <div className="mt-6 rounded-2xl border border-white/10 bg-slate-900/80 p-4 text-sm text-slate-200">
          <p>Expected variable:</p>
          <p className="mt-2 font-mono text-emerald-300">VITE_CONVEX_URL=https://&lt;your-deployment&gt;.convex.cloud</p>
        </div>
      </div>
    </div>
  );
}

const configuredConvexUrl = (() => {
  try {
    return {
      url: getValidatedConvexUrl(import.meta.env.VITE_CONVEX_URL),
      error: null,
    };
  } catch (error) {
    return {
      url: null,
      error:
        error instanceof Error
          ? error.message
          : "The Convex frontend environment could not be loaded.",
    };
  }
})();

if (configuredConvexUrl.error || !configuredConvexUrl.url) {
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <BootstrapError message={configuredConvexUrl.error ?? "Missing frontend configuration."} />
    </React.StrictMode>
  );
} else {
  const convex = new ConvexReactClient(configuredConvexUrl.url);

  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <ConvexAuthProvider client={convex}>
        <BrowserRouter>
          <App />
          <Toaster
            position="top-center"
            toastOptions={{
              duration: 2600,
              style: {
                borderRadius: "14px",
                background: "#0f172a",
                color: "#fff",
                boxShadow: "0 8px 24px rgba(15, 23, 42, 0.18)",
              },
            }}
          />
        </BrowserRouter>
      </ConvexAuthProvider>
    </React.StrictMode>
  );
}


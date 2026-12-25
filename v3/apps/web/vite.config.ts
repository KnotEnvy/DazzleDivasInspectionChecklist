import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import path from "node:path";

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      injectRegister: "auto",
      includeAssets: [
        "apple-touch-icon.png",
        "favicon-32x32.png",
        "pink-dazzleLogo.WEBP",
        "icon-192.svg",
        "icon-512.svg",
        "pwa-192x192.png",
        "pwa-512x512.png",
        "pwa-maskable-512x512.png",
      ],
      manifest: {
        id: "/",
        name: "Dazzle Divas Cleaning Hub",
        short_name: "Dazzle Divas",
        description:
          "Offline-first field checklists, schedules, photo proof, and operations for Dazzle Divas.",
        theme_color: "#fdf2f8",
        background_color: "#fdf2f8",
        display: "standalone",
        display_override: ["window-controls-overlay", "standalone"],
        orientation: "portrait-primary",
        start_url: "/",
        scope: "/",
        categories: ["business", "productivity"],
        shortcuts: [
          {
            name: "My Schedule",
            short_name: "Schedule",
            description: "Open today's jobs and entry details",
            url: "/my-schedule",
            icons: [{ src: "pwa-192x192.png", sizes: "192x192", type: "image/png" }],
          },
          {
            name: "Active Checklists",
            short_name: "Active",
            description: "Jump straight into open room checklists",
            url: "/checklists/active",
            icons: [{ src: "pwa-192x192.png", sizes: "192x192", type: "image/png" }],
          },
          {
            name: "History",
            short_name: "History",
            description: "Review completed properties and photos",
            url: "/history",
            icons: [{ src: "pwa-192x192.png", sizes: "192x192", type: "image/png" }],
          },
        ],
        icons: [
          {
            src: "pwa-192x192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "pwa-maskable-512x512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
          {
            src: "icon-512.svg",
            sizes: "any",
            type: "image/svg+xml",
            purpose: "any",
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/webhooks\//, /^\/api\//],
        globPatterns: ["**/*.{js,css,html,svg,png,ico,json,webp,WEBP,woff2}"],
        runtimeCaching: [
          {
            urlPattern: /^https:\/\/fonts\.googleapis\.com\//,
            method: "GET",
            handler: "StaleWhileRevalidate",
            options: {
              cacheName: "google-fonts-stylesheets",
            },
          },
          {
            urlPattern: /^https:\/\/fonts\.gstatic\.com\//,
            method: "GET",
            handler: "CacheFirst",
            options: {
              cacheName: "google-fonts-files",
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 365 * 24 * 60 * 60,
              },
              cacheableResponse: { statuses: [0, 200] },
            },
          },
          {
            // Only cache CORS 200 responses from Convex storage — NEVER opaque
            // (status 0) no-cors responses, which break Safari fetch() during
            // photo downloads & ZIP export ("Response served by service worker is opaque").
            urlPattern: ({ url, request }) =>
              request.mode === "cors" &&
              /^https:\/\/[^/]+\.convex\.cloud\/api\/storage\//.test(url.href),
            method: "GET",
            handler: "CacheFirst",
            options: {
              cacheName: "dazzle-proof-photos-cors-v2",
              expiration: {
                maxEntries: 200,
                maxAgeSeconds: 14 * 24 * 60 * 60,
                purgeOnQuotaError: true,
              },
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  build: {
    target: "es2022",
    cssCodeSplit: true,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("lucide-react")) return "vendor-icons";
          if (id.includes("convex") || id.includes("@convex-dev")) return "vendor-convex";
          if (
            id.includes("/react/") ||
            id.includes("/react-dom/") ||
            id.includes("react-router") ||
            id.includes("/scheduler/")
          ) {
            return "vendor-react";
          }
          if (
            id.includes("react-hot-toast") ||
            id.includes("/idb/") ||
            id.includes("workbox-window")
          ) {
            return "vendor-ui";
          }
          return undefined;
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
      "convex/_generated": path.resolve(
        __dirname,
        "../../packages/backend/convex/_generated"
      ),
    },
  },
});

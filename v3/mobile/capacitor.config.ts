import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.dazzledivas.hub",
  appName: "Dazzle Divas",
  webDir: "../apps/web/dist",
  backgroundColor: "#fdf2f8",
  server: {
    // Serving local bundled assets over https://localhost gives full Secure
    // Context capabilities (crypto.randomUUID, IndexedDB, persistent storage).
    androidScheme: "https",
    iosScheme: "https",
  },
  ios: {
    contentInset: "automatic",
    preferredContentMode: "mobile",
    backgroundColor: "#fdf2f8",
    allowsLinkPreview: false,
    limitsNavigationsToAppBoundDomains: false,
  },
  android: {
    backgroundColor: "#fdf2f8",
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1800,
      launchAutoHide: false,
      backgroundColor: "#fdf2f8",
      androidScaleType: "CENTER_INSIDE",
      showSpinner: false,
      splashFullScreen: false,
      splashImmersive: false,
    },
    StatusBar: {
      style: "LIGHT",
      backgroundColor: "#fdf2f8",
      overlaysWebView: false,
    },
  },
};

export default config;

# Dazzle Divas Native Mobile App (iOS & Android)

This directory contains the downloadable **Capacitor 7** native phone app for **Dazzle Divas Cleaning Hub** (`com.dazzledivas.hub`).

It bundles the optimized `v3/apps/web/dist` app directly inside the native iOS and Android binaries (zero network wait on cold launch) and unlocks native OS capabilities unavailable in a mobile browser:

- **Native OS Camera & Multi-Photo Picker** (`@capacitor/camera`): Captures room proof photos directly via iOS/Android native camera without mobile Safari WebView reloads or memory eviction.
- **Native On-Disk Photo Vault** (`@capacitor/filesystem`): Stores pending offline proof photos directly in private native app storage (`Directory.Data/dazzle-photos`), completely protected from WebKit IndexedDB eviction.
- **Real OS Network Reachability** (`@capacitor/network`): Instant Wi-Fi / Cellular / Offline transitions drive the sync engine immediately when signal returns.
- **Native Tactile Haptics** (`@capacitor/haptics`): Crisp physical feedback when checking tasks, meeting photo minimums, sealing rooms, and finishing checklists.
- **Native App Lifecycle & Android Hardware Back Button** (`@capacitor/app`, `@capacitor/status-bar`, `@capacitor/splash-screen`, `@capacitor/share`): Smooth branded launch, instant resume sync, native share sheet for backups, and clean back navigation.

## Quick Start

### 1. Build web assets & sync into native iOS + Android projects

From `v3/`:
```bash
bun run build:web
cd mobile && npm install && npm run sync
```

### 2. Get a downloadable Android `.apk`

**Option A — Automated via GitHub Actions (no Android Studio needed):**
1. Set the repository secret `VITE_CONVEX_URL` to your Convex production URL (or pass it in the workflow input).
2. Run **Actions → Build Downloadable Phone Apps → Run workflow** (or push a tag like `mobile-v1.0.0`).
3. Download the **`DazzleDivas-Android-APK`** artifact and install `DazzleDivas-Android.apk` on Android crew phones!

**Option B — Local Android Studio / Gradle build:**
```bash
cd v3/mobile
npm run apk:debug     # Outputs android/app/build/outputs/apk/debug/app-debug.apk
npm run open:android  # Opens in Android Studio for signed release APK / Play Store AAB
```

### 3. Build for iPhone (TestFlight / App Store / Local Device)

On a Mac with Xcode + CocoaPods installed:
```bash
cd v3/mobile
npm run sync:ios
npm run open:ios
```
In Xcode:
1. Select the **App** target → **Signing & Capabilities** → choose your Apple Developer Team.
2. Connect an iPhone and press **Run** for direct install, or choose **Product → Archive → Distribute App → TestFlight** for crew distribution.

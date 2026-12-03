# Android wrapper

A single WebView around the viewer, so it installs like an app instead of opening
in a browser tab. It does not bundle the web files: the app loads the viewer from
a URL, so the host has to be reachable from the phone.

## Build it

1. Open the `android/` folder in Android Studio (Koala or newer) and let it sync.
   If it offers to create the Gradle wrapper, accept — the wrapper jar is not
   committed here.
2. Edit `APP_URL` in `app/src/main/java/com/example/slviewer/MainActivity.kt` to
   the address the app should open.
3. **Build → Build Bundle(s) / APK(s) → Build APK(s)**. The APK is written to
   `app/build/outputs/apk/debug/app-debug.apk`.

## What it is

- `MainActivity.kt` — the WebView, full screen, screen kept awake, back button
  goes back through history instead of closing the app.
- `AndroidManifest.xml` — internet permission, one launcher activity, no title
  bar, handles its own rotation.
- Gradle files — AGP 8.2.2, Kotlin 1.9.22, minSdk 26, targetSdk 34. No
  dependencies.

## Before you rely on it

- These files have not been compiled here: this repository's development
  environment has no Android SDK, so the first sync in Android Studio is the
  first real build.
- The preview URL used during development changes whenever that machine
  restarts. An APK pointing at it will open a dead page later; for anything
  permanent the viewer needs to be hosted on an address that stays put.

# Android app

This is a native Android app around the viewer, built the same way as
QuiverMobile: GitHub Actions builds and signs the APK on every push to `main`
and publishes it as a release, and the installed app checks those releases and
offers to update itself.

## Get the APK

Open <https://github.com/LuckyNate/sl-region-viewer/releases/latest> and download
`SLRegionViewer.apk`. That file is built by
[`.github/workflows/android.yml`](../.github/workflows/android.yml) on the same
commit that made it.

The workflow publishes on every push, so the release list is the build history.

## One-time setup

The build signs with a keystore it generates once and keeps encrypted in
`signing/SLRegionViewer.jks.enc`. It needs the password to unlock or create that
key, so add it before the first run:

**Settings → Secrets and variables → Actions → New repository secret**

- Name: `SLVIEWER_SIGNING_PASSWORD`
- Value: any strong password, 16 characters or more

Keep that secret: it is what makes update installs work, because Android only
accepts an update signed by the same key. Lose it and the app has to be
uninstalled before a new build can be installed.

## What is in the APK

- The whole viewer: `public/` is copied into `assets/` by the workflow, with the
  region generated at build time. It runs from `appassets.androidplatform.net`,
  so it needs no host and opens offline.
- `MainActivity.kt` — fullscreen WebView, screen kept awake, back button walks
  history, and the update check (every five minutes, and on every launch).
- `net/SimBridge.kt` — the simulator's login and its UDP socket, neither of which
  a web view can do itself. It hands packets to the page as base64 through
  `window.SLSim` and queues everything the socket receives for the page to poll;
  the protocol is in `public/net/`, and [the net page](../docs/net.md) explains
the split.
- The update check asks GitHub for this repository's latest release, compares
  its tag with the build's version code, downloads `SLRegionViewer.apk` into the
  cache and hands it to the system installer.

## What it does not do yet

- The journal (`/api/journal`) only exists on the development server, so inside
  the APK it is never written. Where you were is kept on the device by
  `public/agent/place.js` instead, so the viewer still opens where you left it,
  or at the home you set in the map chip.
- The circuit has not been run on a device. It needs the APK from this workflow
  and a region the phone can reach on its own network, over plain HTTP and UDP.

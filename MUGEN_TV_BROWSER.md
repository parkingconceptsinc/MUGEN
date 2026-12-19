# MUGEN TV Browser — independent preview

This is a separate TV-oriented build of the MUGEN 0.18.1 PWA. It imports the existing Player, screens and libraries without replacing the original PWA, Android APK or Tizen application. It lives on the `feature/mugen-tv-browser-pwa` branch; do not merge into or deploy over the existing production site.

## Build and run
Use Node 24.
```sh
npm ci
npm test
npm run build:tv-browser
npm run preview:tv-browser
```
Open `http://127.0.0.1:4175/`. Publish the contents of `dist-tv-browser` only to a **separate HTTPS hostname/origin**, not the original MUGEN origin or its subpath. Although the manifest and cache names are independent, the underlying Player deliberately retains the same storage schema: browser data isolation is guaranteed by using separate origins. Do not deploy from this branch using the existing production Pages or Android release workflows.

The TV build reuses the complete PWA and includes a larger TV layout, arrow-key focus navigation, a strong focus ring, fullscreen when supported, and a separate USB capability test. The compilation target is Chrome 69 as a first experiment, not certification: React and browser capabilities, codecs, CSS behavior, memory, and file-selection dialogs still need actual device checks.

## USB feasibility — test before investing
Samsung documents that its browser cannot access the privileged Tizen APIs. A normal web page cannot enumerate arbitrary USB drives. This edition therefore exposes standard, user-initiated web file selection only, with no access granted without the viewer's selection.

1. Insert a USB drive with a small MP3, MP4 (H.264/AAC) and JPEG.
2. Open the TV build in Samsung Internet and select **USB access test**, or open `/usb-check.html` directly if the full PWA fails to load.
3. Try a single file and then a folder. The test reads only up to 4096 bytes from a selected nonempty file, does not upload or copy it into IndexedDB, and reports the result. A passing file selection is evidence only for the actual tested source/device.
4. Preview the sample with native browser media controls. Measure seek responsiveness and then try a representative larger file.
5. Verify arrows, OK, navigation back, media controls, and long library lists using the physical TV remote at a normal viewing distance.
6. Test a second Samsung model and another browser platform before claiming broader support. If the TV's browser does not expose the USB picker, no PWA JavaScript can grant the missing native privileges. Consider a signed installed Tizen app, or an external HDMI Android device.

Relevant Samsung references: https://developer.samsung.com/smarttv/develop/faq/user-interaction.html ; https://developer.samsung.com/smarttv/develop/faq/hosted-applications.html ; https://developer.samsung.com/smarttv/develop/guides/data-handling/handling-usb-storages.html

The existing PWA library import behavior is unchanged. Full direct streaming from a browsable USB library without importing files is a later scope; the standalone diagnostic previews a selected file through a local object URL without copying the full file. Do not import a whole hard drive into limited TV browser storage.

Status: development preview, no TV hardware acceptance yet; no publication or change to the production app.

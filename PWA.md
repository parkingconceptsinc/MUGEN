# MUGEN PWA 0.18.0

MUGEN is a local media library for music, videos, books, comics and photos. The web interface is in English. PWA, Android and TV version metadata comes from `shared/release.json`; this release preserves their existing publication pipeline.

## Run and verify

Use Node.js 24 (the shared validation workflow uses Node 24).

```sh
npm ci
npm test
npm run build
npm run preview -- --host 127.0.0.1 --port 4173
```

Open `http://127.0.0.1:4173/MUGEN/`. The development command is `npm run dev`. The production preview exercises the service worker; development mode intentionally does not register it.

## What's new

- **World TV** adds the iptv-org worldwide directory of compatible public internet signals, country/language/category filters, favorites and recent channels. Metadata is joined with the current feed schema so language selection starts the matching signal and the selector identifies each language/feed. HLS uses the browser's native player or a lazy-loaded HLS.js fallback; signal changes and leaving TV release the previous player. Muted startup, native transport controls, Go live, retry, fullscreen and supported picture in picture are available. Starting TV pauses library playback; starting library playback stops TV. Updates honor active TV playback. Refresh replaces the cached directory as a complete snapshot; a failed refresh retains the last good catalog. The directory works offline, while streams require a network connection. No live segments are stored in the app's offline cache.
- **Free services** provides 24 official destinations for public broadcasters and free services offering viewing without mandatory sign-in, including NASA+, DW, France 24, NHK WORLD, UN Web TV, Canal Once, Pluto TV, Plex and Xumo Play. These buttons open the provider's official website; they do not embed a provider's full catalog or connect an account. Geographic restrictions, advertisements, age checks and individual program conditions remain with the provider. No paid subscription services are included. A worldwide directory cannot guarantee every listed stream is currently available in every region.
- **My playlists** imports extended M3U files or public HTTPS URLs (20 sources, 5,000 channels / 2 MB each). URLs must permit browser CORS access; local file import is the fallback. Unsafe schemes, URL credentials, mixed-content internet streams, duplicate URLs and special-header/DRM entries are excluded. The app does not use a stream proxy or request a provider login. Catalog and playlist data use a separate `mugen-tv` IndexedDB database, leaving the existing local media database untouched.
- **Home** brings all collections together: resume unfinished videos, return to books/comics in progress, revisit music, and open recent imports. Continue playing preserves the selected track and queue instead of starting it at zero. Photos, Queue and Equalizer remain directly available from Home, search and the desktop rail; the compact mobile navigation scrolls horizontally and keeps the active destination visible, including Studio and Audio Lab.
- **Global search** opens from each screen header, the desktop rail or Ctrl/⌘ K. Search titles, artists, albums, genres, authors, folders and playlists across collections. Matching ignores accents and supports multiple words. Category filters and a visible total accompany a maximum of 60 rendered media results. Arrow keys, Home/End, Enter, Tab and Escape work with focus containment and return focus. Action sheets also contain keyboard focus, and playback shortcuts leave dialogs and creative workspaces alone.
- **Offline status and controlled updates** appear in Home and Settings. A build caches its HTML and reader/parser assets as one generation. A failed install leaves the previous generation available. Hashed assets are cache-first; updates download in the background, then wait for **Update & reload**. The action is disabled during playback/imports or while a reader is open. Existing Studio / Audio Lab navigation guards also block activation while creative work is pending. Other open windows are not automatically reloaded. Old caches stay while windows might still need their assets, then can be removed on a later activation without open windows.
- **Text reading progress** saves after scrolling settles, when leaving the document and when hiding the app. Saving no longer re-applies the scroll position on every progress update. Existing IndexedDB databases, preference keys, imported files and reading points are reused.
- Vite updated from the affected 8.3.3 build; dependency audit passes without reported vulnerabilities.

The 32 MB FFmpeg conversion engine is excluded from the initial offline download. It is fetched and cached when needed. Native browser media and the precached readers work without it; uncommon formats that need conversion require a connection for that first download. The PWA only reads files/folders the user selects; browser sandboxing does not permit an unrestricted whole-device scan.

For an already installed 0.5.24 app, the old shell may need to be closed and reopened once to leave its previous update behavior. From 0.18.0 onward, the new update policy applies. Do not clear site storage to update: site storage contains the local library. Browser storage eviction remains subject to the browser's policy and the optional persistence request in Settings.

## Validation

The added tests cover cross-collection search, accent matching, ranking, result bounds, unfinished-video selection, reading fractions, complete and failed worker installs, explicit activation, cache consistency, old-client assets, safe cache cleanup and bypass of range/external/arbitrary requests. TV tests cover feed-language selection, blocklist/adult/closed channels, unsafe URLs, bounded M3U imports, filtering, atomic storage failures, download limits and cancellation. The existing shared validation workflow runs the complete 104-test suite before building the PWA, TV project and Android app.

Browser checks use synthetic silent WAV/MP4, a text document and a four-page CBZ on a local origin. They cover import, search and keyboard navigation, resume from 12 seconds, reading resumption at a saved fraction, responsive layouts, theme switching, the update action and library retention. No personal media is required for these checks.

## TV sources

Directory metadata and streams: [iptv-org API schema](https://github.com/iptv-org/api), [community playlists](https://github.com/iptv-org/iptv). Runtime requests omit credentials and referrers; entries requiring a custom referrer/user agent are excluded, as are blocked, closed, unclassified-adult and adult channels. Stream availability is established when playback is attempted, rather than represented as a permanent verified status.

Free guest viewing references include [NASA ways to watch](https://www.nasa.gov/ways-to-watch/), [Xumo account FAQ](https://support.xumo.com/hc/en-us/articles/22513444960660-Does-Xumo-Play-require-a-subscription-or-account), [Plex free viewing](https://watch.plex.tv/on-demand), and each broadcaster's linked official player. Provider access policies can change; the service directory is maintained in `src/tvServices.ts`.

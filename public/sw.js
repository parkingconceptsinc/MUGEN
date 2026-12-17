const CACHE = "mugen-shell-dev";
const BASE = new URL("./", self.location.href).pathname;
const BUILD_ASSETS = [];
const SHELL = [BASE, `${BASE}manifest.webmanifest`, `${BASE}favicon.png`, `${BASE}logo.png`, `${BASE}icon-192.png`, `${BASE}icon-512.png`];

self.addEventListener("install", event => {
  // An incomplete download never replaces the currently installed generation.
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    try {
      const urls = [...new Set([...SHELL, ...BUILD_ASSETS.map(asset => BASE + asset)])];
      for (let i = 0; i < urls.length; i += 4) await Promise.all(urls.slice(i, i + 4).map(async url => {
        const response = await fetch(url, { cache: "reload" });
        if (!response.ok || response.type !== "basic") throw new Error(`Offline download failed: ${url}`);
        await cache.put(url, response);
      }));
    } catch (error) { await caches.delete(CACHE); throw error; }
    // Updates wait for the user's Update & reload action.
  })());
});
self.addEventListener("message", event => {
  if (event.data?.type === "SKIP_WAITING") event.waitUntil(self.skipWaiting());
  if (event.data?.type === "STATUS") event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    event.ports[0]?.postMessage({ offlineReady: !!(await cache.match(BASE)), cache: CACHE });
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    // Another open window may still use old hashed chunks during playback.
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    if (!windows.length) for (const key of await caches.keys()) if (key.startsWith("mugen-shell-") && key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== "GET" || url.origin !== self.location.origin || !url.pathname.startsWith(BASE) || request.headers.has("range")) return;
  const navigation = request.mode === "navigate";
  const asset = ["script", "style", "font", "image", "manifest", "worker"].includes(request.destination) || /\.(?:wasm|mjs|js|css)$/.test(url.pathname);
  if (!navigation && !asset) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // HTML and hashed chunks always come from the installed generation.
    const cached = await cache.match(navigation ? BASE : request);
    if (cached) return cached;
    if (!navigation) {
      const old = await caches.match(request);
      if (old) return old;
    }
    try {
      const response = await fetch(request);
      if (!navigation && response.ok && response.type === "basic") event.waitUntil(cache.put(request, response.clone()).catch(() => {}));
      return response;
    } catch {
      // Never return app HTML for failed scripts, WASM or media requests.
      return new Response(navigation ? "MUGEN is not cached yet. Reconnect once to prepare offline access." : "Asset unavailable offline", { status: 503, headers: { "Content-Type": "text/plain" } });
    }
  })());
});

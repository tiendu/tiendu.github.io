const CACHE = "paperbyte-v11";
const FILES = ["./", "./index.html", "./style.css?v=9", "./app.mjs?v=10", "./codec.mjs?v=2", "./codec.mjs?v=4", "./scan-session.mjs?v=2", "./photo.mjs?v=2", "./clipboard.mjs", "./pixels.mjs", "./monochrome.mjs", "./sheet.mjs", "./superqr.mjs?v=3", "./manifest.webmanifest", "./icon.svg", "./FORMAT.md", "./vendor/qrcode.mjs", "./vendor/jsQR.js", "./vendor/qrcode-LICENSE.txt", "./vendor/jsQR-LICENSE.txt"];
self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  // Avoid fetching an older HTTP-cached shell while installing a new version.
  await cache.addAll(FILES.map(url => new Request(url, { cache: "reload" })));
  await self.skipWaiting();
})()));
self.addEventListener("activate", event => event.waitUntil((async () => {
  for (const key of await caches.keys()) if (key.startsWith("paperbyte-") && key !== CACHE) await caches.delete(key);
  await self.clients.claim();
})()));
self.addEventListener("fetch", event => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== location.origin || !url.pathname.startsWith(new URL(self.registration.scope).pathname)) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Revalidate the app shell online; serve the fully cached shell offline.
    if (event.request.mode === "navigate") {
      try {
        const response = await fetch(event.request, { cache: "no-cache" });
        if (response.ok) return response;
      } catch { /* go offline */ }
      return (await cache.match(event.request)) || (await cache.match("./"));
    }
    const cached = await cache.match(event.request);
    if (cached) return cached;
    return fetch(event.request);
  })());
});

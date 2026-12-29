const CACHE = "paperbyte-v2";
const FILES = ["./", "./index.html", "./style.css", "./app.mjs", "./codec.mjs", "./clipboard.mjs", "./manifest.webmanifest", "./icon.svg", "./FORMAT.md", "./vendor/qrcode.mjs", "./vendor/jsQR.js", "./vendor/qrcode-LICENSE.txt", "./vendor/jsQR-LICENSE.txt"];
self.addEventListener("install", event => event.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  await cache.addAll(FILES);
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
    const cached = await caches.match(event.request, { cacheName: CACHE });
    if (cached) return cached;
    try { return await fetch(event.request); }
    catch (error) {
      if (event.request.mode === "navigate") return (await caches.open(CACHE)).match("./");
      throw error;
    }
  })());
});

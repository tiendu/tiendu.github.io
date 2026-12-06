const prefix='whisper-acoustic-'+self.registration.scope+'-',cacheName=prefix+'v030';
const files=['./','./index.html','./style.css','./app.mjs','./modem.mjs','./live.mjs','./capture.mjs','./decoder-worker.mjs','./manifest.webmanifest','./icon.svg','./mic-check.html','./mic-check.js'];
self.addEventListener('install',e=>e.waitUntil(caches.open(cacheName).then(c=>c.addAll(files)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith(prefix)&&k!==cacheName).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{if(e.request.method!=='GET'||!e.request.url.startsWith(self.registration.scope))return; e.respondWith(caches.open(cacheName).then(async c=>{const hit=await c.match(e.request,{ignoreSearch:true});if(hit)return hit;if(e.request.mode==='navigate'){const page=await c.match('./index.html');if(page)return page;}return fetch(e.request);}));});

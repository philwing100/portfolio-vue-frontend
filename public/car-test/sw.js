// Car audio test (T-016/T-021; from the T-015 prototype). Served by the app at /car-test/, and
// scoped to that folder, so it never touches the rest of the app. Caches everything so the page
// keeps working in the car with no signal. Network first (so new deploys show up), cache as fallback.
// Bump the version when the page changes in a way phones must not miss (v2: T-031 mobile layout).
const CACHE = 'car-test-v2'; // also named in app.js (offline-ready check)
const CORE = ['index.html', 'app.js', 'audio/manifest.json']; // also in app.js

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE);
    const files = await (await fetch('audio/manifest.json')).json();
    await cache.addAll(files);
    self.skipWaiting();
  })());
});
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  // Drop older versions' caches (only this page's; the new cache is already complete).
  for (const key of await caches.keys()) {
    if (key.startsWith('car-test-') && key !== CACHE) await caches.delete(key);
  }
  await self.clients.claim();
})()));

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    try {
      const res = await fetch(event.request);
      if (res.ok && res.status === 200) cache.put(event.request, res.clone());
      return res;
    } catch (err) {
      const hit = await cache.match(event.request, { ignoreSearch: true });
      if (hit) return hit;
      throw err;
    }
  })());
});

// Agar aplikasi tetap bisa dibuka saat sinyal hilang (setelah pernah dibuka saat online)
const C = 'kr-v1';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(clients.claim()));
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  const cdn = ['cdn.tailwindcss.com', 'cdnjs.cloudflare.com'].includes(u.hostname);
  if (r.method !== 'GET' || (u.origin !== location.origin && !cdn)) return;
  e.respondWith(fetch(r).then(res => {
    const copy = res.clone(); caches.open(C).then(c => c.put(r, copy)); return res;
  }).catch(() => caches.match(r, { ignoreSearch: true })));
});

const CACHE = 'suster-v2';
const SHELL = ['./', 'index.html', 'style.css', 'app.js', 'api.js', 'ui.js', 'config.js', 'field.js', 'admin.js', 'capture.js', 'queue.js', 'watermark.js',
  'manifest.webmanifest', 'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'vendor/leaflet.js', 'vendor/leaflet.css'];

self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())));
// Alamat github.io dipakai bersama aplikasi lain, jadi hanya cache milik SUSTER yang dibersihkan.
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('suster-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));

// Versi tersimpan tampil dulu supaya cepat di sinyal lemah, lalu diperbarui untuk pembukaan berikutnya.
self.addEventListener('fetch', e => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || !url.href.startsWith(self.registration.scope) || url.pathname.startsWith('/dev/')) return;
  const key = e.request.mode === 'navigate' && !url.pathname.endsWith('/privasi.html') ? 'index.html' : e.request;
  const fresh = fetch(e.request).then(async res => {
    if (res.ok) await (await caches.open(CACHE)).put(key, res.clone());
    return res;
  });
  e.respondWith(caches.match(key).then(hit => hit || fresh));
  e.waitUntil(fresh.catch(() => {}));
});

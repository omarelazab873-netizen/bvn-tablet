const CACHE_NAME = 'bvn-optimized-v6';
let localGameFiles = new Map();

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(
      keys.map((key) => key !== CACHE_NAME && caches.delete(key))
    )).then(() => clients.claim())
  );
});

// استقبال ملفات اللعبة المختارة من ذاكرة التابلت
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SET_GAME_FOLDER') {
    localGameFiles = event.data.files;
    if (event.source) {
      event.source.postMessage({ type: 'GAME_FOLDER_READY' });
    }
  }
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const url = new URL(event.request.url);

  // 1. إذا كان الطلب يخص ملفات اللعبة المحلية (/local-bvn/)
  if (url.pathname.includes('/local-bvn/')) {
    const relPath = decodeURIComponent(url.pathname.split('/local-bvn/')[1]);
    const file = localGameFiles.get(relPath);
    if (file) {
      event.respondWith(new Response(file, {
        headers: { 'Content-Type': getMimeType(relPath) }
      }));
    } else {
      event.respondWith(new Response('Local file not found: ' + relPath, { status: 404 }));
    }
    return;
  }

  // 2. باقي ملفات الواجهة (JS / CSS / Ruffle) تعمل بالكاش المعتاد
  event.respondWith(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.match(event.request).then((cachedResponse) => {
        if (cachedResponse) return cachedResponse;
        return fetch(event.request).then((networkResponse) => {
          if (networkResponse && (networkResponse.status === 200 || networkResponse.type === 'opaque')) {
            cache.put(event.request, networkResponse.clone());
          }
          return networkResponse;
        });
      });
    })
  );
});

function getMimeType(path) {
  const ext = path.split('.').pop().toLowerCase();
  const types = {
    'swf': 'application/x-shockwave-flash',
    'xml': 'application/xml',
    'json': 'application/json',
    'mp3': 'audio/mpeg',
    'wav': 'audio/wav',
    'png': 'image/png',
    'jpg': 'image/jpeg',
    'jpeg': 'image/jpeg',
    'js': 'application/javascript',
    'wasm': 'application/wasm'
  };
  return types[ext] || 'application/octet-stream';
}

const CACHE_VERSION = 'toeic700-sw-v1';
const SHELL_ASSETS = ['./', './index.html', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_VERSION)
      .then((cache) =>
        Promise.all(
          SHELL_ASSETS.map((asset) =>
            cache.add(asset).catch(() => {
              // Do not fail SW install if an optional shell asset cannot be fetched offline.
            }),
          ),
        ),
      )
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('toeic700-sw-') && key !== CACHE_VERSION)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function shouldBypassCache(url) {
  const host = url.hostname.toLowerCase();
  if (
    host === 'api.github.com' ||
    host.endsWith('googleapis.com') ||
    host.endsWith('firebaseio.com') ||
    host.endsWith('firebaseapp.com') ||
    host.endsWith('gstatic.com') ||
    host.endsWith('githubusercontent.com')
  ) {
    return true;
  }
  if (url.pathname.includes('/api/')) {
    return true;
  }
  return false;
}

function isCacheFirstAsset(url) {
  return (
    url.pathname.includes('/assets/') ||
    url.pathname.includes('/audio/') ||
    url.pathname.includes('/images/') ||
    url.pathname.endsWith('/icon.svg') ||
    url.pathname.endsWith('/manifest.webmanifest')
  );
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (shouldBypassCache(url)) return;

  const accept = request.headers.get('accept') || '';
  const isHtmlRequest = request.mode === 'navigate' || accept.includes('text/html');

  // Network-First for HTML navigations so deploys propagate immediately.
  if (isHtmlRequest) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok && response.type === 'basic') {
            const copy = response.clone();
            void caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() =>
          caches
            .match(request)
            .then((cached) => cached || caches.match('./index.html') || caches.match('./')),
        ),
    );
    return;
  }

  // Cache-First for immutable hashed JS/CSS chunks, MP3 clips, and Part 1 photos.
  if (isCacheFirstAsset(url)) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && response.ok && response.status === 200 && response.type === 'basic') {
            const copy = response.clone();
            void caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      }),
    );
  }
});

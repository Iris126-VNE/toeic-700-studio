const CACHE_VERSION = 'toeic700-sw-v2';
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
    url.pathname.includes('/images/')
  );
}

function isNetworkFirstMetaAsset(url) {
  return (
    url.pathname.endsWith('/icon.svg') ||
    url.pathname.endsWith('/manifest.webmanifest')
  );
}

function safeCachePut(request, response) {
  const copy = response.clone();
  void caches
    .open(CACHE_VERSION)
    .then((cache) => cache.put(request, copy))
    .catch(() => {});
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  // Never intercept Range requests so Safari/iOS & Chrome MP3 seeking get proper 206 Partial Content.
  if (request.headers.has('range')) return;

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

  // Network-First for HTML navigations and unhashed PWA metadata so updates propagate immediately.
  if (isHtmlRequest || isNetworkFirstMetaAsset(url)) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (
            response &&
            response.ok &&
            response.status === 200 &&
            !response.redirected &&
            response.type === 'basic'
          ) {
            safeCachePut(request, response);
          }
          return response;
        })
        .catch(() =>
          caches.match(request).then((cached) => {
            if (cached) return cached;
            if (isHtmlRequest) {
              return caches.match('./index.html').then((idx) => idx || caches.match('./'));
            }
            return undefined;
          }),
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
          if (
            response &&
            response.ok &&
            response.status === 200 &&
            !response.redirected &&
            response.type === 'basic'
          ) {
            safeCachePut(request, response);
          }
          return response;
        });
      }),
    );
  }
});

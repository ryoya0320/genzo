// film — Web Push + app shell cache
const APP_URL = 'https://myfilm.us.ci/';
const CACHE_NAME = 'film-shell-1.7.7';
const SHELL = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icon-180.png',
  './icon-192.png',
  './icon-512.png',
  './mushin.woff2'
];


self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(CACHE_NAME);
    await Promise.all(SHELL.map(function (url) {
      return cache.add(url).catch(function () {});
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const keys = await caches.keys();
    await Promise.all(keys.filter(function (k) { return k !== CACHE_NAME; }).map(function (k) { return caches.delete(k); }));
    await self.clients.claim();
  })());
});

function isSameOrigin(url) {
  return url.origin === self.location.origin;
}
function isVersionJson(url) {
  return url.pathname.endsWith('/version.json') || url.pathname.endsWith('version.json');
}
function isAppShellPath(url) {
  const p = url.pathname;
  return p.endsWith('/') || p.endsWith('/index.html') || p.endsWith('/app.js') || p.endsWith('/style.css') || p.endsWith('/sw.js') || p.endsWith('/admin.html') || p.endsWith('/admin.js') || p.endsWith('/manifest.webmanifest');
}

self.addEventListener('fetch', function (event) {
  const req = event.request;
  if (req.method !== 'GET') return;
  let url;
  try { url = new URL(req.url); } catch (e) { return; }
  if (!isSameOrigin(url)) return;

  if (isVersionJson(url) || url.pathname.endsWith('/sw.js')) {
    event.respondWith(fetch(req, { cache: 'no-store' }).catch(function () {
      return caches.match(req, { ignoreSearch: true });
    }));
    return;
  }

  if (req.mode === 'navigate' || isAppShellPath(url)) {
    event.respondWith((async function () {
      try {
        const fresh = await fetch(req, { cache: 'no-store' });
        const cache = await caches.open(CACHE_NAME);
        cache.put(req, fresh.clone());
        return fresh;
      } catch (e) {
        const cached = await caches.match(req) || await caches.match(req, { ignoreSearch: true });
        if (cached) return cached;
        if (req.mode === 'navigate') {
          const fallback = await caches.match('./index.html') || await caches.match('./');
          if (fallback) return fallback;
        }
        throw e;
      }
    })());
    return;
  }

  event.respondWith((async function () {
    const cached = await caches.match(req) || await caches.match(req, { ignoreSearch: true });
    if (cached) {
      fetch(req).then(function (fresh) {
        if (fresh && fresh.ok) caches.open(CACHE_NAME).then(function (cache) { cache.put(req, fresh); });
      }).catch(function () {});
      return cached;
    }
    const fresh = await fetch(req);
    if (fresh && fresh.ok) {
      const cache = await caches.open(CACHE_NAME);
      cache.put(req, fresh.clone());
    }
    return fresh;
  })());
});

self.addEventListener('push', function (event) {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : '' };
  }
  const title = data.title || 'film';
  const body = data.body || '新しいお知らせがあるよ';
  const url = data.url || APP_URL;
  event.waitUntil(
    self.registration.showNotification(title, {
      body: body,
      icon: 'icon-192.png',
      badge: 'icon-192.png',
      data: { url: url }
    })
  );
});

self.addEventListener('notificationclick', function (event) {
  event.notification.close();
  const url = (event.notification.data && event.notification.data.url) || APP_URL;
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(function (clientList) {
      for (let i = 0; i < clientList.length; i++) {
        const client = clientList[i];
        if ((client.url.indexOf('myfilm.us.ci') !== -1 || client.url.indexOf('filmapp.us.ci') !== -1 || client.url.indexOf('ryoya0320.github.io/genzo') !== -1) && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(url);
    })
  );
});

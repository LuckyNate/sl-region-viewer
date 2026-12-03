// Service worker for the prototype viewer.
//
// Network first, cache second: while the host is reachable you always get the
// files on disk (so edits show up on reload), and when it is not — which is the
// point of installing this to a home screen — the last copy of the shell and of
// the region folder is served instead.
//
// The journal API is never cached: agent state has to be the host's, or the
// "always saved" promise means nothing.

const CACHE = 'region-shell-v8';

// Only the viewer's own files may enter the cache. Anything else — an error page
// from a tunnel, a proxy notice, an API reply — must never be served back later
// as if it were the app.
function cacheable(pathname) {
  return (
    pathname === '/' ||
    pathname === '/index.html' ||
    pathname === '/style.css' ||
    pathname === '/main.js' ||
    pathname === '/stage.js' ||
    pathname === '/world.js' ||
    pathname === '/avatar.js' ||
    pathname === '/sim.js' ||
    pathname === '/hud.js' ||
    pathname === '/save.js' ||
    pathname === '/chat.js' ||
    pathname === '/minimap.js' ||
    pathname === '/modes.js' ||
    pathname === '/intents.js' ||
    pathname === '/quality.js' ||
    pathname === '/probe.js' ||
    pathname === '/coords.js' ||
    pathname === '/camera.js' ||
    pathname === '/input.js' ||
    pathname === '/sticks.js' ||
    pathname === '/manifest.webmanifest' ||
    pathname.startsWith('/vendor/') ||
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/regions/')
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(
    (async () => {
      try {
        const response = await fetch(request);
        if (response && response.status === 200 && response.type === 'basic' && cacheable(url.pathname)) {
          const copy = response.clone();
          const cache = await caches.open(CACHE);
          cache.put(request, copy).catch(() => {});
        }
        return response;
      } catch (err) {
        const hit = await caches.match(request);
        if (hit) return hit;
        throw err;
      }
    })()
  );
});

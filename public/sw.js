// Service worker for the prototype viewer.
//
// Network first, cache second: while the host is reachable you always get the
// files on disk (so edits show up on reload), and when it is not — which is the
// point of installing this to a home screen — the last copy of the shell and of
// the region folder is served instead.
//
// The journal API is never cached: agent state has to be the host's, or the
// "always saved" promise means nothing.

const CACHE = 'region-shell-v39';

// Only the viewer's own files may enter the cache. Anything else — an error page
// from a tunnel, a proxy notice, an API reply — must never be served back later
// as if it were the app.
const SHELL = new Set([
  '/',
  '/index.html',
  '/styles/style.css',
  '/styles/dpad.css',
  '/styles/build.css',
  '/styles/script.css',
  '/styles/inventory.css',
  '/materials/materials.json',
  '/materials/materials.js',
  '/materials/tiff.js',
  '/materials/assets.js',
  '/script/index.js',
  '/script/documents.js',
  '/script/assets.js',
  '/script/language.js',
  '/script/check.js',
  '/script/editor.js',
  '/script/panels.js',
  '/script/taskinventory.js',
  '/script/agentinventory.js',
  '/script/runtime.js',
  '/script/diagnostics.js',
  '/script/objects.js',
  '/script/interpreter.js',
  '/script/host.js',
  '/manifest.webmanifest',
  '/main.js',
  '/device/contacts.js',
  '/controls/controls.js',
  '/controls/input.js',
  '/controls/intents.js',
  '/controls/modes.js',
  '/controls/dock.js',
  '/world/coords.js',
  '/world/world.js',
  '/world/props.js',
  '/world/heightfield.js',
  '/world/chunks.js',
  '/world/rng.js',
  '/world/biomes.js',
  '/world/scatter.js',
  '/world/stage.js',
  '/world/quality.js',
  '/agent/avatar.js',
  '/agent/llm.js',
  '/agent/slbody.js',
  '/agent/meshes/avatar_lower_body.llm',
  '/agent/meshes/avatar_upper_body.llm',
  '/agent/meshes/avatar_head.llm',
  '/agent/textures/avatar_lower_dressed.png',
  '/agent/textures/avatar_upper_dressed.png',
  '/agent/textures/avatar_head.png',
  '/agent/animations.js',
  '/agent/sim.js',
  '/agent/camera.js',
  '/agent/freecam.js',
  '/agent/crosstest.js',
  '/agent/save.js',
  '/agent/place.js',
  '/agent/landmarks.js',
  '/agent/offers.js',
  '/hud/hud.js',
  '/hud/minimap.js',
  '/hud/location.js',
  '/hud/ask.js',
  '/inventory/store.js',
  '/inventory/pane.js',
  '/hud/chat.js',
]);

function cacheable(pathname) {
  return (
    SHELL.has(pathname) ||
    pathname.startsWith('/build/') ||
    pathname.startsWith('/vendor/') ||
    pathname.startsWith('/icons/') ||
    pathname.startsWith('/models/') ||
    pathname.startsWith('/materials/') ||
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

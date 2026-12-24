/* CircuitLab service worker (T8.1) — offline caching for HTTP(S) deployments.
   file:// never registers this worker. */
/* Bump this name whenever app files change: with a fixed name, activate()
   never clears the old cache and a cache-first fetch keeps serving stale
   files, so fixes appear to "not be there" until the cache is refreshed. */
const CACHE = 'circuitlab-v2';
const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/app.css',
  './js/core.js',
  './js/lexer.js',
  './js/parser.js',
  './js/runtime.js',
  './js/parts-art.js',
  './js/catalog.js',
  './js/netlist.js',
  './js/sim.js',
  './js/runner.js',
  './js/audio.js',
  './js/examples.js',
  './js/editor.js',
  './js/canvas.js',
  './js/projects.js',
  './js/share.js',
  './js/plotter.js',
  './js/i18n.js',
  './js/app.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) =>
      /* Use individual adds so a single miss does not fail the whole install. */
      Promise.all(CORE.map((url) => cache.add(url).catch(() => null)))
    )
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* Network-first for same-origin GETs, falling back to the cache when offline.
   A cache-first strategy here served stale JS/CSS indefinitely (the cache name
   never changed), which made UI fixes look like they were never applied. */
self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((cache) => cache.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req))
  );
});

self.addEventListener('message', (event) => {
  if (event.data === 'skip-waiting') self.skipWaiting();
});

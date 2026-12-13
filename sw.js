// Virtual Cabin service worker: precache the app shell so the cabin works offline mid-flight.
// Bump VERSION whenever any cached file changes. The new version takes over as soon as its files are
// cached, and open pages reload onto it when that won't interrupt a flight (see js/app.js).
const VERSION = 'vc-1.3.1';
const CACHE = `virtual-cabin-${VERSION}`;
// Releases whose pages switched version only if the user tapped "Reload" in a 15-second toast, so a
// phone that kept the tab open could stay on one indefinitely. Taking over from one of these, the
// worker reloads the open pages itself.
const LEGACY = new Set(['vc-1.0.0', 'vc-1.1.0', 'vc-1.2.0', 'vc-1.3.0'].map((v) => `virtual-cabin-${v}`));

const ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/app.css',
  'js/aircraft.js',
  'js/announcements.js',
  'js/app.js',
  'js/cabinmap.js',
  'js/cabinsim.js',
  'js/cast.js',
  'js/cities.js',
  'js/comments.js',
  'js/config.js',
  'js/engine.js',
  'js/facts.js',
  'js/format.js',
  'js/metar.js',
  'js/mood.js',
  'js/passengers.js',
  'js/profile.js',
  'js/rng.js',
  'js/scoring.js',
  'js/seating.js',
  'js/service.js',
  'js/simbrief.js',
  'js/speech.js',
  'js/storage.js',
  'js/thoughts.js',
  'js/ticker.js',
  'js/turbulence.js',
  'js/views.js',
  'icons/icon.svg',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png',
  'icons/apple-touch-icon.png',
  'samples/simbrief-sample.json',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      // Straight from the server: the browser's HTTP cache can still hold the previous release's files.
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      // Take over without waiting for every tab to close, which on a phone may never happen.
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  const takeOver = (async () => {
    const old = (await caches.keys()).filter((k) => k.startsWith('virtual-cabin-') && k !== CACHE);
    await Promise.all(old.map((k) => caches.delete(k)));
    await self.clients.claim();
    return old.some((k) => LEGACY.has(k));
  })();
  event.waitUntil(takeOver);
  // Reload pages left on a legacy release, but only once activation is over: their reload is served
  // by this worker, so waiting for it inside activate deadlocks (Chromium then closes the tab). The
  // old page saves its flight on pagehide and the new one resumes it.
  takeOver.then(async (fromLegacy) => {
    if (!fromLegacy) return;
    for (const page of await self.clients.matchAll({ type: 'window' })) {
      Promise.resolve().then(() => page.navigate(page.url)).catch(() => {
        /* navigate() unsupported: the page updates the next time it's opened */
      });
    }
  }).catch(() => {});
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting();
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // SimBrief and anything else cross-origin always goes to the network — never serve a stale OFP.
  if (url.origin !== self.location.origin) return;

  if (req.mode === 'navigate') {
    // App shell: cached index first so the cabin opens with no signal; refresh it in the background.
    event.respondWith(
      caches.match('index.html').then((cached) => {
        const network = fetch(req)
          .then((res) => {
            if (res.ok) caches.open(CACHE).then((c) => c.put('index.html', res.clone()));
            return res;
          })
          .catch(() => cached);
        return cached || network;
      }),
    );
    return;
  }

  event.respondWith(
    caches.match(req, { ignoreSearch: true }).then((cached) => cached || fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    })),
  );
});

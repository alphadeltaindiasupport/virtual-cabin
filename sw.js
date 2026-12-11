// Virtual Cabin service worker: precache the app shell so the cabin works offline mid-flight.
// Bump VERSION whenever any cached file changes — clients then get an "update ready" prompt.
const VERSION = 'vc-1.3.0';
const CACHE = `virtual-cabin-${VERSION}`;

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
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('virtual-cabin-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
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

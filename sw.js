/* SoundMint service worker — makes "Works offline after load" true.
   Strategy:
   - Install: precache the app shell (all 5 pages, CSS, every JS module,
     favicon/logo assets) plus the 6 backing-loop MP3s — the loops are the
     working product, so they are cached too (~13 MB total).
   - Activate: delete every older cache, then claim clients.
   - Fetch: same-origin GET only. Cross-origin requests (Adsterra,
     Google Fonts / Analytics, anything else) are NEVER intercepted —
     this handler simply does not call respondWith for them, so the ad
     loader behaves exactly as without a SW.
   - Navigations: network-first (a returning online visitor gets fresh
     HTML), falling back to the cached page, then the cached home page.
   - Other same-origin GETs: stale-while-revalidate — serve the cache
     instantly and refresh it in the background so updates still land. */

var CACHE = 'soundmint-v9-ads20dec';

var PRECACHE = [
  '/',
  '/index.html',
  '/how-it-works/',
  '/how-it-works/index.html',
  '/text-to-audio/',
  '/text-to-audio/index.html',
  '/voice-studio/',
  '/voice-studio/index.html',
  '/privacy/',
  '/privacy/index.html',
  '/studio/',
  '/studio/index.html',
  '/guides/lyrics-to-song/',
  '/guides/lyrics-to-song/index.html',
  '/guides/poem-to-song/',
  '/guides/poem-to-song/index.html',
  '/guides/text-to-song/',
  '/guides/text-to-song/index.html',
  '/guides/realistic-sound/',
  '/guides/realistic-sound/index.html',
  '/background-music-generator/',
  '/background-music-generator/index.html',
  '/guides/background-music-for-youtube/',
  '/guides/background-music-for-youtube/index.html',
  '/guides/ai-song-maker-free-downloads/',
  '/guides/ai-song-maker-free-downloads/index.html',
  '/manifest.webmanifest',
  '/assets/css/style.css',
  '/assets/css/maker.css',
  '/assets/js/app.js',
  '/assets/js/maker.js',
  '/assets/js/score.js',
  '/assets/js/score-ui.js',
  '/assets/js/vendor/lame.min.js',
  '/assets/js/composer.js',
  '/assets/js/performance.js',
  '/assets/js/samples.js',
  '/assets/js/audio.js',
  '/assets/js/core.js',
  '/assets/js/storage.js',
  '/assets/js/tts.js',
  '/assets/js/voice.js',
  '/assets/js/ads.js',
  '/podcast-loudness-normaliser/',
  '/podcast-loudness-normaliser/index.html',
  '/assets/js/podcast-loudness.js',
  '/assets/js/hero.js',
  '/assets/js/motion.js',
  '/assets/img/favicon.svg',
  '/assets/img/favicon.ico',
  '/assets/img/favicon-16.png',
  '/assets/img/favicon-32.png',
  '/assets/img/favicon-48.png',
  '/assets/img/apple-touch-icon.png',
  '/assets/img/icon-192.png',
  '/assets/img/icon-512.png',
  '/assets/img/logo.svg',
  '/assets/loops/aces-high-loop.mp3',
  '/assets/loops/big-mojo-loop.mp3',
  '/assets/loops/bit-quest-loop.mp3',
  '/assets/loops/carefree-loop.mp3',
  '/assets/loops/ice-flow-loop.mp3',
  '/assets/loops/take-the-lead-loop.mp3'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE)
      .then(function (cache) { return cache.addAll(PRECACHE); })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.map(function (key) {
          return key === CACHE ? null : caches.delete(key);
        }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var request = event.request;
  if (request.method !== 'GET') return;
  var url = new URL(request.url);
  // Cross-origin: never intercept (ads, fonts, analytics pass through).
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate') {
    // Network-first for page loads; cache is the offline fallback.
    event.respondWith(
      fetch(request)
        .then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
          }
          return response;
        })
        .catch(function () {
          return caches.match(request)
            .then(function (cached) { return cached || caches.match('/index.html'); });
        })
    );
    return;
  }

  // Same-origin assets: stale-while-revalidate.
  event.respondWith(
    caches.match(request).then(function (cached) {
      var network = fetch(request)
        .then(function (response) {
          if (response && response.ok) {
            var copy = response.clone();
            caches.open(CACHE).then(function (cache) { cache.put(request, copy); });
          }
          return response;
        })
        .catch(function () { return cached; });
      return cached || network;
    })
  );
});

// Offline support. Pages, scripts and styles are fetched fresh when online and fall back to the
// saved copy when offline; fonts and the icon are served from the saved copy first.
var CACHE = 'danceapp-0.4';
var CORE = ['./', 'index.html', 'styles.css', 'content.js', 'app.js', 'icon.svg', 'manifest.webmanifest', 'owner.html', 'owner.js',
  'fonts/manrope-cyrillic-400-normal.woff2',
  'fonts/manrope-cyrillic-600-normal.woff2',
  'fonts/manrope-cyrillic-700-normal.woff2',
  'fonts/manrope-latin-400-normal.woff2',
  'fonts/manrope-latin-600-normal.woff2',
  'fonts/manrope-latin-700-normal.woff2',
  'fonts/playfair-display-cyrillic-600-italic.woff2',
  'fonts/playfair-display-cyrillic-600-normal.woff2',
  'fonts/playfair-display-latin-600-italic.woff2',
  'fonts/playfair-display-latin-600-normal.woff2'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) { return c.addAll(CORE); }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

self.addEventListener('fetch', function (e) {
  var url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.indexOf('/videos/') !== -1 || url.pathname.indexOf('/api/') !== -1) { return; }
  var keep = function (res) {
    if (res && res.ok) { var copy = res.clone(); caches.open(CACHE).then(function (c) { c.put(e.request, copy); }); }
    return res;
  };
  if (/\.(woff2|svg)$/.test(url.pathname)) {
    e.respondWith(caches.match(e.request).then(function (hit) { return hit || fetch(e.request).then(keep); }));
  } else {
    e.respondWith(fetch(e.request).then(keep).catch(function () {
      return caches.match(e.request).then(function (hit) { return hit || caches.match('index.html'); });
    }));
  }
});

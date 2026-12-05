/* StudyHub Service Worker — オフライン対応
   ・ページ本体（HTML）はネット優先：更新がすぐ届き、圏外ではキャッシュで開く
   ・CSS/JS/アイコンはキャッシュ優先：?v= 付きなので更新時はURLごと変わる
   ・ユーザーの学習データはLocalStorageにあり、ここでは一切扱わない */
const VERSION = 'v20';
const CACHE = `studyhub-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './privacy.html',
  './terms.html',
  './css/style.css?v=20',
  './js/app.js?v=20',
  './js/timer.js?v=20',
  './js/todo.js?v=20',
  './js/plan.js?v=20',
  './js/tests.js?v=20',
  './js/analytics.js?v=20',
  './js/backup.js?v=20',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('studyhub-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // 外部（将来の広告・解析など）は素通し

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
          return res;
        })
        .catch(() => caches.match(req, { ignoreSearch: true })
          .then((r) => r || caches.match('./index.html')))
    );
    return;
  }

  event.respondWith(
    caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    }))
  );
});

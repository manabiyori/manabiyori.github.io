/* マナビヨリ Service Worker — オフライン対応
   ・ページ本体（HTML）はネット優先：更新がすぐ届き、圏外ではキャッシュで開く
   ・CSS/JS/アイコンはキャッシュ優先：?v= 付きなので更新時はURLごと変わる
   ・ユーザーの学習データはLocalStorageにあり、ここでは一切扱わない */
const VERSION = 'v27';
const CACHE = `studyhub-${VERSION}`;
const ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './privacy.html',
  './terms.html',
  './css/style.css?v=26',
  './js/app.js?v=26',
  './js/timer.js?v=26',
  './js/todo.js?v=26',
  './js/plan.js?v=26',
  './js/tests.js?v=26',
  './js/analytics.js?v=26',
  './js/backup.js?v=26',
  './js/reminders.js?v=26',
  './js/scores.js?v=26',
  './js/cards.js?v=26',
  './js/autoplan.js?v=26',
  './js/ga.js?v=1',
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

// 通知をタップしたら、開いている マナビヨリ を前面に出して該当画面へ（なければ新しく開く）
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const hash = (event.notification.data && event.notification.data.url) || '#dashboard';
  const target = new URL('./' + hash, self.registration.scope).href;
  event.waitUntil((async () => {
    const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const client = list.find((c) => c.url.startsWith(self.registration.scope) && !c.url.includes('/articles/'));
    if (client) {
      await client.focus();
      try { await client.navigate(target); } catch (_) { client.postMessage({ type: 'open', hash }); }
      return;
    }
    await self.clients.openWindow(target);
  })());
});

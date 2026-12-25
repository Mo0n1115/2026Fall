// Shows the alerts sent by /api/alerts. It keeps no pages: every visit loads the current site.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  let m = {};
  try {
    m = e.data.json();
  } catch {
    /* shown with the words below */
  }
  // Safari stops the messages of a site that stays silent, so something is always shown.
  e.waitUntil(
    self.registration.showNotification(m.title || '길 안내 알림', {
      body: m.body || '틈에서 안내를 확인해 주세요',
      icon: '/icon-192.png',
      tag: 'teum-ride',
      renotify: true,
      requireInteraction: true,
      vibrate: [300, 150, 300],
      lang: 'ko',
    }),
  );
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((open) => (open[0] ? open[0].focus() : self.clients.openWindow('/'))),
  );
});

// Minimal service worker: lets the app show notifications and be installed. It caches nothing,
// so a new version is always picked up on reload.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => { });
self.addEventListener('notificationclick', e => {
    e.notification.close();
    e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list =>
        list.length ? list[0].focus() : self.clients.openWindow('./')));
});

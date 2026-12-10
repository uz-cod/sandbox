// AppDellaDieta: the little JavaScript Blazor needs for browser notifications.
// Notifications go through the service worker where there is one (Android Chrome refuses `new Notification`).
(function () {
    const supported = () => 'Notification' in window;
    let registration = null;
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').then(r => registration = r).catch(() => { });
    }

    window.dieta = {
        permission: () => supported() ? Notification.permission : 'unsupported',
        requestPermission: async () => supported() ? await Notification.requestPermission() : 'unsupported',
        notify: (title, body) => {
            if (!supported() || Notification.permission !== 'granted') return;
            // The app is in front of the user: the in-app sheet is enough.
            if (document.visibilityState === 'visible' && document.hasFocus()) return;
            const options = { body, icon: 'icon.svg', badge: 'icon.svg', tag: 'appdelladieta', renotify: true };
            if (registration) registration.showNotification(title, options);
            else new Notification(title, options);
        },
    };
})();

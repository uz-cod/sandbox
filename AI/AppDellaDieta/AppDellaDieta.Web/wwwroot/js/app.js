// AppDellaDieta: the little JavaScript Blazor needs for browser notifications.
// Notifications go through the service worker where there is one (Android Chrome refuses `new Notification`).
(function () {
    const supported = () => 'Notification' in window;
    let registration = null;
    if ('serviceWorker' in navigator) {
        navigator.serviceWorker.register('sw.js').then(r => registration = r).catch(() => { });
    }

    // Classifies each pixel of a 64×64 centre crop by hue/saturation/value into the colour families
    // PhotoGuess understands: [green, red, yellow, brown, plate, dark] as shares of the pixels.
    function analyzePhoto(dataUrl) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onerror = () => reject(new Error('immagine non leggibile'));
            img.onload = () => {
                const n = 64, c = document.createElement('canvas');
                c.width = n; c.height = n;
                const g = c.getContext('2d', { willReadFrequently: true });
                const side = Math.min(img.width, img.height);
                g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, n, n);
                const d = g.getImageData(0, 0, n, n).data;
                const k = [0, 0, 0, 0, 0, 0];
                for (let i = 0; i < d.length; i += 4) {
                    const r = d[i] / 255, gr = d[i + 1] / 255, b = d[i + 2] / 255;
                    const max = Math.max(r, gr, b), min = Math.min(r, gr, b), v = max, s = max === 0 ? 0 : (max - min) / max;
                    let h = 0;
                    if (max !== min) {
                        if (max === r) h = 60 * (((gr - b) / (max - min)) % 6);
                        else if (max === gr) h = 60 * ((b - r) / (max - min) + 2);
                        else h = 60 * ((r - gr) / (max - min) + 4);
                    }
                    if (h < 0) h += 360;
                    if (v < 0.18) k[5]++;                                    // shadow
                    else if (s < 0.14) k[4]++;                               // plate, table, background
                    else if (h >= 70 && h < 170) k[0]++;                     // green: vegetables
                    else if (h < 18 || h >= 330) k[1]++;                     // red: sauce, meat, tomato
                    else if (h < 70) k[v < 0.55 ? 3 : 2]++;                  // dark orange = brown, light = beige/yellow
                    else k[4]++;                                             // blue/purple: tablecloth, plate pattern
                }
                const total = n * n;
                resolve(k.map(x => x / total));
            };
            img.src = dataUrl;
        });
    }

    function download(fileName, content) {
        const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
        const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    window.dieta = {
        analyzePhoto,
        download,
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

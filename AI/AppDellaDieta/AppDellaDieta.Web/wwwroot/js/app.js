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

    // --- Dish recognition: Food-101 ConvNeXt-Tiny (INT8 ONNX) run on the device with onnxruntime-web.
    // The model (~34 MB) is downloaded on first use and kept with the Cache API: no server, the photo never leaves the phone.
    const MODEL_URL = 'models/food101-convnext-tiny-q.onnx';
    const MODEL_CACHE = 'appdelladieta-model-v1';
    let sessionPromise = null;

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = resolve;
            s.onerror = () => reject(new Error('Impossibile caricare ' + src));
            document.head.appendChild(s);
        });
    }

    async function fetchModel(onProgress) {
        const url = new URL(MODEL_URL, document.baseURI).href;
        const cache = 'caches' in window ? await caches.open(MODEL_CACHE).catch(() => null) : null;
        const hit = cache && await cache.match(url);
        if (hit) return new Uint8Array(await hit.arrayBuffer());

        const resp = await fetch(url);
        if (!resp.ok || !resp.body) throw new Error('Modello non disponibile (' + resp.status + ')');
        const total = Number(resp.headers.get('content-length')) || 34278923;
        const reader = resp.body.getReader();
        const chunks = [];
        let received = 0, lastReport = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            received += value.length;
            if (onProgress && received - lastReport > total / 50) { lastReport = received; onProgress(Math.min(received / total, 1)); }
        }
        const model = new Uint8Array(received);
        let offset = 0;
        for (const c of chunks) { model.set(c, offset); offset += c.length; }
        if (cache) await cache.put(url, new Response(model, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => { });
        return model;
    }

    function getSession(onProgress) {
        sessionPromise ??= (async () => {
            if (!window.ort) await loadScript('lib/ort/ort.wasm.min.js');
            ort.env.wasm.wasmPaths = new URL('lib/ort/', document.baseURI).href;
            // Threads need cross-origin isolation, which GitHub Pages does not offer: one thread is enough here.
            ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
            const model = await fetchModel(onProgress);
            return await ort.InferenceSession.create(model, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
        })().catch(e => { sessionPromise = null; throw e; });
        return sessionPromise;
    }

    function loadImage(dataUrl) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('immagine non leggibile'));
            img.src = dataUrl;
        });
    }

    // Same preprocessing the model was trained and evaluated with: shortest edge 256, centre crop 224,
    // ImageNet mean/std, CHW. Returns the 101 class probabilities (softmax), in the model's order.
    async function recognizeFood(dataUrl, dotnet) {
        const session = await getSession(p => dotnet && dotnet.invokeMethodAsync('OnModelProgress', p));
        if (dotnet) await dotnet.invokeMethodAsync('OnModelProgress', 1);
        const img = await loadImage(dataUrl);
        const n = 224, scale = 256 / Math.min(img.width, img.height), side = n / scale;
        const c = document.createElement('canvas');
        c.width = n; c.height = n;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, n, n);
        const px = g.getImageData(0, 0, n, n).data;
        const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225], plane = n * n;
        const x = new Float32Array(3 * plane);
        for (let i = 0; i < plane; i++)
            for (let ch = 0; ch < 3; ch++)
                x[ch * plane + i] = (px[i * 4 + ch] / 255 - mean[ch]) / std[ch];
        const out = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, n, n]) });
        const logits = out[session.outputNames[0]].data;
        let max = -Infinity;
        for (const v of logits) max = Math.max(max, v);
        const exps = Array.from(logits, v => Math.exp(v - max));
        const sum = exps.reduce((a, b) => a + b, 0);
        return exps.map(v => v / sum);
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
        recognizeFood,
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

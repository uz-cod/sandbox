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

    // --- Food recognition, on the device with onnxruntime-web (no server: the photo never leaves the phone).
    //  1. ConvNeXt-Tiny fine-tuned on Food-101 (101 dishes), INT8 ONNX, ~34 MB.
    //  2. TinyCLIP ViT-40M image encoder, INT8 ONNX, ~40 MB, compared with precomputed text embeddings of the
    //     101 dishes + 60 everyday Italian foods (fruit, bread, plain pasta, rice, legumes, milk, biscuits, panettone…): zero-shot.
    // Both are downloaded on first use and kept with the Cache API.
    const MODELS = {
        dishes: { url: 'models/food101-convnext-tiny-q.onnx', size: 34278923 },
        clip: { url: 'models/tinyclip-vit40m-vision-q.onnx', size: 40343302 },
        // ?n= is the number of labels: a new list is a new URL, so only this small file is downloaded again.
        text: { url: 'models/clip-text-embeddings.f32?n=161', size: 329728 },
    };
    const MODEL_CACHE = 'appdelladieta-model-v3';  // bump only when a model file changes (each is ~35-40 MB)
    if ('caches' in window) ['appdelladieta-model-v1', 'appdelladieta-model-v2'].forEach(n => caches.delete(n).catch(() => { }));  // older model sets
    let dishesPromise = null, clipPromise = null, ortPromise = null;
    const progress = { received: {}, report: null };

    function loadScript(src) {
        return new Promise((resolve, reject) => {
            const s = document.createElement('script');
            s.src = src;
            s.onload = resolve;
            s.onerror = () => reject(new Error('Impossibile caricare ' + src));
            document.head.appendChild(s);
        });
    }

    function reportProgress() {
        if (!progress.report) return;
        const total = Object.values(MODELS).reduce((a, m) => a + m.size, 0);
        const got = Object.values(progress.received).reduce((a, b) => a + b, 0);
        progress.report(Math.min(got / total, 0.99));
    }

    async function fetchCached(key) {
        const m = MODELS[key];
        const url = new URL(m.url, document.baseURI).href;
        const cache = 'caches' in window ? await caches.open(MODEL_CACHE).catch(() => null) : null;
        const hit = cache && await cache.match(url);
        if (hit) { progress.received[key] = m.size; reportProgress(); return new Uint8Array(await hit.arrayBuffer()); }

        const resp = await fetch(url);
        if (!resp.ok || !resp.body) throw new Error('File non disponibile: ' + m.url + ' (' + resp.status + ')');
        const reader = resp.body.getReader();
        const chunks = [];
        let received = 0, last = 0;
        for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            chunks.push(value);
            received += value.length;
            if (received - last > 512 * 1024) { last = received; progress.received[key] = received; reportProgress(); }
        }
        const data = new Uint8Array(received);
        let offset = 0;
        for (const c of chunks) { data.set(c, offset); offset += c.length; }
        progress.received[key] = m.size; reportProgress();
        if (cache) {
            await cache.put(url, new Response(data, { headers: { 'content-type': 'application/octet-stream' } })).catch(() => { });
            // Drop older versions of the same file (e.g. a previous label list).
            const path = url.split('?')[0];
            for (const req of await cache.keys().catch(() => [])) if (req.url !== url && req.url.split('?')[0] === path) cache.delete(req).catch(() => { });
        }
        return data;
    }

    function loadOrt() {
        ortPromise ??= (async () => {
            if (!window.ort) await loadScript('lib/ort/ort.wasm.min.js');
            ort.env.wasm.wasmPaths = new URL('lib/ort/', document.baseURI).href;
            // Threads need cross-origin isolation, which GitHub Pages does not offer: one thread is enough here.
            ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
        })().catch(e => { ortPromise = null; throw e; });
        return ortPromise;
    }

    async function createSession(bytes) {
        return ort.InferenceSession.create(bytes, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' });
    }

    function getDishes() {
        dishesPromise ??= (async () => { await loadOrt(); return createSession(await fetchCached('dishes')); })()
            .catch(e => { dishesPromise = null; throw e; });
        return dishesPromise;
    }

    function getClip() {
        clipPromise ??= (async () => {
            await loadOrt();
            const [model, text] = await Promise.all([fetchCached('clip'), fetchCached('text')]);
            const session = await createSession(model);
            const t = new Float32Array(text.buffer, text.byteOffset, text.byteLength / 4);
            return { session, text: t, dim: 512, count: t.length / 512 };
        })().catch(e => { clipPromise = null; throw e; });
        return clipPromise;
    }

    function loadImage(dataUrl) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('immagine non leggibile'));
            img.src = dataUrl;
        });
    }

    // Shortest edge `shortEdge`, centre crop 224, normalised with mean/std, CHW float32.
    function toTensor(img, shortEdge, mean, std) {
        const n = 224, scale = shortEdge / Math.min(img.width, img.height), side = n / scale;
        const c = document.createElement('canvas');
        c.width = n; c.height = n;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.imageSmoothingEnabled = true;
        g.imageSmoothingQuality = 'high';
        g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, n, n);
        const px = g.getImageData(0, 0, n, n).data, plane = n * n, x = new Float32Array(3 * plane);
        for (let i = 0; i < plane; i++)
            for (let ch = 0; ch < 3; ch++)
                x[ch * plane + i] = (px[i * 4 + ch] / 255 - mean[ch]) / std[ch];
        return new ort.Tensor('float32', x, [1, 3, n, n]);
    }

    function softmax(values, scale = 1) {
        let max = -Infinity;
        for (const v of values) max = Math.max(max, v * scale);
        const exps = Array.from(values, v => Math.exp(v * scale - max));
        const sum = exps.reduce((a, b) => a + b, 0);
        return exps.map(v => v / sum);
    }

    // Returns the 101 dish probabilities, followed (when CLIP is available) by CLIP's probabilities over
    // the 101 dishes + the everyday foods: one flat array, split by length in C#.
    async function recognizeFood(dataUrl, dotnet) {
        progress.received = {};
        progress.report = p => dotnet && dotnet.invokeMethodAsync('OnModelProgress', p);
        const clipTask = getClip().catch(() => null);  // optional: without it, the 101 dishes still work
        const dishes = await getDishes();
        const clip = await clipTask;
        progress.report = null;
        if (dotnet) await dotnet.invokeMethodAsync('OnModelProgress', 1);

        const img = await loadImage(dataUrl);
        const d = await dishes.run({ [dishes.inputNames[0]]: toTensor(img, 256, [0.485, 0.456, 0.406], [0.229, 0.224, 0.225]) });
        const result = softmax(d[dishes.outputNames[0]].data);
        if (!clip) return result;

        const c = await clip.session.run({ [clip.session.inputNames[0]]: toTensor(img, 224, [0.48145466, 0.4578275, 0.40821073], [0.26862954, 0.26130258, 0.27577711]) });
        const e = c[clip.session.outputNames[0]].data;
        let norm = 0;
        for (const v of e) norm += v * v;
        norm = Math.sqrt(norm);
        const sims = new Array(clip.count);
        for (let k = 0; k < clip.count; k++) {
            let dot = 0;
            for (let j = 0; j < clip.dim; j++) dot += clip.text[k * clip.dim + j] * e[j];
            sims[k] = dot / norm;
        }
        return result.concat(softmax(sims, 100));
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

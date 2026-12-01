#!/usr/bin/env python3
"""Skyline silhouette test (reference photo vs render).

Usage: python3 tools/skyline.py IMAGE [x0 x1]   (x range as fractions of the width, default 0 1)

Per column, the skyline is the first pixel from the top that is not sky (sky = blue-dominant,
continuous with the pixel above). Teeth are local skyline maxima whose prominence (drop to the
lower of the two neighbouring notches) is at least 1.2% of the image height.
Prints the teeth count, their x positions (fraction of width) and prominences (fraction of
height), and writes IMAGE.skyline.png with the skyline overlay.
"""
import sys
import numpy as np
from PIL import Image, ImageDraw


def skyline(img):
    a = np.asarray(img.convert('RGB')).astype(np.float64)
    h, w, _ = a.shape
    # vertical 5 px median-ish smoothing against JPEG / sensor noise
    k = 5
    pad = np.pad(a, ((k // 2, k // 2), (0, 0), (0, 0)), mode='edge')
    a = sum(pad[i:i + h] for i in range(k)) / k
    ys = np.full(w, h - 1, dtype=np.int32)
    for x in range(w):
        ref = a[2, x].copy()
        for y in range(3, h):
            c = a[y, x]
            # non-sky: far from the running sky colour, or not blue-dominant any more
            if np.abs(c - ref).sum() > 55 or not (c[2] > c[0] + 12):
                # need 3 consecutive non-sky pixels
                c2, c3 = a[min(h - 1, y + 1), x], a[min(h - 1, y + 2), x]
                if np.abs(c2 - ref).sum() > 55 and np.abs(c3 - ref).sum() > 55:
                    ys[x] = y
                    break
            ref = ref * 0.9 + c * 0.1
    # horizontal median (9 px) removes single-column misses (noise, wires)
    pad = np.pad(ys, 4, mode='edge')
    ys = np.median(np.stack([pad[i:i + w] for i in range(9)]), axis=0).astype(np.int32)
    return ys, h, w


def teeth(ys, h, frac=0.012):
    height = (h - ys).astype(np.float64)
    # light smoothing (3 px) to ignore pixel noise
    k = np.ones(3) / 3
    hs = np.convolve(height, k, mode='same')
    n = len(hs)
    peaks = []
    thr = frac * h
    for i in range(2, n - 2):
        if hs[i] >= hs[i - 1] and hs[i] > hs[i + 1] and hs[i] >= hs[i - 2] and hs[i] >= hs[i + 2]:
            # prominence: walk both ways until higher ground, track minima
            lmin = hs[i]
            j = i - 1
            while j >= 0 and hs[j] <= hs[i]:
                lmin = min(lmin, hs[j]); j -= 1
            rmin = hs[i]
            j = i + 1
            while j < n and hs[j] <= hs[i]:
                rmin = min(rmin, hs[j]); j += 1
            prom = hs[i] - max(lmin, rmin)
            if prom >= thr:
                peaks.append((i, prom))
    return peaks


def main():
    path = sys.argv[1]
    x0 = float(sys.argv[2]) if len(sys.argv) > 2 else 0.0
    x1 = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
    img = Image.open(path)
    ys, h, w = skyline(img)
    a, b = int(x0 * w), int(x1 * w)
    pk = teeth(ys[a:b], h)
    print(f'{path}: {len(pk)} teeth in x [{x0:.2f}, {x1:.2f}]')
    print('  x: ' + ' '.join(f'{(a + i) / w:.3f}' for i, _ in pk))
    print('  prominence (% h): ' + ' '.join(f'{100 * p / h:.1f}' for _, p in pk))
    ov = img.convert('RGB').copy()
    d = ImageDraw.Draw(ov)
    d.line([(x, int(ys[x])) for x in range(w)], fill=(255, 0, 0), width=max(1, w // 600))
    for i, _ in pk:
        x = a + i
        d.ellipse([x - 6, ys[x] - 6, x + 6, ys[x] + 6], outline=(255, 255, 0), width=2)
    ov.save(path.rsplit('.', 1)[0] + '.skyline.png')


if __name__ == '__main__':
    main()

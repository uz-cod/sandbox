#!/usr/bin/env python3
"""Downloads the Regione Lombardia DTM 5x5 for the scene crop (+3 km) from the public
ArcGIS ImageServer BaseMap/DTM5_RL_img (float32 heights, EPSG:32632, 5 m) and stores it as
int16 decimetres, deflate-raw, in data/raw/dtm5/ (4 quadrant files, each well below 50 MB).

Usage: python3 tools/fetch_dtm5.py
"""
import json, os, ssl, urllib.request, zlib, io
import numpy as np
from PIL import Image

SERVICE = 'https://www.cartografia.servizirl.it/arcgis2/rest/services/BaseMap/DTM5_RL_img/ImageServer'
X0, Y1 = 460001.8694, 5166901.2481          # service extent xmin / ymax: the 5 m pixel grid
E1, E2, N1, N2 = 515000, 548000, 5066000, 5098000
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'raw', 'dtm5')
NODATA = -9999.0


def snap(v, o):
    return o + round((v - o) / 5) * 5


def ctx():
    ca = '/root/.ccr/ca-bundle.crt'
    return ssl.create_default_context(cafile=ca) if os.path.exists(ca) else ssl.create_default_context()


def fetch(xmin, ymin, w, h):
    # the server refuses large requests: assemble from tiles of at most 1400 x 1200 px
    TW, TH = 1400, 1200
    if w > TW or h > TH:
        out = np.empty((h, w), np.float32)
        for r0 in range(0, h, TH):
            for c0 in range(0, w, TW):
                tw, th = min(TW, w - c0), min(TH, h - r0)
                out[r0:r0 + th, c0:c0 + tw] = fetch(xmin + 5 * c0, ymin + 5 * (h - r0 - th), tw, th)
        return out
    url = (f'{SERVICE}/exportImage?bbox={xmin},{ymin},{xmin + 5 * w},{ymin + 5 * h}&bboxSR=32632&imageSR=32632'
           f'&size={w},{h}&format=tiff&pixelType=F32&noData={NODATA}&interpolation=RSP_NearestNeighbor&f=image')
    data = urllib.request.urlopen(url, context=ctx(), timeout=600).read()
    a = np.array(Image.open(io.BytesIO(data)), dtype=np.float32)
    assert a.shape == (h, w), a.shape
    return a


def main():
    os.makedirs(OUT, exist_ok=True)
    xmin, xmax = snap(E1, X0), snap(E2, X0)
    ymin, ymax = snap(N1, Y1), snap(N2, Y1)
    W, H = int((xmax - xmin) / 5), int((ymax - ymin) / 5)
    hw, hh = W // 2, H // 2
    quads = []
    for r in range(2):
        for c in range(2):
            qx, qw = xmin + c * hw * 5, (hw if c == 0 else W - hw)
            qh = hh if r == 0 else H - hh
            qy = ymax - (r * hh + qh) * 5                 # bottom of this quadrant
            print(f'fetching quadrant {r}{c}: {qw}x{qh}')
            a = fetch(qx, qy, qw, qh)
            bad = a <= NODATA + 1
            print(f'  heights {a[~bad].min():.1f}..{a[~bad].max():.1f}, nodata {bad.sum()}')
            q = np.where(bad, -32768, np.round(a * 10)).astype('<i2')
            co = zlib.compressobj(9, zlib.DEFLATED, -15)
            name = f'lecco_5m_{r}{c}.i16.deflate'
            with open(os.path.join(OUT, name), 'wb') as f:
                f.write(co.compress(q.tobytes()) + co.flush())
            quads.append({'file': name, 'col': c * hw, 'row': r * hh, 'width': qw, 'height': qh})
    meta = {
        'source': 'Regione Lombardia, DTM 5x5 (ed. 2015), ImageServer BaseMap/DTM5_RL_img, Geoportale della Lombardia',
        'license': 'IODL 2.0 (Regione Lombardia open data)',
        'crs': 'EPSG:32632', 'ulx': xmin, 'uly': ymax, 'spacing': 5.0, 'width': W, 'height': H,
        'encoding': 'int16 little-endian decimetres, -32768 = nodata, row-major from the NW corner, deflate-raw; '
                    'cell centre = ulx + (i + 0.5) * spacing',
        'quadrants': quads,
    }
    with open(os.path.join(OUT, 'lecco_5m.json'), 'w') as f:
        json.dump(meta, f, indent=1)
    print('done', W, H)


if __name__ == '__main__':
    main()

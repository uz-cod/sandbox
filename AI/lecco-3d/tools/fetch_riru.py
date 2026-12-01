#!/usr/bin/env python3
"""Downloads the named watercourses of the Regione Lombardia "Reticolo Idrografico Regionale
Unificato" (public ArcGIS MapServer territorio/ReticoloIdrografico_RIRU, layer 10) for the scene
crop (+3 km), simplifies them (Douglas-Peucker, 1.5 m in UTM 32N) and writes
data/hydro/riru.json: { source, license, features: [[name, [lon1e6, lat1e6, ...]], ...] }.

Usage: python3 tools/fetch_riru.py
"""
import json, math, os, ssl, urllib.parse, urllib.request

LAYER = 'https://www.cartografia.servizirl.it/arcgis1/rest/services/territorio/ReticoloIdrografico_RIRU/MapServer/10/query'
BBOX = '515000,5066000,548000,5098000'      # UTM 32N, same as the DTM crop
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'hydro', 'riru.json')


def ctx():
    ca = '/root/.ccr/ca-bundle.crt'
    return ssl.create_default_context(cafile=ca) if os.path.exists(ca) else ssl.create_default_context()


def query(**kw):
    p = dict(where='NOME IS NOT NULL', geometry=BBOX, geometryType='esriGeometryEnvelope', inSR='32632',
             spatialRel='esriSpatialRelIntersects', **kw)
    return json.load(urllib.request.urlopen(LAYER + '?' + urllib.parse.urlencode(p), context=ctx(), timeout=300))


def utm_to_ll(e, n, lon0=9.0):
    a = 6378137.0; f = 1 / 298.257223563; k0 = 0.9996; e2 = f * (2 - f); ep2 = e2 / (1 - e2)
    x = e - 500000.0; M = n / k0
    mu = M / (a * (1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256))
    e1 = (1 - math.sqrt(1 - e2)) / (1 + math.sqrt(1 - e2))
    phi1 = (mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * math.sin(2 * mu) + (21 * e1 ** 2 / 16 - 55 * e1 ** 4 / 32) * math.sin(4 * mu)
            + (151 * e1 ** 3 / 96) * math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * math.sin(8 * mu))
    s, c, t = math.sin(phi1), math.cos(phi1), math.tan(phi1)
    N1 = a / math.sqrt(1 - e2 * s * s); T1 = t * t; C1 = ep2 * c * c; R1 = a * (1 - e2) / (1 - e2 * s * s) ** 1.5
    D = x / (N1 * k0)
    lat = phi1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4 / 24
                                  + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6 / 720)
    lon = (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5 / 120) / c
    return math.degrees(lat), lon0 + math.degrees(lon)


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        (ax, ay), (bx, by) = pts[i], pts[j]
        dx, dy = bx - ax, by - ay; L2 = dx * dx + dy * dy or 1e-9
        best, bi = 0, -1
        for k in range(i + 1, j):
            px, py = pts[k]
            t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L2))
            d = math.hypot(px - ax - t * dx, py - ay - t * dy)
            if d > best: best, bi = d, k
        if best > tol:
            keep[bi] = True; stack += [(i, bi), (bi, j)]
    return [p for p, k in zip(pts, keep) if k]


def main():
    total = query(returnCountOnly='true', f='json')['count']
    feats, off = [], 0
    while off < total:
        d = query(outSR='32632', outFields='NOME', resultOffset=off, resultRecordCount=1000, orderByFields='OBJECTID', f='json')
        fs = d.get('features', [])
        if not fs: break
        off += len(fs)
        for f in fs:
            name = (f['attributes'].get('NOME') or '').strip()
            for path in f['geometry'].get('paths', []):
                pts = simplify([(p[0], p[1]) for p in path], 1.5)
                if len(pts) < 2: continue
                flat = []
                for e, n in pts:
                    la, lo = utm_to_ll(e, n)
                    flat += [round(lo * 1e6), round(la * 1e6)]
                feats.append([name, flat])
        print('got', off, '/', total)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, 'w') as fo:
        json.dump({'source': 'Regione Lombardia, Reticolo Idrografico Regionale Unificato (RIRU), Geoportale della Lombardia',
                   'license': 'IODL 2.0', 'features': feats}, fo, separators=(',', ':'))
    print('features', len(feats), 'points', sum(len(f[1]) // 2 for f in feats))


if __name__ == '__main__':
    main()

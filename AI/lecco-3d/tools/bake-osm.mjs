// Bakes data/osm/extract.json (see fetch-osm.mjs) into the compact data embedded in the page:
//   src/generated/osm.bin   deflate-raw: way counts | classes | flags | trail points | route points
//   src/generated/osm.json  quantisation, routes touching the summits, huts, crosses
// Data © OpenStreetMap contributors, ODbL 1.0.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readGeoTiff } from './tiff.mjs';
import { toXZ } from './geo.mjs';
import { PEAKS, PLACES, CROP, CLASSICS } from '../src/peaks.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const EXTRACT = join(ROOT, 'data/osm/extract.json');
const EXTRA = join(ROOT, 'data/osm/extra.json');
const DEM_FILE = join(ROOT, 'data/raw/Copernicus_DSM_COG_10_N45_00_E009_00_DEM.tif');
const OUT_DIR = join(ROOT, 'src/generated');

const HALF = CROP.extent / 2;
const Q0 = -HALF - 2000, QS = (CROP.extent + 4000) / 65535;     // ~0.44 m quantisation
const CLASSES = ['path', 'footway', 'track', 'steps', 'bridleway', 'via_ferrata', 'river'];
const RIRU = join(ROOT, 'data/hydro/riru.json');
// river width class (flags bits 0..2): 0 brook, 1 torrent, 2 main torrent, 3 river
const MAIN_TORRENTS = /gerenzone|caldone|bione|pioverna|rossiga|gallavesa|galavesa|enna|greghentino|sonna|bevera|lambro|esino|meria|zerbo|varrone|inferno|brembo|imagna|serta|cosia|ritorto|riotorto/i;
const SAC = { hiking: 1, mountain_hiking: 2, demanding_mountain_hiking: 3, alpine_hiking: 4, demanding_alpine_hiking: 5, difficult_alpine_hiking: 6 };
const MIN_TRAIL_ELE = 330;       // drop urban footways in the valley (city detail is out of scope)
const MIN_HUT_ELE = 600;

const inCrop = (x, z, m = 0) => Math.abs(x) <= HALF + m && Math.abs(z) <= HALF + m;

// Douglas-Peucker on [x0,z0,x1,z1,...]
function simplify(pts, tol) {
  const n = pts.length / 2;
  if (n <= 2) return pts;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = pts[2 * a], az = pts[2 * a + 1], bx = pts[2 * b], bz = pts[2 * b + 1];
    const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1e-9;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const px = pts[2 * i] - ax, pz = pts[2 * i + 1] - az;
      const t = Math.max(0, Math.min(1, (px * dx + pz * dz) / L2));
      const d = Math.hypot(px - dx * t, pz - dz * t);
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(pts[2 * i], pts[2 * i + 1]);
  return out;
}

// Minimum-area oriented rectangle of a polygon (convex hull + edge directions).
function orientedRect(pts) {
  const p = [];
  for (let i = 0; i < pts.length; i += 2) p.push([pts[i], pts[i + 1]]);
  p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo = [], up = [];
  for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q); }
  for (const q of p.reverse()) { while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop(); up.push(q); }
  const hull = lo.slice(0, -1).concat(up.slice(0, -1));
  let best = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length];
    const ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(ang), s = Math.sin(ang);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const q of hull) {
      const u = q[0] * c + q[1] * s, v = -q[0] * s + q[1] * c;
      minU = Math.min(minU, u); maxU = Math.max(maxU, u); minV = Math.min(minV, v); maxV = Math.max(maxV, v);
    }
    const area = (maxU - minU) * (maxV - minV);
    if (!best || area < best.area) {
      const cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
      best = { area, cx: cu * c - cv * s, cz: cu * s + cv * c, hu: (maxU - minU) / 2, hv: (maxV - minV) / 2, ang };
    }
  }
  // long axis first
  if (best.hv > best.hu) { [best.hu, best.hv] = [best.hv, best.hu]; best.ang += Math.PI / 2; }
  return best;
}

export function bakeOsm({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const ex = JSON.parse(readFileSync(EXTRACT, 'utf8'));
  const dem = readGeoTiff(DEM_FILE);
  const demAt = (x, z) => {
    const lat = CROP.lat - z / (toXZ(CROP.lat + 1, CROP.lon)[1] * -1), lon = CROP.lon + x / toXZ(CROP.lat, CROP.lon + 1)[0];
    const px = Math.round((lon - dem.lon0) / dem.dLon), py = Math.round((dem.lat0 - lat) / dem.dLat);
    return dem.data[Math.min(dem.height - 1, Math.max(0, py)) * dem.width + Math.min(dem.width - 1, Math.max(0, px))];
  };
  const project = (c) => { const o = []; for (let i = 0; i < c.length; i += 2) o.push(...toXZ(c[i] / 1e6, c[i + 1] / 1e6)); return o; };

  // --- trails
  const routeWayIds = new Set(ex.routes.flatMap((r) => r.ways));
  const wayGeom = new Map();
  const ways = [];
  let rawPts = 0;
  for (const w of ex.ways) {
    const cls = CLASSES.indexOf(w.tags.highway);
    const pts = project(w.c);
    wayGeom.set(w.id, pts);
    let inside = false, maxEle = -1e9;
    for (let i = 0; i < pts.length; i += 2) {
      if (inCrop(pts[i], pts[i + 1])) { inside = true; maxEle = Math.max(maxEle, demAt(pts[i], pts[i + 1])); }
    }
    const onRoute = routeWayIds.has(w.id);
    if (!inside || (!onRoute && maxEle < MIN_TRAIL_ELE)) continue;
    rawPts += pts.length / 2;
    const s = simplify(pts, 1.0);
    const sac = SAC[w.tags.sac_scale] || 0;
    const badVis = /bad|horrible|no/.test(w.tags.trail_visibility || '') ? 1 : 0;
    ways.push({ cls, flags: sac | (onRoute ? 8 : 0) | (badVis << 4), pts: s });
  }
  // --- route members on roads (data/osm/network.json, Overpass export with every member of the
  // hiking relations): only the geometry of ways that belong to an itinerary is used, to chain
  // the routes without gaps; these road pieces are not painted as trails.
  const NETWORK = join(ROOT, 'data/osm/network.json');
  let nRoadMembers = 0;
  const netMembers = new Map();   // relation id -> main-route way ids in order (no approach / alternative)
  if (existsSync(NETWORK)) {
    const net = JSON.parse(readFileSync(NETWORK, 'utf8'));
    const memberIds = new Set();
    for (const e of net.elements) if (e.type === 'relation' && e.tags?.route === 'hiking') {
      for (const m of e.members || []) if (m.type === 'way') memberIds.add(m.ref);
      netMembers.set(e.id, (e.members || []).filter((m) => m.type === 'way' && !/approach|alternative|excursion|connection/.test(m.role || '')).map((m) => m.ref));
    }
    for (const r of ex.routes) for (const id of r.ways) memberIds.add(id);
    for (const e of net.elements) {
      if (e.type !== 'way' || !e.geometry || wayGeom.has(e.id) || !memberIds.has(e.id)) continue;
      wayGeom.set(e.id, project(e.geometry.flatMap((g) => [Math.round(g.lat * 1e6), Math.round(g.lon * 1e6)])));
      nRoadMembers++;
    }
    log(`route members added from network.json: ${nRoadMembers}`);
  }

  // --- watercourses (Regione Lombardia RIRU, data/hydro/riru.json): class 'river', width class
  // in flags; polylines clipped to the crop
  let nRiver = 0;
  if (existsSync(RIRU)) {
    const riru = JSON.parse(readFileSync(RIRU, 'utf8'));
    const RIVER = CLASSES.indexOf('river');
    for (const [name, c] of riru.features) {
      const wc = /\badda\b/i.test(name) ? 3 : MAIN_TORRENTS.test(name) ? 2 : /torrente|fiume/i.test(name) ? 1 : 0;
      const ll = new Array(c.length);
      for (let i = 0; i < c.length; i += 2) { ll[i] = c[i + 1]; ll[i + 1] = c[i]; }   // riru.json stores lon, lat
      const pts = project(ll);
      let run = [];
      const flush = () => { if (run.length >= 4) { ways.push({ cls: RIVER, flags: wc, pts: simplify(run, 1.0) }); nRiver++; } run = []; };
      for (let i = 0; i < pts.length; i += 2) {
        if (inCrop(pts[i], pts[i + 1], -20)) run.push(pts[i], pts[i + 1]);
        else flush();
      }
      flush();
    }
    log(`watercourses: ${nRiver} polylines from RIRU`);
  }
  const trailPts = ways.reduce((s, w) => s + w.pts.length / 2, 0);

  // --- routes touching the summits: chain member ways into continuous polylines
  const summits = PEAKS.map((p) => ({ id: p.id, xz: toXZ(p.lat, p.lon) }));
  const hubs = PLACES.map((p) => ({ ...p, xz: toXZ(p.lat, p.lon) }));
  const routes = [];
  const routePts = [];
  for (const r of ex.routes) {
    const present = r.ways.map((id) => wayGeom.has(id));
    const pieces = r.ways.map((id) => wayGeom.get(id)).filter(Boolean).map((p) => p.slice());
    // route ends are real only if no member is missing there (members run from -> to)
    const leadMissing = present.indexOf(true) > 0, trailMissing = present.lastIndexOf(true) < present.length - 1;
    if (!pieces.length) continue;
    const first = pieces[0];
    const f0 = [first[0], first[1]], f1 = [first[first.length - 2], first[first.length - 1]];
    const used = new Uint8Array(pieces.length);
    const chains = [];
    const near = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz) < 3;
    for (let s0 = 0; s0 < pieces.length; s0++) {
      if (used[s0]) continue;
      used[s0] = 1;
      let chain = pieces[s0];
      const members = new Set([s0]);
      for (let grew = true; grew;) {
        grew = false;
        for (let k = 0; k < pieces.length; k++) {
          if (used[k]) continue;
          const p = pieces[k], n = p.length;
          const ex0 = chain[chain.length - 2], ez0 = chain[chain.length - 1], sx0 = chain[0], sz0 = chain[1];
          const rev = (a) => { const o = []; for (let i = a.length - 2; i >= 0; i -= 2) o.push(a[i], a[i + 1]); return o; };
          if (near(ex0, ez0, p[0], p[1])) chain = chain.concat(p.slice(2));
          else if (near(ex0, ez0, p[n - 2], p[n - 1])) chain = chain.concat(rev(p).slice(2));
          else if (near(sx0, sz0, p[n - 2], p[n - 1])) chain = p.slice(0, -2).concat(chain);
          else if (near(sx0, sz0, p[0], p[1])) chain = rev(p).slice(0, -2).concat(chain);
          else continue;
          used[k] = 1; grew = true; members.add(k);
        }
      }
      chains.push({ pts: chain, members });
    }
    for (const { pts: chain, members } of chains) {
      const hasFirst = members.has(0) && !leadMissing, hasLast = members.has(pieces.length - 1) && !trailMissing;
      const dEnd = (x, z) => Math.min(Math.hypot(x - f0[0], z - f0[1]), Math.hypot(x - f1[0], z - f1[1]));
      const fromAtStart = dEnd(chain[0], chain[1]) <= dEnd(chain[chain.length - 2], chain[chain.length - 1]);
      const s = simplify(chain, 0.5);
      let len = 0;
      for (let i = 2; i < s.length; i += 2) len += Math.hypot(s[i] - s[i - 2], s[i + 1] - s[i - 1]);
      if (len < 300) continue;
      const touches = [];
      for (const sm of summits) {
        let best = 1e9, bi = 0;
        for (let i = 0; i < s.length; i += 2) {
          const d = Math.hypot(s[i] - sm.xz[0], s[i + 1] - sm.xz[1]);
          if (d < best) { best = d; bi = i / 2; }
        }
        if (best < 400) touches.push({ peak: sm.id, index: bi, dist: Math.round(best) });
      }
      const placeTouches = [];
      for (const pl of hubs) {
        let best = 1e9, bi = 0;
        for (let i = 0; i < s.length; i += 2) {
          const d = Math.hypot(s[i] - pl.xz[0], s[i + 1] - pl.xz[1]);
          if (d < best) { best = d; bi = i / 2; }
        }
        if (best < pl.radius) placeTouches.push({ place: pl.id, index: bi, dist: Math.round(best) });
      }
      if (!touches.length && !placeTouches.length) continue;
      routes.push({ id: r.id, ref: r.ref, name: r.name, osmc: r.osmc, operator: r.operator, offset: routePts.length / 2, count: s.length / 2, length: Math.round(len), touches,
        from: r.from, to: r.to, cai: r.cai, durF: r.durF, durB: r.durB, fromAtStart, hasFirst, hasLast, wayIds: r.ways, placeTouches });
      routePts.push(...s);
    }
  }

  // --- huts / bivouacs (real ones only: alpine_hut, wilderness_hut, shelter huts) >= 600 m
  const huts = [];
  for (const h of ex.huts) {
    const [cx0, cz0] = toXZ(h.lat / 1e6, h.lon / 1e6);
    if (!inCrop(cx0, cz0)) continue;
    const ele = demAt(cx0, cz0);
    if (ele < MIN_HUT_ELE) continue;
    const isShelter = h.kind === 'shelter' || h.kind === 'wilderness_hut' || /^bivacco/i.test(h.name);
    const isHut = h.kind === 'alpine_hut' || /^(rifugio|capanna)/i.test(h.name);
    if (!isShelter && !isHut) continue;
    let rect;
    if (h.poly && h.poly.length >= 8) rect = orientedRect(project(h.poly));
    else {
      // no footprint: typical size, long side along the contour
      const g = [demAt(cx0 + 15, cz0) - demAt(cx0 - 15, cz0), demAt(cx0, cz0 + 15) - demAt(cx0, cz0 - 15)];
      const size = isHut ? [7, 4.5] : h.shelter === 'weather_shelter' ? [2, 1.5] : [2.5, 1.8];
      rect = { cx: cx0, cz: cz0, hu: size[0], hv: size[1], ang: Math.atan2(g[0], -g[1]) };
    }
    const area = 4 * rect.hu * rect.hv;
    const small = isShelter && area < 40;
    huts.push({
      id: h.id, name: h.name, type: small ? 'bivouac' : 'hut',
      x: +rect.cx.toFixed(2), z: +rect.cz.toFixed(2), hu: +Math.max(rect.hu, 1).toFixed(2), hv: +Math.max(rect.hv, 0.8).toFixed(2), ang: +rect.ang.toFixed(4),
      levels: h.levels || (small ? 1 : area > 120 ? 2 : 1), roof: h.roof || '', fromPoly: !!h.poly,
    });
  }

  // --- huts along each route (within 40 m of the polyline): shown as stops in the trail list
  for (const r of routes) {
    r.stops = [];
    for (const h of huts) {
      let best = 1e9, bi = 0;
      for (let i = 0; i < r.count; i++) {
        const k = 2 * (r.offset + i);
        const d = Math.hypot(routePts[k] - h.x, routePts[k + 1] - h.z) - Math.max(h.hu, h.hv);
        if (d < best) { best = d; bi = i; }
      }
      if (best < 40) r.stops.push({ name: h.name || (h.type === 'bivouac' ? 'Bivacco' : 'Rifugio'), index: bi });
    }
  }

  // --- itineraries to each summit: from the far end of every route (trailhead) up to the summit
  const sacOf = new Map(ex.ways.map((w) => [w.id, SAC[w.tags.sac_scale] || 0]));
  const demBil = (x, z) => {
    const lat = CROP.lat - z / -toXZ(CROP.lat + 1, CROP.lon)[1], lon = CROP.lon + x / toXZ(CROP.lat, CROP.lon + 1)[0];
    const px = (lon - dem.lon0) / dem.dLon, py = (dem.lat0 - lat) / dem.dLat;
    const ix = Math.floor(px), iy = Math.floor(py), fx = px - ix, fy = py - iy, W = dem.width, D = dem.data;
    const s = iy * W + ix;
    return (D[s] * (1 - fx) + D[s + 1] * fx) * (1 - fy) + (D[s + W] * (1 - fx) + D[s + W + 1] * fx) * fy;
  };
  const parseDur = (d) => {
    const m = /^(\d{1,2})[:.h](\d{1,2})/.exec(d || '');
    return m ? Number(m[1]) * 60 + Number(m[2]) : 0;
  };
  const normCai = (c) => (/^(EEA|EE|E|T)/.exec((c || '').toUpperCase().replace(/[^A-Z]/g, '')) || [''])[0];
  // extra OSM layer (bridges, aerialways, places, stations): data/osm/extra.json
  const extra = existsSync(EXTRA) ? JSON.parse(readFileSync(EXTRA, 'utf8')).elements : [];
  const placeNames = [];
  for (const e of extra) {
    const t = e.tags || {};
    if (e.type !== 'node' || !t.name) continue;
    if (/^(town|village|suburb|hamlet|locality)$/.test(t.place) || t.railway === 'station' || t.aerialway === 'station') {
      const [x, z] = toXZ(e.lat, e.lon);
      // kind: 0 town / village, 1 suburb / hamlet, 2 locality, 3 railway station, 4 cable-car station
      const kind = t.railway === 'station' ? 3 : t.aerialway === 'station' ? 4 : t.place === 'town' || t.place === 'village' ? 0 : t.place === 'locality' ? 2 : 1;
      const name = kind === 3 ? `Stazione di ${t.name.replace(/^Stazione( di)? /i, '')}` : kind === 4 && !/funivia|stazione|cabinovia/i.test(t.name) ? `Funivia ${t.name}` : t.name;
      placeNames.push({ name, x, z, rank: kind === 0 ? 0 : 1, kind });
    }
  }
  const named = [...huts.map((h) => ({ name: h.name, x: h.x, z: h.z })), ...ex.peaks.map((p) => { const [x, z] = toXZ(p.lat / 1e6, p.lon / 1e6); return { name: p.name, x, z }; }), ...placeNames].filter((n) => n.name);
  const itineraries = [];
  routes.forEach((r, ri) => {
    const maxSac = Math.max(0, ...r.wayIds.map((id) => sacOf.get(id) || 0));
    const diff = normCai(r.cai) || ['', 'T', 'E', 'EE', 'EEA', 'EEA', 'EEA'][maxSac] || '';
    for (const t of r.touches) {
      if (t.dist > (PEAKS.find((pk) => pk.id === t.peak)?.reach ?? 250)) continue;   // route must reach the summit
      for (const end of [0, r.count - 1]) {
        const step = end < t.index ? 1 : -1;
        let len = 0, dplus = 0, lastH = demBil(routePts[2 * (r.offset + end)], routePts[2 * (r.offset + end) + 1]), acc = 0;
        for (let i = end; i !== t.index; i += step) {
          const a = 2 * (r.offset + i), b2 = 2 * (r.offset + i + step);
          const seg = Math.hypot(routePts[b2] - routePts[a], routePts[b2 + 1] - routePts[a + 1]);
          len += seg; acc += seg;
          if (acc >= 25 || i + step === t.index) {           // sample every ~25 m against DEM noise
            const h = demBil(routePts[b2], routePts[b2 + 1]);
            if (h > lastH) dplus += h - lastH;
            lastH = h; acc = 0;
          }
        }
        const sx = routePts[2 * (r.offset + end)], sz = routePts[2 * (r.offset + end) + 1];
        const h0 = demBil(sx, sz), h1 = demBil(routePts[2 * (r.offset + t.index)], routePts[2 * (r.offset + t.index) + 1]);
        if (len < 250 || h1 - h0 < 60 || !inCrop(sx, sz, -150)) continue;   // trailhead must be inside the scene
        const fromEnd = (end === 0) === r.fromAtStart;
        const est = (() => { const h = len / 4000, v = dplus / 400; return Math.round((Math.max(h, v) + Math.min(h, v) / 2) * 60); })();
        const fullDur = Math.max(parseDur(r.durF), parseDur(r.durB));
        const fragment = fullDur > est * 3 + 30;           // only a piece of a much longer route lies in the scene
        if (fragment) continue;                            // the cut end of a route piece is not a real trailhead
        // the relation's from/to only names this end if the chain really reaches the route end
        const realEnd = fromEnd ? r.hasFirst : r.hasLast;
        let name = (fragment || !realEnd ? '' : (fromEnd ? r.from : r.to)) || '';
        const fullFrom = !realEnd && (fromEnd ? r.from : r.to) ? (fromEnd ? r.from : r.to) : '';
        const hub = hubs.find((pl) => Math.hypot(pl.xz[0] - sx, pl.xz[1] - sz) < pl.radius);
        if (hub) name = hub.name;                                   // a named trail hub wins
        if (!name && fullFrom) name = `${fullFrom} → sentiero a ${Math.round(h0)} m`;
        if (!name) {
          let best = 400, bn = '';
          for (const nm of named) { const d = Math.hypot(nm.x - sx, nm.z - sz); if (d < best) { best = d; bn = nm.name; } }
          name = bn || `quota ${Math.round(h0)} m`;
        }
        const connector = /^(innesto|incrocio|bivio|sentiero\s|percorso\s)/i.test(name);
        // time: OSM duration in the ascent direction, else CAI-style estimate (4 km/h, 400 m/h)
        let minutes = fragment || !realEnd ? 0 : parseDur(fromEnd ? r.durF : r.durB);
        const timeSrc = minutes ? 'osm' : 'stima';
        if (!minutes || minutes < est * 0.4 || minutes > est * 3) minutes = est;
        itineraries.push({ route: ri, peak: t.peak, ref: r.ref, name: r.name, start: r.offset + end, end: r.offset + t.index,
          trailhead: name, fullFrom, connector, diff, length: Math.round(len), dplus: Math.round(dplus), minutes, timeSrc, x: sx, z: sz, ele: Math.round(h0) });
      }
    }
  });
  // --- classic itineraries (src/peaks.js CLASSICS): the longest continuous chain of the relation
  const classics = [];
  const nearestName = (x, z, max = 400) => {
    let best = max, bn = '';
    for (const nm of named) { const d = Math.hypot(nm.x - x, nm.z - z); if (d < best) { best = d; bn = nm.name; } }
    return bn;
  };
  for (const c of CLASSICS) {
    const r = ex.routes.find((q) => q.name === c.osm);
    if (!r) { log(`  classic not found in OSM: ${c.osm}`); continue; }
    const mainWays = netMembers.get(r.id) || r.ways;
    const pieces = mainWays.map((id) => wayGeom.get(id)).filter(Boolean).map((p) => p.slice());
    if (!pieces.length) continue;
    // greedy chaining (as for the summit routes), keep the longest chain
    const used = new Uint8Array(pieces.length);
    const near = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz) < 3;
    const rev = (a) => { const o = []; for (let i = a.length - 2; i >= 0; i -= 2) o.push(a[i], a[i + 1]); return o; };
    let best = null, bestLen = 0;
    for (let s0 = 0; s0 < pieces.length; s0++) {
      if (used[s0]) continue;
      used[s0] = 1;
      let chain = pieces[s0];
      for (let grew = true; grew;) {
        grew = false;
        for (let k = 0; k < pieces.length; k++) {
          if (used[k]) continue;
          const p = pieces[k], n = p.length;
          const ex0 = chain[chain.length - 2], ez0 = chain[chain.length - 1], sx0 = chain[0], sz0 = chain[1];
          if (near(ex0, ez0, p[0], p[1])) chain = chain.concat(p.slice(2));
          else if (near(ex0, ez0, p[n - 2], p[n - 1])) chain = chain.concat(rev(p).slice(2));
          else if (near(sx0, sz0, p[n - 2], p[n - 1])) chain = p.slice(0, -2).concat(chain);
          else if (near(sx0, sz0, p[0], p[1])) chain = rev(p).slice(0, -2).concat(chain);
          else continue;
          used[k] = 1; grew = true;
        }
      }
      let len = 0;
      for (let i = 2; i < chain.length; i += 2) len += Math.hypot(chain[i] - chain[i - 2], chain[i + 1] - chain[i - 1]);
      if (len > bestLen) { bestLen = len; best = chain; }
    }
    // members in relation order (the way OSM describes a route): orient each piece to continue
    // the previous one, bridge small gaps (< 120 m), start a new chain on larger ones
    {
      const ordered = mainWays.map((id) => wayGeom.get(id)).filter(Boolean);
      const chainsO = [];
      let cur = null;
      for (const p of ordered) {
        const n = p.length;
        if (!cur) { cur = p.slice(); continue; }
        const ex0 = cur[cur.length - 2], ez0 = cur[cur.length - 1];
        const dHead = Math.hypot(p[0] - ex0, p[1] - ez0), dTail = Math.hypot(p[n - 2] - ex0, p[n - 1] - ez0);
        // the first piece may itself be reversed: check joining at its start too
        if (chainsO.length === 0 && cur.length === ordered[0].length) {
          const sx = cur[0], sz = cur[1];
          const dS = Math.min(Math.hypot(p[0] - sx, p[1] - sz), Math.hypot(p[n - 2] - sx, p[n - 1] - sz));
          if (dS + 1 < Math.min(dHead, dTail)) cur = rev(cur);
        }
        const e2x = cur[cur.length - 2], e2z = cur[cur.length - 1];
        const h = Math.hypot(p[0] - e2x, p[1] - e2z), t = Math.hypot(p[n - 2] - e2x, p[n - 1] - e2z);
        const piece = h <= t ? p : rev(p), gap = Math.min(h, t);
        if (gap < 120) cur = cur.concat(gap < 3 ? piece.slice(2) : piece);
        else { chainsO.push(cur); cur = piece.slice(); }
      }
      if (cur) chainsO.push(cur);
      for (const ch of chainsO) {
        let len = 0;
        for (let i = 2; i < ch.length; i += 2) len += Math.hypot(ch[i] - ch[i - 2], ch[i + 1] - ch[i - 1]);
        if (len > bestLen * 1.02) { bestLen = len; best = ch; }
      }
    }
    let pts = simplify(best, 0.5);
    // long routes leaving the scene: keep the longest run inside it (at least 2 km)
    let clipped = false;
    {
      let bs = -1, bl = 0, s0 = -1, lenRun = 0;
      for (let i = 0; i <= pts.length; i += 2) {
        const ins = i < pts.length && inCrop(pts[i], pts[i + 1], -100);
        if (ins) { if (s0 < 0) { s0 = i; lenRun = 0; } else lenRun += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]); }
        else if (s0 >= 0) { if (lenRun > bl) { bl = lenRun; bs = s0; } s0 = -1; }
        if (ins && i === pts.length - 2 && lenRun > bl) { bl = lenRun; bs = s0; }
      }
      let total = 0;
      for (let i = 2; i < pts.length; i += 2) total += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
      if (bs < 0 || bl < Math.min(2000, 0.8 * total)) { log(`  classic outside the scene: ${c.title}`); continue; }
      let e = bs;
      while (e + 2 < pts.length && inCrop(pts[e + 2], pts[e + 3], -100)) e += 2;
      if (bs > 0 || e < pts.length - 2) { pts = pts.slice(bs, e + 2); clipped = true; }
    }
    const n = pts.length / 2;
    const loop = !clipped && (!!c.loop || r.roundtrip) || Math.hypot(pts[0] - pts[2 * n - 2], pts[1] - pts[2 * n - 1]) < 60;
    // direction: from the relation's 'from' end if it can be told, else from the lower end (uphill)
    let h0 = demBil(pts[0], pts[1]), h1 = demBil(pts[2 * n - 2], pts[2 * n - 1]);
    let flipped = false;
    if (!loop && h1 < h0 && !c.keepDirection) { pts = rev(pts); [h0, h1] = [h1, h0]; flipped = true; }
    let len = 0, dplus = 0, lastH = h0, acc = 0, hMax = h0;
    for (let i = 2; i < pts.length; i += 2) {
      const seg = Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
      len += seg; acc += seg;
      if (acc >= 25 || i === pts.length - 2) { const h = demBil(pts[i], pts[i + 1]); if (h > lastH) dplus += h - lastH; lastH = h; acc = 0; hMax = Math.max(hMax, h); }
    }
    const maxSac = Math.max(0, ...r.ways.map((id) => sacOf.get(id) || 0));
    const diff = normCai(r.cai) || ['', 'T', 'E', 'EE', 'EEA', 'EEA', 'EEA'][maxSac] || '';
    const est = (() => { const h = len / 4000, v = dplus / 400; return Math.round((Math.max(h, v) + Math.min(h, v) / 2) * 60); })();
    let minutes = Math.max(parseDur(r.durF), parseDur(r.durB));
    const timeSrc = minutes && minutes > est * 0.4 && minutes < est * 3 ? 'osm' : 'stima';
    if (timeSrc === 'stima') minutes = est;
    const offset = routePts.length / 2;
    routePts.push(...pts);
    // names: the nearest hut / summit / place, else the relation's from / to
    const fromName = nearestName(pts[0], pts[1], 250) || (!clipped && (flipped ? r.to : r.from)) || nearestName(pts[0], pts[1]) || `quota ${Math.round(h0)} m`;
    const toName = loop ? fromName : nearestName(pts[2 * n - 2], pts[2 * n - 1], 250) || (!clipped && (flipped ? r.from : r.to)) || nearestName(pts[2 * n - 2], pts[2 * n - 1]) || `quota ${Math.round(h1)} m`;
    // huts along the way
    const stops = [];
    for (const h of huts) {
      let bd = 1e9, bi = 0;
      for (let i = 0; i < n; i++) { const d = Math.hypot(pts[2 * i] - h.x, pts[2 * i + 1] - h.z) - Math.max(h.hu, h.hv); if (d < bd) { bd = d; bi = i; } }
      if (bd < 40) stops.push({ name: h.name || (h.type === 'bivouac' ? 'Bivacco' : 'Rifugio'), index: offset + bi });
    }
    classics.push({ group: c.group, title: c.title, note: [c.note, clipped ? 'solo il tratto nella zona' : ''].filter(Boolean).join(' · '), ref: r.ref, osmName: r.name, start: offset, end: offset + n - 1, loop,
      length: Math.round(len), dplus: Math.round(dplus), minutes, timeSrc, diff, h0: Math.round(h0), h1: Math.round(h1), hMax: Math.round(hMax),
      fromName, toName, stops, coverage: Math.round((100 * bestLen) / Math.max(1, bestLen)) });
  }
  log(`classic itineraries: ${classics.length} of ${CLASSICS.length}`);

  // trailheads: same peak, same name (or within 80 m) -> one marker
  const trailheads = [];
  for (const it of itineraries) {
    let th = trailheads.find((t) => t.peak === it.peak && ((t.name === it.trailhead && Math.hypot(t.x - it.x, t.z - it.z) < 400) || Math.hypot(t.x - it.x, t.z - it.z) < 80));
    if (!th) { th = { id: trailheads.length, peak: it.peak, name: it.trailhead, x: +it.x.toFixed(1), z: +it.z.toFixed(1), ele: it.ele, connector: it.connector }; trailheads.push(th); }
    th.connector = th.connector && it.connector;
    it.th = th.id;
    delete it.x; delete it.z;
  }
  // --- trail hubs: every route through a hub, walked from the hub towards each of its ends
  const placeItineraries = [];
  routes.forEach((r, ri) => {
    const maxSac = Math.max(0, ...r.wayIds.map((id) => sacOf.get(id) || 0));
    const diff = normCai(r.cai) || ['', 'T', 'E', 'EE', 'EEA', 'EEA', 'EEA'][maxSac] || '';
    for (const pt of r.placeTouches) {
      for (const end of [0, r.count - 1]) {
        const step = end > pt.index ? 1 : -1;
        if (end === pt.index) continue;
        let len = 0, dplus = 0, dminus = 0, acc = 0;
        let lastH = demBil(routePts[2 * (r.offset + pt.index)], routePts[2 * (r.offset + pt.index) + 1]);
        for (let i = pt.index; i !== end; i += step) {
          const a = 2 * (r.offset + i), b2 = 2 * (r.offset + i + step);
          const seg = Math.hypot(routePts[b2] - routePts[a], routePts[b2 + 1] - routePts[a + 1]);
          len += seg; acc += seg;
          if (acc >= 25 || i + step === end) {
            const h = demBil(routePts[b2], routePts[b2 + 1]);
            if (h > lastH) dplus += h - lastH; else dminus += lastH - h;
            lastH = h; acc = 0;
          }
        }
        if (len < 250) continue;
        const ex = routePts[2 * (r.offset + end)], ez = routePts[2 * (r.offset + end) + 1];
        const self = hubs.find((pl) => pl.id === pt.place);
        if (Math.hypot(ex - self.xz[0], ez - self.xz[1]) < self.radius * 0.8) continue;   // destination inside the hub itself
        const fromEnd = (end === 0) === r.fromAtStart;
        const realEnd = fromEnd ? r.hasFirst : r.hasLast;
        let dest = realEnd ? (fromEnd ? r.from : r.to) : '';
        const hub = hubs.find((pl) => pl.id !== pt.place && Math.hypot(pl.xz[0] - ex, pl.xz[1] - ez) < pl.radius);
        if (hub) dest = hub.name;
        if (!dest) {
          let best = 400, bn = '';
          for (const nm of named) { const d = Math.hypot(nm.x - ex, nm.z - ez); if (d < best) { best = d; bn = nm.name; } }
          dest = bn || `quota ${Math.round(demBil(ex, ez))} m`;
        }
        if (dest === self.name) continue;                                         // leads back into the same hub
        const via = r.touches.filter((t) => t.dist < 250 && (t.index - pt.index) * step > 0 && (end - t.index) * step >= 0).map((t) => t.peak);
        const h = len / 4000, v = dplus / 400 + dminus / 800;
        placeItineraries.push({ route: ri, place: pt.place, ref: r.ref, name: r.name, start: r.offset + pt.index, end: r.offset + end,
          dest, via, diff, length: Math.round(len), dplus: Math.round(dplus), dminus: Math.round(dminus),
          minutes: Math.round((Math.max(h, v) + Math.min(h, v) / 2) * 60), timeSrc: 'stima', ex: +ex.toFixed(1), ez: +ez.toFixed(1) });
      }
    }
  });
  for (const r of routes) { delete r.wayIds; delete r.placeTouches; }

  // --- bridges (roads / rail / paths >= 15 m) and aerialways
  const ROAD_W = { motorway: 12, trunk: 11, primary: 10, secondary: 9, tertiary: 8, unclassified: 6, residential: 6, service: 5, pedestrian: 5, cycleway: 3, footway: 2.5, path: 2 };
  const bridges = [], aerial = [];
  const lenOf = (p) => { let L = 0; for (let i = 2; i < p.length; i += 2) L += Math.hypot(p[i] - p[i - 2], p[i + 1] - p[i - 1]); return L; };
  for (const e of extra) {
    const t = e.tags || {};
    if (e.type !== 'way' || !e.geometry) continue;
    const pts = e.geometry.flatMap((g) => toXZ(g.lat, g.lon));
    if (!pts.some((v, i) => i % 2 === 0 && inCrop(v, pts[i + 1]))) continue;
    if (t.bridge && t.bridge !== 'no' && (t.highway || t.railway)) {
      const L = lenOf(pts);
      if (L < 15) continue;
      const rail = !!t.railway;
      const lanes = Number(t.lanes) || 0;
      const w = Number(t.width) || (rail ? 8 : Math.max(ROAD_W[t.highway] || 5, lanes ? lanes * 3.4 + 1.5 : 0));
      bridges.push({ k: rail ? 2 : /footway|path|cycleway|pedestrian/.test(t.highway) ? 1 : 0, w: +w.toFixed(1), n: t['bridge:name'] || (/ponte|viadotto/i.test(t.name || '') ? t.name : ''),
        p: simplify(pts, 0.4).map((v) => +v.toFixed(1)) });
    } else if (/^(cable_car|gondola|chair_lift|drag_lift|platter|goods)$/.test(t.aerialway || '')) {
      aerial.push({ k: t.aerialway, n: t.name || '', p: pts.map((v) => +v.toFixed(1)) });
    }
  }

  // --- crosses >= 600 m
  const crosses = [];
  for (const c of ex.crosses) {
    const [x, z] = toXZ(c.lat / 1e6, c.lon / 1e6);
    if (!inCrop(x, z) || demAt(x, z) < MIN_HUT_ELE) continue;
    crosses.push({ id: c.id, name: c.name, summit: c.summit, material: c.material, structure: c.structure, x: +x.toFixed(2), z: +z.toFixed(2) });
  }

  // --- binary payload: way counts (u16) | classes (u8) | flags (u8) | points: delta-coded u16 x plane, z plane
  const nW = ways.length, nT = trailPts, nR = routePts.length / 2;
  const buf = new ArrayBuffer(nW * 4 + (nT + nR) * 4);
  const counts = new Uint16Array(buf, 0, nW);
  const cls = new Uint8Array(buf, nW * 2, nW);
  const flags = new Uint8Array(buf, nW * 3, nW);
  const px = new Uint16Array(buf, nW * 4, nT + nR);
  const pz = new Uint16Array(buf, nW * 4 + (nT + nR) * 2, nT + nR);
  const q = (v) => Math.max(0, Math.min(65535, Math.round((v - Q0) / QS)));
  let k = 0, prevX = 0, prevZ = 0;
  const put = (x, z) => { const qx = q(x), qz = q(z); px[k] = (qx - prevX) & 0xffff; pz[k] = (qz - prevZ) & 0xffff; prevX = qx; prevZ = qz; k++; };
  ways.forEach((w, i) => { counts[i] = w.pts.length / 2; cls[i] = w.cls; flags[i] = w.flags; for (let j = 0; j < w.pts.length; j += 2) put(w.pts[j], w.pts[j + 1]); });
  for (let j = 0; j < routePts.length; j += 2) put(routePts[j], routePts[j + 1]);
  const bin = deflateRawSync(new Uint8Array(buf), { level: 9 });

  const meta = {
    quant: { origin: Q0, scale: QS }, ways: nW, trailPoints: nT, routePoints: nR, classes: CLASSES,
    routes, huts, crosses, itineraries, trailheads, placeItineraries, classics, bridges, aerial, timestamp: ex.timestamp,
    localities: placeNames.filter((pn) => inCrop(pn.x, pn.z, 1500)).map((pn) => [pn.name, +pn.x.toFixed(0), +pn.z.toFixed(0), pn.kind]),
    // named summits for the panorama labels: [x, z, ele, priority, name]; priority favours the start
    // summits, then summits with a cross / wiki article / marked routes, then height
    peakLabels: (() => {
      const crossNear = (x, z) => crosses.some((c) => c.summit && Math.hypot(c.x - x, c.z - z) < 120);
      const out = [];
      for (const p of ex.peaks) {
        if (!p.ele) continue;
        const [x, z] = toXZ(p.lat / 1e6, p.lon / 1e6);
        if (!inCrop(x, z, -50)) continue;
        const start = PEAKS.some((q) => { const [qx, qz] = toXZ(q.lat, q.lon); return Math.hypot(qx - x, qz - z) < 60; });
        const pri = (start ? 5000 : 0) + (crossNear(x, z) ? 600 : 0) + p.ele;
        out.push([+x.toFixed(1), +z.toFixed(1), p.ele, Math.round(pri), p.name]);
      }
      return out.sort((a2, b2) => b2[3] - a2[3]);
    })(),
    attribution: 'Sentieri, rifugi e croci © OpenStreetMap contributors (ODbL)',
  };
  mkdirSync(OUT_DIR, { recursive: true });
  writeFileSync(join(OUT_DIR, 'osm.bin'), bin);
  writeFileSync(join(OUT_DIR, 'osm.json'), JSON.stringify(meta));
  const byPeak = {};
  for (const r of routes) for (const t of r.touches) (byPeak[t.peak] ||= []).push(r.ref || r.name);
  log(`trails: ${nW} ways, ${rawPts} -> ${nT} points; routes at summits: ${routes.length} (${nR} points)`);
  for (const p of PEAKS) log(`  ${p.name.padEnd(24)} ${(byPeak[p.id] || []).join(', ') || '-'}`);
  for (const p of PEAKS) {
    const its = itineraries.filter((i) => i.peak === p.id);
    log(`  ↑ ${p.name.padEnd(22)} ${its.length} itinerari, partenze: ${[...new Set(its.filter((i) => !i.connector).map((i) => i.trailhead))].join(' · ') || '-'}`);
  }
  for (const pl of PLACES) {
    const its = placeItineraries.filter((i) => i.place === pl.id);
    log(`  ◆ ${pl.short.padEnd(22)} ${its.length} sentieri: ${its.map((i) => `${i.ref || '-'}→${i.dest}`).join(' · ')}`);
  }
  log(`huts/bivouacs >= ${MIN_HUT_ELE} m: ${huts.length} (${huts.filter((h) => h.type === 'bivouac').length} bivouacs, ${huts.filter((h) => h.fromPoly).length} with footprint); crosses: ${crosses.length}`);
  log(`bridges: ${bridges.length} (${bridges.filter((x) => x.n).map((x) => x.n).filter((v, i, a) => a.indexOf(v) === i).slice(0, 8).join(', ')}…); aerialways: ${aerial.length}; place names: ${placeNames.length}`);
  log(`osm.bin ${(bin.length / 1024).toFixed(0)} KB, osm.json ${(JSON.stringify(meta).length / 1024).toFixed(0)} KB`);
  return meta;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) bakeOsm();

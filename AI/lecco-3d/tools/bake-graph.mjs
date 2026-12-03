// Walking network graph for "Crea itinerario" (src/route-gen.js):
//   src/generated/graph.bin   deflate-raw( nodeX u16 | nodeZ u16 | edgeA u32 | edgeB u32 | edgeFlags u8 |
//                                          edgeCount u16 | pointX u16 | pointZ u16 | edgeRouteSet u16 |
//                                          edgeName u16 )
//   src/generated/graph.json  counts, quantisation and the description tables: routes (hiking
//                             relations: ref, from, to, name, waymark), route sets (the relations an
//                             edge belongs to) and way names (streets, named trails)
// Ways: trails (path, footway, track, steps, bridleway, via_ferrata, cycleway, pedestrian) plus
// every way that belongs to a hiking relation (the road pieces of the itineraries); other roads
// are left out. Low town footways (always below 330 m, not part of an itinerary) are dropped.
// Graph nodes: way ends and OSM nodes shared by two or more ways; edges carry their simplified
// geometry. Edge flags: bits 0-2 effective SAC (1 T .. 6 EEA), bit 3 marked (hiking relation),
// bit 4 road, bits 5-6 kind (0 path, 1 track, 2 footway / steps, 3 road).
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readGeoTiff } from './tiff.mjs';
import { toXZ } from './geo.mjs';
import { CROP } from '../src/peaks.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NETWORK = join(ROOT, 'data/osm/network.json');
const DEM_FILE = join(ROOT, 'data/raw/Copernicus_DSM_COG_10_N45_00_E009_00_DEM.tif');
const TRAIL = /^(path|footway|track|steps|bridleway|via_ferrata|cycleway|pedestrian)$/;
const SAC = { hiking: 1, mountain_hiking: 2, demanding_mountain_hiking: 3, alpine_hiking: 4, demanding_alpine_hiking: 5, difficult_alpine_hiking: 6 };
const HALF = CROP.extent / 2, MARGIN = 800;
const Q0 = -(HALF + MARGIN), QS = (2 * (HALF + MARGIN)) / 65535;

function simplify(pts, tol) {
  const n = pts.length / 2;
  if (n < 3) return pts;
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  const st = [0, n - 1];
  while (st.length) {
    const j = st.pop(), i = st.pop();
    const ax = pts[2 * i], az = pts[2 * i + 1], dx = pts[2 * j] - ax, dz = pts[2 * j + 1] - az, L2 = dx * dx + dz * dz || 1e-9;
    let best = 0, bi = -1;
    for (let k = i + 1; k < j; k++) {
      const t = Math.max(0, Math.min(1, ((pts[2 * k] - ax) * dx + (pts[2 * k + 1] - az) * dz) / L2));
      const d = Math.hypot(pts[2 * k] - ax - t * dx, pts[2 * k + 1] - az - t * dz);
      if (d > best) { best = d; bi = k; }
    }
    if (best > tol) { keep[bi] = 1; st.push(i, bi, bi, j); }
  }
  const o = [];
  for (let k = 0; k < n; k++) if (keep[k]) o.push(pts[2 * k], pts[2 * k + 1]);
  return o;
}

export function bakeGraph({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  if (!existsSync(NETWORK)) { log('graph: data/osm/network.json missing, skipped'); return null; }
  const net = JSON.parse(readFileSync(NETWORK, 'utf8'));
  const dem = readGeoTiff(DEM_FILE);
  const demAt = (lat, lon) => {
    const px = Math.round((lon - dem.lon0) / dem.dLon), py = Math.round((dem.lat0 - lat) / dem.dLat);
    return dem.data[Math.min(dem.height - 1, Math.max(0, py)) * dem.width + Math.min(dem.width - 1, Math.max(0, px))];
  };
  const members = new Set(), wayRoutes = new Map(), routes = [];
  for (const e of net.elements) {
    if (e.type !== 'relation' || e.tags?.route !== 'hiking') continue;
    const t = e.tags, ri = routes.length;
    routes.push([t.ref || '', t.from || '', t.to || '', t.name || t['lwn:name'] || '', (t['osmc:symbol'] || '').split(':').slice(0, 3).join(':')]);
    for (const m of e.members || []) if (m.type === 'way') {
      members.add(m.ref);
      if (!wayRoutes.has(m.ref)) wayRoutes.set(m.ref, []);
      if (!wayRoutes.get(m.ref).includes(ri)) wayRoutes.get(m.ref).push(ri);
    }
  }
  const setIndex = new Map([['', 0]]), sets = [[]], nameIndex = new Map([['', 0]]), names = [''];
  const intern = (map, list, key, val) => { let k = map.get(key); if (k === undefined) { k = list.length; map.set(key, k); list.push(val); } return k; };
  const inBox = (x, z) => Math.abs(x) <= HALF + MARGIN && Math.abs(z) <= HALF + MARGIN;

  // --- select ways
  const ways = [];
  for (const e of net.elements) {
    if (e.type !== 'way' || !e.geometry || !e.nodes || e.nodes.length !== e.geometry.length) continue;
    const t = e.tags || {};
    const marked = members.has(e.id), trail = TRAIL.test(t.highway || '');
    if (!marked && !trail) continue;
    if (t.access === 'private' || t.foot === 'no') continue;
    const xz = e.geometry.map((g) => toXZ(g.lat, g.lon));
    if (!xz.some(([x, z]) => inBox(x, z))) continue;
    if (!marked) {
      let hi = -1e9;
      for (const g of e.geometry) hi = Math.max(hi, demAt(g.lat, g.lon));
      if (hi < 330) continue;
    }
    const road = !trail;
    let sac = SAC[t.sac_scale] || 0;
    if (t.highway === 'via_ferrata') sac = 6;
    if (!sac) sac = t.highway === 'path' ? 2 : 1;      // unknown: mountain path E, track / road T
    const kind = t.highway === 'track' ? 1 : /^(steps|footway|pedestrian|cycleway)$/.test(t.highway || '') ? 2 : road ? 3 : 0;
    const rs = (wayRoutes.get(e.id) || []).slice().sort((a, b) => a - b);
    const rset = intern(setIndex, sets, rs.join(','), rs);
    const name = intern(nameIndex, names, t.name || '', t.name || '');
    ways.push({ nodes: e.nodes, xz, flags: sac | (marked ? 8 : 0) | (road ? 16 : 0) | (kind << 5), rset, name, hw: t.highway || '' });
  }

  // --- graph nodes: way ends + shared OSM nodes
  const use = new Map();
  for (const w of ways) {
    for (const id of w.nodes) use.set(id, (use.get(id) || 0) + 1);
    use.set(w.nodes[0], (use.get(w.nodes[0]) || 0) + 2);
    use.set(w.nodes[w.nodes.length - 1], (use.get(w.nodes[w.nodes.length - 1]) || 0) + 2);
  }
  const nodeIndex = new Map(), nodeXZ = [];
  const nodeOf = (id, x, z) => {
    let k = nodeIndex.get(id);
    if (k === undefined) { k = nodeXZ.length / 2; nodeIndex.set(id, k); nodeXZ.push(x, z); }
    return k;
  };
  const edges = [];
  for (const w of ways) {
    let start = 0;
    for (let i = 1; i < w.nodes.length; i++) {
      if (use.get(w.nodes[i]) < 2 && i < w.nodes.length - 1) continue;
      const pts = [];
      for (let k = start; k <= i; k++) pts.push(w.xz[k][0], w.xz[k][1]);
      const a = nodeOf(w.nodes[start], w.xz[start][0], w.xz[start][1]);
      const b = nodeOf(w.nodes[i], w.xz[i][0], w.xz[i][1]);
      if (a !== b || pts.length > 4) edges.push({ a, b, flags: w.flags, rset: w.rset, name: w.name, pts: simplify(pts, 2) });
      start = i;
    }
  }
  // --- pack
  const N = nodeXZ.length / 2, E = edges.length;
  let P = 0;
  for (const e of edges) P += e.pts.length / 2;
  const q = (v) => Math.max(0, Math.min(65535, Math.round((v - Q0) / QS)));
  const buf = new ArrayBuffer(N * 4 + E * 11 + P * 4);
  let o = 0;
  const nx = new Uint16Array(buf, o, N); o += N * 2;
  const nz = new Uint16Array(buf, o, N); o += N * 2;
  const ea = new Uint32Array(buf, o, E); o += E * 4;
  const eb = new Uint32Array(buf, o, E); o += E * 4;
  const ef = new Uint8Array(buf, o, E); o += E;
  const ecBytes = new Uint8Array(buf, o, E * 2); o += E * 2;
  const px = new Uint16Array(buf.slice(0, 0));
  void px;
  for (let k = 0; k < N; k++) { nx[k] = q(nodeXZ[2 * k]); nz[k] = q(nodeXZ[2 * k + 1]); }
  const ptsX = new Uint16Array(P), ptsZ = new Uint16Array(P);
  let p = 0;
  edges.forEach((e, k) => {
    ea[k] = e.a; eb[k] = e.b; ef[k] = e.flags;
    const c = e.pts.length / 2;
    ecBytes[2 * k] = c & 255; ecBytes[2 * k + 1] = c >> 8;
    for (let i = 0; i < c; i++) { ptsX[p] = q(e.pts[2 * i]); ptsZ[p] = q(e.pts[2 * i + 1]); p++; }
  });
  const head = new Uint8Array(buf, 0, o);
  const eRset = Uint16Array.from(edges, (e) => e.rset), eName = Uint16Array.from(edges, (e) => e.name);
  const out = new Uint8Array(o + P * 4 + E * 4);
  out.set(head, 0);
  out.set(new Uint8Array(ptsX.buffer), o);
  out.set(new Uint8Array(ptsZ.buffer), o + P * 2);
  out.set(new Uint8Array(eRset.buffer), o + P * 4);
  out.set(new Uint8Array(eName.buffer), o + P * 4 + E * 2);
  // keep only the routes some edge uses, renumbered
  const usedR = new Map(), outRoutes = [];
  const outSets = sets.map((st) => st.map((ri) => { if (!usedR.has(ri)) { usedR.set(ri, outRoutes.length); outRoutes.push(routes[ri]); } return usedR.get(ri); }));
  const OUT = join(ROOT, 'src/generated');
  mkdirSync(OUT, { recursive: true });
  const bin = deflateRawSync(out, { level: 9 });
  writeFileSync(join(OUT, 'graph.bin'), bin);
  writeFileSync(join(OUT, 'graph.json'), JSON.stringify({ nodes: N, edges: E, points: P, quant: { origin: Q0, scale: QS },
    routes: outRoutes, sets: outSets, names }));
  const marked = edges.filter((e) => e.flags & 8).length, roads = edges.filter((e) => e.flags & 16).length;
  log(`graph: ${ways.length} ways -> ${N} nodes, ${E} edges (${marked} marked, ${roads} road), ${P} points, ${outRoutes.length} routes, ${sets.length} route sets, ${names.length} names, ${(bin.length / 1024).toFixed(0)} KB`);
  return { N, E, P };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) bakeGraph();

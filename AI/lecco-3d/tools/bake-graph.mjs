// Walking network graph for "Crea itinerario" (src/route-gen.js):
//   src/generated/graph.bin   deflate-raw( nodeX u16 | nodeZ u16 | edgeA u32 | edgeB u32 | edgeFlags u8 |
//                                          edgeCount u16 | pointX u16 | pointZ u16 | edgeRouteSet u16 |
//                                          edgeName u16 | nodeCar u8 )
//   src/generated/graph.json  counts, quantisation and the description tables: routes (hiking
//                             relations: ref, from, to, name, waymark), route sets (the relations an
//                             edge belongs to) and way names (streets, named trails)
// Ways: trails (path, footway, track, steps, bridleway, via_ferrata, cycleway, pedestrian) plus
// every way that belongs to a hiking relation (the road pieces of the itineraries); other roads
// are left out. Low town footways (always below 330 m, not part of an itinerary) are dropped.
// Graph nodes: way ends and OSM nodes shared by two or more ways; edges carry their simplified
// geometry. Edge flags: bits 0-2 effective SAC (1 T .. 6 EEA), bit 3 marked (hiking relation),
// bit 4 road, bits 5-6 kind (0 path, 1 track, 2 footway / steps, 3 road).
// nodeCar: 1 when a public drivable road passes within CAR_D of the node (where you can leave the
// car: the default starts of the generator are restricted to these).
import { writeFileSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readGeoTiff } from './tiff.mjs';
import { toXZ } from './geo.mjs';
import { CROP } from '../src/peaks.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const NETWORK = join(ROOT, 'data/osm/network.json');
const GUIDEPOSTS = join(ROOT, 'data/osm/guideposts.json');   // optional (tools/fetch-guideposts.mjs)
const DEM_FILE = join(ROOT, 'data/raw/Copernicus_DSM_COG_10_N45_00_E009_00_DEM.tif');
const TRAIL = /^(path|footway|track|steps|bridleway|via_ferrata|cycleway|pedestrian)$/;
const SAC = { hiking: 1, mountain_hiking: 2, demanding_mountain_hiking: 3, alpine_hiking: 4, demanding_alpine_hiking: 5, difficult_alpine_hiking: 6 };
const DRIVE = /^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street)(_link)?$/;
const CAR_D = 80;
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

// Landmarks [name, x, z, ele, kind] (kind 0 guidepost, 1 pass / saddle, 2 water, 3 church / chapel,
// 4 shrine, 5 viewpoint) and destination signs [node, edge, leavesFromA, text]: the sign's "to" way
// is matched to the graph edge leaving the junction node in the same direction.
// "PIANI D'ERNA" -> "Piani d'Erna" (signs are often typed in capitals)
const SMALL = new Set(['di', 'del', 'della', 'dei', 'degli', 'delle', 'da', 'dal', 'dalla', 'al', 'alla', 'ai', 'agli', 'alle', 'e', 'a', 'in', 'per', 'la', 'il', 'lo', 'le', 'gli']);
function titleCase(v) {
  if (v !== v.toUpperCase()) return v;
  return v.toLowerCase().split(/(\s+|-|\/)/).map((w, i) => {
    if (i > 0 && SMALL.has(w)) return w;
    const m = /^([a-z]')(.+)$/.exec(w);        // d'erna -> d'Erna
    if (m) return (i === 0 ? m[1][0].toUpperCase() + m[1].slice(1) : m[1]) + m[2][0].toUpperCase() + m[2].slice(1);
    return w ? w[0].toUpperCase() + w.slice(1) : w;
  }).join('').replace(/\b(Cai|Sec|Sel|Gam|Ana)\b/g, (x) => x.toUpperCase());
}
function bakeSigns(nodeXZ, edges, log) {
  if (!existsSync(GUIDEPOSTS)) { log('graph: data/osm/guideposts.json missing, no signposts'); return { marks: [], signs: [] }; }
  const els = JSON.parse(readFileSync(GUIDEPOSTS, 'utf8')).elements || [];
  const inBox = (x, z) => Math.abs(x) <= HALF + MARGIN && Math.abs(z) <= HALF + MARGIN;
  const marks = [];
  const eleOf = (t) => { const v = parseFloat(String(t.ele || '').replace(',', '.')); return Number.isFinite(v) ? Math.round(v) : 0; };
  for (const e of els) {
    const t = e.tags || {};
    let lat = e.lat, lon = e.lon;
    if (e.type === 'way' && e.geometry?.length) { lat = e.geometry.reduce((a, g) => a + g.lat, 0) / e.geometry.length; lon = e.geometry.reduce((a, g) => a + g.lon, 0) / e.geometry.length; }
    else if (e.type === 'way' && e.center) { lat = e.center.lat; lon = e.center.lon; }
    if (lat == null || e.type === 'relation') continue;
    const kind = t.information === 'guidepost' ? 0 : t.natural === 'saddle' || t.mountain_pass === 'yes' ? 1
      : t.natural === 'spring' || t.amenity === 'drinking_water' ? 2 : t.amenity === 'place_of_worship' ? 3
        : t.historic === 'wayside_shrine' ? 4 : t.tourism === 'viewpoint' ? 5 : -1;
    if (kind < 0) continue;
    const [x, z] = toXZ(lat, lon);
    if (!inBox(x, z)) continue;
    const name = titleCase((t.name || '').trim()) || (kind === 2 ? (t.natural === 'spring' ? 'Sorgente' : 'Fontana') : '');
    if (!name) continue;
    marks.push([name, Math.round(x), Math.round(z), eleOf(t), kind]);
  }
  // node -> incident edges
  const N = nodeXZ.length / 2, inc = Array.from({ length: N }, () => []);
  edges.forEach((e, k) => { inc[e.a].push(k); inc[e.b].push(k); });
  const nearestNode = (x, z, maxD) => { let b = -1, bd = maxD; for (let k = 0; k < N; k++) { const d = Math.hypot(nodeXZ[2 * k] - x, nodeXZ[2 * k + 1] - z); if (d < bd) { bd = d; b = k; } } return b; };
  const distToLine = (x, z, L) => {
    let best = Infinity;
    for (let i = 0; i + 3 < L.length; i += 2) {
      const ax = L[i], az = L[i + 1], dx = L[i + 2] - ax, dz = L[i + 3] - az, l2 = dx * dx + dz * dz || 1e-9;
      const u = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      best = Math.min(best, Math.hypot(x - ax - u * dx, z - az - u * dz));
    }
    return best;
  };
  const pointAlong = (pts, fromA, d) => {           // point d metres along the edge from its a (or b) end
    const P = fromA ? pts : [];
    if (!fromA) for (let i = pts.length - 2; i >= 0; i -= 2) P.push(pts[i], pts[i + 1]);
    let s = 0;
    for (let i = 0; i + 3 < P.length; i += 2) {
      const seg = Math.hypot(P[i + 2] - P[i], P[i + 3] - P[i + 1]);
      if (s + seg >= d) { const u = (d - s) / seg; return [P[i] + (P[i + 2] - P[i]) * u, P[i + 1] + (P[i + 3] - P[i + 1]) * u]; }
      s += seg;
    }
    return [P[P.length - 2], P[P.length - 1]];
  };
  const signs = [];
  let tried = 0;
  for (const r of els) {
    if (r.type !== 'relation' || r.tags?.type !== 'destination_sign') continue;
    const t = r.tags, mem = r.members || [];
    const nodeOfRole = (re) => mem.find((m) => m.type === 'node' && re.test(m.role || '') && m.lat != null);
    const at = nodeOfRole(/^intersection$/) || nodeOfRole(/^(sign|guidepost)$/);
    const toW = mem.find((m) => m.type === 'way' && (m.role || '').trim() === 'to' && m.geometry?.length);
    const toN = mem.find((m) => m.type === 'node' && m.role === 'to' && m.lat != null);
    const dest = (t.destination || '').split(';').map((v) => titleCase(v.trim())).filter(Boolean);
    if (!at || (!toW && !toN) || !dest.length) continue;
    tried++;
    const [ix, iz] = toXZ(at.lat, at.lon);
    if (!inBox(ix, iz)) continue;
    const k = nearestNode(ix, iz, 45);
    if (k < 0) continue;
    // "to" as a polyline: the way, or the segment junction -> "to" node
    const W = [];
    if (toW) for (const g of toW.geometry) { const [x, z] = toXZ(g.lat, g.lon); W.push(x, z); }
    else { const [x, z] = toXZ(toN.lat, toN.lon); W.push(nodeXZ[2 * k], nodeXZ[2 * k + 1], x, z); }
    let best = -1, bd = toW ? 14 : 18, bdir = 0;
    for (const e of inc[k]) {
      const fromA = edges[e].a === k;
      for (const d of toW ? [15, 35] : [10, 25]) {
        const [px, pz] = pointAlong(edges[e].pts, fromA, d);
        const dd = distToLine(px, pz, W);
        if (dd < bd) { bd = dd; best = e; bdir = fromA ? 1 : 0; }
      }
    }
    if (best < 0) continue;
    const times = String(t.time || t['destination:time'] || '').split(';').map((v) => v.trim().replace(/^(\d+)[:.](\d\d)$/, (_, h, m) => (+h === 0 ? `${+m} min` : `${+h}h${m === '00' ? '' : m}`)));
    const dists = String(t.distance || '').split(';').map((v) => v.trim());
    const text = dest.map((d, i) => [d, times[i] || '', dists[i] ? `${dists[i]}${/\d$/.test(dists[i]) ? ' km' : ''}` : ''].filter(Boolean).join(' ')).join(' · ');
    const ref = (t['destination:ref'] || '').split(';')[0].trim();
    signs.push([k, best, bdir, ref ? `[${ref}] ${text}` : text]);
  }
  // several panels on the same post pointing the same way -> one text
  const merged = new Map();
  for (const [k, e, dir, text] of signs) {
    const key = `${k}:${e}`, prev = merged.get(key);
    if (!prev) merged.set(key, [k, e, dir, text]);
    else if (!prev[3].includes(text)) prev[3] += ` · ${text}`;
  }
  const nSigns = signs.length;
  signs.length = 0; signs.push(...merged.values());
  log(`graph: ${nSigns} signs on ${signs.length} junction branches`);
  log(`graph: ${marks.length} landmarks (${marks.filter((m) => m[4] === 0).length} guideposts), ${signs.length}/${tried} destination signs matched to edges`.replace(String(signs.length) + "/", String(nSigns) + "/"));
  return { marks, signs };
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
  // --- car access: public drivable roads near each node
  const nodeCar = carAccess(net, nodeXZ, inBox);
  // --- signposts and landmarks (optional data/osm/guideposts.json)
  const { marks, signs } = bakeSigns(nodeXZ, edges, log);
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
  const out = new Uint8Array(o + P * 4 + E * 4 + N);
  out.set(head, 0);
  out.set(new Uint8Array(ptsX.buffer), o);
  out.set(new Uint8Array(ptsZ.buffer), o + P * 2);
  out.set(new Uint8Array(eRset.buffer), o + P * 4);
  out.set(new Uint8Array(eName.buffer), o + P * 4 + E * 2);
  out.set(nodeCar, o + P * 4 + E * 4);
  // keep only the routes some edge uses, renumbered
  const usedR = new Map(), outRoutes = [];
  const outSets = sets.map((st) => st.map((ri) => { if (!usedR.has(ri)) { usedR.set(ri, outRoutes.length); outRoutes.push(routes[ri]); } return usedR.get(ri); }));
  const OUT = join(ROOT, 'src/generated');
  mkdirSync(OUT, { recursive: true });
  const bin = deflateRawSync(out, { level: 9 });
  writeFileSync(join(OUT, 'graph.bin'), bin);
  writeFileSync(join(OUT, 'graph.json'), JSON.stringify({ nodes: N, edges: E, points: P, quant: { origin: Q0, scale: QS },
    routes: outRoutes, sets: outSets, names, marks, signs }));
  const marked = edges.filter((e) => e.flags & 8).length, roads = edges.filter((e) => e.flags & 16).length;
  log(`graph: ${ways.length} ways -> ${N} nodes, ${E} edges (${marked} marked, ${roads} road), ${P} points, ${outRoutes.length} routes, ${sets.length} route sets, ${names.length} names, ${nodeCar.reduce((a, b) => a + b, 0)} car-access nodes, ${(bin.length / 1024).toFixed(0)} KB`);
  return { N, E, P };
}

// 1 per node when a public drivable road segment passes within CAR_D (50 m cell grid of segments)
function carAccess(net, nodeXZ, inBox) {
  const CELL = 50, cells = new Map(), key = (i, j) => i * 100003 + j;
  for (const e of net.elements) {
    const t = e.tags || {};
    if (e.type !== 'way' || !e.geometry || !DRIVE.test(t.highway || '')) continue;
    if (/^(private|no)$/.test(t.access || '') || /^(private|no|forestry|agricultural)$/.test(t.motor_vehicle || t.motorcar || '')) continue;
    const xz = e.geometry.map((g) => toXZ(g.lat, g.lon));
    for (let i = 1; i < xz.length; i++) {
      const [x0, z0] = xz[i - 1], [x1, z1] = xz[i];
      if (!inBox(x0, z0) && !inBox(x1, z1)) continue;
      const i0 = Math.floor((Math.min(x0, x1) - CAR_D) / CELL), i1 = Math.floor((Math.max(x0, x1) + CAR_D) / CELL);
      const j0 = Math.floor((Math.min(z0, z1) - CAR_D) / CELL), j1 = Math.floor((Math.max(z0, z1) + CAR_D) / CELL);
      for (let a = i0; a <= i1; a++) for (let b = j0; b <= j1; b++) {
        const k = key(a, b);
        let l = cells.get(k);
        if (!l) cells.set(k, (l = []));
        l.push(x0, z0, x1, z1);
      }
    }
  }
  const N = nodeXZ.length / 2, out = new Uint8Array(N);
  for (let n = 0; n < N; n++) {
    const x = nodeXZ[2 * n], z = nodeXZ[2 * n + 1], l = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) continue;
    for (let s = 0; s < l.length && !out[n]; s += 4) {
      const ax = l[s], az = l[s + 1], dx = l[s + 2] - ax, dz = l[s + 3] - az, L2 = dx * dx + dz * dz;
      const t = L2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)) : 0;
      if (Math.hypot(x - ax - t * dx, z - az - t * dz) <= CAR_D) out[n] = 1;
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) bakeGraph();

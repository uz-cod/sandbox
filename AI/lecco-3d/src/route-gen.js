// "Crea itinerario": walking-network graph (tools/bake-graph.mjs) + a route generator running in
// a Web Worker. The user gives a start, loop or one-way, optional min/max ranges for ascent,
// length and time, a maximum difficulty and preferences; the worker samples waypoints, joins
// them with shortest paths (penalising edges already used, so loops do not come back the same
// way), keeps the routes inside the ranges and returns a varied selection of the best ones.
import graphMeta from './generated/graph.json';
import graphBlob from './generated/graph.bin';
import { groundHeightCubic } from './terrain-data.js';

export const DIFF_OF_SAC = (s) => (s <= 1 ? 'T' : s === 2 ? 'E' : s <= 4 ? 'EE' : 'EEA');
export const SAC_OF_DIFF = { T: 1, E: 2, EE: 4, EEA: 6 };

let G = null;

// Decodes the graph and measures every edge (length, ascent / descent a->b on the terrain).
export async function loadGraph() {
  if (G) return G;
  const stream = new Blob([graphBlob]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const buf = await new Response(stream).arrayBuffer();
  const { nodes: N, edges: E, points: P, quant } = graphMeta;
  let o = 0;
  const nx16 = new Uint16Array(buf, o, N); o += N * 2;
  const nz16 = new Uint16Array(buf, o, N); o += N * 2;
  const ea = new Uint32Array(buf.slice(o, o + E * 4)); o += E * 4;
  const eb = new Uint32Array(buf.slice(o, o + E * 4)); o += E * 4;
  const flags = new Uint8Array(buf.slice(o, o + E)); o += E;
  const cnt8 = new Uint8Array(buf, o, E * 2); o += E * 2;
  const px16 = new Uint16Array(buf.slice(o, o + P * 2)); o += P * 2;
  const pz16 = new Uint16Array(buf.slice(o, o + P * 2)); o += P * 2;
  const rset = new Uint16Array(buf.slice(o, o + E * 2)); o += E * 2;
  const wname = new Uint16Array(buf.slice(o, o + E * 2)); o += E * 2;
  const car = o + N <= buf.byteLength ? new Uint8Array(buf.slice(o, o + N)) : new Uint8Array(N);
  const Q0 = quant.origin, QS = quant.scale;
  const nx = new Float32Array(N), nz = new Float32Array(N);
  for (let k = 0; k < N; k++) { nx[k] = Q0 + nx16[k] * QS; nz[k] = Q0 + nz16[k] * QS; }
  const px = new Float32Array(P), pz = new Float32Array(P);
  for (let k = 0; k < P; k++) { px[k] = Q0 + px16[k] * QS; pz[k] = Q0 + pz16[k] * QS; }
  const off = new Uint32Array(E + 1);
  for (let k = 0; k < E; k++) off[k + 1] = off[k] + (cnt8[2 * k] | (cnt8[2 * k + 1] << 8));
  // length, ascent / descent from a to b (heights sampled every ~20 m)
  const len = new Float32Array(E), up = new Float32Array(E), dn = new Float32Array(E);
  for (let e = 0; e < E; e++) {
    let L = 0, u = 0, d = 0, hPrev = groundHeightCubic(px[off[e]], pz[off[e]]);
    for (let i = off[e] + 1; i < off[e + 1]; i++) {
      const x0 = px[i - 1], z0 = pz[i - 1], x1 = px[i], z1 = pz[i];
      const seg = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.max(1, Math.ceil(seg / 20));
      for (let k = 1; k <= n; k++) {
        const h = groundHeightCubic(x0 + (x1 - x0) * (k / n), z0 + (z1 - z0) * (k / n));
        if (h > hPrev) u += h - hPrev; else d += hPrev - h;
        hPrev = h;
      }
      L += seg;
    }
    len[e] = L; up[e] = u; dn[e] = d;
  }
  // adjacency (CSR, both directions)
  const deg = new Uint32Array(N + 1);
  for (let e = 0; e < E; e++) { deg[ea[e] + 1]++; deg[eb[e] + 1]++; }
  for (let k = 0; k < N; k++) deg[k + 1] += deg[k];
  const adjS = deg.slice(), fill = deg.slice(0, N), adjE = new Uint32Array(2 * E);
  for (let e = 0; e < E; e++) { adjE[fill[ea[e]]++] = e; adjE[fill[eb[e]]++] = e; }
  // spatial index of the nodes (200 m cells) for nearest-node queries
  const CELL = 200, GO = Q0, GN = Math.ceil((-2 * Q0) / CELL);
  const gcnt = new Uint32Array(GN * GN + 1);
  const cellOf = (x, z) => Math.min(GN - 1, Math.max(0, Math.floor((z - GO) / CELL))) * GN + Math.min(GN - 1, Math.max(0, Math.floor((x - GO) / CELL)));
  for (let k = 0; k < N; k++) gcnt[cellOf(nx[k], nz[k]) + 1]++;
  for (let c = 0; c < GN * GN; c++) gcnt[c + 1] += gcnt[c];
  const gfill = gcnt.slice(0, GN * GN), gidx = new Uint32Array(N);
  for (let k = 0; k < N; k++) gidx[gfill[cellOf(nx[k], nz[k])]++] = k;
  const nearest = (x, z, maxD = 400, ok = null) => {
    let best = -1, bd = maxD;
    const r = Math.ceil(maxD / CELL), ci = Math.floor((x - GO) / CELL), cj = Math.floor((z - GO) / CELL);
    for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
      if (i < 0 || j < 0 || i >= GN || j >= GN) continue;
      const c = j * GN + i;
      for (let q = gcnt[c]; q < gcnt[c + 1]; q++) {
        const k = gidx[q];
        if (ok && !ok(k)) continue;
        const d = Math.hypot(nx[k] - x, nz[k] - z);
        if (d < bd) { bd = d; best = k; }
      }
    }
    return best;
  };
  // main connected component, and nodes touching a marked trail (start snapping)
  const par = new Int32Array(N);
  for (let k = 0; k < N; k++) par[k] = k;
  const find = (a) => { while (par[a] !== a) { par[a] = par[par[a]]; a = par[a]; } return a; };
  for (let e = 0; e < E; e++) { const a = find(ea[e]), b = find(eb[e]); if (a !== b) par[a] = b; }
  const csize = new Uint32Array(N);
  for (let k = 0; k < N; k++) csize[find(k)]++;
  let mainRoot = 0;
  for (let k = 0; k < N; k++) if (csize[k] > csize[mainRoot]) mainRoot = k;
  const inMain = new Uint8Array(N), onMarked = new Uint8Array(N);
  for (let k = 0; k < N; k++) inMain[k] = find(k) === mainRoot ? 1 : 0;
  for (let e = 0; e < E; e++) if (flags[e] & 8) { onMarked[ea[e]] = 1; onMarked[eb[e]] = 1; }
  G = { N, E, nx, nz, ea, eb, flags, len, up, dn, adjS, adjE, off, px, pz, nearest, inMain, onMarked, car, poi: new Uint8Array(N), poiName: new Map(), poiEle: new Map(),
    rset, wname, routes: graphMeta.routes, sets: graphMeta.sets, names: graphMeta.names,
    marks: graphMeta.marks || [], signs: new Map((graphMeta.signs || []).map(([k, e, , text]) => [`${k}:${e}`, text])) };
  return G;
}

// Points of interest on the graph: summits (peak labels) and huts within reach of a node.
export function setPois(peakLabels, huts) {
  for (const [x, z, ele, , name] of peakLabels) {
    const k = G.nearest(x, z, 90);
    if (k >= 0 && (!G.poiEle.has(k) || G.poiEle.get(k) < ele)) { G.poi[k] = 1; G.poiName.set(k, name); G.poiEle.set(k, ele); }
  }
  for (const h of huts) {
    if (!h.name) continue;
    const k = G.nearest(h.x, h.z, 70);
    if (k >= 0 && !G.poi[k]) { G.poi[k] = 2; G.poiName.set(k, h.name); G.poiEle.set(k, h.base || 0); }
  }
}

// ------------------------------------------------------------------ worker
// Self-contained (serialised with toString): no references outside the function body.
function routeWorker() {
  let g = null, dist, prevE, stamp, done, hk, hv, hn = 0, popK = 0, cur = 0;
  let dist0, prev0;
  self.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'init') {
      g = m.g;
      const N = g.N;
      dist = new Float64Array(N); prevE = new Int32Array(N); stamp = new Uint32Array(N); done = new Uint32Array(N);
      hk = new Float64Array(4 * g.E + 64); hv = new Int32Array(4 * g.E + 64);
      dist0 = new Float64Array(N); prev0 = new Int32Array(N);
      return;
    }
    if (m.type === 'generate') self.postMessage({ type: 'result', id: m.id, res: generate(m.p, m.id) });
  };
  function push(k, v) {
    let i = hn++;
    while (i > 0) { const p = (i - 1) >> 1; if (hk[p] <= k) break; hk[i] = hk[p]; hv[i] = hv[p]; i = p; }
    hk[i] = k; hv[i] = v;
  }
  function pop() {
    const v = hv[0]; popK = hk[0]; hn--;
    if (hn > 0) {
      const lk = hk[hn], lv = hv[hn];
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= hn) break;
        if (c + 1 < hn && hk[c + 1] < hk[c]) c++;
        if (hk[c] >= lk) break;
        hk[i] = hk[c]; hv[i] = hv[c]; i = c;
      }
      hk[i] = lk; hv[i] = lv;
    }
    return v;
  }
  function dijkstra(src, target, cost, pen, maxD) {
    cur++; hn = 0;
    dist[src] = 0; stamp[src] = cur; prevE[src] = -1; push(0, src);
    while (hn) {
      const u = pop(), du = popK;
      if (done[u] === cur) continue;
      done[u] = cur;
      if (u === target) return true;
      if (du > maxD) break;
      for (let k = g.adjS[u]; k < g.adjS[u + 1]; k++) {
        const e = g.adjE[k];
        let c = cost[e];
        if (c === Infinity) continue;
        if (pen) c *= pen[e];
        const v = g.ea[e] === u ? g.eb[e] : g.ea[e];
        const nd = du + c;
        if (stamp[v] !== cur || nd < dist[v]) { stamp[v] = cur; dist[v] = nd; prevE[v] = e; push(nd, v); }
      }
    }
    return target < 0;
  }
  // path src -> t as signed edge codes (2e: a->b, 2e+1: b->a), from a predecessor array
  function pathFrom(prev, src, t, out) {
    const tmp = [];
    let v = t, guard = 0;
    while (v !== src) {
      const e = prev[v];
      if (e < 0 || ++guard > 200000) return false;
      const u = g.ea[e] === v ? g.eb[e] : g.ea[e];
      tmp.push(2 * e + (g.ea[e] === u ? 0 : 1));
      v = u;
    }
    for (let i = tmp.length - 1; i >= 0; i--) out.push(tmp[i]);
    return true;
  }
  // Cut the dead-end detours ("in and back out the same way") a random waypoint can leave in the
  // middle of a route: an edge followed by itself reversed, widened while the walk keeps retracing.
  // A detour that reaches a summit or a hut is kept (up and back to the top is a real choice); a
  // route that is a single out-and-back as a whole is left to the overlap check.
  function trimSpurs(segs) {
    const head = (s) => ((s & 1) === 0 ? g.eb[s >> 1] : g.ea[s >> 1]);
    for (let i = 0; i < segs.length - 1; i++) {
      if ((segs[i] >> 1) !== (segs[i + 1] >> 1)) continue;
      let a = i, b = i + 1;
      while (a > 0 && b < segs.length - 1 && (segs[a - 1] >> 1) === (segs[b + 1] >> 1)) { a--; b++; }
      if (a === 0 && b === segs.length - 1) continue;
      let poi = false;
      for (let k = a; k <= i && !poi; k++) if (g.poi[head(segs[k])]) poi = true;
      if (poi) { i = b; continue; }
      segs.splice(a, b - a + 1);
      i = Math.max(-1, a - 2);
    }
  }
  let rnd = 1;
  const rand = () => { rnd = (rnd * 1664525 + 1013904223) >>> 0; return rnd / 4294967296; };

  function generate(p, id) {
    const t0 = Date.now();
    rnd = (p.seed >>> 0) || 1;
    const E = g.E;
    // edge costs: disallowed = Infinity; roads and unmarked trails cost more
    const cost = new Float32Array(E);
    for (let e = 0; e < E; e++) {
      const f = g.flags[e], sac = f & 7, marked = (f & 8) !== 0, road = (f & 16) !== 0;
      if (sac > p.maxSac || (p.onlyMarked && !marked)) { cost[e] = Infinity; continue; }
      cost[e] = g.len[e] * (road ? (p.avoidRoads ? 4 : 1.6) : 1) * (marked ? 1 : 1.25) + 0.5;
    }
    const R = p.ranges;
    // ranges may be open on one side: [min, Infinity] or [0, max]
    const mid = (r) => (!r ? 0 : r[1] === Infinity ? r[0] * 1.2 : r[0] === 0 ? r[1] * 0.85 : (r[0] + r[1]) / 2);
    // target length (m) from whichever ranges were given
    let Lt = R.l ? mid(R.l) : R.d ? mid(R.d) * 11 : R.t ? mid(R.t) / 60 * 3000 : 10000;
    Lt = Math.max(1500, Math.min(40000, Lt));
    // starts: the chosen one, or (no start) every trailhead of the area in random order
    const starts = p.start >= 0 ? [p.start] : p.starts.slice();
    for (let i = starts.length - 1; i > 0; i--) { const j = Math.floor(rand() * (i + 1)); const t = starts[i]; starts[i] = starts[j]; starts[j] = t; }
    const multi = starts.length > 1;
    const rej = { overlap: 0, l: 0, d: 0, t: 0, poi: 0, shape: 0, nowp: 0, nopath: 0 };
    const seenV = { up: [Infinity, -Infinity], L: [Infinity, -Infinity], min: [Infinity, -Infinity] };
    const found = [];
    const pen = new Float32Array(E);
    let attempts = 0;
    const MAXA = multi ? 900 : 260, TMAX = multi ? 7000 : 4500, PER_START = multi ? 10 : MAXA;
    let cand = [], START = -1, sx = 0, sz = 0;
    const setStart = (st) => {
      START = st;
      dijkstra(st, -1, cost, null, Lt * 1.1);
      cand = [];
      for (let k = 0; k < g.N; k++) {
        if (stamp[k] === cur && done[k] === cur) { dist0[k] = dist[k]; prev0[k] = prevE[k]; cand.push(k); }
        else { dist0[k] = Infinity; prev0[k] = -1; }
      }
      prev0[st] = -1;
      sx = g.nx[st]; sz = g.nz[st];
    };
    const pick = (lo, hi, poiOnly, notNear) => {
      let list = cand.filter((k) => dist0[k] >= lo && dist0[k] <= hi && (!poiOnly || g.poi[k]));
      if (notNear !== undefined) {
        const a0 = Math.atan2(g.nx[notNear] - sx, g.nz[notNear] - sz);
        list = list.filter((k) => { let d = Math.abs(Math.atan2(g.nx[k] - sx, g.nz[k] - sz) - a0); if (d > Math.PI) d = 2 * Math.PI - d; return d > 0.8 && d < 2.5; });
      }
      return list.length ? list[Math.floor(rand() * list.length)] : -1;
    };
    let si = -1, left = 0;
    while (attempts < MAXA && Date.now() - t0 < TMAX) {
      if (left <= 0) { si = (si + 1) % starts.length; if (si === 0 && attempts > 0 && !multi) { /* single start: keep going */ } setStart(starts[si]); left = PER_START; }
      left--;
      attempts++;
      if (attempts % 25 === 0) self.postMessage({ type: 'progress', id, attempts, found: found.length });
      pen.fill(1);
      const segs = [];
      const usePoi = p.viaPoi || rand() < 0.4;
      let ok = true;
      // summit / hut loop: up to a POI by the best way, back by a different one ("up the 928, down the 929")
      if (p.loop && rand() < 0.5) {
        const top = pick(Lt * 0.25, Lt * 0.6, true);
        if (top >= 0) {
          if (!pathFrom(prev0, START, top, segs)) { rej.nopath++; continue; }
          for (const sg of segs) pen[sg >> 1] = 8;
          ok = dijkstra(top, START, cost, pen, Lt * 3) && pathFrom(prevE, top, START, segs);
          if (!ok) { rej.nopath++; continue; }
        }
      }
      if (segs.length) { /* summit loop built */ } else if (p.loop) {
        const p1 = pick(Lt * 0.18, Lt * 0.45, usePoi) >= 0 ? pick(Lt * 0.18, Lt * 0.45, usePoi) : pick(Lt * 0.18, Lt * 0.45, false);
        if (p1 < 0) { rej.nowp++; continue; }
        // second waypoint to the side of the first; in a valley (everything along one axis) any direction
        let p2 = pick(Lt * 0.15, Lt * 0.42, false, p1);
        if (p2 < 0 || p2 === p1) p2 = pick(Lt * 0.12, Lt * 0.5, false);
        if (p2 < 0 || p2 === p1) { rej.nowp++; continue; }
        if (!pathFrom(prev0, START, p1, segs)) { rej.nopath++; continue; }
        for (const s of segs) pen[s >> 1] = 6;
        let n0 = segs.length;
        ok = dijkstra(p1, p2, cost, pen, Lt * 3) && pathFrom(prevE, p1, p2, segs);
        if (!ok) { rej.nopath++; continue; }
        for (let i = n0; i < segs.length; i++) pen[segs[i] >> 1] = 6;
        n0 = segs.length;
        ok = dijkstra(p2, START, cost, pen, Lt * 3) && pathFrom(prevE, p2, START, segs);
        if (!ok) { rej.nopath++; continue; }
      } else {
        const end = pick(Lt * 0.5, Lt * 0.95, usePoi) >= 0 ? pick(Lt * 0.5, Lt * 0.95, usePoi) : pick(Lt * 0.5, Lt * 0.95, false);
        if (end < 0) continue;
        let via = pick(Lt * 0.2, Lt * 0.55, false, end);
        if (via === end) via = -1;
        if (via < 0) { if (!pathFrom(prev0, START, end, segs)) continue; }
        else {
          if (!pathFrom(prev0, START, via, segs)) continue;
          for (const s of segs) pen[s >> 1] = 6;
          ok = dijkstra(via, end, cost, pen, Lt * 3) && pathFrom(prevE, via, end, segs);
          if (!ok) continue;
        }
      }
      trimSpurs(segs);
      // metrics
      let L = 0, upS = 0, dnS = 0, rep = 0, roadL = 0, maxSac = 0;
      const seen = new Map();
      for (const s of segs) {
        const e = s >> 1, fwd = (s & 1) === 0;
        L += g.len[e];
        upS += fwd ? g.up[e] : g.dn[e];
        dnS += fwd ? g.dn[e] : g.up[e];
        if (seen.has(e)) rep += g.len[e]; else seen.set(e, 1);
        if (g.flags[e] & 16) roadL += g.len[e];
        maxSac = Math.max(maxSac, g.flags[e] & 7);
      }
      // a common stem at the start of a loop (one way out of a village) is allowed: "lollipop"
      let stem = 0;
      if (p.loop) for (let i = 0, j = segs.length - 1; i < j && (segs[i] >> 1) === (segs[j] >> 1); i++, j--) stem += g.len[segs[i] >> 1];
      const repLoop = rep - stem;
      if (L < 500) { rej.shape++; continue; }
      // retraced stretches away from the start stem (a racket inside the loop): at most 100 m / 5%
      if (repLoop > Math.max(100, 0.05 * L) || stem / L > 0.4) { rej.overlap++; continue; }
      const h = L / 4000, v = upS / 400 + dnS / 800;
      const minutes = Math.round((Math.max(h, v) + Math.min(h, v) / 2) * 60);
      seenV.up[0] = Math.min(seenV.up[0], upS); seenV.up[1] = Math.max(seenV.up[1], upS);
      seenV.L[0] = Math.min(seenV.L[0], L); seenV.L[1] = Math.max(seenV.L[1], L);
      seenV.min[0] = Math.min(seenV.min[0], minutes); seenV.min[1] = Math.max(seenV.min[1], minutes);
      const inR = (r, x) => !r || (x >= r[0] && x <= r[1]);
      if (!inR(R.d, upS)) { rej.d++; continue; }
      if (!inR(R.l, L)) { rej.l++; continue; }
      if (!inR(R.t, minutes)) { rej.t++; continue; }
      const dev = (r, x) => (r ? Math.abs(x - mid(r)) / Math.max(1, r[1] === Infinity ? mid(r) : r[1] - r[0]) : 0);
      const pois = [];
      for (const s of segs) {
        const e = s >> 1;
        for (const k of [g.ea[e], g.eb[e]]) if (g.poi[k] && !pois.includes(k)) pois.push(k);
      }
      const score = dev(R.l, L) + dev(R.d, upS) + dev(R.t, minutes) + (repLoop / L) * 3 + (stem / L) * 1.2 + (roadL / L) * (p.avoidRoads ? 2 : 0.5) - Math.min(pois.length, 4) * 0.12;
      if (p.viaPoi && !pois.length) { rej.poi++; continue; }
      found.push({ segs, L, up: upS, dn: dnS, minutes, maxSac, roadL, stem, pois, score, set: seen, start: START });
    }
    // varied selection: best first, skip routes sharing more than half of their distinct ground with
    // a chosen one (distinct edges: the stem of a lollipop is walked twice but is one stretch of trail),
    // and routes whose numbers are the same at a glance (same km, ascent within 8%)
    found.sort((a, b) => a.score - b.score);
    for (const r of found) { let u = 0; for (const e of r.set.keys()) u += g.len[e]; r.uniq = u; }
    const out = [], MAXOUT = multi ? 8 : 6;
    // second, looser pass when few are left (every loop from a village climbs the same trail first)
    for (const th of [0.5, 0.8, 0.92]) {
      for (const r of found) {
        if (out.length >= MAXOUT) break;
        if (out.includes(r)) continue;
        let similar = false;
        for (const q of out) {
          if (Math.abs(r.L - q.L) < Math.max(150, 0.05 * q.L) && Math.abs(r.up - q.up) < Math.max(40, 0.08 * q.up)) { similar = true; break; }
          let common = 0;
          for (const e of r.set.keys()) if (q.set.has(e)) common += g.len[e];
          if (common / Math.min(r.uniq, q.uniq) > th) { similar = true; break; }
        }
        if (!similar && multi && out.filter((q) => q.start === r.start).length >= 2) similar = true;   // spread over the starts
        if (!similar) out.push(r);
      }
      if (out.length >= 4) break;
    }
    return { attempts, found: found.length, rej, seen: seenV, starts: starts.length,
      routes: out.map((r) => ({ segs: Int32Array.from(r.segs), L: r.L, up: r.up, dn: r.dn, minutes: r.minutes, maxSac: r.maxSac, roadL: r.roadL, stem: r.stem, pois: r.pois, start: r.start })) };
  }
}

let worker = null, nextId = 1;
const waiting = new Map();
export function startWorker(onProgress) {
  if (worker) return;
  const src = `(${routeWorker.toString()})()`;
  worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
  worker.onmessage = (ev) => {
    const m = ev.data;
    if (m.type === 'progress') onProgress?.(m);
    else if (m.type === 'result') { waiting.get(m.id)?.(m.res); waiting.delete(m.id); }
  };
  worker.postMessage({ type: 'init', g: { N: G.N, E: G.E, nx: G.nx, nz: G.nz, ea: G.ea, eb: G.eb, flags: G.flags, len: G.len, up: G.up, dn: G.dn, adjS: G.adjS, adjE: G.adjE, poi: G.poi } });
}
export function generateRoutes(params) {
  const id = nextId++;
  return new Promise((resolve) => { waiting.set(id, resolve); worker.postMessage({ type: 'generate', id, p: params }); });
}

// Polyline of a generated route: dense points (x, z) and a profile sampled every ~15 m.
export function routeGeometry(segs) {
  const xs = [], zs = [];
  for (const s of segs) {
    const e = s >> 1, fwd = (s & 1) === 0, a = G.off[e], b = G.off[e + 1] - 1;
    for (let i = 0; i <= b - a; i++) {
      const k = fwd ? a + i : b - i;
      if (xs.length && i === 0) continue;               // shared node
      xs.push(G.px[k]); zs.push(G.pz[k]);
    }
  }
  const pts = [];
  let s = 0, next = 0;
  for (let i = 0; i < xs.length; i++) {
    if (i > 0) {
      const seg = Math.hypot(xs[i] - xs[i - 1], zs[i] - zs[i - 1]);
      const n = Math.max(1, Math.ceil(seg / 15));
      for (let k = 1; k <= n; k++) {
        const x = xs[i - 1] + (xs[i] - xs[i - 1]) * (k / n), z = zs[i - 1] + (zs[i] - zs[i - 1]) * (k / n);
        s += seg / n;
        if (s >= next || (i === xs.length - 1 && k === n)) { pts.push({ s, x, z, h: groundHeightCubic(x, z) }); next = s + 15; }
      }
    } else pts.push({ s: 0, x: xs[0], z: zs[0], h: groundHeightCubic(xs[0], zs[0]) });
  }
  return pts;
}
export function graph() { return G; }

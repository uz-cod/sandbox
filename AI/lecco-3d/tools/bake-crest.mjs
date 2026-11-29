// Resegone crest patch: a 4 m residual heightfield over a narrow strip along the saw-tooth
// crest, stored against the Catmull-Rom upsampled GLO-30 (exactly what heightBase() in
// common.wgsl returns), so the runtime simply adds it.
//
// GLO-30 averages each ~30 m cell: the limestone towers lose 40-95 m while the notches between
// them are filled in, and the crest reads as a rounded hump. Until a real 5 m DTM exists
// (data/raw/dtm5/, see README) the strip is rebuilt procedurally, constrained by data:
//   - tower summits: OSM peaks along the crest, with their surveyed elevations;
//   - notches: the GLO-30 minimum between two towers (bounded by the tower spacing);
//   - towers: rounded tops, steep flanks that close into sharp V notches;
//   - faces: steeper on the Lecco (west) side, ribs and couloirs running down from notches.
//
// Output: int16 residuals (5 cm steps, planar predictor, deflate-raw) + grid metadata.

const CREST_NAMES = [
  'Pizzo Morterone', 'Pizzo dei Galli', 'Pan di Zucchero', 'Cima Pozzi', 'Il Dente', 'Punta Manzoni',
  'Punta Stoppani', 'Monte Resegone', 'q. 1852', 'Torre di Valnegra', 'Pizzo Daina, cima Nord',
  'Pizzo Daina, cima Sud', 'Pizzo Brumano', 'Punta Nella', 'q. 1670', 'q. 1655', 'q. 1633',
  'Cima Piazzo', 'q. 1608', 'Cima Quarenghi',
];
export const CREST_SP = 4;           // m, must divide the hero mesh lattice (terrain.wgsl)
const HERO_ORIGIN = [4300, 1300];    // hero mesh origin (terrain.wgsl HERO_MIN)
const STRIP = 230, FEATHER = 90, END_FADE = 70;
const LOWER_MAX = 50;                // lowering bound below GLO-30 (m), + 30 m slack
const Q = 0.05;                      // residual quantum (m)

function hash(i) { let x = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b); x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16; return (x >>> 0) / 4294967296; }
function vnoise(t, seed) { const i = Math.floor(t), f = t - i, u = f * f * (3 - 2 * f); return (hash(i * 7 + seed) * (1 - u) + hash((i + 1) * 7 + seed) * u) * 2 - 1; }
function vnoise2(x, y, seed) {
  const i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hash(Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ seed) * 2 - 1;
  const a0 = h(i, j) + (h(i + 1, j) - h(i, j)) * ux, a1 = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * ux;
  return a0 + (a1 - a0) * uy;
}
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * @param base (x, z) -> GLO-30 height as sampled at runtime (Catmull-Rom)
 * @param peaks OSM peaks [{name, ele, x, z}] in the local frame
 */
export function bakeCrest(base, peaks, log, notchRef = base) {
  // --- tower list along the crest (N -> S), merged when closer than 45 m
  let teeth = [];
  for (const name of CREST_NAMES) {
    const p = peaks.find((q) => q.name === name && q.ele > 0);
    if (p) teeth.push({ name, x: p.x, z: p.z, h: p.ele });
  }
  if (teeth.length < 3) { log('crest patch: not enough OSM summits, skipped'); return null; }
  const a0 = teeth[0], a1 = teeth[teeth.length - 1];
  const ax = a1.x - a0.x, az = a1.z - a0.z, al = Math.hypot(ax, az);
  teeth.sort((p, q) => ((p.x - a0.x) * ax + (p.z - a0.z) * az) - ((q.x - a0.x) * ax + (q.z - a0.z) * az));
  const merged = [];
  for (const t of teeth) {
    const last = merged[merged.length - 1];
    if (last && Math.hypot(t.x - last.x, t.z - last.z) < 45) { if (t.h > last.h) merged[merged.length - 1] = t; continue; }
    merged.push(t);
  }
  teeth = merged;
  // cumulative distance along the polyline through the summits
  teeth[0].s = 0;
  for (let i = 1; i < teeth.length; i++) teeth[i].s = teeth[i - 1].s + Math.hypot(teeth[i].x - teeth[i - 1].x, teeth[i].z - teeth[i - 1].z);

  // --- notches: GLO-30 minimum along each segment, bounded by the tower spacing
  const cols = [];
  for (let i = 0; i + 1 < teeth.length; i++) {
    const a = teeth[i], b = teeth[i + 1], gap = b.s - a.s;
    let m = Infinity, mt = 0.5;
    for (let k = 1; k < 20; k++) {
      const t = k / 20, h = notchRef(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (h < m) { m = h; mt = t; }
    }
    const lower = Math.min(a.h, b.h);
    // GLO-30 cols are within ~20 m of the real ones (towers lose 40-95 m): keep them, a bit deeper
    const depth = Math.min(Math.max(lower - (m + 4), 18), Math.max(18, 0.6 * gap));
    // notch sits nearer the lower tower's side, as on the real crest
    const tc = Math.min(0.65, Math.max(0.35, 0.5 * 0.6 + mt * 0.4));
    cols.push({ s: a.s + gap * tc, h: lower - depth, glo: m });
  }
  for (let i = 0; i < teeth.length; i++) teeth[i].p = 2.2 + hash(i * 31 + 5) * 1.0;   // tower roundness

  // crest elevation profile C(s)
  const crest = (s) => {
    const n = teeth.length;
    if (s <= 0) return teeth[0].h - (-s) * 1.3;
    if (s >= teeth[n - 1].s) return teeth[n - 1].h - (s - teeth[n - 1].s) * 1.3;
    let i = 0;
    while (i + 1 < n && teeth[i + 1].s < s) i++;
    const c = cols[i], a = teeth[i], b = teeth[i + 1];
    let h;
    if (s < c.s) h = a.h - (a.h - c.h) * Math.pow((s - a.s) / (c.s - a.s), a.p);
    else h = b.h - (b.h - c.h) * Math.pow((b.s - s) / (b.s - c.s), b.p);
    return h + vnoise(s / 18, 3) * 5 + vnoise(s / 9, 9) * 2.2;   // broken rock along the edge
  };

  // straight-line envelope through the tower summits (C <= envelope; equal at the towers)
  const envelope = (s) => {
    const n = teeth.length;
    if (s <= 0) return teeth[0].h - (-s) * 1.3;
    if (s >= teeth[n - 1].s) return teeth[n - 1].h - (s - teeth[n - 1].s) * 1.3;
    let i = 0;
    while (i + 1 < n && teeth[i + 1].s < s) i++;
    const a = teeth[i], b = teeth[i + 1], t = (s - a.s) / (b.s - a.s);
    return a.h + (b.h - a.h) * t + vnoise(s / 18, 3) * 5 + vnoise(s / 9, 9) * 2.2;
  };
  // GLO-30 along the crest polyline, tabulated every 2 m
  const sEnd0 = teeth[teeth.length - 1].s, TAB = 2, M0 = 200;
  const tab = new Float32Array(Math.ceil((sEnd0 + 2 * M0) / TAB) + 2);
  for (let k = 0; k < tab.length; k++) {
    const sv = -M0 + k * TAB;
    let i = 0;
    while (i + 2 < teeth.length && teeth[i + 1].s < sv) i++;
    const a = teeth[i], b = teeth[i + 1], t = (sv - a.s) / (b.s - a.s);
    tab[k] = base(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
  }
  const crestBase = (s) => {
    const g = Math.min(tab.length - 1.001, Math.max(0, (s + M0) / TAB)), k = Math.floor(g), f = g - k;
    return tab[k] * (1 - f) + tab[k + 1] * f;
  };

  // --- patch grid, snapped to the hero mesh lattice
  const R = STRIP + FEATHER + 2 * CREST_SP;
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const t of teeth) { x0 = Math.min(x0, t.x); z0 = Math.min(z0, t.z); x1 = Math.max(x1, t.x); z1 = Math.max(z1, t.z); }
  x0 = HERO_ORIGIN[0] + Math.floor((x0 - R - END_FADE - HERO_ORIGIN[0]) / CREST_SP) * CREST_SP;
  z0 = HERO_ORIGIN[1] + Math.floor((z0 - R - END_FADE - HERO_ORIGIN[1]) / CREST_SP) * CREST_SP;
  const W = Math.ceil((x1 + R + END_FADE - x0) / CREST_SP) + 1;
  const Hh = Math.ceil((z1 + R + END_FADE - z0) / CREST_SP) + 1;
  const res = new Float32Array(W * Hh);
  const sEnd = teeth[teeth.length - 1].s;
  // pinnacles: the real crest is a row of jagged spires, not smooth domes. Spires every
  // 10-22 m along the crest (taller on the towers, smaller in the notches), plus gendarmes
  // on the buttresses of the faces (mostly the Lecco side).
  const pins = [];
  let seed = 1;
  const rnd = () => hash(seed++ * 2654435761);
  for (let sp = -40; sp < sEnd + 40; sp += 10 + rnd() * 12) {
    const onTower = 1 - Math.min(1, (envelope(sp) - crest(sp)) / 40);   // 1 on a tower, 0 in a notch
    pins.push({ s: sp, d: (rnd() - 0.5) * 10, h: (3 + rnd() * 11) * (0.45 + 0.55 * onTower), w: 6 + rnd() * 6 });
  }
  for (let sp = -20; sp < sEnd + 20; sp += 16 + rnd() * 20) {
    const side = rnd() < 0.7 ? 1 : -1;
    pins.push({ s: sp, d: side * (14 + rnd() * 70), h: 5 + rnd() * 12, w: 8 + rnd() * 8 });
  }
  pins.sort((a, b) => a.s - b.s);
  const spire = (s, d) => {
    let sum = 0;
    let lo = 0, hi = pins.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (pins[m].s < s - 20) lo = m + 1; else hi = m; }
    for (let k = lo; k < pins.length && pins[k].s < s + 20; k++) {
      const q = pins[k];
      const r = Math.hypot(s - q.s, (d - q.d) * 0.8) / q.w;
      if (r < 1) sum = Math.max(sum, q.h * Math.pow(1 - r, 1.4));
    }
    return sum;
  };
  let maxUp = 0, maxDown = 0;
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const x = x0 + i * CREST_SP, z = z0 + j * CREST_SP;
    // nearest point on the polyline: along-crest s, signed distance d (> 0 = west / Lecco side)
    let best = Infinity, s = 0, d = 0;
    for (let k = 0; k + 1 < teeth.length; k++) {
      const a = teeth[k], b = teeth[k + 1];
      const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz);
      let t = ((x - a.x) * dx + (z - a.z) * dz) / (L * L);
      const tc = Math.min(1, Math.max(0, t));
      const px = a.x + dx * tc, pz = a.z + dz * tc;
      const dist = Math.hypot(x - px, z - pz);
      if (dist < best) {
        best = dist;
        // beyond the ends the along-crest coordinate keeps running (end fade)
        const tt = (k === 0 && t < 0) || (k === teeth.length - 2 && t > 1) ? t : tc;
        s = a.s + tt * L;
        d = (dx * (z - a.z) - dz * (x - a.x)) / L;
      }
    }
    const ad = Math.abs(d);
    if (ad > STRIP + FEATHER) continue;
    const hb = base(x, z);
    // Face model: hb (GLO-30) + tower uplift that decays fast across the crest (steep tower
    // walls) + notch carving that decays slowly (couloirs running down from every notch,
    // leaving buttresses below the towers) + vertical ribs.
    const west = d > 0;
    // couloirs wander a little on their way down
    const sw = s + vnoise(ad / 55 + (west ? 0 : 40), 23) * 9 * smooth(10, 60, ad);
    const env = envelope(sw), C = crest(sw);
    const up = envelope(s) - crestBase(s);                 // uplift of the crest line (>= ~0)
    const Lt = west ? 42 : 24, Ln = west ? 230 : 120;
    const top = Math.sqrt(d * d + 36) - 6;                 // rounded crest edge
    let F = hb + up * Math.exp(-top / Lt) + (C - env) * Math.exp(-ad / Ln);
    // rock: blocky multi-scale relief, fractures and ribs elongated down the faces (noise in
    // crest coordinates, stretched 3x across the crest), strongest on the towers
    const rockW = Math.exp(-ad / 160);
    const dd = d / 3;
    let rough = vnoise2(sw / 30, dd / 30, 51) * 7 + vnoise2(sw / 14, dd / 14, 53) * 3.5;
    rough -= Math.abs(vnoise2(sw / 9, dd / 9, 55)) * 4 + Math.abs(vnoise2(sw / 8, d / 12, 57)) * 1.6;
    F += rough * rockW * smooth(0, 6, ad + 3);
    // vertical ribs and small gullies on the faces
    const rib = vnoise(sw / 17, 41) * 0.65 + vnoise(sw / 7, 43) * 0.35;
    F += rib * 6 * smooth(5, 25, ad) * Math.exp(-ad / 220);
    F += spire(s, d);
    F = Math.max(F, hb - LOWER_MAX - 30);                  // never dig absurd pits into the data
    const fade = (1 - smooth(STRIP, STRIP + FEATHER, ad)) * smooth(-END_FADE, 0, s) * (1 - smooth(sEnd, sEnd + END_FADE, s));
    const r0 = (F - hb) * fade;
    res[j * W + i] = r0;
    maxUp = Math.max(maxUp, r0); maxDown = Math.min(maxDown, r0);
  }

  // --- quantise + planar predictor
  const q = new Int16Array(W * Hh);
  for (let s = 0; s < W * Hh; s++) q[s] = Math.max(-32768, Math.min(32767, Math.round(res[s] / Q)));
  const bytes = new Uint8Array(W * Hh * 2);
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const s = j * W + i;
    const a = i > 0 ? q[s - 1] : 0, b = j > 0 ? q[s - W] : 0, c = i > 0 && j > 0 ? q[s - W - 1] : 0;
    const v = (q[s] - (a + b - c)) & 0xffff;
    bytes[s] = v >> 8; bytes[W * Hh + s] = v & 255;
  }
  log(`crest patch: ${teeth.length} towers, ${cols.length} notches, grid ${W}x${Hh} @ ${CREST_SP} m, residual ${maxDown.toFixed(0)}..+${maxUp.toFixed(0)} m`);
  for (let i = 0; i < teeth.length; i++) {
    const t = teeth[i];
    log(`    ${t.name.padEnd(24)} ${String(t.h).padStart(4)} m (base ${base(t.x, t.z).toFixed(0)})${cols[i] ? `   notch ${cols[i].h.toFixed(0)} m (GLO-30 min ${cols[i].glo.toFixed(0)})` : ''}`);
  }
  return {
    bytes,
    meta: { origin: [x0, z0], spacing: CREST_SP, w: W, h: Hh, quantum: Q, source: 'procedural (OSM summits + GLO-30 notches)', teeth: teeth.map((t) => ({ name: t.name, x: +t.x.toFixed(1), z: +t.z.toFixed(1), h: t.h })) },
  };
}

/**
 * Real crest detail from the 5 m DTM: residual (fine - base) on the 4 m hero lattice over the
 * whole hero region (terrain.wgsl HERO_MIN..HERO_MAX), feathered to 0 at the region border.
 * @param base (x, z) -> runtime base height (Catmull-Rom of the 12 m grid)
 * @param fine (x, z) -> DTM 5x5 height (NaN where missing)
 */
export function bakeCrestReal(base, fine, log, region) {
  const [X0, Z0] = region.min, [X1, Z1] = region.max, FE = 150;
  const W = Math.round((X1 - X0) / CREST_SP) + 1, Hh = Math.round((Z1 - Z0) / CREST_SP) + 1;
  const res = new Float32Array(W * Hh);
  let maxUp = 0, maxDown = 0, rms = 0;
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const x = X0 + i * CREST_SP, z = Z0 + j * CREST_SP;
    const f = fine(x, z);
    if (Number.isNaN(f)) continue;
    const edge = Math.min(x - X0, X1 - x, z - Z0, Z1 - z);
    const r = (f - base(x, z)) * smooth(0, FE, edge);
    res[j * W + i] = r;
    maxUp = Math.max(maxUp, r); maxDown = Math.min(maxDown, r); rms += r * r;
  }
  const q = new Int16Array(W * Hh);
  for (let s = 0; s < W * Hh; s++) q[s] = Math.max(-32768, Math.min(32767, Math.round(res[s] / Q)));
  const bytes = new Uint8Array(W * Hh * 2);
  for (let j = 0; j < Hh; j++) for (let i = 0; i < W; i++) {
    const s = j * W + i;
    const a = i > 0 ? q[s - 1] : 0, b = j > 0 ? q[s - W] : 0, c = i > 0 && j > 0 ? q[s - W - 1] : 0;
    const v = (q[s] - (a + b - c)) & 0xffff;
    bytes[s] = v >> 8; bytes[W * Hh + s] = v & 255;
  }
  log(`crest patch ${region.name} (DTM 5x5): grid ${W}x${Hh} @ ${CREST_SP} m, residual ${maxDown.toFixed(1)}..+${maxUp.toFixed(1)} m, rms ${Math.sqrt(rms / (W * Hh)).toFixed(2)} m`);
  return { bytes, meta: { name: region.name, origin: [X0, Z0], spacing: CREST_SP, w: W, h: Hh, quantum: Q, source: 'Regione Lombardia DTM 5x5' } };
}

// Hero regions (src/peaks.js HERO_REGIONS) drawn as 256 m tiles with a per-tile level of detail:
//  - each tile is a 64 x 64 grid of 4 m cells, drawn with a vertex step of 1, 2, 4 or 8 cells
//    (4, 8, 16, 32 m);
//  - at startup the geometric error of every step is measured per tile (max height difference
//    between the 4 m surface and the coarser grid), so rugged tiles (the Resegone teeth, the
//    Grignetta spires) keep fine steps far away while gentle slopes go coarse;
//  - every frame the coarsest step whose projected error stays below `tau` pixels is chosen and
//    tiles outside the view frustum are skipped;
//  - edges shared with a coarser neighbour are stitched in the vertex shader (vsHero snaps the
//    edge vertices to the neighbour's lattice), so there are no cracks.
// All per-frame work is allocation-free (preallocated typed arrays).
import { HERO_REGIONS } from './peaks.js';
import { groundHeightCubic } from './terrain-data.js';

export const TILE = 64;                  // cells per tile side (4 m cells -> 256 m)
export const STEPS = [1, 2, 4, 8];       // vertex step per LOD (cells)
const CELL = 4;

// index ranges for the four LODs: local vertex id = j * (n + 1) + i, n = TILE / step
export function buildTileIndices() {
  const ranges = [];
  let total = 0;
  for (const s of STEPS) { const n = TILE / s; ranges.push({ first: total, count: n * n * 6 }); total += n * n * 6; }
  const idx = new Uint32Array(total);
  STEPS.forEach((s, k) => {
    const n = TILE / s, V = n + 1;
    let o = ranges[k].first;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const v = j * V + i;
      idx[o++] = v; idx[o++] = v + V; idx[o++] = v + V + 1;
      idx[o++] = v; idx[o++] = v + V + 1; idx[o++] = v + 1;
    }
  });
  return { idx, ranges, verts: STEPS.map((s) => (TILE / s + 1) ** 2) };
}

// Per-tile data: origin, region limits, height range and error per step. Built lazily.
// opts: regions [{min, max}], cell (m), height(x, z), kind (1 hero, 2 far), skip(x0, z0, x1, z1),
// fine (distance below which the finest step is forced), drop (extra depth for the frustum test:
// the earth curvature lowers distant tiles).
export function createHeroTiles(opts = {}) {
  const regions = opts.regions || HERO_REGIONS, CELL = opts.cell || 4, KIND = opts.kind || 1;
  const height = opts.height || groundHeightCubic, FINE = opts.fine ?? 500, DROP = opts.drop || 0;
  const tiles = [];
  let ready = false;
  function init() {
    if (ready) return;
    ready = true;
    for (const r of regions) {
      const W = Math.round((r.max[0] - r.min[0]) / CELL) + 1, H = Math.round((r.max[1] - r.min[1]) / CELL) + 1;
      const h = new Float32Array(W * H);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) h[j * W + i] = height(r.min[0] + i * CELL, r.min[1] + j * CELL);
      const tx = Math.ceil((W - 1) / TILE), tz = Math.ceil((H - 1) / TILE);
      const first = tiles.length;
      for (let b = 0; b < tz; b++) for (let a = 0; a < tx; a++) {
        const i0 = a * TILE, j0 = b * TILE;
        const at = (i, j) => h[Math.min(H - 1, j0 + j) * W + Math.min(W - 1, i0 + i)];
        let lo = Infinity, hi = -Infinity;
        for (let j = 0; j <= TILE; j++) for (let i = 0; i <= TILE; i++) { const v = at(i, j); lo = Math.min(lo, v); hi = Math.max(hi, v); }
        const err = new Float32Array(STEPS.length);
        for (let k = 1; k < STEPS.length; k++) {
          const s = STEPS[k];
          let e = 0;
          for (let j = 0; j <= TILE; j++) for (let i = 0; i <= TILE; i++) {
            const ci = Math.floor(i / s) * s, cj = Math.floor(j / s) * s;
            const ci1 = Math.min(TILE, ci + s), cj1 = Math.min(TILE, cj + s);
            const fx = (i - ci) / s, fz = (j - cj) / s;
            const c = (at(ci, cj) * (1 - fx) + at(ci1, cj) * fx) * (1 - fz) + (at(ci, cj1) * (1 - fx) + at(ci1, cj1) * fx) * fz;
            e = Math.max(e, Math.abs(at(i, j) - c));
          }
          err[k] = Math.max(e, err[k - 1]);
        }
        const x = r.min[0] + i0 * CELL, z = r.min[1] + j0 * CELL;
        const skip = opts.skip ? opts.skip(x, z, Math.min(x + TILE * CELL, r.max[0]), Math.min(z + TILE * CELL, r.max[1])) : false;
        tiles.push({ x, z, maxX: r.max[0], maxZ: r.max[1], lo, hi, err, a, b, tx, tz, first, skip });
      }
    }
    lod = new Uint8Array(tiles.length);
    inst = new Float32Array(tiles.length * 8);
    order = new Uint32Array(tiles.length);
  }
  let lod = null, inst = null, order = null;
  const counts = new Uint32Array(STEPS.length), offsets = new Uint32Array(STEPS.length);
  const planes = new Float32Array(16), cursor = new Uint32Array(STEPS.length);
  const stepOf = (t) => (lod[t] === 255 ? 0 : STEPS[lod[t]]);
  const stats = { tiles: 0, verts: 0, ms: 0 };

  // Fills the instance data grouped by LOD; returns the number of visible tiles.
  // vp: camera-relative view-projection (column-major), cam: {x, y, z}, H: viewport height (px),
  // tanHalf: tan(vertical fov / 2), range: max horizontal distance to a region (m), tau: px.
  function update(vp, cam, H, tanHalf, range, tau, vertsPerLod) {
    counts.fill(0);
    if (range <= 0) { stats.tiles = 0; stats.verts = 0; return 0; }
    init();
    // frustum side planes (left, right, bottom, top) from the matrix rows: row3 +/- row0, row3 +/- row1
    for (let p = 0; p < 4; p++) {
      const r = p < 2 ? 0 : 1, sg = p % 2 === 0 ? 1 : -1;
      for (let c = 0; c < 4; c++) planes[p * 4 + c] = vp[c * 4 + 3] + sg * vp[c * 4 + r];
    }
    const pxPerM = H / (2 * tanHalf);
    // pass 1: LOD of every tile in range (neighbours need it even when culled)
    for (let t = 0; t < tiles.length; t++) {
      const T = tiles[t];
      const x1 = Math.min(T.x + TILE * CELL, T.maxX), z1 = Math.min(T.z + TILE * CELL, T.maxZ);
      const dx = Math.max(T.x - cam.x, 0, cam.x - x1), dz = Math.max(T.z - cam.z, 0, cam.z - z1);
      if (T.skip || dx * dx + dz * dz > range * range) { lod[t] = 255; continue; }
      const dy = Math.max(T.lo - cam.y, 0, cam.y - T.hi);
      const d = Math.max(1, Math.hypot(dx, dz, dy));
      let k = STEPS.length - 1;
      if (d < FINE) k = 0;
      else while (k > 0 && T.err[k] * pxPerM / d > tau) k--;
      lod[t] = k;
    }
    // pass 2: frustum culling, count per LOD
    let vis = 0;
    for (let t = 0; t < tiles.length; t++) {
      if (lod[t] === 255) continue;
      const T = tiles[t];
      const x0 = T.x - cam.x, z0 = T.z - cam.z, x1 = Math.min(T.x + TILE * CELL, T.maxX) - cam.x, z1 = Math.min(T.z + TILE * CELL, T.maxZ) - cam.z;
      const y0 = T.lo - cam.y - 10 - DROP, y1 = T.hi - cam.y + 10;
      let inside = true;
      for (let p = 0; p < 4 && inside; p++) {
        const a = planes[p * 4], b = planes[p * 4 + 1], c = planes[p * 4 + 2], d = planes[p * 4 + 3];
        // the AABB corner furthest along the plane normal
        if (a * (a >= 0 ? x1 : x0) + b * (b >= 0 ? y1 : y0) + c * (c >= 0 ? z1 : z0) + d < 0) inside = false;
      }
      if (!inside) continue;
      order[vis++] = t;
      counts[lod[t]]++;
    }
    let o = 0;
    for (let k = 0; k < STEPS.length; k++) { offsets[k] = o; cursor[k] = o; o += counts[k]; }
    let verts = 0;
    for (let v = 0; v < vis; v++) {
      const t = order[v], T = tiles[t], k = lod[t];
      // neighbour steps (0 = none / out of range): W, E, N, S
      const w = T.a > 0 ? stepOf(t - 1) : 0;
      const e = T.a < T.tx - 1 ? stepOf(t + 1) : 0;
      const n = T.b > 0 ? stepOf(t - T.tx) : 0;
      const so = T.b < T.tz - 1 ? stepOf(t + T.tx) : 0;
      const q = cursor[k]++ * 8;
      inst[q] = T.x; inst[q + 1] = T.z; inst[q + 2] = STEPS[k]; inst[q + 3] = w | (e << 4) | (n << 8) | (so << 12);
      inst[q + 4] = T.maxX; inst[q + 5] = T.maxZ; inst[q + 6] = CELL; inst[q + 7] = KIND;
      verts += vertsPerLod[k];
    }
    stats.tiles = vis; stats.verts = verts;
    return vis;
  }
  return { update, counts, offsets, get inst() { return inst; }, get count() { init(); return tiles.length; }, stats };
}

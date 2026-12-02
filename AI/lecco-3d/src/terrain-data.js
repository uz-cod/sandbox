// Decodes the embedded heightfield (see tools/bake-dem.mjs) and provides CPU-side height
// queries for the camera ground clamp (allocation-free).
import meta from './generated/terrain.json';
import blob from './generated/terrain.bin';
import crestBlob from './generated/crest.bin';
import farMeta from '../data/far/far.json';
import farBlob from '../data/far/far.bin';

export { meta };

export async function loadTerrain() {
  const stream = new Blob([blob]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const payload = new Uint8Array(await new Response(stream).arrayBuffer());
  const N = meta.samples, NN = N * N;
  const heights = new Float32Array(NN);
  const water = new Uint8Array(NN * 4); // rgba8: water fraction, shore distance, built-up, unused
  const land = new Uint8Array(NN * 2);  // rg8: industrial, green (OSM landuse)
  const hasLand = payload.length >= 7 * NN;
  const q = new Uint16Array(NN);
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const s = j * N + i;
      const a = i > 0 ? q[s - 1] : 0, b = j > 0 ? q[s - N] : 0, c = i > 0 && j > 0 ? q[s - N - 1] : 0;
      const r = (payload[s] << 8) | payload[NN + s];
      const v = (r + ((a + b - c) & 0xffff)) & 0xffff;
      q[s] = v;
      heights[s] = meta.hMin + v * meta.hScale;
      water[s * 4] = payload[2 * NN + s];
      water[s * 4 + 1] = payload[3 * NN + s];
      water[s * 4 + 2] = payload[4 * NN + s];
      if (hasLand) { land[s * 2] = payload[5 * NN + s]; land[s * 2 + 1] = payload[6 * NN + s]; }
    }
  }
  terrain.heights = heights;
  const crest = await loadCrest();
  const far = await loadFar();
  return { heights, water, land, crest, far };
}

export const terrain = { heights: null, crest: null, far: null };

// Crest patches (tools/bake-crest.mjs): 4 m residuals added to the base heights, one per
// hero region, concatenated in crest.bin (patch.offset = first sample).
async function loadCrest() {
  const c = meta.crest;
  if (!c || !c.patches.length || !crestBlob.length) return null;
  const stream = new Blob([crestBlob]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const b = new Uint8Array(await new Response(stream).arrayBuffer());
  let total = 0;
  for (const pt of c.patches) total += pt.w * pt.h;
  const res = new Float32Array(total);
  for (const pt of c.patches) {
    const W = pt.w, H = pt.h, n = W * H, o = pt.offset, bo = 2 * o;
    const q = new Int16Array(n);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const s = j * W + i;
      const a = i > 0 ? q[s - 1] : 0, bb = j > 0 ? q[s - W] : 0, cc = i > 0 && j > 0 ? q[s - W - 1] : 0;
      q[s] = ((b[bo + s] << 8) | b[bo + n + s]) + (a + bb - cc);
      res[o + s] = q[s] * pt.quantum;
    }
  }
  terrain.crest = res;
  return res;
}

// Bilinear crest residual (0 outside the patches); mirrors crestLinear() in common.wgsl.
function crestLinear(x, z) {
  const R = terrain.crest;
  if (!R) return 0;
  for (const c of meta.crest.patches) {
    const gx = (x - c.origin[0]) / c.spacing, gz = (z - c.origin[1]) / c.spacing;
    if (gx < 0 || gz < 0 || gx >= c.w - 1 || gz >= c.h - 1) continue;
    const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz, s = c.offset + iz * c.w + ix;
    return (R[s] * (1 - fx) + R[s + 1] * fx) * (1 - fz) + (R[s + c.w] * (1 - fx) + R[s + c.w + 1] * fx) * fz;
  }
  return 0;
}
// Catmull-Rom crest residual; mirrors crestCubic() in common.wgsl.
function crestCubic(x, z) {
  const R = terrain.crest;
  if (!R) return 0;
  for (const c of meta.crest.patches) {
    const W = c.w;
    const gx = (x - c.origin[0]) / c.spacing, gz = (z - c.origin[1]) / c.spacing;
    if (gx < 1 || gz < 1 || gx >= W - 2 || gz >= c.h - 2) continue;
    const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
    let s = c.offset + (iz - 1) * W + ix - 1;
    const r0 = cr(fx, R[s], R[s + 1], R[s + 2], R[s + 3]); s += W;
    const r1 = cr(fx, R[s], R[s + 1], R[s + 2], R[s + 3]); s += W;
    const r2 = cr(fx, R[s], R[s + 1], R[s + 2], R[s + 3]); s += W;
    const r3 = cr(fx, R[s], R[s + 1], R[s + 2], R[s + 3]);
    return cr(fz, r0, r1, r2, r3);
  }
  return 0;
}

// Distant mountains (data/far, tools/bake-far.mjs): 500 m grid, decoded once.
async function loadFar() {
  const stream = new Blob([farBlob]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const b = new Uint8Array(await new Response(stream).arrayBuffer());
  const W = farMeta.w, H = farMeta.h, n = W * H, q = new Uint16Array(n), data = new Float32Array(n);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const s = j * W + i;
    const a = i ? q[s - 1] : 0, bb = j ? q[s - W] : 0, c = i && j ? q[s - W - 1] : 0;
    q[s] = (((b[s] << 8) | b[n + s]) + ((a + bb - c) & 0xffff)) & 0xffff;
    data[s] = q[s] / 10 - 100;
  }
  terrain.far = { ...farMeta, data };
  return terrain.far;
}
// Must match fallbackHeight() in shaders/common.wgsl.
function fallbackHeight(x, z) {
  const F = terrain.far;
  if (!F) return 300;
  const gx = (x - F.origin[0]) / F.spacing, gz = (z - F.origin[1]) / F.spacing;
  const cx = Math.min(F.w - 1.001, Math.max(0, gx)), cz = Math.min(F.h - 1.001, Math.max(0, gz));
  const ix = Math.floor(cx), iz = Math.floor(cz), fx = cx - ix, fz = cz - iz, s = iz * F.w + ix, D = F.data;
  const h = (D[s] * (1 - fx) + D[s + 1] * fx) * (1 - fz) + (D[s + F.w] * (1 - fx) + D[s + F.w + 1] * fx) * fz;
  const out = Math.hypot(Math.max(-gx, gx - (F.w - 1), 0), Math.max(-gz, gz - (F.h - 1), 0));
  return h + (150 - h) * smoothstep(0, 30, out);
}

function smoothstep(a, b, x) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// Bilinear terrain height (mirror + fallback beyond the crop, as in the shader).
export function groundHeight(x, z) {
  const H = terrain.heights;
  const N = meta.samples, maxg = N - 1;
  let gx = (x - meta.origin[0]) / meta.spacing, gz = (z - meta.origin[1]) / meta.spacing;
  const ox = Math.max(-gx, gx - maxg, 0), oz = Math.max(-gz, gz - maxg, 0);
  const d = Math.hypot(ox, oz) * meta.spacing;
  if (gx < 0) gx = -gx; if (gx > maxg) gx = 2 * maxg - gx;
  if (gz < 0) gz = -gz; if (gz > maxg) gz = 2 * maxg - gz;
  gx = Math.min(maxg - 1e-3, Math.max(0, gx)); gz = Math.min(maxg - 1e-3, Math.max(0, gz));
  const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const s = iz * N + ix;
  const h = (H[s] * (1 - fx) + H[s + 1] * fx) * (1 - fz) + (H[s + N] * (1 - fx) + H[s + N + 1] * fx) * fz;
  const t = smoothstep(30, 1200, d);
  return (t > 0 ? h + (fallbackHeight(x, z) - h) * t : h) + crestLinear(x, z);
}

// Catmull-Rom height, identical to heightAt() in common.wgsl inside the crop (used where
// the eye is close to the ground: trail following, building bases). Allocation-free.
function cr(t, p0, p1, p2, p3) {
  const t2 = t * t, t3 = t2 * t;
  return (-0.5 * t3 + t2 - 0.5 * t) * p0 + (1.5 * t3 - 2.5 * t2 + 1) * p1 + (-1.5 * t3 + 2 * t2 + 0.5 * t) * p2 + (0.5 * t3 - 0.5 * t2) * p3;
}
export function groundHeightCubic(x, z) {
  const H = terrain.heights, N = meta.samples, maxg = N - 1;
  const gx = (x - meta.origin[0]) / meta.spacing, gz = (z - meta.origin[1]) / meta.spacing;
  if (gx < 1 || gz < 1 || gx > maxg - 2 || gz > maxg - 2) return groundHeight(x, z);
  const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  let s = (iz - 1) * N + ix - 1;
  const r0 = cr(fx, H[s], H[s + 1], H[s + 2], H[s + 3]); s += N;
  const r1 = cr(fx, H[s], H[s + 1], H[s + 2], H[s + 3]); s += N;
  const r2 = cr(fx, H[s], H[s + 1], H[s + 2], H[s + 3]); s += N;
  const r3 = cr(fx, H[s], H[s + 1], H[s + 2], H[s + 3]);
  return cr(fz, r0, r1, r2, r3) + crestCubic(x, z);
}

export function toLatLon(x, z, out) {
  out[0] = meta.crop.lat - z / meta.metresPerDegree.lat;
  out[1] = meta.crop.lon + x / meta.metresPerDegree.lon;
  return out;
}

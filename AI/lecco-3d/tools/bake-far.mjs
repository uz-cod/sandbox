// Distant mountains around the scene (Alps, Orobie, Prealps): Copernicus GLO-90 tiles
// (data/raw/glo90/, 45-47 N x 7-11 E) resampled on a 250 m grid in the local frame and stored
// as a compact, committed file data/far/far.bin (+ far.json), embedded in the page.
// Each cell keeps a mix of the max and the mean of the 90 m pixels inside it, so summits keep
// their height (silhouettes) without inflating the valleys too much.
//   far.bin = deflate-raw( residual hi plane | residual lo plane ), u16 = (h + 100) * 10,
//   planar predictor (a + b - c).
import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { readGeoTiff } from './tiff.mjs';
import { toLatLon } from './geo.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data/raw/glo90');
const OUT = join(ROOT, 'data/far');
const SP = 250;

export function bakeFar({ quiet = false } = {}) {
  const log = quiet ? () => {} : console.log;
  const tiles = new Map();
  for (const lat of [45, 46]) for (const lon of [7, 8, 9, 10]) {
    const f = join(RAW, `Copernicus_DSM_COG_30_N${lat}_00_E${String(lon).padStart(3, '0')}_00_DEM.tif`);
    if (!existsSync(f)) { log(`far: missing ${f}, skipped`); return null; }
    tiles.set(`${lat},${lon}`, readGeoTiff(f));
  }
  const at = (lat, lon) => {
    const t = tiles.get(`${Math.floor(lat)},${Math.floor(lon)}`);
    if (!t) return NaN;
    const px = Math.min(t.width - 1, Math.max(0, Math.floor((lon - t.lon0) / t.dLon)));
    const py = Math.min(t.height - 1, Math.max(0, Math.floor((t.lat0 - lat) / t.dLat)));
    return t.data[py * t.width + px];
  };
  // grid extent: as much of the tiles as fits (local metres, x east, z south)
  const [x0] = (() => { let x = 0; while (!Number.isNaN(at(...toLatLon(x - SP, 0)))) x -= SP; return [x]; })();
  const [x1] = (() => { let x = 0; while (!Number.isNaN(at(...toLatLon(x + SP, 0)))) x += SP; return [x]; })();
  const [z0] = (() => { let z = 0; while (!Number.isNaN(at(...toLatLon(0, z - SP)))) z -= SP; return [z]; })();
  const [z1] = (() => { let z = 0; while (!Number.isNaN(at(...toLatLon(0, z + SP)))) z += SP; return [z]; })();
  const W = Math.round((x1 - x0) / SP) + 1, H = Math.round((z1 - z0) / SP) + 1;
  const q = new Uint16Array(W * H);
  let hMax = 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const x = x0 + i * SP, z = z0 + j * SP;
    let mx = -1e9, sum = 0, n = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const v = at(...toLatLon(x + a * SP * 0.33, z + b * SP * 0.33));
      if (Number.isNaN(v)) continue;
      mx = Math.max(mx, v); sum += v; n++;
    }
    const h = n ? 0.6 * mx + 0.4 * (sum / n) : 0;
    hMax = Math.max(hMax, h);
    q[j * W + i] = Math.max(0, Math.min(65535, Math.round((h + 100) * 10)));
  }
  const bytes = new Uint8Array(W * H * 2);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const s = j * W + i;
    const a = i ? q[s - 1] : 0, b = j ? q[s - W] : 0, c = i && j ? q[s - W - 1] : 0;
    const r = (q[s] - ((a + b - c) & 0xffff)) & 0xffff;
    bytes[s] = r >> 8; bytes[W * H + s] = r & 255;
  }
  mkdirSync(OUT, { recursive: true });
  const bin = deflateRawSync(bytes, { level: 9 });
  writeFileSync(join(OUT, 'far.bin'), bin);
  writeFileSync(join(OUT, 'far.json'), JSON.stringify({ origin: [x0, z0], spacing: SP, w: W, h: H,
    source: 'Copernicus GLO-90 DEM (45-47 N, 7-11 E), 250 m cells (0.6 max + 0.4 mean)' }));
  log(`far: ${W}x${H} @ ${SP} m, x ${x0 / 1000}..${x1 / 1000} km, z ${z0 / 1000}..${z1 / 1000} km, max ${hMax.toFixed(0)} m, ${(bin.length / 1024).toFixed(0)} KB`);
  return { W, H };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) bakeFar();

// Shared declarations: frame uniforms, heightfield sampling, noise, sky, fog, tonemap.
// World frame: x = east, y = up (metres a.s.l.), z = south. Origin = crop centre.

struct Frame {
  viewProj: mat4x4f,     // camera-relative (rotation + projection, no translation)
  invViewProj: mat4x4f,
  camPos: vec4f,         // xyz camera position, w = time (s)
  sunDir: vec4f,         // xyz unit vector towards the sun
  sunColor: vec4f,       // rgb radiance
  terr: vec4f,           // heightfield origin x, origin z, spacing, samples
  ext: vec4f,            // precomputed-texture region origin x, origin z, size (m), 1/size
  screen: vec4f,         // width, height, 1/width, 1/height
  fog: vec4f,            // density at 200 m, height falloff, exposure, 2 * tan(vertical fov / 2)
  misc: vec4f,           // snow line, relief scale, debug view, unused
  grid: vec4f,           // OSM feature grid: origin x, origin z, cell size, cells per side
  clouds: vec4f,         // random offset x, z, coverage (0 = clear), w = uphill sign of the selected itinerary
  sel: vec4f,            // selected itinerary segment range [x, y), profile cursor x, z
  season: vec4f,         // autumn foliage, winter bareness, meadow dryness, snow on trees (0..1)
  quality: vec4f,        // hero mesh range (m, 0 = off), relief octaves, fine shadows (0/1), vertex feature range (m)
};

@group(0) @binding(0) var<uniform> F: Frame;
@group(0) @binding(1) var heightTex: texture_2d<f32>;

// ---------------------------------------------------------------- hashing / noise
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn hash2(p: vec2f) -> f32 {           // lattice hash in [-1, 1]
  let q = vec2u(vec2i(p) + vec2i(65536));
  return f32(pcg(q.x + pcg(q.y))) * (2.0 / 4294967295.0) - 1.0;
}
// Value noise with analytic derivatives: (value, d/dx, d/dy), value in [-1, 1].
fn noised(p: vec2f) -> vec3f {
  let i = floor(p);
  let f = p - i;
  let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  let a = hash2(i);
  let b = hash2(i + vec2f(1.0, 0.0));
  let c = hash2(i + vec2f(0.0, 1.0));
  let d = hash2(i + vec2f(1.0, 1.0));
  let k1 = b - a; let k2 = c - a; let k4 = a - b - c + d;
  return vec3f(a + k1 * u.x + k2 * u.y + k4 * u.x * u.y,
               du * vec2f(k1 + k4 * u.y, k2 + k4 * u.x));
}
fn noise(p: vec2f) -> f32 { return noised(p).x; }

const ROT = mat2x2f(0.8, -0.6, 0.6, 0.8);

// Ridged-ish fbm for rock/ground micro relief, with derivatives in world units.
// `wl` = wavelength of the first octave (m); `fade` per-octave cut-off by distance.
fn reliefD(xz: vec2f, wl: f32, octaves: i32, dist: f32, fadeK: f32) -> vec3f {
  var p = xz / wl;
  var amp = 1.0;
  var freq = 1.0 / wl;
  var sum = vec3f(0.0);
  var m = mat2x2f(1.0, 0.0, 0.0, 1.0);
  for (var o = 0; o < octaves; o++) {
    let lambda = 1.0 / freq;
    // octave is invisible once a pixel / mesh cell covers ~1/4 of its wavelength
    let k = 1.0 - smoothstep(lambda * fadeK, lambda * 2.0 * fadeK, dist);
    if (k <= 0.0) { break; }
    let n = noised(p);
    sum += vec3f(n.x, transpose(m) * n.yz / wl) * amp * k;   // p = m * xz / wl
    p = ROT * p * 2.03;
    m = ROT * m * 2.03;
    freq *= 2.03;
    amp *= 0.5;
  }
  return sum;
}

// ---------------------------------------------------------------- heightfield
fn hLoad(p: vec2i) -> f32 {
  let n = i32(F.terr.w);
  return textureLoad(heightTex, clamp(p, vec2i(0), vec2i(n - 1)), 0).r;
}
fn catmull(t: f32) -> vec4f {
  let t2 = t * t; let t3 = t2 * t;
  return vec4f(-0.5 * t3 + t2 - 0.5 * t, 1.5 * t3 - 2.5 * t2 + 1.0,
               -1.5 * t3 + 2.0 * t2 + 0.5 * t, 0.5 * t3 - 0.5 * t2);
}
fn gridCubic(g: vec2f) -> f32 {
  let i = floor(g); let f = g - i; let b = vec2i(i) - 1;
  let wx = catmull(f.x); let wy = catmull(f.y);
  var h = 0.0;
  for (var y = 0; y < 4; y++) {
    let r = wx.x * hLoad(b + vec2i(0, y)) + wx.y * hLoad(b + vec2i(1, y))
          + wx.z * hLoad(b + vec2i(2, y)) + wx.w * hLoad(b + vec2i(3, y));
    h += r * wy[y];
  }
  return h;
}
fn gridLinear(g: vec2f) -> f32 {
  let i = floor(g); let f = g - i; let b = vec2i(i);
  return mix(mix(hLoad(b), hLoad(b + vec2i(1, 0)), f.x),
             mix(hLoad(b + vec2i(0, 1)), hLoad(b + vec2i(1, 1)), f.x), f.y);
}

// Beyond the 25 km crop: the distant mountains (data/far: Copernicus GLO-90 on a 500 m grid,
// stored in the height texture below the crest patches; FAR_* injected by renderer.js).
// Mirrored in src/terrain-data.js (fallbackHeight) for the camera ground clamp.
fn fLoad(p: vec2i) -> f32 {
  return textureLoad(heightTex, vec2i(clamp(p.x, 0, FAR_W - 1), clamp(p.y, 0, FAR_H - 1) + FAR_ROW), 0).r;
}
fn fallbackHeight(xz: vec2f) -> f32 {
  if (FAR_W == 0) { return 300.0; }
  let g = (xz - FAR_O) / FAR_SP;
  let i = floor(g); let f = g - i; let b = vec2i(i);
  let h = mix(mix(fLoad(b), fLoad(b + vec2i(1, 0)), f.x), mix(fLoad(b + vec2i(0, 1)), fLoad(b + vec2i(1, 1)), f.x), f.y);
  // beyond the grid: fade to a low plain
  let out = max(max(-g, g - vec2f(f32(FAR_W - 1), f32(FAR_H - 1))), vec2f(0.0));
  return mix(h, 150.0, smoothstep(0.0, 30.0, length(out)));
}

// Returns (grid coords to sample, blend weight towards fallback).
fn edgeMap(xz: vec2f) -> vec3f {
  let n = F.terr.w;
  let maxg = n - 1.0;
  let g = (xz - F.terr.xy) / F.terr.z;
  let outside = max(max(-g, g - maxg), vec2f(0.0));
  let d = length(outside) * F.terr.z;
  var m = select(g, -g, g < vec2f(0.0));
  m = select(m, 2.0 * maxg - m, m > vec2f(maxg));
  m = clamp(m, vec2f(0.0), vec2f(maxg));
  return vec3f(m, smoothstep(30.0, 1200.0, d));
}
// GLO-30 only (no crest patch): the precomputed normals use it, the crest adds its own gradient.
fn heightBase(xz: vec2f) -> f32 {
  let e = edgeMap(xz);
  let h = gridCubic(e.xy);
  if (e.z <= 0.0) { return h; }
  return mix(h, fallbackHeight(xz), e.z);
}
fn heightAt(xz: vec2f) -> f32 { return heightBase(xz) + crestCubic(xz); }
fn heightFast(xz: vec2f) -> f32 {
  let e = edgeMap(xz);
  var h = gridLinear(e.xy);
  if (e.z > 0.0) { h = mix(h, fallbackHeight(xz), e.z); }
  return h + crestLinear(xz);
}

// ---------------------------------------------------------------- crest patches (hero regions)
// 4 m residuals (tools/bake-crest.mjs) stored in the height texture below row `samples`, one
// block of rows per patch. CREST_N, CREST_SP, CREST_RECT (origin x, z, width, height in
// samples) and CREST_ROW (first texture row) are prepended by renderer.js from terrain.json.
struct CrestHit { k: i32, g: vec2f };
fn crestFind(xz: vec2f, border: f32) -> CrestHit {
  var hit = CrestHit(-1, vec2f(0.0));
  for (var k = 0; k < CREST_N; k++) {
    let r = CREST_RECT[k];
    let g = (xz - r.xy) / CREST_SP;
    if (all(g >= vec2f(border)) && g.x < r.z - 1.0 - border && g.y < r.w - 1.0 - border) { hit = CrestHit(k, g); }
  }
  return hit;
}
fn inCrest(xz: vec2f) -> bool { return crestFind(xz, 1.0).k >= 0; }
fn cLoad(k: i32, p: vec2i) -> f32 {
  return textureLoad(heightTex, vec2i(p.x, p.y + CREST_ROW[k]), 0).r;
}
fn crestCubic(xz: vec2f) -> f32 {
  let c = crestFind(xz, 1.0);
  if (c.k < 0) { return 0.0; }
  let i = floor(c.g); let f = c.g - i; let b = vec2i(i) - 1;
  let wx = catmull(f.x); let wy = catmull(f.y);
  var h = 0.0;
  for (var y = 0; y < 4; y++) {
    let r = wx.x * cLoad(c.k, b + vec2i(0, y)) + wx.y * cLoad(c.k, b + vec2i(1, y))
          + wx.z * cLoad(c.k, b + vec2i(2, y)) + wx.w * cLoad(c.k, b + vec2i(3, y));
    h += r * wy[y];
  }
  return h;
}
fn crestLinear(xz: vec2f) -> f32 {
  let c = crestFind(xz, 0.0);
  if (c.k < 0) { return 0.0; }
  let i = floor(c.g); let f = c.g - i; let b = vec2i(i);
  return mix(mix(cLoad(c.k, b), cLoad(c.k, b + vec2i(1, 0)), f.x),
             mix(cLoad(c.k, b + vec2i(0, 1)), cLoad(c.k, b + vec2i(1, 1)), f.x), f.y);
}
// Gradient (dh/dx, dh/dz) of the crest residual, central differences over one cell.
fn crestGrad(xz: vec2f) -> vec2f {
  if (!inCrest(xz)) { return vec2f(0.0); }
  let e = CREST_SP * 0.5;
  return vec2f(crestLinear(xz + vec2f(e, 0.0)) - crestLinear(xz - vec2f(e, 0.0)),
               crestLinear(xz + vec2f(0.0, e)) - crestLinear(xz - vec2f(0.0, e))) / (2.0 * e);
}

// ---------------------------------------------------------------- sky / fog / tonemap
fn skyRadiance(d: vec3f) -> vec3f {
  let L = F.sunDir.xyz;
  let y = max(d.y, 0.0);
  let sunH = clamp(L.y, 0.0, 1.0);
  let zenith = vec3f(0.10, 0.24, 0.58) * (0.4 + 0.6 * sunH);
  let horizon = vec3f(0.58, 0.68, 0.82) * (0.5 + 0.5 * sunH);
  var c = mix(horizon, zenith, pow(y, 0.42));
  let mu = max(dot(d, L), 0.0);
  // low sun: warm band along the horizon, strongest towards the sun
  let low = 1.0 - smoothstep(0.02, 0.35, L.y);
  c = mix(c, vec3f(1.0, 0.55, 0.30) * (0.55 + 0.6 * pow(mu, 3.0)), low * exp(-y * 7.0) * (0.08 + 0.8 * pow(mu, 4.0)));
  // dusk: the sky away from the sun turns a deeper, cooler blue and dims
  c *= mix(vec3f(1.0), vec3f(0.55, 0.62, 0.85), low * (1.0 - pow(mu, 2.0)) * 0.8);
  c += F.sunColor.rgb * (0.025 * pow(mu, 6.0) + 0.12 * pow(mu, 48.0));
  // slightly warmer, denser band right at the horizon
  c = mix(c, horizon * vec3f(1.05, 1.0, 0.95), exp(-y * 18.0) * 0.5);
  if (d.y < 0.0) { c = mix(c, horizon * 0.75, smoothstep(0.0, 0.25, -d.y)); }
  return c * 1.6;
}

// Analytic exponential height fog along the camera->p segment (aerial perspective).
fn applyFog(col: vec3f, p: vec3f) -> vec3f {
  let cam = F.camPos.xyz;
  let rd = p - cam;
  let dist = length(rd);
  let dir = rd / max(dist, 1e-3);
  let a = F.fog.x; let b = F.fog.y;
  let dy = rd.y;
  var opt = a * exp(-b * (cam.y - 200.0)) * dist;
  if (abs(dy) > 0.5) { opt *= (1.0 - exp(-b * dy)) / (b * dy); }
  let T = exp(-opt * vec3f(0.85, 1.0, 1.25));
  let fogDir = normalize(vec3f(dir.x, max(dir.y, 0.0) * 0.4 + 0.015, dir.z));
  var fc = skyRadiance(fogDir);
  fc += F.sunColor.rgb * 0.06 * pow(max(dot(dir, F.sunDir.xyz), 0.0), 8.0);
  return col * T + fc * (1.0 - T);
}

// AgX (Troy Sobotka's look, polynomial fit by B. Wrensch): keeps saturated alpenglow orange from
// skewing to yellow / white the way per-channel ACES fits do.
fn agxCurve(x: vec3f) -> vec3f {
  let x2 = x * x; let x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
fn agx(c: vec3f) -> vec3f {
  let inset = mat3x3f(0.842479062253094, 0.0423282422610123, 0.0423756549057051,
                      0.0784335999999992, 0.878468636469772, 0.0784336,
                      0.0792237451477643, 0.0791661274605434, 0.879142973793104);
  let outset = mat3x3f(1.19687900512017, -0.0528968517574562, -0.0529716355144438,
                       -0.0980208811401368, 1.15190312990417, -0.0980434501171241,
                       -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
  let minEv = -12.47393; let maxEv = 4.026069;
  var v = inset * c;
  v = clamp(log2(max(v, vec3f(1e-10))), vec3f(minEv), vec3f(maxEv));
  v = agxCurve((v - minEv) / (maxEv - minEv));
  // "punchy" look (ASC CDL power 1.35, saturation 1.4): contrast and colour back
  v = pow(max(v, vec3f(0.0)), vec3f(1.35));
  let l = dot(v, vec3f(0.2126, 0.7152, 0.0722));
  v = l + (v - l) * 1.4;
  v = outset * v;
  return pow(clamp(v, vec3f(0.0), vec3f(1.0)), vec3f(2.2));     // back to linear for the sRGB encode
}

fn tonemap(c: vec3f, fragXY: vec2f) -> vec4f {
  let t = agx(c * F.fog.z * 1.25);
  let srgb = select(1.055 * pow(t, vec3f(1.0 / 2.4)) - 0.055, t * 12.92, t <= vec3f(0.0031308));
  // blue-noise-ish dither against sky banding
  let n = fract(52.9829189 * fract(dot(fragXY, vec2f(0.06711056, 0.00583715))));
  return vec4f(srgb + (n - 0.5) / 255.0, 1.0);
}

// ---------------------------------------------------------------- vegetation zones
fn cliffNoise(p: vec3f, n: vec3f, s: f32) -> f32 {
  // project onto the cliff plane so vertical faces are not smeared
  let t = normalize(vec2f(-n.z, n.x) + vec2f(1e-4, 0.0));
  let uvCliff = vec2f(dot(p.xz, t), p.y);
  return mix(noise(p.xz / s), noise(uvCliff / s), smoothstep(0.85, 0.55, n.y));
}

// Shared by the terrain material and the tree scatter (keep in sync = one function).
// Returns (forest weight, rock weight, snow weight) on the smooth base normal nb.
fn zoneWeights(p: vec3f, nb: vec3f, curv: f32) -> vec3f {
  let h = p.y;
  let n1 = noise(p.xz / 230.0);
  let n2 = noise(p.xz / 61.0 + 17.0);
  let n3 = cliffNoise(p, nb, 9.0);
  let northness = -nb.z;
  let slope = 1.0 - nb.y;
  let rockW = smoothstep(0.21, 0.36, slope + n1 * 0.05 + n3 * 0.05 - max(curv, 0.0) * 0.03 + max(-curv, 0.0) * 0.02);
  let treeLine = 1500.0 + n1 * 150.0 - northness * 50.0;
  var forestW = 1.0 - smoothstep(treeLine - 90.0, treeLine + 60.0, h + n3 * 50.0);
  forestW *= smoothstep(0.03, 0.10, slope + n2 * 0.04) * smoothstep(-0.25, 0.2, n1 + n2 * 0.5 + 0.3);
  let snowLine = F.misc.x - northness * 250.0 + n1 * 120.0;
  var snowW = smoothstep(-0.15, 0.25, (h - snowLine) / 250.0 + curv * 0.12 + n2 * 0.35 + noise(p.xz / 17.0) * 0.2);
  snowW *= 1.0 - smoothstep(0.30, 0.50, slope - max(curv, 0.0) * 0.05);
  // high Alps: snow and glaciers all year (except on the steepest faces)
  snowW = max(snowW, smoothstep(2750.0, 3200.0, h + n1 * 150.0) * (1.0 - smoothstep(0.32, 0.5, slope)));
  return vec3f(forestW, rockW, snowW);
}

// Built-up areas: m = baked OSM-derived mask (density of town footways, steps, restaurants),
// limited to reasonably flat ground. Shared by terrain shading and the house scatter.
fn urbanWeight(p: vec3f, nb: vec3f, m: f32) -> f32 {
  let flat = smoothstep(0.78, 0.92, nb.y);
  return m * flat;
}
// Inside towns, from the OSM landuse masks (land texture: r = industrial, g = green):
// parks / gardens / pitches stay open (lawns, park trees), industrial estates get large sheds.
fn parkWeight(g: f32) -> f32 { return smoothstep(0.3, 0.6, g); }
fn industryWeight(ind: f32, nby: f32) -> f32 { return smoothstep(0.35, 0.6, ind) * smoothstep(0.85, 0.95, nby); }

// ---------------------------------------------------------------- clouds
// One layer of drifting cumulus at CLOUD_H, density from a seeded fbm (a new sky every load).
const CLOUD_H: f32 = 3200.0;
fn cloudDensity(xz: vec2f) -> f32 {
  if (F.clouds.z <= 0.0) { return 0.0; }
  var p = (xz + F.clouds.xy) / 1300.0;                     // static clouds: no drift
  var v = 0.0;
  var a = 0.5;
  for (var o = 0; o < 5; o++) {
    v += noise(p) * a;
    p = ROT * p * 2.1;
    a *= 0.5;
  }
  // fbm sits mostly in 0.3..0.7: coverage moves a narrow threshold -> separate cumulus with crisp edges
  let th = 0.66 - F.clouds.z * 0.28;
  return smoothstep(th, th + 0.07, v * 0.5 + 0.5);
}
// Fraction of sunlight that gets through the cloud layer above p.
fn cloudShadow(p: vec3f) -> f32 {
  let L = F.sunDir.xyz;
  if (F.clouds.z <= 0.0 || L.y <= 0.02 || p.y > CLOUD_H) { return 1.0; }
  let q = p.xz + L.xz / L.y * (CLOUD_H - p.y);
  return 1.0 - 0.7 * cloudDensity(q);
}

// Share of conifers (spruce / fir) vs broadleaf (beech / chestnut): higher up, north faces, noise.
fn coniferShare(xz: vec2f, h: f32, northness: f32) -> f32 {
  return smoothstep(850.0, 1450.0, h) * 0.75 + northness * 0.2 + noise(xz / 180.0) * 0.25;
}

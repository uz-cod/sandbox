// Terrain: nested geometry clipmap rings with CDLOD-style geomorphing, Catmull-Rom
// heightfield, procedural micro relief, slope/altitude materials, lake shading.

struct Level {
  origin: vec2f,     // world xz of grid vertex (0,0)
  spacing: f32,
  morphStart: f32,   // Chebyshev distance from camera where morphing starts / ends
  morphEnd: f32,
  _pad0: f32, _pad1: f32, _pad2: f32,
};

@group(0) @binding(2) var<storage, read> levels: array<Level>;
@group(0) @binding(3) var normalTex: texture_2d<f32>;   // (n.x, n.z, curvature, h) over ext
@group(0) @binding(4) var shadeTex: texture_2d<f32>;    // (sun vis, ao, sky view) over ext
@group(0) @binding(5) var waterTex: texture_2d<f32>;    // (water fraction, shore distance) over crop
@group(0) @binding(6) var linSamp: sampler;
@group(0) @binding(12) var landTex: texture_2d<f32>;   // (industrial, green) over crop
const GRID: u32 = 128u;
const RELIEF_WL: f32 = 56.0;
const RESEGONE_XZ = vec2f(5340.0, 2945.0);   // Punta Cermenati (baked summit)   // wavelength of the first micro-relief octave (m)

struct VSOut {
  @builtin(position) pos: vec4f,
  @location(0) world: vec3f,
  @location(1) baseH: f32,
  @location(2) @interpolate(flat) hero: f32,
};

// HERO REGIONS — the Resegone and the Grigne get their own fine mesh (4 m) beyond HERO_R0 from the camera,
// where the clipmap rings would be coarser and would erase the teeth (100 m cells at 6 km).
// HERO_N, HERO_RECT (min x, z, max x, z) and HERO_COLS are prepended by renderer.js (src/peaks.js).
const HERO_SP: f32 = 4.0;          // = CREST_SP: vertices sit on the crest patch samples
const HERO_R0: f32 = 260.0;
const FAR_IN: f32 = 900.0;         // far tiles draw from this far beyond the crop edge        // clipmap level spacing exceeds 4-6 m beyond ~250 m
fn inHero(xz: vec2f) -> bool {
  var r = false;
  for (var k = 0; k < HERO_N; k++) {
    let b = HERO_RECT[k];
    let d = max(max(b.xy - F.camPos.xz, F.camPos.xz - b.zw), vec2f(0.0));
    r = r || (all(xz >= b.xy) && all(xz <= b.zw) && dot(d, d) < F.quality.x * F.quality.x);   // quality.x: hero range (renderer.js)
  }
  return r;
}

fn extUV(xz: vec2f) -> vec2f { return (xz - F.ext.xy) * F.ext.w; }
fn waterUV(xz: vec2f) -> vec2f { return ((xz - F.terr.xy) / F.terr.z + 0.5) / F.terr.w; }
fn insideUnit(uv: vec2f) -> bool { return all(uv >= vec2f(0.0)) && all(uv <= vec2f(1.0)); }

fn waterAt(xz: vec2f) -> vec2f { return waterUrbanAt(xz).rg; }
fn landAt(xz: vec2f) -> vec2f {
  let uv = waterUV(xz);
  if (!insideUnit(uv)) { return vec2f(0.0); }
  return textureSampleLevel(landTex, linSamp, uv, 0.0).rg;
}
fn waterUrbanAt(xz: vec2f) -> vec3f {
  let uv = waterUV(xz);
  if (!insideUnit(uv)) { return vec3f(0.0); }
  return textureSampleLevel(waterTex, linSamp, uv, 0.0).rgb;
}

// Rockiness drives micro-relief amplitude (steep limestone vs. soft meadows).
fn rockiness(ny: f32, curv: f32) -> f32 {
  return smoothstep(0.80, 0.62, ny + min(curv, 0.0) * 0.04);
}
fn reliefAmp(rock: f32, water: f32) -> f32 {
  return mix(1.2, 7.0, rock) * (1.0 - smoothstep(0.05, 0.4, water));
}

@vertex
fn vsTerrain(@builtin(vertex_index) vid: u32, @builtin(instance_index) li: u32) -> VSOut {
  let L = levels[li];
  let gi = vec2f(f32(vid % (GRID + 1u)), f32(vid / (GRID + 1u)));
  var xz = L.origin + gi * L.spacing;
  let cam = F.camPos.xz;
  let cheb = max(abs(xz.x - cam.x), abs(xz.y - cam.y));
  let morph = clamp((cheb - L.morphStart) / (L.morphEnd - L.morphStart), 0.0, 1.0);
  // odd vertices slide onto their even neighbour -> exactly the next coarser grid
  let gm = gi - fract(gi * 0.5) * 2.0 * morph;
  xz = L.origin + gm * L.spacing;

  var o = terrainVertex(xz, L.spacing < 17.0);
  o.hero = 0.0;
  return o;
}

@vertex
fn vsHero(@builtin(vertex_index) vid: u32, @location(0) tile: vec4f, @location(1) lim: vec4f) -> VSOut {
  // tile of 64 x 64 cells (4 m) drawn with a vertex step of `tile.z` cells (src/hero-tiles.js)
  let step = u32(tile.z);
  let n = 64u / step;
  let i = vid % (n + 1u);
  let j = vid / (n + 1u);
  var ci = i * step;
  var cj = j * step;
  // stitching: on an edge shared with a coarser neighbour, snap to the neighbour's vertices
  let nb = u32(tile.w);
  let sW = nb & 15u; let sE = (nb >> 4u) & 15u; let sN = (nb >> 8u) & 15u; let sS = (nb >> 12u) & 15u;
  if (i == 0u && sW > step) { cj = (cj + sW / 2u) / sW * sW; }
  if (i == n && sE > step) { cj = (cj + sE / 2u) / sE * sE; }
  if (j == 0u && sN > step) { ci = (ci + sN / 2u) / sN * sN; }
  if (j == n && sS > step) { ci = (ci + sS / 2u) / sS * sS; }
  let xz = min(tile.xy + vec2f(f32(ci), f32(cj)) * lim.z, lim.xy);   // partial tiles at the region edge; lim.z = cell (m)
  var o = terrainVertex(xz, false);
  o.hero = lim.w;                                                      // 1 hero region, 2 distant mountains
  return o;
}

// Base normal from the precomputed (GLO-30) normal (x, z) plus the crest patch gradient.
fn withCrest(nxz: vec2f, xz: vec2f) -> vec3f {
  let ny = sqrt(max(0.0, 1.0 - dot(nxz, nxz)));
  if (!inCrest(xz)) { return vec3f(nxz.x, ny, nxz.y); }
  let g = -nxz / max(ny, 0.05) + crestGrad(xz);
  return normalize(vec3f(-g.x, 1.0, -g.y));
}

// Towers shadowing each other at full patch resolution (short march, crest region only).
fn crestSunVis(p: vec3f) -> f32 {
  if ((u32(F.quality.z) & 1u) == 0u || !inCrest(p.xz)) { return 1.0; }
  let L = F.sunDir.xyz;
  let lxz = max(length(L.xz), 1e-4);
  let sdir = L.xz / lxz;
  let tanE = L.y / lxz;
  // reference height from the same (bilinear) function the march samples: the rendered surface
  // (cubic + micro relief) would self-shadow in every hollow
  let h0 = heightFast(p.xz) + 1.5;
  var vis = 1.0;
  var t = 4.0;
  for (var k = 0; k < 9; k++) {
    let margin = (h0 + t * tanE - heightFast(p.xz + sdir * t)) / t;
    vis = min(vis, clamp(0.5 + margin / 0.08, 0.0, 1.0));
    t *= 1.45;
  }
  return vis;
}

fn terrainVertex(xz: vec2f, fineFeatures: bool) -> VSOut {
  var h = heightAt(xz);
  var disp = 0.0;
  let uv = extUV(xz);
  if (insideUnit(uv)) {
    let ns = textureSampleLevel(normalTex, linSamp, uv, 0.0);
    let ny = withCrest(ns.xy, xz).y;
    let d3 = distance(vec3f(xz.x, h, xz.y), F.camPos.xyz);
    disp = reliefD(xz, RELIEF_WL, 4, d3, 12.0).x * reliefAmp(rockiness(ny, ns.z), waterAt(xz).r) * F.misc.y;
    if (d3 < F.quality.w) {
      let ft = features(xz, fineFeatures);
      h = mix(h, ft.padH, ft.padW);                       // building / cross pads
      let trailW = 1.0 - smoothstep(0.0, 1.5, ft.edge);   // trails are smooth, slightly sunk
      // watercourses: smooth bed sunk below the banks (deeper for wider ones)
      let bedW = 1.0 - smoothstep(-ft.rHalf * 0.4, 1.5, ft.rEdge);
      disp *= 1.0 - max(max(ft.padW, trailW), bedW);
      h -= 0.15 * trailW + clamp(ft.rHalf * 0.3, 0.2, 1.5) * bedW;
    }
  }
  // earth curvature (with standard refraction, R_eff = 7/6 R): the distant Alps sink below the
  // straight horizon line by d^2 / 2R_eff (~1.5 km at 150 km)
  let dc = distance(xz, F.camPos.xz);
  let world = vec3f(xz.x, h + disp - dc * dc / (2.0 * 7.43e6), xz.y);
  var o: VSOut;
  o.pos = F.viewProj * vec4f(world - F.camPos.xyz, 1.0);
  o.world = world;
  o.baseH = h;
  return o;
}

// ---------------------------------------------------------------- materials
struct Surf { albedo: vec3f, snow: f32, occl: f32, dbg: vec3f };

// Zones are chosen on the smooth base normal `nb` (stable), detail on the lit normal `n`.
fn material(p: vec3f, nb: vec3f, n: vec3f, curv: f32, relief: f32, dist: f32) -> Surf {
  let h = p.y;
  let near = 1.0 - smoothstep(40.0, 260.0, dist);       // fine albedo detail range
  let mid = 1.0 - smoothstep(300.0, 2500.0, dist);
  let n1 = noise(p.xz / 230.0);
  let n2 = noise(p.xz / 61.0 + 17.0);
  let n3 = cliffNoise(p, nb, 9.0);
  let n4 = cliffNoise(p, nb, 2.3) * mid;
  let n5 = noise(p.xz / 0.7 + 3.0) * near;
  let northness = -nb.z;
  let slope = 1.0 - nb.y;

  // --- limestone / dolomite: pale grey, warm stains, strata bands
  // strata bands fade out before they alias
  // bedding: on the Resegone the strata dip ~22° to the south (reference photo from Lecco: the
  // ledges cross the west face descending to the right); elsewhere they are near horizontal
  let rese = exp(-dot(p.xz - RESEGONE_XZ, p.xz - RESEGONE_XZ) / (2.0 * 2600.0 * 2600.0));
  let bed = p.y + p.z * 0.40 * rese;
  let strata = mix(0.5, sin(bed * 0.55 + n2 * 3.0 + n3 * 1.5) * 0.5 + 0.5, 1.0 - smoothstep(400.0, 2500.0, dist));
  var rock = mix(vec3f(0.17, 0.165, 0.155), vec3f(0.31, 0.30, 0.28), strata * 0.5 + n3 * 0.25 + 0.2);
  // vertical water / lichen streaks on cliffs
  let tc = normalize(vec2f(-nb.z, nb.x) + vec2f(1e-4, 0.0));
  let streak = noise(vec2f(dot(p.xz, tc) / 6.0, p.y / 90.0)) * 0.6 * (1.0 - smoothstep(1500.0, 5000.0, dist)) + noise(vec2f(dot(p.xz, tc) / 2.2, p.y / 30.0)) * 0.4 * (1.0 - smoothstep(150.0, 700.0, dist));
  rock *= mix(1.0, 0.55 + 0.55 * smoothstep(-0.6, 0.6, streak), smoothstep(0.7, 0.45, nb.y));
  rock = mix(rock, vec3f(0.33, 0.28, 0.22), smoothstep(0.3, 0.8, n2) * 0.35);
  rock = mix(rock, vec3f(0.20, 0.21, 0.19), smoothstep(0.35, 0.8, -n3) * 0.4);   // lichen / wet streaks
  rock *= 0.82 + 0.2 * n4 + 0.12 * n5;

  // --- meadows: green / dry patches, multi-scale grain near the camera
  let dry = smoothstep(-0.1, 0.6, noise(p.xz / 14.0) * 0.6 + n2 * 0.4 + smoothstep(1300.0, 1900.0, h) * 0.4 - northness * 0.2);
  let lush = mix(vec3f(0.09, 0.125, 0.045), vec3f(0.125, 0.15, 0.06), n2 * 0.5 + 0.5);
  let dried = vec3f(0.15, 0.145, 0.075);
  var grass = mix(lush, dried, clamp(dry * 0.5 + F.season.z * 0.55, 0.0, 1.0));
  grass = mix(grass, vec3f(0.17, 0.15, 0.10), F.season.y * 0.6);              // winter: faded meadows
  grass *= 0.8 + 0.22 * n4 + 0.25 * n5 + 0.15 * noise(p.xz / 3.1) * mid;

  // --- forest canopy (DSM already includes tree height): crowns with dark gaps
  let crowns = max(noise(p.xz / 4.6), noise(ROT * p.xz / 3.3 + 7.0));
  let gap = mix(0.75, smoothstep(-0.45, 0.45, crowns), mid);
  let forestTone = noise(p.xz / 23.0) * 0.5 + 0.5;
  var forest = mix(vec3f(0.020, 0.036, 0.015), vec3f(0.045, 0.060, 0.024), forestTone);
  forest = mix(forest, vec3f(0.040, 0.042, 0.022), smoothstep(0.2, 0.7, n1) * 0.5);   // conifer / beech mix
  // seasons: broadleaf share turns orange / brown in autumn, bare grey-brown in winter
  let broad = 1.0 - smoothstep(0.35, 0.55, coniferShare(p.xz, h, northness));
  let autumnCol = mix(vec3f(0.30, 0.12, 0.03), vec3f(0.36, 0.22, 0.05), noise(p.xz / 37.0) * 0.5 + 0.5);
  forest = mix(forest, autumnCol * 0.75, broad * F.season.x * smoothstep(-0.2, 0.3, noise(p.xz / 120.0) + 0.3));
  forest = mix(forest, vec3f(0.12, 0.10, 0.085), broad * F.season.y);
  forest *= mix(0.25, 1.2, gap);

  // --- weights
  let zw = zoneWeights(p, nb, curv);
  let rockW = zw.y;
  // limestone outcrops poking through meadows where the micro relief is high
  let outcrop = smoothstep(0.55, 0.85, relief * 0.35 + n3 * 0.35 + 0.35) * smoothstep(0.05, 0.16, slope) * smoothstep(700.0, 1100.0, h);
  let forestW = zw.x;
  // snow (late spring): patchy, lingering in gullies and on north faces
  let snowW = zw.z;

  var c = mix(grass, forest, forestW);
  c = mix(c, rock, max(rockW, outcrop * (1.0 - forestW)));
  let snowCol = vec3f(0.72, 0.75, 0.80) * (0.92 + 0.08 * n5);
  c = mix(c, snowCol, snowW);
  // valley floors: fields / built-up patches (city detail out of scope for now)
  let lowW = (1.0 - smoothstep(260.0, 380.0, h)) * (1.0 - smoothstep(0.04, 0.12, slope)) * (1.0 - snowW);
  let fields = mix(vec3f(0.10, 0.14, 0.055), vec3f(0.17, 0.165, 0.12), smoothstep(0.2, 0.8, noise(p.xz / 90.0)) * 0.6);
  c = mix(c, fields, lowW * 0.6);
  // built-up areas: streets, yards and (from far away) the roofscape of the towns
  let land = landAt(p.xz);
  let park = parkWeight(land.g);
  let urb = urbanWeight(p, nb, waterUrbanAt(p.xz).b) * (1.0 - park);
  // industrial estates: concrete yards; parks: mown lawn
  c = mix(c, vec3f(0.24, 0.24, 0.23) * (0.9 + 0.2 * noise(p.xz / 11.0)), industryWeight(land.r, nb.y) * 0.8);
  c = mix(c, vec3f(0.10, 0.16, 0.05) * (0.9 + 0.2 * noise(p.xz / 6.0)), park * smoothstep(0.05, 0.3, waterUrbanAt(p.xz).b + land.g) * 0.7);
  let blocks = noise(p.xz / 23.0) * 0.5 + noise(p.xz / 7.0) * 0.3 * mid;
  // near the eye the 3D houses stand on streets and yards (trees-scatter, HOUSE_R = 1600 m)
  let nearTown = mix(vec3f(0.17, 0.17, 0.16), vec3f(0.11, 0.14, 0.07), smoothstep(-0.3, 0.4, blocks));
  // farther away, a static roofscape painted on the terrain: terracotta and grey roofs in ~16 m
  // blocks, darker streets between them, a few gardens; averaged once blocks get sub-pixel
  let farTown = select(1.0, smoothstep(1100.0, 1600.0, dist), (u32(F.quality.z) & 2u) != 0u); // no 3D houses: roofscape everywhere
  let pxm = dist * F.fog.w * F.screen.w;
  // blocks rotated differently in each district (~300 m), roofs smaller than their lots
  let ang = noise(p.xz / 320.0) * 1.6;
  let rp = mat2x2f(cos(ang), -sin(ang), sin(ang), cos(ang)) * p.xz;
  let cellP = rp / 14.0 + vec2f(noise(p.xz / 70.0), noise(p.xz / 70.0 + 5.0)) * 0.8;
  let bid = floor(cellP);
  let r1 = hash2(bid) * 0.5 + 0.5;
  let r2 = hash2(bid + vec2f(17.0, 3.0)) * 0.5 + 0.5;
  let fr = fract(cellP);
  let edge = min(min(fr.x, 1.0 - fr.x), min(fr.y, 1.0 - fr.y));
  let inRoof = smoothstep(0.10, 0.18, edge) * step(0.22, r1);                   // some lots stay gardens
  let roof = select(vec3f(0.36, 0.18, 0.11) * (0.8 + 0.45 * r2), vec3f(0.38, 0.37, 0.35) * (0.8 + 0.35 * r2), r1 > 0.68);
  let lot = mix(vec3f(0.13, 0.13, 0.12), vec3f(0.10, 0.13, 0.065), smoothstep(-0.2, 0.4, noise(p.xz / 9.0)));   // streets, yards, gardens
  // seen from afar: speckle of red and grey roofs, gardens and darker blocks that survives distance
  let k1 = 1.0 - smoothstep(8.0, 16.0, pxm);                                    // 40 m speckle while > ~3 px
  let sp1 = noise(p.xz / 38.0) * k1;
  let sp2 = noise(p.xz / 110.0 + 9.0);
  var avg = mix(vec3f(0.33, 0.175, 0.115), vec3f(0.34, 0.33, 0.31), smoothstep(-0.25, 0.35, sp1 + sp2 * 0.4));
  avg = mix(avg, vec3f(0.11, 0.15, 0.07), smoothstep(0.25, 0.6, sp2) * 0.45);    // gardens / green
  avg *= 0.8 + 0.3 * (noise(p.xz / 22.0) * 0.5 + 0.5) * k1;                       // blocks and streets
  let detail = smoothstep(2.5, 6.0, 14.0 / max(pxm, 1e-3));                     // blocks under ~3-6 px: average
  let roofscape = mix(avg, mix(lot, roof, inRoof), detail);
  let townCol = mix(nearTown, roofscape, farTown);
  c = mix(c, mix(townCol, c, 0.25 * (noise(p.xz / 140.0 + 3.0) * 0.5 + 0.5)), urb * mix(0.6, 0.92, farTown));
  // industrial estates far away: large light sheds (~45 m) with yards between them
  let shedP = p.xz / 45.0;
  let sfr = fract(shedP);
  let shed = mix(vec3f(0.20, 0.20, 0.19), vec3f(0.40, 0.40, 0.385) * (0.85 + 0.25 * (hash2(floor(shedP)) * 0.5 + 0.5)), smoothstep(0.05, 0.12, min(min(sfr.x, 1.0 - sfr.x), min(sfr.y, 1.0 - sfr.y))));
  c = mix(c, mix(vec3f(0.31, 0.31, 0.295), shed, smoothstep(2.5, 6.0, 45.0 / max(pxm, 1e-3))), industryWeight(land.r, nb.y) * farTown * 0.75);

  var s: Surf;
  s.albedo = c;
  s.snow = snowW;
  s.occl = mix(1.0, mix(0.4, 1.0, gap), forestW * (1.0 - rockW));
  s.dbg = vec3f(max(rockW, outcrop), forestW, snowW);
  return s;
}

fn waterNormal(xz: vec2f, t: f32, dist: f32) -> vec3f {
  let k = 1.0 - smoothstep(200.0, 4000.0, dist);
  let a = noised(xz / 9.0 + vec2f(t * 0.13, t * 0.07)).yz / 9.0;
  let b = noised(ROT * xz / 3.1 - vec2f(t * 0.21, -t * 0.17)).yz / 3.1;
  let c = noised(xz / 41.0 + vec2f(-t * 0.04, t * 0.05)).yz / 41.0;
  let g = (a * 0.35 + b * 0.12 * k + c * 1.4) * mix(0.15, 1.0, k);
  return normalize(vec3f(-g.x, 1.0, -g.y));
}

@fragment
fn fsTerrain(in: VSOut) -> @location(0) vec4f {
  let p = in.world;
  // geometric normal (only used outside the precomputed region); uniform control flow
  var geoN = normalize(cross(dpdy(p), dpdx(p)));
  geoN = select(geoN, -geoN, geoN.y < 0.0);
  // hero region hand-over: the fine Resegone mesh beyond HERO_R0, the clipmap elsewhere
  let cheb = max(abs(p.x - F.camPos.x), abs(p.z - F.camPos.z));
  let heroHere = inHero(p.xz) && cheb > HERO_R0;
  // distant mountains (far tiles) take over FAR_IN beyond the crop edge, with a small overlap
  let od = max(abs(p.x - F.terr.x - 0.5 * (F.terr.w - 1.0) * F.terr.z), abs(p.z - F.terr.y - 0.5 * (F.terr.w - 1.0) * F.terr.z)) - 0.5 * (F.terr.w - 1.0) * F.terr.z;
  if (in.hero > 1.5) { if (od < FAR_IN - 200.0) { discard; } }
  else if (in.hero > 0.5) { if (!heroHere) { discard; } }
  else if (heroHere || (FAR_W > 0 && od > FAR_IN)) { discard; }

  let toCam = F.camPos.xyz - p;
  let dist = length(toCam);
  let V = toCam / max(dist, 1e-3);
  let Ls = F.sunDir.xyz;

  var nBase = geoN;
  var curv = 0.0;
  var sunVis = 1.0;
  var ao = 1.0;
  var skyView = 1.0;
  let uv = extUV(p.xz);
  if (insideUnit(uv)) {
    let ns = textureSampleLevel(normalTex, linSamp, uv, 0.0);
    nBase = withCrest(ns.xy, p.xz);
    curv = ns.z;
    let sh = textureSampleLevel(shadeTex, linSamp, uv, 0.0);
    sunVis = sh.r; ao = sh.g; skyView = sh.b;
  }
  // distant mountains: smooth normals from the 250 m grid (no precomputed textures out there)
  if (in.hero > 1.5 && !insideUnit(uv)) {
    let e = FAR_SP * 0.6;
    let hx = fallbackHeight(p.xz + vec2f(e, 0.0)) - fallbackHeight(p.xz - vec2f(e, 0.0));
    let hz = fallbackHeight(p.xz + vec2f(0.0, e)) - fallbackHeight(p.xz - vec2f(0.0, e));
    nBase = normalize(vec3f(-hx, 2.0 * e, -hz));
  }
  let w = waterAt(p.xz);
  var water = smoothstep(0.35, 0.65, w.r);
  var foam = 0.0;

  // micro relief normal: same function/amplitude as the vertex displacement, plus finer octaves
  let rock = rockiness(nBase.y, curv);
  let amp = reliefAmp(rock, w.r) * F.misc.y;
  let rd = reliefD(p.xz, RELIEF_WL, i32(F.quality.y), dist, 60.0);
  let gBase = -nBase.xz / max(nBase.y, 0.05);
  let g = gBase + rd.yz * amp;
  var n = normalize(vec3f(-g.x, 1.0, -g.y));
  // small-scale cavity term from relief + curvature
  let cavity = clamp(0.8 + rd.x * 0.25 * rock - max(curv, 0.0) * 0.03, 0.5, 1.0);

  let surf = material(p, nBase, n, curv, rd.x, dist);
  var albedo = surf.albedo;
  var hlCol = vec3f(0.0);
  var hlA = 0.0;
  let pfx = dist * F.fog.w * F.screen.w;               // pixel footprint (m)
  // distant forest canopy: beyond the tree billboards (2.7 km) the woods would read as a flat
  // dark carpet. Stands of trees 18-45 m across: a fake canopy relief that catches the sun on
  // one side and shades the other, plus tonal patches; each octave fades out once it gets
  // smaller than ~4 pixels (no shimmering).
  let canopyW = surf.dbg.y * (1.0 - surf.snow) * smoothstep(1800.0, 2700.0, dist);
  if (canopyW > 0.01) {
    let k1 = 1.0 - smoothstep(4.5, 9.0, pfx);
    let k2 = 1.0 - smoothstep(11.0, 22.0, pfx);
    let c1 = noised(p.xz / 18.0 + 11.0);
    let c2 = noised(ROT * p.xz / 45.0 + 3.0);
    let cg = c1.yz / 18.0 * 4.0 * k1 + c2.yz / 45.0 * 9.0 * k2;          // canopy height gradient (4 m + 9 m)
    n = normalize(n + vec3f(-cg.x, 0.0, -cg.y) * canopyW);
    let tone = 0.78 + 0.32 * (noise(p.xz / 70.0 + 5.0) * 0.5 + 0.5) + 0.12 * c1.x * k1;
    albedo *= mix(1.0, tone, canopyW);
  }
  let featRange = select(6000.0, 22000.0, F.misc.w > 0.5);
  if (dist < featRange && water < 0.5) {
    let ft = features(p.xz, true);
    if (ft.hlD < 1e8) {
      // selected summit's itineraries: ~3 px wide line with a dark outline, coloured by difficulty
      let core = clamp(pfx * 0.9, 0.5, 20.0);
      let outl = core + clamp(pfx * 0.7, 0.2, 8.0);
      let aa = pfx * 0.6;
      let d = (ft.hlAttr >> 9u) & 7u;
      var c = vec3f(0.75);
      if (d == 1u) { c = vec3f(0.30, 0.80, 0.40); }
      if (d == 2u) { c = vec3f(1.0, 0.72, 0.15); }
      if (d == 3u) { c = vec3f(0.95, 0.27, 0.20); }
      if (d == 4u) { c = vec3f(0.70, 0.40, 1.0); }
      let inCore = 1.0 - smoothstep(core - aa, core + aa, ft.hlD);
      let inOut = 1.0 - smoothstep(outl - aa, outl + aa, ft.hlD);
      hlCol = mix(vec3f(0.02, 0.02, 0.02), c, inCore / max(inOut, 1e-3));
      let anySel = F.sel.y > F.sel.x;
      hlA = inOut * select(0.92, 0.45, anySel) * smoothstep(30.0, 140.0, dist);   // near the eye the real trail shows
      if (ft.selD < 1e8) {
        // the selected itinerary: wider, with a white casing, on top of the others
        let sc = clamp(pfx * 1.9, 0.9, 40.0);
        let so = sc + clamp(pfx * 0.8, 0.3, 10.0);
        let sCore = 1.0 - smoothstep(sc - aa, sc + aa, ft.selD);
        let sOut = 1.0 - smoothstep(so - aa, so + aa, ft.selD);
        if (sOut > 0.0) {
          // animated dashes running uphill (F.clouds.w = +1 / -1: direction of increasing height
          // along the itinerary). Period: a power of two (so it divides the 1024 m wrap of selS)
          // of about 22 px on screen, dashes move ~1.5 periods per second.
          let period = exp2(clamp(round(log2(pfx * 24.0)), 3.0, 10.0));
          let ph = fract((ft.selS * F.clouds.w - F.camPos.w * period * 1.5) / period);
          let daa = clamp(pfx / period * 1.5, 0.02, 0.25);
          let dash = smoothstep(0.0, daa, ph) * (1.0 - smoothstep(0.45 - daa, 0.45, ph));
          let inner = mix(c * 0.6, vec3f(1.0, 1.0, 0.95) * 1.6, dash);
          hlCol = mix(vec3f(0.03, 0.03, 0.03), inner, sCore / max(sOut, 1e-3));
          hlA = max(hlA, sOut * 0.97 * smoothstep(20.0, 90.0, dist));
        }
      }
    }
    if (dist < 6000.0) {
    if (ft.padW > 0.0) {
      n = normalize(mix(n, vec3f(0.0, 1.0, 0.0), ft.padW));
      albedo = mix(albedo, vec3f(0.24, 0.22, 0.19) * (0.85 + 0.3 * noise(p.xz / 0.8)), smoothstep(0.6, 1.0, ft.padW) * 0.7 * (1.0 - surf.snow));
    }
    let pf = pfx;
    if (ft.edge < 1.6 + pf) {
      let hw = ft.halfW;
      let hwe = max(hw, pf * 0.55);                    // keep sub-pixel trails visible, energy-preserving
      let cov = hw / hwe * mix(1.0, 0.55, smoothstep(250.0, 2500.0, dist));
      let aa = pf * 0.5 + 0.06;
      // irregular edges: grass encroaching, wider worn patches
      let wob = (noise(p.xz / 1.6) * 0.22 + noise(p.xz / 0.45) * 0.08) * (1.0 - smoothstep(20.0, 150.0, dist));
      let dcen = ft.center + wob;
      let m = (1.0 - smoothstep(hwe - aa, hwe + aa, dcen)) * cov;
      let border = (1.0 - smoothstep(hw, hw + 1.2, dcen)) * (1.0 - smoothstep(40.0, 400.0, dist));
      let cls = ft.attr & 15u;
      let grain = noise(p.xz / 0.9) * 0.5 + 0.5;
      // packed earth with limestone gravel; stones and darker damp patches up close
      var pc = mix(vec3f(0.14, 0.115, 0.085), vec3f(0.25, 0.23, 0.20), clamp(grain * 0.6 + rock * 0.5, 0.0, 1.0));
      let near = 1.0 - smoothstep(8.0, 50.0, dist);
      pc *= 0.8 + 0.35 * noise(p.xz / 0.22) * near;
      pc = mix(pc, vec3f(0.29, 0.28, 0.26), smoothstep(0.6, 0.85, noise(ROT * p.xz / 0.3 + 9.0)) * near * 0.5);
      pc = mix(pc, pc * 0.6, smoothstep(0.3, 0.7, noise(p.xz / 3.5 + 4.0)) * 0.4);
      if (cls == 2u) {                                // track: grassy strip between the ruts
        pc = mix(pc, albedo * 0.95, (1.0 - smoothstep(0.2, 0.42, dcen)) * 0.85);
      }
      if (cls == 3u) { pc = vec3f(0.34, 0.33, 0.31) * (0.9 + 0.2 * grain); }
      let keep = 1.0 - surf.snow * 0.75;
      albedo = mix(albedo, albedo * vec3f(0.92, 0.85, 0.74), border * 0.55 * keep);
      albedo = mix(albedo, pc, m * keep);
      n = normalize(mix(n, nBase, m * 0.8));
    }
    // watercourses (Regione Lombardia RIRU): water surface, gravel banks, white water on steep reaches
    // real widths, no minimum on screen: streams vanish with distance like in reality (the Adda stays)
    let riverFade = select(1.0 - smoothstep(150.0, 550.0, dist), 1.0, ft.rClass >= 3u);
    if (ft.rEdge < 2.0 + pf && riverFade > 0.0) {
      let hw = ft.rHalf;
      let aa = pf * 0.5 + 0.08;
      let wob = (noise(p.xz / 2.3) * 0.35 + noise(p.xz / 0.7) * 0.12) * min(hw, 1.5) * (1.0 - smoothstep(30.0, 300.0, dist));
      let dcen = ft.rCenter + wob;
      let wet = (1.0 - smoothstep(hw - aa, hw + aa, dcen)) * min(1.0, hw / max(pf * 0.5, 1e-3)) * riverFade;
      let bank = (1.0 - smoothstep(hw, hw + 0.6 + hw * 0.4, dcen)) * (1.0 - smoothstep(30.0, 220.0, dist));
      let gravel = vec3f(0.33, 0.32, 0.29) * (0.8 + 0.4 * noise(p.xz / 0.35));
      albedo = mix(albedo, gravel, bank * 0.55 * (1.0 - surf.snow * 0.6));
      n = normalize(mix(n, nBase, bank * 0.5));
      let steep = 1.0 - smoothstep(0.80, 0.95, nBase.y);
      foam = wet * steep * select(0.6, 0.25, ft.rClass >= 3u) * (1.0 - smoothstep(60.0, 300.0, dist)) * (0.6 + 0.4 * noise(p.xz / 0.8));
      water = max(water, wet * 0.85 * (1.0 - surf.snow * 0.8));
    }
    }
  }
  sunVis *= cloudShadow(p) * crestSunVis(p);
  let ndl = max(dot(n, Ls), 0.0);
  // wrap a little on snow (subsurface-ish), sharper on rock
  let diff = mix(ndl, max((dot(n, Ls) + 0.25) / 1.25, 0.0), surf.snow * 0.6);
  let sun = F.sunColor.rgb * diff * sunVis;
  let skyAmb = skyRadiance(normalize(vec3f(n.x * 0.5, 1.0, n.z * 0.5))) * 0.55 * skyView;
  let bounce = vec3f(0.10, 0.11, 0.07) * (0.5 - 0.5 * n.y) * F.sunColor.rgb * 0.5;
  var col = albedo * (sun * mix(1.0, surf.occl, 0.5) + (skyAmb * (0.6 + 0.4 * n.y) + bounce) * ao * cavity * surf.occl);
  // snow sheen
  let Hh = normalize(Ls + V);
  col += F.sunColor.rgb * surf.snow * 0.05 * pow(max(dot(n, Hh), 0.0), 24.0) * sunVis;

  if (water > 0.0) {
    let t = 0.0;                                     // still water (no animation)
    let wn = waterNormal(p.xz, t, dist);
    let R = reflect(-V, wn);
    let cosV = max(dot(wn, V), 0.0);
    let fres = 0.02 + 0.98 * pow(1.0 - cosV, 5.0);
    var refl = skyRadiance(vec3f(R.x, max(abs(R.y), 0.06), R.z)) * mix(0.8, 1.0, smoothstep(0.05, 0.4, Ls.y));   // grazing glare tamed at low sun
    // the surrounding mountains darken the reflection near the shore (no true reflection yet)
    refl *= mix(0.55, 1.0, smoothstep(0.0, 0.5, w.g)) * mix(0.6, 1.0, skyView);
    let deep = vec3f(0.006, 0.020, 0.026);
    let shallow = vec3f(0.025, 0.055, 0.050);
    let body = mix(shallow, deep, smoothstep(0.0, 0.25, w.g));
    let wAmb = skyRadiance(vec3f(0.0, 1.0, 0.0)) * 0.5 * ao;
    var wc = body * (wAmb + F.sunColor.rgb * max(Ls.y, 0.0) * sunVis * 0.6) * (1.0 - fres) + refl * fres;
    let spec = pow(max(dot(R, Ls), 0.0), 900.0) * 60.0 + pow(max(dot(R, Ls), 0.0), 90.0) * 0.6;
    wc += F.sunColor.rgb * spec * sunVis;
    // white water on steep torrents
    wc = mix(wc, (sun * 0.85 + skyAmb) * 0.9, foam);
    col = mix(col, wc, water);
  }

  if (F.misc.z > 0.5) { col = surf.dbg * (0.3 + 0.7 * ndl); }
  col = applyFog(col, p);
  if (F.sel.y > F.sel.x) {
    let cd = distance(p.xz, F.sel.zw);
    let rr = clamp(pfx * 7.0, 3.0, 200.0);
    let ring = (1.0 - smoothstep(rr * 0.75, rr, cd)) * smoothstep(rr * 0.35, rr * 0.55, cd);
    if (ring > 0.0) { hlCol = mix(hlCol, vec3f(1.6, 1.3, 0.3), ring); hlA = max(hlA, ring); }
  }
  if (hlA > 0.0) {
    // itinerary overlay: lit softly, only partly fogged so it reads from far away
    let lit = hlCol * (1.1 + 0.9 * ndl * sunVis);
    col = mix(col, mix(lit, applyFog(lit, p), 0.35), hlA);
  }
  return tonemap(col, in.pos.xy);
}

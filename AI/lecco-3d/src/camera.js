// Camera navigation. Two modes:
//  - orbit (default): the camera looks at a target point T from distance r (r = 0: standing on
//    T and looking around). Drag = rotate around T, right-drag / Shift-drag = pan T on the
//    ground, wheel = closer / farther, double click = fly to the clicked point.
//  - fly: W A S D / E Q move freely (leaving the orbit); the next drag or wheel orbits again
//    around the terrain point at the centre of the screen.
// Limits: pitch between -80 and +20 degrees; altitude ceiling (selected summit + 400 m, set by
// main.js) for user movement; automatic views may be higher and glide down once the user moves.
// Input handlers only write into preallocated state; update() reads it (allocation-free).
import { groundHeight, groundHeightCubic } from './terrain-data.js';

export const camera = {
  x: 0, y: 1500, z: 0,
  yaw: 0, pitch: 0,
  vx: 0, vy: 0, vz: 0,
  speedMul: 1,
  agl: 0,
  fov: Math.PI / 3,          // vertical field of view (radians); telephoto viewpoints narrow it
};

export const PITCH_MIN = (-80 * Math.PI) / 180, PITCH_MAX = (20 * Math.PI) / 180;
const R_MAX = 12000;
export const ORBIT_PITCH_MAX = -0.06;   // orbiting at a distance: slightly looking down at the target
// orbit state: target (tx, ty, tz) and distance r, with smoothed goals (gyaw, gpitch, gr, g*)
export const nav = {
  mode: 'orbit', tx: 0, ty: 0, tz: 0, r: 0,
  gyaw: 0, gpitch: 0, gr: 0, gtx: 0, gty: 0, gtz: 0,
  ceil: 3500, high: false,          // high: an automatic view above the ceiling, not yet touched
  ivp: null,                        // camera-relative inverse view-projection (renderer), for mouse rays
};

const input = { f: 0, b: 0, l: 0, r: 0, u: 0, d: 0, fast: 0, slow: 0, tl: 0, tr: 0, tu: 0, td: 0, mdx: 0, mdy: 0, pdx: 0, pdy: 0, wheel: 0 };
const MIN_AGL = 6;      // keeps the eye above the micro-relief displacement
const SENS = 0.0042;    // drag: radians per pixel (smoothed)

function setKey(code, v) {
  switch (code) {
    case 'KeyW': input.f = v; return true;
    case 'KeyS': input.b = v; return true;
    case 'KeyA': input.l = v; return true;
    case 'KeyD': input.r = v; return true;
    case 'KeyE': input.u = v; return true;
    case 'KeyQ': case 'KeyC': input.d = v; return true;
    case 'ShiftLeft': case 'ShiftRight': input.fast = v; return true;
    case 'AltLeft': case 'AltRight': case 'ControlLeft': input.slow = v; return true;
    case 'ArrowLeft': input.tl = v; return true;
    case 'ArrowRight': input.tr = v; return true;
    case 'ArrowUp': input.tu = v; return true;
    case 'ArrowDown': input.td = v; return true;
  }
  return false;
}

// Ray from the camera through a screen point (NDC), intersected with the terrain; out = [x, y, z].
const rp = new Float64Array(8);
export function screenRayHit(nx, ny, out) {
  const M = nav.ivp;
  if (!M) return false;
  for (let k = 0; k < 2; k++) {
    const z = k === 0 ? 1 : 0.02;   // reverse-Z: 1 = near plane, small = far
    const w = M[3] * nx + M[7] * ny + M[11] * z + M[15];
    rp[k * 3] = (M[0] * nx + M[4] * ny + M[8] * z + M[12]) / w;
    rp[k * 3 + 1] = (M[1] * nx + M[5] * ny + M[9] * z + M[13]) / w;
    rp[k * 3 + 2] = (M[2] * nx + M[6] * ny + M[10] * z + M[14]) / w;
  }
  let dx = rp[3] - rp[0], dy = rp[4] - rp[1], dz = rp[5] - rp[2];
  const l = Math.hypot(dx, dy, dz) || 1;
  dx /= l; dy /= l; dz /= l;
  return rayGround(camera.x + rp[0], camera.y + rp[1], camera.z + rp[2], dx, dy, dz, out);
}
// March along a ray until it goes below the terrain, then bisect.
function rayGround(ox, oy, oz, dx, dy, dz, out) {
  let t0 = 0, t = 2;
  for (let k = 0; k < 400 && t < 40000; k++) {
    const x = ox + dx * t, y = oy + dy * t, z = oz + dz * t;
    if (y <= groundHeight(x, z)) {
      for (let b = 0; b < 20; b++) {
        const m = (t0 + t) / 2;
        if (oy + dy * m <= groundHeight(ox + dx * m, oz + dz * m)) t = m; else t0 = m;
      }
      out[0] = ox + dx * t; out[1] = groundHeight(out[0], oz + dz * t); out[2] = oz + dz * t;
      return true;
    }
    t0 = t; t = t * 1.04 + 2;
  }
  return false;
}
const hit = new Float64Array(3);
// Orbit around the terrain point at the centre of the view (or a point ahead when looking at the sky).
function orbitFromView() {
  const cp = Math.cos(camera.pitch);
  const fx = Math.sin(camera.yaw) * cp, fy = Math.sin(camera.pitch), fz = -Math.cos(camera.yaw) * cp;
  if (!rayGround(camera.x, camera.y, camera.z, fx, fy, fz, hit)) {
    const d = 1500;
    hit[0] = camera.x + fx * d; hit[2] = camera.z + fz * d; hit[1] = camera.y + fy * d;
  }
  setOrbit(hit[0], hit[1], hit[2], Math.hypot(hit[0] - camera.x, hit[1] - camera.y, hit[2] - camera.z), true);
}
// Orbit target and distance, keeping the current view direction. snap: no smoothing.
export function setOrbit(tx, ty, tz, r, snap = true) {
  nav.mode = 'orbit';
  nav.gtx = tx; nav.gty = ty; nav.gtz = tz; nav.gr = r;
  nav.gyaw = camera.yaw; nav.gpitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, camera.pitch));
  if (snap) { nav.tx = tx; nav.ty = ty; nav.tz = tz; nav.r = r; }
}
// ceiling for user movement: the highest point of interest + 1500 m (min 2500 m), so a trail can
// also be looked at from above; at the ceiling the wheel simply stops
export function setCeiling(top) { nav.ceil = Math.max(2500, top + 1500); }
// farthest orbit distance at a pitch that keeps the eye below the ceiling
function ceilingRange(pitch) {
  const sp = Math.sin(-pitch);
  return sp > 0.02 ? Math.max(0, (nav.ceil - nav.gty) / sp) : R_MAX;
}

let pickCb = null;
export function attachInput(canvas, { onClick = null, onDblClick = null } = {}) {
  pickCb = { onClick, onDblClick };
  const typing = (e) => e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  window.addEventListener('keydown', (e) => { if (!typing(e) && setKey(e.code, 1)) e.preventDefault(); });
  window.addEventListener('keyup', (e) => { setKey(e.code, 0); });
  window.addEventListener('blur', () => { for (const k in input) input[k] = 0; drag = 0; });
  // drag: 1 = rotate (left), 2 = pan (right or Shift+left)
  let drag = 0, downX = 0, downY = 0, moved = 0;
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    drag = e.button === 2 || (e.button === 0 && e.shiftKey) ? 2 : e.button === 0 ? 1 : 0;
    downX = e.clientX; downY = e.clientY; moved = 0;
    canvas.focus();
  });
  window.addEventListener('mouseup', (e) => {
    if (drag === 1 && moved < 5 && pickCb.onClick) pickCb.onClick(e.clientX, e.clientY);
    drag = 0;
  });
  window.addEventListener('mousemove', (e) => {
    if (!drag) return;
    moved = Math.max(moved, Math.abs(e.clientX - downX) + Math.abs(e.clientY - downY));
    if (moved < 5) return;
    if (drag === 1) { input.mdx += e.movementX; input.mdy += e.movementY; }
    else { input.pdx += e.movementX; input.pdy += e.movementY; }
  });
  canvas.addEventListener('dblclick', (e) => { pickCb.onDblClick?.(e.clientX, e.clientY); });
  // deltaMode 1 = lines (Firefox), 2 = pages: normalise to pixels
  canvas.addEventListener('wheel', (e) => { e.preventDefault(); input.wheel += e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 600 : 1); }, { passive: false });
}
// Fly to a terrain point (double click) and orbit it from a moderate distance.
export function flyToPoint(x, y, z) {
  stopAuto();
  if (nav.mode !== 'orbit') orbitFromView();
  nav.gtx = x; nav.gty = y; nav.gtz = z;
  nav.gr = Math.min(Math.max(nav.r, 300), 900);
  nav.high = false;
}

// ------------------------------------------------------------------ panorama
// mode 1: turn on the spot (summits), mode 2: orbit around a point (hubs, huts, overviews).
// One slow full turn; any mouse or movement input stops it.
export const auto = { mode: 0, cx: 0, cz: 0, r: 0, ang: 0, left: 0 };
const TURN = Math.PI * 2, TURN_TIME = 60;
export function startPanorama() { auto.mode = 1; auto.left = TURN; }
export function startOrbit(cx, cz) {
  auto.mode = 2; auto.left = TURN; auto.cx = cx; auto.cz = cz;
  auto.r = Math.hypot(camera.x - cx, camera.z - cz) || 1;
  auto.ang = Math.atan2(camera.x - cx, -(camera.z - cz));
}
export function stopAuto() { if (auto.mode) { auto.mode = 0; syncAfterAuto(); } }
// pause keeps what is left of the turn, resume continues from there
const saved = { mode: 0, cx: 0, cz: 0, r: 0, ang: 0, left: 0 };
export function pauseAuto() { if (!auto.mode) return false; Object.assign(saved, auto); stopAuto(); return true; }
export function resumeAuto() {
  if (saved.mode && saved.left > 0.05) {
    Object.assign(auto, saved);
    if (auto.mode === 2) { auto.r = Math.hypot(camera.x - auto.cx, camera.z - auto.cz) || auto.r; auto.ang = Math.atan2(camera.x - auto.cx, -(camera.z - auto.cz)); }
    saved.mode = 0;
    return true;
  }
  saved.mode = 0;
  if (nav.r > 1) startOrbit(nav.tx, nav.tz); else startPanorama();
  return true;
}
export function clearPausedAuto() { saved.mode = 0; }
function syncAfterAuto() { if (nav.r > 1) orbitFromView(); else setOrbit(camera.x, camera.y, camera.z, 0, true); }
function updateAuto(dt) {
  const done = TURN - auto.left;
  // ease in and out over the first / last 15 degrees
  const ease = Math.min(1, 0.15 + done / 0.26, 0.15 + auto.left / 0.26);
  const step = Math.min(auto.left, (TURN / TURN_TIME) * ease * dt);
  auto.left -= step;
  if (auto.mode === 1) camera.yaw += step;
  else {
    auto.ang += step;
    camera.x = auto.cx + Math.sin(auto.ang) * auto.r;
    camera.z = auto.cz - Math.cos(auto.ang) * auto.r;
    camera.yaw = Math.atan2(auto.cx - camera.x, -(auto.cz - camera.z));
  }
  if (auto.left <= 0) { auto.mode = 0; syncAfterAuto(); }
}

// Automatic views: the camera may sit above the ceiling (nav.high) until the user moves.
// stand: orbit target = the camera itself (r = 0, look around); otherwise orbit what is in view.
export function placeCamera(x, y, z, yaw, pitch, fov = Math.PI / 3, stand = false) {
  camera.fov = fov;
  camera.x = x; camera.y = y; camera.z = z;
  camera.yaw = yaw; camera.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, pitch));
  camera.vx = camera.vy = camera.vz = 0;
  nav.high = y > nav.ceil;
  if (stand) setOrbit(x, y, z, 0, true); else orbitFromView();
}

// ------------------------------------------------------------------ trail following
// Walks the camera along a polyline (route chained by the OSM bake) at eye height.
export const follow = {
  active: false, pts: null, cum: null, n: 0, total: 0, s: 0, auto: true,
  kmh: 4, yawOff: 0, pitchOff: 0, idle: 0, eye: 1.7, opt: null,
};
const tmp = new Float64Array(2), tmp2 = new Float64Array(2);

export function startFollow(routePts, opt, startDist = 0) {
  const n = Math.abs(opt.end - opt.start) + 1;
  const dir = Math.sign(opt.end - opt.start) || 1;
  const pts = new Float32Array(n * 2), cum = new Float32Array(n);
  for (let k = 0, i = opt.start; k < n; k++, i += dir) {
    pts[2 * k] = routePts[2 * i]; pts[2 * k + 1] = routePts[2 * i + 1];
    if (k > 0) cum[k] = cum[k - 1] + Math.hypot(pts[2 * k] - pts[2 * k - 2], pts[2 * k + 1] - pts[2 * k - 1]);
  }
  Object.assign(follow, { active: true, pts, cum, n, total: cum[n - 1], s: Math.min(startDist, cum[n - 1]), auto: true, yawOff: 0, pitchOff: 0, idle: 0, opt });
  camera.vx = camera.vy = camera.vz = 0;
  samplePath(follow.s, tmp);
  samplePath(follow.s + 12, tmp2);
  camera.x = tmp[0]; camera.z = tmp[1];
  camera.y = groundHeightCubic(tmp[0], tmp[1]) + follow.eye;
  camera.yaw = Math.atan2(tmp2[0] - tmp[0], -(tmp2[1] - tmp[1]));
  camera.pitch = -0.12;
}
export function stopFollow() {
  if (!follow.active) return;
  follow.active = false;
  camera.y += 25;                     // lift off the trail into free flight
}

function samplePath(s, out) {
  const { cum, pts, n } = follow;
  if (s <= 0) { out[0] = pts[0]; out[1] = pts[1]; return; }
  if (s >= cum[n - 1]) { out[0] = pts[2 * n - 2]; out[1] = pts[2 * n - 1]; return; }
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
  const t = (s - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
  out[0] = pts[2 * lo] + (pts[2 * hi] - pts[2 * lo]) * t;
  out[1] = pts[2 * lo + 1] + (pts[2 * hi + 1] - pts[2 * lo + 1]) * t;
}

function wrapAngle(a) { return a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI; }

function updateFollow(dt) {
  const moved = input.mdx !== 0 || input.mdy !== 0;
  follow.yawOff += input.mdx * SENS + (input.tr - input.tl) * 1.4 * dt;
  follow.pitchOff -= input.mdy * SENS - (input.tu - input.td) * 1.0 * dt;
  follow.pitchOff = Math.max(-1.3, Math.min(1.3, follow.pitchOff));
  input.mdx = 0; input.mdy = 0;
  follow.idle = moved ? 0 : follow.idle + dt;
  if (follow.idle > 3) { const k = 1 - Math.exp(-dt * 1.5); follow.yawOff *= 1 - k; follow.pitchOff *= 1 - k; }

  const manual = input.f - input.b;
  const dir = manual !== 0 ? manual : follow.auto ? 1 : 0;
  const v = (follow.kmh / 3.6) * (input.fast ? 3 : 1) * (input.slow ? 0.4 : 1);
  const prevS = follow.s;
  follow.s = Math.max(0, Math.min(follow.total, follow.s + dir * v * dt));
  // auto-walk pauses on arrival at a hut along the route (Space to continue)
  if (follow.auto && manual === 0) {
    const st = follow.opt.stops;
    for (let i = 0; i < st.length; i++) if (prevS < st[i].along && follow.s >= st[i].along) { follow.s = st[i].along; follow.auto = false; }
  }
  samplePath(follow.s, tmp);
  const x = tmp[0], z = tmp[1];
  // heading from a look-ahead point, smoothed
  samplePath(follow.s + 14, tmp2);
  let hx = tmp2[0] - x, hz = tmp2[1] - z;
  if (hx * hx + hz * hz < 1) { samplePath(follow.s - 14, tmp2); hx = x - tmp2[0]; hz = z - tmp2[1]; }
  const pathYaw = Math.atan2(hx, -hz);
  const g = groundHeightCubic(x, z);
  const ahead = groundHeightCubic(tmp2[0], tmp2[1]);
  const pathPitch = Math.atan2(ahead - g, Math.max(1, Math.hypot(hx, hz))) * 0.6 - 0.08;
  const k = 1 - Math.exp(-dt * 3);
  camera.yaw += wrapAngle(pathYaw + follow.yawOff - camera.yaw) * k;
  camera.pitch += (pathPitch + follow.pitchOff - camera.pitch) * k;
  camera.x = x; camera.z = z;
  camera.y += (g + follow.eye - camera.y) * (1 - Math.exp(-dt * 10));
  if (camera.y < g + 1.2) camera.y = g + 1.2;
  camera.agl = camera.y - g;
}

const POS = new Float64Array(3);
export function updateCamera(dt) {
  if (follow.active) { auto.mode = 0; input.wheel = 0; input.pdx = input.pdy = 0; updateFollow(dt); return; }
  const anyKey = input.f || input.b || input.l || input.r || input.u || input.d || input.tl || input.tr || input.tu || input.td;
  const touched = anyKey || input.mdx || input.mdy || input.pdx || input.pdy || input.wheel;
  if (auto.mode) {
    if (touched) stopAuto();
    else { updateAuto(dt); camera.agl = camera.y - groundHeight(camera.x, camera.z); return; }
  }
  if (touched) nav.high = false;
  const kSm = 1 - Math.exp(-dt * 9);          // rotation / zoom smoothing (inertia)

  // keyboard movement -> fly mode
  if (input.f || input.b || input.l || input.r || input.u || input.d) nav.mode = 'fly';
  // drag / wheel / arrows in fly mode -> orbit what is in view
  if (nav.mode === 'fly' && (input.mdx || input.mdy || input.pdx || input.pdy || input.wheel) && !(input.f || input.b || input.l || input.r || input.u || input.d)) orbitFromView();

  if (nav.mode === 'orbit') {
    nav.gyaw += input.mdx * SENS + (input.tr - input.tl) * 1.2 * dt;
    nav.gpitch -= input.mdy * SENS * 0.8 - (input.tu - input.td) * 0.8 * dt;
    // standing (r ~ 0): look up to +20 deg; orbiting at a distance: the eye stays above the target
    nav.gpitch = Math.max(PITCH_MIN, Math.min(nav.gr > 50 ? ORBIT_PITCH_MAX : PITCH_MAX, nav.gpitch));
    if (input.wheel) {
      const f = Math.exp(Math.max(-600, Math.min(600, input.wheel)) * 0.0012);
      if (nav.gr < 1 && f > 1) { nav.gr = 150; if (nav.gpitch > ORBIT_PITCH_MAX) nav.gpitch = -0.25; }   // start orbiting: tilt down a little
      else nav.gr = Math.min(R_MAX, nav.gr * f);
      if (nav.gr < 60 && f < 1) nav.gr = 0;
    }
    if (input.pdx || input.pdy) {
      // pan the target on the ground, in screen axes, scaled with the distance
      const sc = Math.max(nav.r, 200) * 0.0016;
      const cy = Math.cos(camera.yaw), sy = Math.sin(camera.yaw);
      nav.gtx += (-cy * input.pdx - sy * input.pdy) * sc;
      nav.gtz += (-sy * input.pdx + cy * input.pdy) * sc;
      nav.gty = groundHeight(nav.gtx, nav.gtz);
    }
    // ceiling: the goal distance is limited before anything moves (no step out and back)
    if (!nav.high) nav.gr = Math.min(nav.gr, ceilingRange(nav.gpitch));
    camera.yaw += (nav.gyaw - camera.yaw) * kSm;
    camera.pitch += (nav.gpitch - camera.pitch) * kSm;
    nav.r += (nav.gr - nav.r) * kSm;
    const kT = 1 - Math.exp(-dt * 4);
    nav.tx += (nav.gtx - nav.tx) * kT; nav.ty += (nav.gty - nav.ty) * kT; nav.tz += (nav.gtz - nav.tz) * kT;

    const cp = Math.cos(camera.pitch);
    POS[0] = nav.tx - Math.sin(camera.yaw) * cp * nav.r;
    POS[1] = nav.ty - Math.sin(camera.pitch) * nav.r;
    POS[2] = nav.tz + Math.cos(camera.yaw) * cp * nav.r;
    camera.x = POS[0]; camera.y = POS[1]; camera.z = POS[2];
    camera.vx = camera.vy = camera.vz = 0;
  } else {
    camera.yaw += (input.tr - input.tl) * 1.2 * dt;
    camera.pitch += (input.tu - input.td) * 0.8 * dt;
    camera.pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, camera.pitch));
    const ground = groundHeight(camera.x, camera.z);
    camera.agl = camera.y - ground;
    // speed scales with height above ground: precise near slopes, fast when high
    let speed = Math.max(12, camera.agl * 0.7) * camera.speedMul;
    if (input.fast) speed *= 4;
    if (input.slow) speed *= 0.2;
    const cy = Math.cos(camera.yaw), sy = Math.sin(camera.yaw), cp = Math.cos(camera.pitch), sp = Math.sin(camera.pitch);
    const fwd = input.f - input.b, side = input.r - input.l, up = input.u - input.d;
    const tx = (sy * cp * fwd + cy * side) * speed;
    const ty = (sp * fwd + up) * speed;
    const tz = (-cy * cp * fwd + sy * side) * speed;
    const k = 1 - Math.exp(-dt * 6);
    camera.vx += (tx - camera.vx) * k;
    camera.vy += (ty - camera.vy) * k;
    camera.vz += (tz - camera.vz) * k;
    camera.x += camera.vx * dt;
    camera.y += camera.vy * dt;
    camera.z += camera.vz * dt;
    if (!nav.high && camera.y > nav.ceil) { camera.y += (nav.ceil - camera.y) * (1 - Math.exp(-dt * 3)); if (camera.vy > 0) camera.vy = 0; }
  }
  input.mdx = 0; input.mdy = 0; input.pdx = 0; input.pdy = 0; input.wheel = 0;

  const g2 = groundHeight(camera.x, camera.z);
  if (camera.y < g2 + MIN_AGL) { camera.y = g2 + MIN_AGL; if (camera.vy < 0) camera.vy = 0; }
  if (camera.y > 30000) camera.y = 30000;
  camera.agl = camera.y - g2;
}

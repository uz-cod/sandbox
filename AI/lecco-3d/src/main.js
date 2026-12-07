// Entry point: load data, build the renderer, wire UI and run the frame loop.
import { loadTerrain, meta, groundHeight, groundHeightCubic, toLatLon } from './terrain-data.js';
import { loadOsm, osmMeta, reversed } from './osm-data.js';
import { createRenderer } from './renderer.js';
import { VIEWPOINTS } from './viewpoints.js';
import { loadGraph, setPois, startWorker, generateRoutes, routeGeometry, graph, DIFF_OF_SAC, SAC_OF_DIFF } from './route-gen.js';
import { describeRoute, MARK_KINDS } from './route-describe.js';
import { perspectiveReverseZ, viewFromYawPitch, multiply } from './math.js';
import { camera, attachInput, placeCamera, updateCamera, follow, startFollow, stopFollow, auto, startPanorama, startOrbit, stopAuto, pauseAuto, resumeAuto, clearPausedAuto, nav, setOrbit, setCeiling, screenRayHit, flyToPoint, PITCH_MIN, PITCH_MAX } from './camera.js';

const params = new URLSearchParams(location.search);
const $ = (id) => document.getElementById(id);
const canvas = $('gpu');
const status = $('status');

// ------------------------------------------------------------------ quality presets
// scale: max render scale (dynamic resolution may go down to minScale); msaa and pre need a reload.
const QUALITY = {
  bassa: { label: 'Bassa', scale: 0.75, minScale: 0.45, msaa: 1, pre: 1024, heroRange: 0, relief: 4, fineShadows: false, vertexFeatures: 1500, trees: true, houses: false, clouds: false },
  media: { label: 'Media', scale: 1.0, minScale: 0.55, msaa: 1, pre: 2048, heroRange: 9000, heroTau: 1.8, relief: 6, fineShadows: false, vertexFeatures: 3000, trees: true, clouds: true },
  alta: { label: 'Alta', scale: 1.0, minScale: 0.7, msaa: 4, pre: 2048, heroRange: 16000, heroTau: 1.0, relief: 8, fineShadows: true, vertexFeatures: 5000, trees: true, clouds: true },
  ultra: { label: 'Ultra', scale: 1.5, minScale: 0.8, msaa: 4, pre: 2048, heroRange: 16000, heroTau: 0.6, relief: 8, fineShadows: true, vertexFeatures: 5000, trees: true, clouds: true },
};
const QKEY = 'lecco3d.quality', NKEY = 'lecco3d.peakNames';
const store = { get: (k) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } } };
// first visit: guess from the GPU (integrated / software adapters start low, dynamic resolution does the rest)
async function guessQuality() {
  try {
    const ad = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!ad) return 'bassa';
    const info = ad.info || {};
    const v = `${info.vendor || ''} ${info.architecture || ''} ${info.description || ''}`.toLowerCase();
    if (ad.isFallbackAdapter || info.isFallbackAdapter || /swiftshader|llvmpipe|software/.test(v)) return 'bassa';
    if (/intel|qualcomm|arm|mali|adreno|powervr/.test(v)) return 'bassa';
    if (/apple/.test(v)) return 'media';
    if (/nvidia|amd|ati/.test(v)) return 'alta';
    return 'media';
  } catch { return 'media'; }
}
const qParam = params.get('quality');
let qualityName = QUALITY[qParam] ? qParam : QUALITY[store.get(QKEY)] ? store.get(QKEY) : null;
let quality = QUALITY[qualityName || 'media'];

const opts = {
  precomputeSize: Number(params.get('pre')) || 2048,
  sunAzimuth: Number(params.get('sunaz') ?? 235),
  sunElevation: Number(params.get('sunel') ?? 32),
  exposure: Number(params.get('exp') ?? 0.85),
  snowLine: Number(params.get('snow') ?? 2200),
  relief: Number(params.get('relief') ?? 1),
  debug: Number(params.get('dbg') ?? 0),
  debugLevels: params.has('levels') ? Number(params.get('levels')) : undefined,
  renderScale: Number(params.get('scale')) || 1,
  onProgress: (msg) => { status.textContent = msg; },
  offscreen: params.has('shot'),
  trees: params.get('trees') !== '0',
  // a different sky every load: random cloud field and a coverage between 'a few' and 'half'
  clouds: params.has('clouds') ? Number(params.get('clouds')) : 0.25 + Math.random() * 0.3,
  cloudSeed: params.has('seed') ? [Number(params.get('seed')) * 7919, Number(params.get('seed')) * 3571] : [Math.random() * 50000, Math.random() * 50000],
};
const shotMode = params.has('shot');
if (params.get('hud') === '0') document.body.classList.add('nohud');

const peaks = meta.peaks.filter((p) => p.found);
let osm = null;
let renderer = null;
let activePeak = -1, activeClassic = null;

function fmtKm(m) { return m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`; }

const DIFF_LABEL = { T: 'turistico', E: 'escursionistico', EE: 'per escursionisti esperti', EEA: 'esperti con attrezzatura' };
function fmtTime(min) { return `${Math.floor(min / 60)}h${String(min % 60).padStart(2, '0')}`; }
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Panel: trailheads of the selected summit, each with its itineraries to the top.
function showTrails(i) {
  const box = $('trails');
  box.innerHTML = '';
  const p = peaks[i];
  const ths = (p && osm?.byPeak.get(p.id)) || [];
  const n = ths.reduce((s, t) => s + t.its.length, 0);
  $('trailsHead').innerHTML = n ? `Sentieri per la vetta <span class="dim">· ${n}</span>` : 'Nessun itinerario segnato verso la vetta';
  $('trailsTools').innerHTML = n ? `<button id="overview" title="Vista d'insieme (V)">vista d'insieme</button>` : '';
  $('overview')?.addEventListener('click', (e) => { e.stopPropagation(); overview(i); });
  panelState.trailCount = n;
  layoutPanels();
  for (const t of ths) {
    const row = document.createElement('div');
    row.className = 'th' + (t.connector ? ' junction' : '');
    const head = document.createElement('button');
    head.className = 'thName';
    head.title = 'Vola al punto di partenza';
    head.innerHTML = `<span class="pin"></span><span>${esc(t.name)}</span><span class="e">${Math.round(t.y)} m</span>`;
    head.addEventListener('click', (e) => { e.stopPropagation(); flyToTrailhead(t, p); head.blur(); });
    row.appendChild(head);
    for (const it of t.its) {
      const r = document.createElement('div');
      r.className = 'it';
      r.title = [it.name, it.fullFrom ? `itinerario completo da ${it.fullFrom} (il tratto iniziale su strada non è nei dati)` : '', DIFF_LABEL[it.diff] ? `difficoltà ${it.diff}: ${DIFF_LABEL[it.diff]}` : 'difficoltà non indicata',
        it.timeSrc === 'osm' ? 'tempo da OSM' : 'tempo stimato (4 km/h, 400 m/h)', ...it.stops.map((s) => `${s.name} a ${fmtKm(s.along)}`)].filter(Boolean).join('\n');
      r.innerHTML = `<span class="r">${esc(it.ref || '–')}</span><span class="d d${esc(it.diff || 'x')}">${esc(it.diff || '?')}</span>`
        + `<span class="n">${fmtKm(it.length)} · +${it.dplus} m · ${fmtTime(it.minutes)}${it.timeSrc === 'osm' ? '' : '*'}</span>`;
      it._row = r;
      r.addEventListener('click', (e) => { e.stopPropagation(); selectItinerary(it, r, t.name, p.name); });
      row.appendChild(r);
    }
    box.appendChild(row);
  }
  buildLabels(ths);
}

// ------------------------------------------------------------------ trail hubs (Erna, ...)
let activePlace = -1;
function selectPlace(k) {
  const pl = osm.places[k];
  endFollow();
  activePeak = -1; activePlace = k;
  clearItinerary();
  document.querySelectorAll('#peaks button').forEach((b) => b.classList.remove('active'));
  document.querySelectorAll('#places button').forEach((b, j) => b.classList.toggle('active', j === k));
  renderer.setSelection(osm.peakBit(pl.id));
  // view from above, frame the hub and its nearer destinations
  let r = 700;
  for (const it of pl.its) r = Math.max(r, Math.min(3500, Math.hypot(it.ex - pl.x, it.ez - pl.z) * 0.8));
  const ang = (230 * Math.PI) / 180, dist = r * 1.2;
  const x = pl.x + Math.sin(ang) * dist, z = pl.z - Math.cos(ang) * dist;
  const y = pl.y + r * 0.9;
  placeCamera(x, y, z, Math.atan2(pl.x - x, -(pl.z - z)), Math.atan2(pl.y - y, dist));
  panoramaHint(() => startOrbit(pl.x, pl.z));
  const box = $('trails');
  box.innerHTML = '';
  $('trailsHead').innerHTML = `Sentieri da ${esc(pl.name)} <span class="dim">· ${pl.its.length}</span>`;
  $('trailsTools').innerHTML = '';
  ui.trailsOpen = true; panelState.trailCount = pl.its.length; layoutPanels();
  const head = document.createElement('div');
  head.className = 'th';
  for (const it of pl.its) {
    const r2 = document.createElement('div');
    r2.className = 'it hub';
    const via = it.via.map((id) => peaks.find((p) => p.id === id)?.name).filter(Boolean);
    r2.title = [it.name, via.length ? `passa da ${via.join(', ')}` : '', 'tempo stimato (4 km/h, +400 m/h, −800 m/h)', ...it.stops.map((s) => `${s.name} a ${fmtKm(s.along)}`)].filter(Boolean).join('\n');
    r2.innerHTML = `<span class="r">${esc(it.ref || '–')}</span><span class="d d${esc(it.diff || 'x')}">${esc(it.diff || '?')}</span>`
      + `<span class="n"><b>→ ${esc(it.dest)}</b>${via.length ? ` <span class="dim">via ${esc(via.join(', '))}</span>` : ''}<br>${fmtKm(it.length)} · +${it.dplus} −${it.dminus} m · ${fmtTime(it.minutes)}*</span>`;
    r2.addEventListener('click', (e) => { e.stopPropagation(); selectItinerary(it, r2, pl.short, it.dest); });
    head.appendChild(r2);
  }
  box.appendChild(head);
  // labels: hub + destinations
  const layer = $('labels');
  layer.innerHTML = '';
  const mk = (name, x, y, z, dim) => {
    const el = document.createElement('div');
    el.className = 'lbl' + (dim ? ' dim' : '');
    el.innerHTML = `${esc(name)} <span>${Math.round(y)} m</span>`;
    layer.appendChild(el);
    return { t: { x, y, z }, el };
  };
  labels = [mk(pl.name, pl.x, pl.y, pl.z, false), ...pl.its.map((it) => mk(it.dest, it.ex, it.h1, it.ez, true))];
}

// ------------------------------------------------------------------ itinerary: framing + elevation profile
let selRow = null, profile = null;
function sampleItinerary(it) {
  const P = osm.routePts, dir = it.end > it.start ? 1 : -1;
  const out = [];
  let s = 0, next = 0;
  for (let i = it.start; ; i += dir) {
    const x = P[2 * i], z = P[2 * i + 1];
    if (i !== it.start) s += Math.hypot(x - P[2 * (i - dir)], z - P[2 * (i - dir) + 1]);
    if (s >= next || i === it.end) { out.push({ s, x, z, h: groundHeightCubic(x, z) }); next = s + 15; }
    if (i === it.end) break;
  }
  return out;
}
function clearItinerary() {
  if (profile?.it.owner >= 160) { renderer?.setSelection(0); activeClassic = null; }   // a classic itinerary: nothing stays highlighted
  selRow?.classList.remove('sel'); selRow = null; profile = null;
  renderer?.setRouteLine(null);
  renderer?.setItinerary(0, 0); renderer?.setCursor(1e9, 1e9); renderer?.setRoutePins(null, null); setRouteLabels(null, null);
  $('profile').hidden = true;
}
function selectItinerary(it, row, fromName, toName) {
  endFollow(); stopAuto();
  // a generated route (✦ Crea itinerario) may still be drawn: hide its ribbon, badges and road book,
  // and give back the highlight of the selected summit / hub trails it had switched off
  renderer.setRouteLine(null); setStepLabels(null);
  if (gen.rb) { gen.rb = false; showRoadbook(); }
  if (!activeClassic) renderer.setSelection(activePlace >= 0 ? osm.peakBit(osm.places[activePlace].id) : activePeak >= 0 ? osm.peakBit(peaks[activePeak].id) : 0);
  selRow?.classList.remove('sel'); selRow = row; row.classList.add('sel');
  const pts = sampleItinerary(it);
  profile = { it, pts, fromName, toName };
  // dashes run uphill: towards the higher end of the itinerary
  renderer.setItinerary(it.segA, it.segB, pts[pts.length - 1].h >= pts[0].h ? 1 : -1);
  const p0 = pts[0], p1 = pts[pts.length - 1];
  renderer.setRoutePins(null, null);   // start / arrival: coloured labels instead of markers
  if (it.loop) setRouteLabels({ x: p0.x, y: p0.h, z: p0.z, text: `Partenza e arrivo · ${fromName}`, h: p0.h }, null);
  else setRouteLabels({ x: p0.x, y: p0.h, z: p0.z, text: `Partenza · ${fromName}`, h: p0.h }, { x: p1.x, y: p1.h, z: p1.z, text: `Arrivo · ${toName}`, h: p1.h });
  renderer.setCursor(1e9, 1e9);
  drawProfile();
  frameItinerary(pts);
}
// Look at the whole route from the side of its main axis (southern side preferred), then refine
// with the real projection until start and end fit the free screen area (left panel, profile).
const fp = { P: new Float32Array(16), V: new Float32Array(16), VP: new Float32Array(16) };
function frameItinerary(pts) {
  camera.fov = Math.PI / 3;
  let cx = 0, cz = 0, ch = 0;
  for (const p of pts) { cx += p.x; cz += p.z; ch += p.h; }
  cx /= pts.length; cz /= pts.length; ch /= pts.length;
  let sxx = 0, szz = 0, sxz = 0;
  for (const p of pts) { const dx = p.x - cx, dz = p.z - cz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
  const a = 0.5 * Math.atan2(2 * sxz, sxx - szz);
  let vx = -Math.sin(a), vz = Math.cos(a);
  if (vz < 0) { vx = -vx; vz = -vz; }
  const W = canvas.clientWidth, H = canvas.clientHeight, aspect = W / H;
  const tanV = Math.tan(camera.fov / 2), tanH = tanV * aspect;
  // free area in NDC: right of the panel, above the profile window (both may be hidden on phones)
  // free area: right of the open drawer (or of the icon rail), above the profile window
  const openDs = [...document.querySelectorAll('.drawer')].filter((d) => !d.hidden);
  const ui = (openDs.length ? openDs : [$('rail')]).map((d) => d.getBoundingClientRect()).reduce((a, b) => (b.right > a.right ? b : a));
  const pr = $('profile').getBoundingClientRect();
  // generous margins: start / end markers stand ~80 px above their point with a label on top, and
  // their labels are centred on them (half a label width beside the panel and the screen edge)
  const LBL = 120, PIN_TOP = 70;
  const uiRight = ui.right;
  // right: keep clear of the HUD / light pill column in the top-right corner
  const hud = $('hud').getBoundingClientRect();
  const rightClear = W > 700 ? Math.max(LBL + 10, W - hud.left + 20 + LBL * 0.75) : LBL;   // + part of a centred label
  const fx0 = W > 700 ? -1 + 2 * (uiRight + 20 + LBL) / W : -0.8, fx1 = 1 - 2 * rightClear / W;
  const fy0 = W > 700 ? -1 + 2 * (H - pr.top + 30) / H : -0.55, fy1 = 1 - 2 * PIN_TOP / H;
  const el = (34 * Math.PI) / 180;
  let ext = 0;
  for (const p of pts) ext = Math.max(ext, Math.hypot(p.x - cx, p.z - cz));
  let dist = Math.max(450, ext * 2.2), yawOff = 0, pitchOff = 0;
  let x = 0, y = 0, z = 0, yaw = 0, pitch = 0;
  perspectiveReverseZ(fp.P, camera.fov, aspect, 0.5);
  for (let iter = 0; iter < 8; iter++) {
    x = cx + vx * dist * Math.cos(el); z = cz + vz * dist * Math.cos(el);
    y = Math.max(ch + dist * Math.sin(el), groundHeight(x, z) + 150);
    yaw = Math.atan2(cx - x, -(cz - z)) + yawOff;
    pitch = Math.atan2(ch - y, Math.hypot(cx - x, cz - z)) + pitchOff;
    viewFromYawPitch(fp.V, yaw, pitch); multiply(fp.VP, fp.P, fp.V);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const M = fp.VP;
    for (let k = 0; k < pts.length; k = k + 2 >= pts.length && k !== pts.length - 1 ? pts.length - 1 : k + 2) {   // every other point + the end
      const X = pts[k].x - x, Y = pts[k].h - y, Z = pts[k].z - z;
      const w = M[3] * X + M[7] * Y + M[11] * Z + M[15];
      if (w <= 1) { x0 = -9; x1 = 9; y0 = -9; y1 = 9; break; }
      const nx = (M[0] * X + M[4] * Y + M[8] * Z + M[12]) / w, ny = (M[1] * X + M[5] * Y + M[9] * Z + M[13]) / w;
      x0 = Math.min(x0, nx); x1 = Math.max(x1, nx); y0 = Math.min(y0, ny); y1 = Math.max(y1, ny);
    }
    const s = Math.max((x1 - x0) / (fx1 - fx0), (y1 - y0) / (fy1 - fy0));
    dist = Math.max(500, dist * Math.min(3, Math.max(0.4, s * 1.15)));
    yawOff += Math.atan(((x0 + x1) / 2 - (fx0 + fx1) / 2) * tanH) * 0.9;
    pitchOff += Math.atan(((y0 + y1) / 2 - (fy0 + fy1) / 2) * tanV) * 0.9;
  }
  placeCamera(x, y, z, yaw, pitch);
}
function drawProfile() {
  const box = $('profile'), svg = $('profSvg');
  const { it, pts, fromName, toName } = profile;
  box.hidden = false;
  const W = svg.clientWidth || 400, H = svg.clientHeight || 150, ml = 40, mr = 10, mt = 14, mb = 22;
  const L = pts[pts.length - 1].s;
  let hMin = Infinity, hMax = -Infinity;
  for (const p of pts) { hMin = Math.min(hMin, p.h); hMax = Math.max(hMax, p.h); }
  const pad = Math.max(30, (hMax - hMin) * 0.12);
  const lo = Math.floor((hMin - pad) / 100) * 100, hi = Math.ceil((hMax + pad) / 100) * 100;
  const X = (s) => ml + (s / L) * (W - ml - mr), Y = (h) => mt + (1 - (h - lo) / (hi - lo)) * (H - mt - mb);
  const step = (hi - lo) > 900 ? 500 : (hi - lo) > 400 ? 200 : 100;
  let g = '';
  for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) g += `<line x1="${ml}" x2="${W - mr}" y1="${Y(v)}" y2="${Y(v)}" class="gl"/><text x="${ml - 5}" y="${Y(v) + 4}" text-anchor="end">${v}</text>`;
  const kmStep = L > 6000 ? 2000 : L > 2500 ? 1000 : 500;
  for (let s = kmStep; s < L; s += kmStep) g += `<text x="${X(s)}" y="${H - 6}" text-anchor="middle">${(s / 1000).toFixed(s % 1000 ? 1 : 0)} km</text>`;
  const line = pts.map((p) => `${X(p.s).toFixed(1)},${Y(p.h).toFixed(1)}`).join(' ');
  const col = ({ T: '#4dcc66', E: '#ffb826', EE: '#f24533', EEA: '#b366ff' })[it.diff] || '#bfbfbf';
  const stops = (it.stops || []).map((st, k) => {
    const sx = X(st.along), right = sx > W * 0.6;
    return `<line x1="${sx}" x2="${sx}" y1="${mt}" y2="${H - mb}" class="st"/><text x="${sx + (right ? -3 : 3)}" y="${mt + 9 + (k % 2) * 11}" text-anchor="${right ? 'end' : 'start'}" class="stt">${esc(st.name)}</text>`;
  }).join('');
  svg.innerHTML = `${g}<polygon points="${ml},${H - mb} ${line} ${W - mr},${H - mb}" fill="${col}" fill-opacity=".22"/>`
    + `<polyline points="${line}" fill="none" stroke="${col}" stroke-width="2"/>${stops}`
    + `<circle cx="${X(0)}" cy="${Y(pts[0].h)}" r="3.5" class="pt"/><circle cx="${X(L)}" cy="${Y(pts[pts.length - 1].h)}" r="3.5" class="pt"/>`
    + `<g id="profCur" style="display:none"><line y1="${mt}" y2="${H - mb}" class="cur"/><circle r="4" class="curp"/><text class="curt" y="${mt + 9}"></text></g>`;
  let up = 0, dn = 0;
  for (let k = 1; k < pts.length; k++) { const d = pts[k].h - pts[k - 1].h; if (d > 0) up += d; else dn -= d; }
  const route = it.title ? `${esc(it.title)} <span class="dim">· ${it.loop ? `anello da ${esc(fromName)}` : `${esc(fromName)} → ${esc(toName)}`}</span>` : `${esc(fromName)} → ${esc(toName)}`;
  $('profTitle').innerHTML = `${it.ref === '✦' ? '<span class="aiMark">✦</span>' : `<span class="r">${esc(it.ref || '–')}</span>`}<span class="d d${esc(it.diff || 'x')}">${esc(it.diff || '?')}</span> ${route}`;
  $('profStats').textContent = `${fmtKm(L)} · +${Math.round(up)} m −${Math.round(dn)} m · ${Math.round(pts[0].h)} → ${Math.round(pts[pts.length - 1].h)} m · max ${Math.round(hMax)} m · ${fmtTime(it.minutes)}${it.timeSrc === 'osm' ? '' : ' (stima)'}`;
  svg.onmousemove = (e) => {
    const r = svg.getBoundingClientRect();
    const s = Math.min(L, Math.max(0, ((e.clientX - r.left - ml) / (W - ml - mr)) * L));
    let k = 0; while (k < pts.length - 1 && pts[k + 1].s < s) k++;
    const p = pts[k];
    const c = $('profCur'); c.style.display = '';
    c.querySelector('line').setAttribute('x1', X(p.s)); c.querySelector('line').setAttribute('x2', X(p.s));
    c.querySelector('circle').setAttribute('cx', X(p.s)); c.querySelector('circle').setAttribute('cy', Y(p.h));
    const t = c.querySelector('text'); t.textContent = `${fmtKm(p.s)} · ${Math.round(p.h)} m`;
    t.setAttribute('x', X(p.s) + (X(p.s) > W * 0.7 ? -6 : 6)); t.setAttribute('text-anchor', X(p.s) > W * 0.7 ? 'end' : 'start');
    renderer.setCursor(p.x, p.z);
  };
  svg.onmouseleave = () => { $('profCur').style.display = 'none'; renderer.setCursor(1e9, 1e9); };
}

// ------------------------------------------------------------------ light: time of day and seasons
// Solar position for Lecco (45.88 N, 9.40 E) on a representative day of each season.
const LAT = (45.88 * Math.PI) / 180;
const SEASONS = {
  primavera: { label: 'Primavera', decl: 12, autumn: 0, winter: 0, dry: 0, treeSnow: 0, snow: 2000, dst: 1 },
  estate: { label: 'Estate', decl: 20.5, autumn: 0, winter: 0, dry: 0.6, treeSnow: 0, snow: 2750, dst: 1 },
  autunno: { label: 'Autunno', decl: -11, autumn: 1, winter: 0, dry: 0.35, treeSnow: 0, snow: 2300, dst: 1 },
  inverno: { label: 'Inverno', decl: -20, autumn: 0, winter: 1, dry: 0.15, treeSnow: 0.85, snow: 1150, dst: 0 },
};
const light = { season: params.get('season') || 'primavera', t: params.has('tod') ? Number(params.get('tod')) : 0.68 };
function sunFor(season, t) {
  const d = (SEASONS[season].decl * Math.PI) / 180;
  const H0 = Math.acos(-Math.tan(LAT) * Math.tan(d)) * 0.94;            // a little after sunrise .. before sunset
  const H = -H0 + t * 2 * H0;
  const el = Math.asin(Math.sin(LAT) * Math.sin(d) + Math.cos(LAT) * Math.cos(d) * Math.cos(H));
  const az = Math.atan2(Math.sin(H), Math.cos(H) * Math.sin(LAT) - Math.tan(d) * Math.cos(LAT)) + Math.PI;
  const clock = 12 + (H * 180) / Math.PI / 15 + (15 - 9.40) / 15 + SEASONS[season].dst;   // CET / CEST
  return { az: (az * 180) / Math.PI, el: (el * 180) / Math.PI, clock };
}
function applyLight() {
  const s = SEASONS[light.season];
  const sun = sunFor(light.season, light.t);
  renderer.setSun(sun.az, sun.el);
  renderer.setSeason(s);
  const hh = Math.floor(sun.clock), mm = Math.round((sun.clock - hh) * 60);
  $('todLabel').textContent = `${hh}:${String(mm % 60).padStart(2, '0')} · sole ${Math.max(1, Math.round(sun.el))}°`;
  document.querySelectorAll('#seasons button').forEach((b) => b.classList.toggle('on', b.dataset.s === light.season));
}
function buildLight() {
  const box = $('seasons');
  for (const [k, s] of Object.entries(SEASONS)) {
    const b = document.createElement('button');
    b.textContent = s.label; b.dataset.s = k;
    b.addEventListener('click', (e) => { e.stopPropagation(); light.season = k; applyLight(); b.blur(); });
    box.appendChild(b);
  }
  const r = $('tod');
  r.value = String(Math.round(light.t * 1000));
  let pending = false;
  r.addEventListener('input', () => {
    light.t = Number(r.value) / 1000;
    if (!pending) { pending = true; requestAnimationFrame(() => { pending = false; applyLight(); }); }
  });
  r.addEventListener('keydown', (e) => e.stopPropagation());
  applyLight();
}

// ------------------------------------------------------------------ panorama: names of the visible summits
// Line-of-sight test against the terrain, priority order (start summits, crosses, height), no overlaps.
let peakLbls = [], showPeakNames = store.get(NKEY) !== '0';
function buildPeakLabels() {
  const layer = $('peakNames');
  peakLbls = (osmMeta.peakLabels || []).map(([x, z, ele, pri, name]) => {
    const el = document.createElement('div');
    el.className = 'pk';
    el.innerHTML = `<b>${esc(name)}</b> ${Math.round(ele)}`;
    el.style.display = 'none';
    layer.appendChild(el);
    return { x, z, y: groundHeight(x, z), el, shown: false };
  });
}
const placed = [];
function updatePeakLabels(vp, cam, w, h) {
  placed.length = 0;
  let count = 0;
  const rEnd = routeLbls[1]?.t;
  for (const p of peakLbls) {
    let vis = false;
    if (showPeakNames && count < 28 && !(rEnd && Math.hypot(p.x - rEnd.x, p.z - rEnd.z) < 150)) {
      const dx = p.x - cam.x, dz = p.z - cam.z, dy = p.y - cam.y, d = Math.hypot(dx, dz);
      if (d > 120 && d < 26000) {
        const top = p.y + 2;
        const X = dx, Y = top - cam.y, Z = dz;
        const cw = vp[3] * X + vp[7] * Y + vp[11] * Z + vp[15];
        if (cw > 1) {
          const sx = ((vp[0] * X + vp[4] * Y + vp[8] * Z + vp[12]) / cw * 0.5 + 0.5) * w;
          const sy = (0.5 - (vp[1] * X + vp[5] * Y + vp[9] * Z + vp[13]) / cw * 0.5) * h;
          if (sx > 70 && sx < w - 20 && sy > 30 && sy < h - 10) {   // left: the icon rail
            // line of sight: terrain must stay below the eye-to-summit line
            let free = true;
            const steps = Math.min(60, Math.max(8, Math.round(d / 150)));
            for (let k = 1; k < steps - 1 && free; k++) {
              const t = k / steps;
              if (groundHeight(cam.x + dx * t, cam.z + dz * t) > cam.y + (top - cam.y) * t + 4) free = false;
            }
            if (free) {
              if (!p.w) p.w = p.el.offsetWidth || 0;
              const bw = p.w || 90;
              let clash = false;
              for (let q = 0; q < placed.length && !clash; q += 2) if (Math.abs(placed[q] - sx) < (bw + 70) * 0.5 && Math.abs(placed[q + 1] - sy) < 22) clash = true;
              if (!clash) {
                placed.push(sx, sy);
                p.el.style.transform = `translate(${sx.toFixed(0)}px, ${sy.toFixed(0)}px) translate(-50%, -100%)`;
                p.el.style.opacity = d > 15000 ? '0.7' : '1';
                vis = true; count++;
              }
            }
          }
        }
      }
    }
    if (vis !== p.shown) { p.el.style.display = vis ? '' : 'none'; p.shown = vis; }
  }
}

// ------------------------------------------------------------------ fixed viewpoints (Shift+1..8)
function xzOf(lat, lon) { return [(lon - meta.crop.lon) * meta.metresPerDegree.lon, (meta.crop.lat - lat) * meta.metresPerDegree.lat]; }
function gotoViewpoint(k) {
  const v = VIEWPOINTS[k];
  if (!v) return;
  endFollow(); stopAuto(); clearItinerary();
  const [x, z] = xzOf(v.pos[0], v.pos[1]), [lx, lz] = xzOf(v.look[0], v.look[1]);
  const y = v.alt ?? groundHeightCubic(x, z) + v.h;
  const aspect = canvas.clientWidth / canvas.clientHeight;
  const vfov = 2 * Math.atan(Math.tan((v.hfov * Math.PI) / 360) / aspect);
  // pitch: either fixed, or aimed so the target (e.g. the Resegone summit) sits at 'aim' in the frame
  const pitch = v.aim != null
    ? Math.atan2(groundHeightCubic(lx, lz) - y, Math.hypot(lx - x, lz - z)) - Math.atan(v.aim * Math.tan(vfov / 2))
    : (v.lookUp * Math.PI) / 180;
  placeCamera(x, y, z, Math.atan2(lx - x, -(lz - z)), pitch, vfov, true);
  if (v.sunset && !viewpointKeepsLight) { light.season = 'autunno'; light.t = 0.955; applyLight(); }
  document.querySelectorAll('#views button').forEach((b, j) => b.classList.toggle('active', j === k));
  toast(`${v.name} · ${v.note}`);
}
let viewpointKeepsLight = false;

// Camera views
function flyToTrailhead(t, p) {
  endFollow();
  const dx = p.x - t.x, dz = p.z - t.z, d = Math.hypot(dx, dz) || 1;
  const x = t.x - (dx / d) * 260, z = t.z - (dz / d) * 260;
  const y = Math.max(groundHeight(x, z), t.y) + 140;
  const yaw = Math.atan2(t.x + dx * 0.25 - x, -(t.z + dz * 0.25 - z));
  placeCamera(x, y, z, yaw, Math.atan2(t.y - y, Math.hypot(t.x - x, t.z - z)) * 0.7);
  startOrbit(t.x, t.z);
}
function overview(i) {
  endFollow();
  const p = peaks[i];
  const ths = osm.byPeak.get(p.id) || [];
  // frame the summit and all its trailheads from the south-west, high above
  let r = 800;
  for (const t of ths) r = Math.max(r, Math.min(5000, Math.hypot(t.x - p.x, t.z - p.z)));
  const ang = (225 * Math.PI) / 180, dist = r * 1.5;
  const x = p.x + Math.sin(ang) * dist, z = p.z - Math.cos(ang) * dist;
  const y = p.h + r * 1.1;
  placeCamera(x, y, z, Math.atan2(p.x - x, -(p.z - z)), Math.atan2(p.h - r * 0.25 - y, dist));
  startOrbit(p.x, p.z);
}

let hinted = false;
// automatic 360° panorama: started on selection only while autoplay is on (play / pause button, K)
const AKEY = 'lecco3d.autoplay';
let autoplay = store.get(AKEY) !== '0';
function panoramaHint(start) {
  clearPausedAuto();
  if (!autoplay) { pendingStart = start; updatePlayBtn(); return; }
  start();
  if (!hinted) { toast('Panorama a 360° · ⏸ (o K) per fermarlo, un tasto o il mouse per riprendere il controllo'); hinted = true; }
  updatePlayBtn();
}
let pendingStart = null;
function togglePlay() {
  if (auto.mode) { pauseAuto(); autoplay = false; toast('Panorama in pausa'); }
  else {
    autoplay = true;
    if (pendingStart) { pendingStart(); pendingStart = null; } else resumeAuto();
    toast('Panorama in rotazione');
  }
  store.set(AKEY, autoplay ? '1' : '0');
  updatePlayBtn();
  needRender = true;
}
function updatePlayBtn() {
  const b = $('playBtn');
  if (!b) return;
  const on = auto.mode !== 0;
  b.innerHTML = on ? '<svg><use href="#i-pause"/></svg>' : '<svg><use href="#i-play"/></svg>';
  b.classList.toggle('on', on);
  b.querySelector('.tip')?.remove();
  const tip = document.createElement('span');
  tip.className = 'tip'; tip.textContent = on ? 'Ferma il panorama ( K )' : 'Avvia il panorama a 360° ( K )';
  b.appendChild(tip);
}
let needRender = true;

// Floating labels over the pins (updated a few times per second, outside the render loop)
let labels = [];
function buildLabels(ths) {
  const layer = $('labels');
  layer.innerHTML = '';
  labels = ths.filter((t) => !t.connector).map((t) => {
    const el = document.createElement('div');
    el.className = 'lbl';
    el.innerHTML = `${esc(t.name)} <span>${Math.round(t.y)} m</span>`;
    layer.appendChild(el);
    return { t, el };
  });
}
// start / end labels of the selected itinerary, above the big route markers
const routeLbls = [];
const stepLbls = [];
// numbered badges of the road-book steps on the route (start / end have their own labels)
function setStepLabels(steps, pts, sel = -1) {
  for (const r of stepLbls) r.el.remove();
  stepLbls.length = 0;
  if (!steps) return;
  steps.forEach((st, i) => {
    if ((st.kind === 'start' || st.kind === 'end') && i !== sel) return;
    const p = pts[Math.max(0, pts.findIndex((q) => q.s >= st.s - 1))];
    const el = document.createElement('div');
    const kind = st.kind === 'junction' && st.place ? st.place : st.kind;
    el.className = `lbl step k-${kind}${i === sel ? ' sel' : ''}`;
    el.innerHTML = i === sel ? `<b>${i + 1}</b> ${esc(st.title)} <span>${esc(st.sub || '')}</span>` : `<b>${i + 1}</b>`;
    el.title = `${st.title} ${st.sub || ''}`;
    el.addEventListener('click', (e) => { e.stopPropagation(); selectStep(i); });
    $('labels').appendChild(el);
    stepLbls.push({ t: { x: p.x, y: p.h, z: p.z, k: 0.02 }, el, sel: i === sel });
  });
  needRender = true;
}
function setRouteLabels(a, b) {
  setStepLabels(null);
  for (const r of routeLbls) r.el.remove();
  routeLbls.length = 0;
  if (!a) return;
  [[a, 'start'], [b, 'end']].forEach(([t, cls]) => {
    if (!t) return;
    const el = document.createElement('div');
    el.className = `lbl route ${cls}`;
    el.innerHTML = `${esc(t.text)} <span>${Math.round(t.h)} m</span>`;
    $('labels').appendChild(el);
    routeLbls.push({ t: { x: t.x, y: t.y, z: t.z, k: 0.02 }, el });
  });
}
function updateLabels(vp, cam, w, h) {
  for (const { t, el } of routeLbls) placeLabel(t, el, vp, cam, w, h);
  for (const { t, el } of stepLbls) placeLabel(t, el, vp, cam, w, h);
  const r0 = routeLbls[0]?.t, r1 = routeLbls[1]?.t;
  for (const { t, el } of labels) {
    // the trailhead label under a route marker would repeat its name
    if ((r0 && Math.hypot(t.x - r0.x, t.z - r0.z) < 60) || (r1 && Math.hypot(t.x - r1.x, t.z - r1.z) < 60)) { el.style.display = 'none'; continue; }
    placeLabel(t, el, vp, cam, w, h);
  }
}
function placeLabel(t, el, vp, cam, w, h) {
  {
    const dx = t.x - cam.x, dz = t.z - cam.z, dist = Math.hypot(dx, dz, t.y - cam.y);
    const H = Math.max(9, dist * 45 * 2 * Math.tan(camera.fov / 2) / h) * (t.k || 1);
    const X = dx, Y = t.y + H - cam.y, Z = dz;
    const cw = vp[3] * X + vp[7] * Y + vp[11] * Z + vp[15];
    if (cw <= 0.1) { el.style.display = 'none'; return; }
    const cx = (vp[0] * X + vp[4] * Y + vp[8] * Z + vp[12]) / cw, cy = (vp[1] * X + vp[5] * Y + vp[9] * Z + vp[13]) / cw;
    if (Math.abs(cx) > 1.1 || Math.abs(cy) > 1.1) { el.style.display = 'none'; return; }
    el.style.display = '';
    el.style.transform = `translate(${((cx * 0.5 + 0.5) * w).toFixed(0)}px, ${((0.5 - cy * 0.5) * h).toFixed(0)}px) translate(-50%, -130%)`;
    el.style.opacity = dist > 12000 ? '0.55' : '1';
  }
}

// ------------------------------------------------------------------ hut search
const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
let hutIndex = [];
function buildHutSearch() {
  hutIndex = osm.huts.map((h) => ({ h, key: norm(h.name || '') })).filter((e) => e.key);
  const input = $('search'), list = $('results');
  let hits = [], sel = 0;
  const render = () => {
    list.innerHTML = '';
    hits.forEach((e, k) => {
      const b = document.createElement('button');
      b.className = k === sel ? 'sel' : '';
      b.innerHTML = `<span class="ico ${e.h.type}"></span><span>${esc(e.h.name)}</span><span class="e">${Math.round(e.h.base)} m</span>`;
      b.addEventListener('mousedown', (ev) => { ev.preventDefault(); choose(e.h); });
      list.appendChild(b);
    });
    list.style.display = hits.length ? '' : 'none';
  };
  const choose = (h) => { input.value = h.name; hits = []; render(); input.blur(); flyToHut(h); };
  input.addEventListener('input', () => {
    const q = norm(input.value).split(/\s+/).filter(Boolean);
    hits = q.length ? hutIndex.filter((e) => q.every((w) => e.key.includes(w)))
      .sort((a, b) => a.key.indexOf(q[0]) - b.key.indexOf(q[0]) || a.key.localeCompare(b.key)).slice(0, 8) : [];
    sel = 0; render();
  });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'ArrowDown') { sel = Math.min(hits.length - 1, sel + 1); render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = Math.max(0, sel - 1); render(); e.preventDefault(); }
    else if (e.key === 'Enter' && hits[sel]) choose(hits[sel].h);
    else if (e.key === 'Escape') { input.value = ''; hits = []; render(); input.blur(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { hits = []; render(); }, 150));
}
function flyToHut(h) {
  endFollow();
  // stand on the downhill side, a bit above, looking at the hut
  let bx = 0, bz = 0, best = Infinity;
  for (let a = 0; a < 8; a++) {
    const ang = (a * Math.PI) / 4, x = h.x + Math.sin(ang) * 70, z = h.z - Math.cos(ang) * 70;
    const g = groundHeight(x, z);
    if (g < best) { best = g; bx = x; bz = z; }
  }
  const y = Math.max(best, h.base) + 22;
  placeCamera(bx, y, bz, Math.atan2(h.x - bx, -(h.z - bz)), Math.atan2(h.base + 4 - y, Math.hypot(h.x - bx, h.z - bz)));
  toast(`${h.name} · ${Math.round(h.base)} m`);
  startOrbit(h.x, h.z);
}
let toastT = 0;
function toast(text) {
  const t = $('toast');
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2500);
}

// ------------------------------------------------------------------ walking speed
const SPEEDS = [2, 3, 4, 5, 7, 12];
function buildSpeed() {
  const box = $('speed');
  SPEEDS.forEach((v) => {
    const b = document.createElement('button');
    b.textContent = v;
    b.title = v >= 7 ? `${v} km/h (corsa)` : `${v} km/h`;
    b.addEventListener('click', (e) => { e.stopPropagation(); setSpeed(v); b.blur(); });
    box.appendChild(b);
  });
  setSpeed(follow.kmh);
}
function setSpeed(v) {
  follow.kmh = v;
  [...$('speed').children].forEach((b) => b.classList.toggle('on', Number(b.textContent) === v));
}
function stepSpeed(d) {
  const i = SPEEDS.indexOf(follow.kmh);
  setSpeed(SPEEDS[Math.max(0, Math.min(SPEEDS.length - 1, (i < 0 ? 2 : i) + d))]);
}

function beginFollow(o, startDist = 0) {
  startFollow(osm.routePts, o, startDist);
  document.body.classList.add('following');
  const label = o.ref ? `Sentiero ${o.ref}` : 'Sentiero';
  let what;
  if (o.hubName) what = o.back ? `da ${o.dest} a ${o.hubName}` : `da ${o.hubName} a ${o.dest}`;
  else { const th = osm.trailheads[o.th]; what = o.h1 > o.h0 ? `da ${th.name} alla vetta` : `dalla vetta a ${th.name}`; }
  $('fTitle').textContent = `${label}${o.diff ? ` (${o.diff})` : ''} · ${what}`;
}
function endFollow() {
  stopFollow();
  document.body.classList.remove('following');
}

function gotoPeak(i) {
  const p = peaks[i];
  if (!p) return;
  const dx = p.lookX - p.x, dz = p.lookZ - p.z;
  const d = Math.hypot(dx, dz) || 1;
  const ux = dx / d, uz = dz / d;
  // stand on the summit (a few metres back, eye above the DSM canopy), facing the view target
  const back = 0, up = 32;
  const x = p.x - ux * back, z = p.z - uz * back;
  const y = Math.max(p.h + up, groundHeight(x, z) + 15);
  const th = groundHeight(p.lookX, p.lookZ);
  const pitch = Math.atan2(th - y, d + back) * 0.45;
  endFollow();
  selectPeakPanel(i);
  placeCamera(x, y, z, Math.atan2(dx, -dz), Math.max(pitch, -0.12), Math.PI / 3, true);   // standing on the summit
  panoramaHint(startPanorama);
}
// Selects a summit in the panel (trails, pins, ceiling) without moving the camera.
function selectPeakPanel(i) {
  const p = peaks[i];
  activeClassic = null;
  document.querySelectorAll('#peaks button').forEach((b, k) => b.classList.toggle('active', k === i));
  document.querySelectorAll('#places button').forEach((b) => b.classList.remove('active'));
  activePeak = i; activePlace = -1;
  ui.peaksOpen = false; ui.trailsOpen = true; saveUi();
  clearItinerary();
  renderer?.setSelection(osm ? osm.peakBit(p.id) : 0);
  setCeiling(p.h);
  hidePickChooser();
  showTrails(i);
}
// Space / Esc in free flight: orbit the selected summit again, from where the camera is.
function orbitSelectedSummit() {
  if (activePeak < 0) return false;
  const p = peaks[activePeak];
  stopAuto();
  const dx = p.x - camera.x, dz = p.z - camera.z, dy = p.h - camera.y;
  const d = Math.hypot(dx, dy, dz);
  setOrbit(p.x, p.h, p.z, d, false);
  nav.gyaw = camera.yaw + wrapPi(Math.atan2(dx, -dz) - camera.yaw);
  nav.gr = Math.min(d, 2500);
  nav.gpitch = Math.max(PITCH_MIN, Math.min(-0.2, Math.atan2(dy, Math.hypot(dx, dz))));
  toast(`Orbita attorno a ${p.name}`);
  return true;
}
const wrapPi = (a) => a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI;

// ------------------------------------------------------------------ click on a trail in the scene
// Finds the summit itineraries passing within a few pixels of the clicked terrain point; one
// summit: select it and the nearest itinerary; several: list them in the panel.
const pickHit = new Float64Array(3);
function sceneClick(cx, cy) {
  if (follow.active) return;
  const rect = canvas.getBoundingClientRect();
  const nx = ((cx - rect.left) / rect.width) * 2 - 1, ny = 1 - ((cy - rect.top) / rect.height) * 2;
  if (!screenRayHit(nx, ny, pickHit)) return;
  if (gen.picking) { setGenStart(pickHit[0], pickHit[2], null); return; }
  const [x, , z] = pickHit;
  const dist = Math.hypot(x - camera.x, pickHit[1] - camera.y, z - camera.z);
  const tol = Math.max(8, dist * 2 * Math.tan(camera.fov / 2) / rect.height * 9);   // ~9 px
  const P = osm.routePts;
  const found = [];
  peaks.forEach((pk, pi) => {
    for (const t of osm.byPeak.get(pk.id) || []) for (const it of t.its) {
      const dir = it.end > it.start ? 1 : -1;
      let best = Infinity;
      for (let i = it.start; i !== it.end; i += dir) {
        const ax = P[2 * i], az = P[2 * i + 1], bx = P[2 * (i + dir)], bz = P[2 * (i + dir) + 1];
        const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1;
        const h = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / L2));
        best = Math.min(best, Math.hypot(x - ax - ex * h, z - az - ez * h));
      }
      if (best < tol) found.push({ pi, t, it, d: best });
    }
  });
  if (!found.length) return;
  // per summit, the nearest itinerary
  const bySummit = new Map();
  for (const f of found) if (!bySummit.has(f.pi) || bySummit.get(f.pi).d > f.d) bySummit.set(f.pi, f);
  const list = [...bySummit.values()].sort((a, b) => a.d - b.d);
  if (list.length === 1) pickItinerary(list[0]);
  else showPickChooser(list);
}
function pickItinerary(f) {
  stopAuto();
  selectPeakPanel(f.pi);
  const row = f.it._row || document.body;
  row.scrollIntoView?.({ block: 'nearest' });
  selectItinerary(f.it, row, f.t.name, peaks[f.pi].name);
}
function showPickChooser(list) {
  const box = $('pickChooser');
  box.innerHTML = '<div class="pcHead">Questo sentiero porta a più vette:</div>';
  for (const f of list) {
    const b = document.createElement('button');
    const pk = peaks[f.pi];
    b.innerHTML = `<span class="n">${esc(pk.name)}</span><span class="r">${esc(f.it.ref || '–')}</span><span class="e">da ${esc(f.t.name)}</span>`;
    b.addEventListener('click', (e) => { e.stopPropagation(); hidePickChooser(); pickItinerary(f); });
    box.appendChild(b);
  }
  box.hidden = false;
  showExplore(); layoutPanels();
}
function hidePickChooser() { const b = $('pickChooser'); if (b) b.hidden = true; }
function sceneDblClick(cx, cy) {
  if (follow.active) return;
  const rect = canvas.getBoundingClientRect();
  const nx = ((cx - rect.left) / rect.width) * 2 - 1, ny = 1 - ((cy - rect.top) / rect.height) * 2;
  if (screenRayHit(nx, ny, pickHit)) flyToPoint(pickHit[0], pickHit[1], pickHit[2]);
}

// ------------------------------------------------------------------ icon rail + drawers
// A thin rail of icons (Esplora, Crea itinerario, Luce e qualità, Comandi); each opens one drawer,
// one at a time; all closed by default so the panorama fills the screen. Inside Esplora the summit
// list folds into one row once a summit or a classic itinerary is chosen.
const UKEY = 'lecco3d.ui';
const ui = Object.assign({ drawer: '', classics: true, peaksOpen: true, trailsOpen: true }, (() => { try { return JSON.parse(store.get(UKEY) || '{}'); } catch { return {}; } })());
ui.peaksOpen = true;
ui.views = false;
const DRAWERS = { explore: 'ui', create: 'create', light: 'light', help: 'help' };
const panelState = { trailCount: 0 };
function saveUi() { store.set(UKEY, JSON.stringify({ drawer: ui.drawer, classics: ui.classics })); }
function openDrawer(name) { ui.drawer = ui.drawer === name ? '' : name; layoutPanels(); saveUi(); }
function showExplore() { if (ui.drawer !== 'explore') { ui.drawer = 'explore'; saveUi(); } }
const gen = { ready: false, preparing: false, picking: false, start: -1, startName: '', type: 'loop', diff: 'EE', routes: [], sel: -1, names: null };
function layoutPanels() {
  for (const [k, id] of Object.entries(DRAWERS)) $(id).hidden = ui.drawer !== k;
  const rbOn = !!(gen.rb && ui.drawer === 'create' && !$('cResults').hidden && gen.routes[gen.sel]);
  $('roadbook').hidden = !rbOn;
  if (rbOn) $('create').hidden = true;             // the road book takes the list's place
  document.querySelectorAll('#rail .ri').forEach((b) => b.classList.toggle('on', b.dataset.d === ui.drawer));
  const hasPeak = activePeak >= 0;
  const compact = (hasPeak || activeClassic) && !ui.peaksOpen;
  $('peakSec').hidden = hasPeak && !ui.peaksOpen;
  document.querySelector('#peakSec .searchBox').hidden = !!activeClassic && !ui.peaksOpen;
  $('peaks').hidden = !!activeClassic && !ui.peaksOpen;
  $('viewsHead').hidden = true;   // viewpoints removed from the panel (?vp= still works for tests)
  $('views').hidden = true;
  $('peakCompact').hidden = !compact;
  $('trailSec').hidden = !hasPeak && activePlace < 0;
  $('trailsBody').hidden = !ui.trailsOpen;
  $('trailsChev').textContent = ui.trailsOpen ? '▾' : '▸';
  $('classics').hidden = !ui.classics;
  $('classicsHead').querySelector('.chev').textContent = ui.classics ? '▾' : '▸';
  if (activeClassic && !hasPeak) $('peakCompactName').innerHTML = `Vette <small>${peaks.length}</small>`;
  else if (hasPeak) {
    const p = peaks[activePeak];
    $('peakCompactName').innerHTML = `${esc(p.name)}<small>${p.elev != null ? p.elev : Math.round(p.h)} m</small>`;
  }
}
function updateLightPill() {
  const t = $('todLabel')?.textContent.split('·')[0].trim() || '';
  const b = document.querySelector('#rail .ri[data-d="light"] .tip');
  if (b) b.textContent = `Luce e qualità · ${t} · ${quality.label}`;
}
function buildPanels() {
  const on = (id, fn) => $(id).addEventListener('click', (e) => { e.stopPropagation(); fn(); e.currentTarget.blur(); layoutPanels(); saveUi(); });
  document.querySelectorAll('#rail .ri[data-d]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openDrawer(b.dataset.d); b.blur(); }));
  $('playBtn').addEventListener('click', (e) => { e.stopPropagation(); togglePlay(); e.currentTarget.blur(); });
  updatePlayBtn();
  document.querySelectorAll('.drawer .dClose').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); ui.drawer = ''; layoutPanels(); saveUi(); }));
  on('peakExpand', () => { ui.peaksOpen = true; ui.trailsOpen = false; });
  on('trailsToggle', () => { ui.trailsOpen = !ui.trailsOpen; if (ui.trailsOpen && activePeak >= 0) ui.peaksOpen = false; });
  on('classicsHead', () => { ui.classics = !ui.classics; });
  layoutPanels();
  updateLightPill();
  setInterval(updateLightPill, 1000);
}

// ------------------------------------------------------------------ classic itineraries
function buildClassics() {
  const box = $('classics');
  let group = '';
  for (const c of osm.classics) {
    if (c.group !== group) { group = c.group; const g = document.createElement('div'); g.className = 'grp'; g.textContent = group; box.appendChild(g); }
    const r = document.createElement('div');
    r.className = 'cl';
    r.title = [c.osmName, c.note, `${c.loop ? 'anello da' : 'da'} ${c.fromName}${c.loop ? '' : ` a ${c.toName}`}`, DIFF_LABEL[c.diff] ? `difficoltà ${c.diff}: ${DIFF_LABEL[c.diff]}` : '',
      c.timeSrc === 'osm' ? 'tempo da OSM' : 'tempo stimato (4 km/h, 400 m/h)', ...c.stops.map((st) => `${st.name} a ${fmtKm(st.along)}`)].filter(Boolean).join('\n');
    r.innerHTML = `<div class="l1">${c.ref ? `<span class="r">${esc(c.ref)}</span>` : ''}<span class="t">${esc(c.title)}</span><span class="d d${esc(c.diff || 'x')}">${esc(c.diff || '?')}</span></div>`
      + `<div class="l2">${c.loop ? '◯ anello · ' : ''}${fmtKm(c.length)} · +${c.dplus} m · ${fmtTime(c.minutes)}${c.timeSrc === 'osm' ? '' : '*'}${c.note ? ` · ${esc(c.note)}` : ''}</div>`;
    r.addEventListener('click', (e) => { e.stopPropagation(); selectClassic(c, r); });
    c._row = r;
    box.appendChild(r);
  }
}
function selectClassic(c, row) {
  endFollow(); stopAuto(); hidePickChooser();
  document.querySelectorAll('#peaks button').forEach((b) => b.classList.remove('active'));
  activePeak = -1; activePlace = -1;
  clearItinerary();
  activeClassic = c; ui.peaksOpen = false; ui.classics = true;
  renderer.setSelection(c.owner);
  setCeiling(c.hMax);
  buildLabels([]);
  layoutPanels();
  selectItinerary(c, row, c.fromName, c.toName);
  row.scrollIntoView?.({ block: 'center' });
}

// ------------------------------------------------------------------ Crea itinerario (route generator)
function nameNear(x, z, maxD = 350) {
  if (!gen.names) {
    gen.names = [];
    for (const t of osm.trailheads) if (t.name && !t.connector && !/sentiero a|quota /.test(t.name)) gen.names.push({ n: t.name, x: t.x, z: t.z });
    for (const h of osm.huts) if (h.name) gen.names.push({ n: h.name, x: h.x, z: h.z });
    for (const [x, zz, , , n] of osmMeta.peakLabels || []) gen.names.push({ n, x, z: zz });
    for (const [n, x, zz] of osmMeta.localities || []) gen.names.push({ n, x, z: zz });
  }
  let best = maxD, bn = '';
  for (const c of gen.names) { const d = Math.hypot(c.x - x, c.z - z); if (d < best) { best = d; bn = c.n; } }
  return bn;
}
async function prepareGenerator() {
  if (gen.ready || gen.preparing) return;
  gen.preparing = true;
  $('cMsg').textContent = 'Preparazione della rete sentieri…';
  $('cGo').disabled = true;
  await new Promise((r) => setTimeout(r, 30));
  await loadGraph();
  setPois(osmMeta.peakLabels || [], osm.huts);
  startWorker((m) => { $('cMsg').textContent = `Ricerca… ${m.attempts} tentativi, ${m.found} itinerari validi`; });
  gen.ready = true; gen.preparing = false;
  $('cGo').disabled = false;
  $('cMsg').textContent = gen.start < 0 ? 'Partenza vuota = cerco da tutti i punti della zona raggiungibili in auto. Oppure scegline una qui sopra o con ◎ sulla mappa.' : '';
}
function setGenStart(x, z, name) {
  const G = graph();
  if (!G) return;
  // snap to the main network, on a marked trail when only marked trails are wanted
  const marked = $('cMarked').checked;
  const k = G.nearest(x, z, 800, (q) => G.inMain[q] && (!marked || G.onMarked[q]));
  gen.picking = false; document.body.classList.remove('picking'); $('cPick').classList.remove('on');
  if (k < 0) { $('cStartInfo').textContent = `Nessun sentiero${marked ? ' segnato' : ''} entro 800 m da quel punto.`; return; }
  gen.start = k; gen.startXZ = [x, z];
  const sx = G.nx[k], sz = G.nz[k], h = groundHeightCubic(sx, sz);
  gen.startName = name || nameNear(sx, sz) || `quota ${Math.round(h)} m`;
  $('cStart').value = gen.startName;
  $('cStartInfo').textContent = `${Math.round(h)} m · ${Math.round(Math.hypot(sx - x, sz - z))} m dal punto scelto`;
  clearItinerary();
  setRouteLabels({ x: sx, y: h, z: sz, text: `Partenza · ${gen.startName}`, h }, null);
  $('cMsg').textContent = '';
}
const fold = (t) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
function readRange(a, b, scale) {
  const lo = parseFloat($(a).value), hi = parseFloat($(b).value);
  if (Number.isNaN(lo) && Number.isNaN(hi)) return null;
  const r = [Number.isNaN(lo) ? 0 : lo * scale, Number.isNaN(hi) ? Infinity : hi * scale];
  return r[0] > r[1] ? [r[1], r[0]] : r;
}
// Default starts: where you leave the car. Every named trailhead, hamlet, village, station and
// place of the area, snapped to the walking network only at a node with a public drivable road
// within 80 m (graph nodeCar): a locality reached after hours of walking is never a start.
let startPool = null;
function startCandidates() {
  const G = graph(), marked = $('cMarked').checked;
  if (startPool?.marked === marked) return startPool.list;
  const list = [], seen = new Set();
  const src = [...osm.trailheads, ...osm.places, ...(osmMeta.localities || []).map(([name, x, z]) => ({ name, x, z }))];
  for (const t of src) {
    if (!t.name || t.connector || /sentiero a|quota /.test(t.name)) continue;
    const k = G.nearest(t.x, t.z, 300, (q) => G.inMain[q] && G.car[q] && (!marked || G.onMarked[q]));
    if (k >= 0 && !seen.has(k)) { seen.add(k); list.push({ k, x: G.nx[k], z: G.nz[k], h: groundHeightCubic(G.nx[k], G.nz[k]), name: t.name }); }
  }
  startPool = { marked, list };
  return list;
}
async function runGenerator() {
  if (!gen.ready) return;
  // time typed in minutes ("120-360") in the hours field: convert and say so
  const tFix = ['cTmin', 'cTmax'].filter((id) => parseFloat($(id).value) > 24);
  for (const id of tFix) $(id).value = +(parseFloat($(id).value) / 60).toFixed(1);
  const note = tFix.length ? `Tempo inteso in minuti, convertito in ore (${$('cTmin').value || '–'}–${$('cTmax').value || '–'} h). ` : '';
  if (!$('cStart').value.trim()) { gen.start = -1; gen.startName = ''; setRouteLabels(null, null); }
  const hR = readRange('cHmin', 'cHmax', 1), radKm = parseFloat($('cRad').value);
  const inH = (h) => !hR || (h >= hR[0] && h <= hR[1]);
  let starts = [], start = gen.start;
  const G = graph();
  if (gen.start < 0 || radKm > 0) {
    // no start, or a start with a radius: every car-access start (in the radius) at the wanted height
    const c = gen.start >= 0 ? [G.nx[gen.start], G.nz[gen.start]] : null;
    starts = startCandidates().filter((q) => inH(q.h) && (!c || Math.hypot(q.x - c[0], q.z - c[1]) <= radKm * 1000)).map((q) => q.k);
    if (c && inH(groundHeightCubic(c[0], c[1])) && !starts.includes(gen.start)) starts.push(gen.start);
    start = -1;
    if (!starts.length) {
      $('cMsg').textContent = note + `Nessuna partenza raggiungibile in auto${c ? ` entro ${radKm} km da ${gen.startName}` : ''}${hR ? ` tra ${Math.round(hR[0])} e ${hR[1] === Infinity ? '∞' : Math.round(hR[1])} m di quota` : ''}.`;
      return;
    }
  } else if (hR) {
    const h0 = groundHeightCubic(G.nx[gen.start], G.nz[gen.start]);
    if (!inH(h0)) { $('cMsg').textContent = note + `${gen.startName} è a ${Math.round(h0)} m, fuori dalla quota di partenza chiesta. Togli la quota o indica un raggio per cercare partenze vicine.`; return; }
  }
  const p = {
    start, starts, loop: gen.type === 'loop', maxSac: SAC_OF_DIFF[gen.diff],
    onlyMarked: $('cMarked').checked, viaPoi: $('cPoi').checked, avoidRoads: $('cRoads').checked,
    ranges: { d: readRange('cDmin', 'cDmax', 1), l: readRange('cLmin', 'cLmax', 1000), t: readRange('cTmin', 'cTmax', 60) },
    seed: (Math.random() * 4294967296) >>> 0,
  };
  $('cGo').disabled = true;
  $('cMsg').textContent = 'Ricerca…';
  let res = await generateRoutes(p);
  let wide = '';
  if (!res.routes.length && start >= 0) {
    // nothing from that exact point (one way in and out of a town): try the car starts within 5 km
    const c = [G.nx[start], G.nz[start]];
    const near = startCandidates().filter((q) => q.k !== start && inH(q.h) && Math.hypot(q.x - c[0], q.z - c[1]) <= 5000).map((q) => q.k);
    if (near.length) {
      $('cMsg').textContent = 'Da quel punto nessun giro: provo le partenze entro 5 km…';
      const r2 = await generateRoutes({ ...p, start: -1, starts: [start, ...near], seed: (p.seed * 7 + 1) >>> 0 });
      if (r2.routes.length) { res = r2; wide = `Nessun giro proprio da ${gen.startName}: ecco quelli con partenza entro 5 km.`; }
    }
  }
  window.__lastGen = res;
  $('cGo').disabled = false;
  if (!res.routes.length) {
    // tell which criterion stops the search, with the values actually met
    const r = res.rej, sv = res.seen, km = (m) => (m / 1000).toFixed(1);
    const top = Object.entries(r).sort((a, b) => b[1] - a[1])[0];
    let why = '';
    if (top && top[1] > 0) {
      if (top[0] === 'd') why = `I giri trovati salgono tra ${Math.round(sv.up[0])} e ${Math.round(sv.up[1])} m: il dislivello chiesto è fuori da questo intervallo.`;
      else if (top[0] === 'l') why = `I giri trovati sono lunghi tra ${km(sv.L[0])} e ${km(sv.L[1])} km: la lunghezza chiesta è fuori da questo intervallo.`;
      else if (top[0] === 't') why = `I giri trovati richiedono tra ${fmtTime(sv.min[0])} e ${fmtTime(sv.min[1])}: il tempo chiesto è fuori da questo intervallo.`;
      else if (top[0] === 'poi') why = 'Nessun giro valido passa da una vetta o da un rifugio: prova a togliere quell\'opzione.';
      else if (top[0] === 'overlap') why = 'Da qui i giri tornano quasi tutti per la stessa strada: prova "Da A a B" o un\'altra partenza.';
    }
    $('cMsg').textContent = note + `Nessun itinerario trovato con questi criteri (${res.attempts} tentativi${res.starts > 1 ? ` da ${res.starts} partenze` : ''}). ${why || 'Prova ad allargare gli intervalli o ad alzare la difficoltà.'}`;
    return;
  }
  $('cMsg').textContent = '';
  if (note || wide) toast((note + wide).trim());
  gen.routes = res.routes.map((r) => {
    const last = r.segs[r.segs.length - 1], endNode = (last & 1) === 0 ? G.eb[last >> 1] : G.ea[last >> 1];
    const startName = r.start === gen.start ? gen.startName : nameNear(G.nx[r.start], G.nz[r.start]) || `quota ${Math.round(groundHeightCubic(G.nx[r.start], G.nz[r.start]))} m`;
    const pois = r.pois.filter((k) => k !== r.start);
    const summits = pois.filter((k) => G.poi[k] === 1).sort((a, b) => G.poiEle.get(b) - G.poiEle.get(a));
    const huts = pois.filter((k) => G.poi[k] === 2);
    const top = summits[0] ?? huts[0];
    const endName = G.poi[endNode] ? G.poiName.get(endNode) : nameNear(G.nx[endNode], G.nz[endNode]) || `quota ${Math.round(groundHeightCubic(G.nx[endNode], G.nz[endNode]))} m`;
    const title = p.loop ? `Anello da ${startName}${top !== undefined ? ` per ${G.poiName.get(top)}` : ''}` : `${startName} → ${endName}`;
    return { ...r, title, startName, endName, loop: p.loop, diff: DIFF_OF_SAC(r.maxSac), via: [...summits, ...huts].map((k) => G.poiName.get(k)) };
  });
  // same title twice: name the second place touched, else number the variants
  const used = new Map(), taken = new Set();
  for (const r of gen.routes) {
    const base = r.title, n = (used.get(base) || 0) + 1;
    used.set(base, n);
    if (n > 1) {
      const extra = r.via.find((v) => !base.includes(v));
      r.title = extra && p.loop && !taken.has(`${base} e ${extra}`) ? `${base} e ${extra}` : `${base} (variante ${n})`;
    }
    taken.add(r.title);
  }
  showGenResults(res);
}
function showGenResults(res) {
  $('cForm').hidden = true; $('cResults').hidden = false;
  $('cResTitle').textContent = `✦ ${gen.routes.length} propost${gen.routes.length === 1 ? 'a' : 'e'}`;
  const box = $('cList');
  box.innerHTML = '';
  gen.routes.forEach((r, k) => {
    const c = document.createElement('div');
    c.className = 'card';
    const via = r.via.length ? ` · ${r.via.slice(0, 3).map(esc).join(', ')}` : '';
    c.innerHTML = `<div class="t1"><span>${esc(r.title)}</span><span class="d d${r.diff}">${r.diff}</span></div>`
      + `<div class="t2">${fmtKm(r.L)} · +${Math.round(r.up)} m · ${fmtTime(r.minutes)}${via}${r.roadL > 200 ? ` · ${fmtKm(r.roadL)} su strada` : ''}${r.stem > 300 ? ` · ${fmtKm(r.stem)} in comune andata/ritorno` : ''}</div>`;
    const g = document.createElement('button');
    g.className = 'gpx'; g.textContent = '⤓ GPX';
    g.addEventListener('click', (e) => { e.stopPropagation(); downloadGpx(r); });
    c.appendChild(g);
    const inf = document.createElement('button');
    inf.className = 'info'; inf.textContent = 'ⓘ Descrizione'; inf.title = 'Descrizione del percorso: sentieri, bivi, punti di passaggio';
    inf.addEventListener('click', (e) => {
      e.stopPropagation();
      if (gen.sel === k && gen.rb) { gen.rb = false; layoutPanels(); return; }
      gen.rb = true;
      if (gen.sel !== k) showGenRoute(k, c); else showRoadbook();
      frameItinerary(gen.routes[k].pts);            // the route moves right of the road book
    });
    c.appendChild(inf);
    c.addEventListener('click', (e) => { e.stopPropagation(); showGenRoute(k, c); });
    r._card = c;
    box.appendChild(c);
  });
  showGenRoute(0, gen.routes[0]._card);
}
function routeMarks() {
  if (gen.marks) return gen.marks;
  const m = [];
  for (const [x, z, ele, , name] of osmMeta.peakLabels || []) m.push({ name, x, z, ele, kind: 'peak' });
  for (const h of osm.huts) if (h.name) m.push({ name: h.name, x: h.x, z: h.z, kind: 'hut' });
  for (const [name, x, z, kind] of osmMeta.localities || []) m.push({ name, x, z, kind: kind >= 3 ? 'station' : kind === 0 ? 'village' : 'place' });
  for (const [name, x, z, ele, kind] of graph().marks) m.push({ name, x, z, ele: ele || undefined, kind: MARK_KINDS[kind] });
  return (gen.marks = m);
}
function wmHtml(m) { return m ? `<span class="wm" style="background:linear-gradient(${m[0]} 0 33%, ${m[1]} 33% 67%, ${m[0]} 67%)"></span>` : ''; }
function showRoadbook() {
  document.querySelectorAll('#cList .card .info').forEach((b, i) => b.classList.toggle('on', gen.rb && i === gen.sel));
  layoutPanels();
  const r = gen.routes[gen.sel];
  if (!gen.rb || !r || !r.desc) { setStepLabels(null); if (gen.step >= 0) { gen.step = -1; renderer.setCursor(1e9, 1e9); } return; }
  const d = r.desc;
  $('rbTitle').innerHTML = `<span class="aiMark">✦</span>${esc(r.title)}`;
  const refs = [];
  for (const l of d.legs) if (l.ref && !refs.some((q) => q.ref === l.ref)) refs.push(l);
  const steps = d.steps.map((st, i) => `<li class="rbS${i === gen.step ? ' sel' : ''}" data-i="${i}" title="Clic: mostra la tappa sul percorso"><span class="rbKm">${(st.s / 1000).toFixed(1).replace('.', ',')}</span>`
    + `<span class="rbIc k-${st.kind === 'junction' && st.place ? st.place : st.kind}">${i + 1}</span>`
    + `<span class="rbT"><i class="rbN">${i + 1}</i>${esc(st.title)}<small>${esc(st.sub || '')}</small></span>`
    + (st.text ? `<span class="rbTx">${st.mark ? wmHtml(st.mark) : ''}${st.text}</span>` : '')
    + (st.sign ? `<span class="rbTx"><span class="rbSign" title="Cartello al bivio">${esc(st.sign)}</span></span>` : '') + '</li>').join('');
  const LEG = [['start', 'partenza'], ['end', 'arrivo'], ['junction', 'bivio'], ['sign', 'bivio con cartello'], ['peak', 'vetta'], ['hut', 'rifugio / bivacco'],
    ['pass', 'passo / bocchetta'], ['place', 'località'], ['water', 'acqua'], ['church', 'chiesa / cappella'], ['view', 'panorama'], ['high', 'punto più alto']];
  $('rbBody').innerHTML = `<div class="rbMeta">${fmtKm(r.L)} · +${Math.round(r.up)} m · ${fmtTime(r.minutes)} · <span class="d d${r.diff}">${r.diff}</span>`
    + `<button class="rbLegBtn" id="rbLegBtn">${gen.legend ? 'nascondi legenda' : 'legenda'}</button></div>`
    + `<div class="rbLeg"${gen.legend ? '' : ' hidden'}>${LEG.map(([k, t]) => `<span><i class="rbIc k-${k}"></i>${t}</span>`).join('')}`
    + '<span class="rbLegNote">Clic su una tappa: la mostra sul percorso (di nuovo: tutto il giro)</span></div>'
    + (refs.length ? `<div class="rbRefs">${refs.map((l) => `<span class="rbRef" title="${esc(l.ends || '')}">${wmHtml(l.mark)}${esc(l.ref)}</span>`).join('')}</div>` : '')
    + `<p class="rbSum">${d.summary}</p><ul class="rbSteps">${steps}</ul>`
    + '<div class="rbFoot"><span>Dati OSM: verifica sempre la segnaletica sul posto.</span><span class="rbBtns"><button class="gpx" id="rbPdf" title="Scheda stampabile / Salva come PDF">PDF</button><button class="gpx" id="rbGpx">⤓ GPX</button></span></div>';
  $('rbLegBtn').onclick = (e) => { e.stopPropagation(); gen.legend = !gen.legend; showRoadbook(); };
  $('rbGpx').onclick = () => downloadGpx(r);
  $('rbPdf').onclick = () => printRoadbook(r);
  $('rbBody').querySelectorAll('.rbS').forEach((li) => {
    const st = d.steps[+li.dataset.i];
    li.onmouseenter = () => { const p = r.pts[Math.min(r.pts.length - 1, r.pts.findIndex((q) => q.s >= st.s - 1))] || r.pts[0]; renderer.setCursor(p.x, p.z); };
    li.onmouseleave = () => { if (gen.step >= 0) { const q = stepPoint(r, d.steps[gen.step]); renderer.setCursor(q.x, q.z); } else renderer.setCursor(1e9, 1e9); };
    li.onclick = (e) => { e.stopPropagation(); selectStep(+li.dataset.i); };
  });
  setStepLabels(d.steps, r.pts, gen.step);
}
const stepPoint = (r, st) => r.pts[Math.max(0, r.pts.findIndex((q) => q.s >= st.s - 1))];
// select a road-book step: badge with its name on the route, the camera frames the stretch around
// it; selecting it again goes back to the whole route
function selectStep(i) {
  const r = gen.routes[gen.sel];
  if (!r || !r.desc) return;
  if (gen.step === i) {
    gen.step = -1; renderer.setCursor(1e9, 1e9);
    showRoadbook(); frameItinerary(r.pts); return;
  }
  gen.step = i;
  const st = r.desc.steps[i], p = stepPoint(r, st);
  renderer.setCursor(p.x, p.z);
  showRoadbook();
  const near = r.pts.filter((q) => Math.abs(q.s - st.s) < 450);
  frameItinerary(near.length > 3 ? near : r.pts);
  $('rbBody').querySelector(`.rbS[data-i="${i}"]`)?.scrollIntoView?.({ block: 'nearest' });
}
function showGenRoute(k, card) {
  const r = gen.routes[k];
  endFollow(); stopAuto();
  clearItinerary();
  renderer.setSelection(0);
  selRow = card; card.classList.add('sel');
  const pts = routeGeometry(r.segs);
  r.pts = pts;
  r.desc = r.desc || describeRoute(graph(), r, pts, routeMarks());
  window.__desc = r.desc;
  gen.sel = k; gen.step = -1;
  showRoadbook();
  const line = new Float32Array(pts.length * 4);
  pts.forEach((p, i) => line.set([p.x, p.h + 2.5, p.z, p.s], i * 4));
  renderer.setRouteLine(line);
  const G = graph();
  const stops = [];
  for (const n of r.via) {
    let kk = -1;
    for (const [node, nm] of G.poiName) if (nm === n) { kk = node; break; }
    if (kk < 0) continue;
    let best = Infinity, along = 0;
    for (const p of pts) { const d = Math.hypot(p.x - G.nx[kk], p.z - G.nz[kk]); if (d < best) { best = d; along = p.s; } }
    stops.push({ name: n, along });
  }
  const it = { title: r.title, ref: '✦', diff: r.diff, minutes: r.minutes, timeSrc: 'stima', loop: r.loop, stops: stops.sort((a, b) => a.along - b.along) };
  profile = { it, pts, fromName: r.startName, toName: r.loop ? r.startName : r.endName };
  const p0 = pts[0], p1 = pts[pts.length - 1];
  if (r.loop) setRouteLabels({ x: p0.x, y: p0.h, z: p0.z, text: `Partenza e arrivo · ${r.startName}`, h: p0.h }, null);
  else setRouteLabels({ x: p0.x, y: p0.h, z: p0.z, text: `Partenza · ${r.startName}`, h: p0.h }, { x: p1.x, y: p1.h, z: p1.z, text: `Arrivo · ${r.endName}`, h: p1.h });
  setCeiling(Math.max(...pts.map((p) => p.h)));
  drawProfile();
  frameItinerary(pts);
}
// Printable road book (A4): map of the route with the nearby trails, summits and huts, numbered
// profile, summary and steps. Printed from a hidden iframe: the browser's "Save as PDF" makes the file.
function printRoadbook(r) {
  const pts = r.pts || (r.pts = routeGeometry(r.segs));
  const d = r.desc || (r.desc = describeRoute(graph(), r, pts, routeMarks()));
  const G = graph();
  const plain = (h) => h.replace(/<(?!\/?b>)[^>]+>/g, '');
  // ---- map (north up), bounding box of the route + 12 %
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z); }
  const MW = 680, MH = 400;
  let w = x1 - x0, h = z1 - z0;
  const padX = Math.max(250, w * 0.12), padZ = Math.max(250, h * 0.12);
  x0 -= padX; x1 += padX; z0 -= padZ; z1 += padZ; w = x1 - x0; h = z1 - z0;
  const sc = Math.min(MW / w, MH / h), ox = (MW - w * sc) / 2, oz = (MH - h * sc) / 2;
  const X = (x) => (ox + (x - x0) * sc).toFixed(1), Z = (z) => (oz + (z - z0) * sc).toFixed(1);
  const inBox = (x, z) => x > x0 && x < x1 && z > z0 && z < z1;
  let trails = '';
  for (let e = 0; e < G.E; e++) {
    const a = G.off[e], b = G.off[e + 1];
    let any = false;
    for (let i = a; i < b && !any; i++) any = inBox(G.px[i], G.pz[i]);
    if (!any) continue;
    let pl = '';
    for (let i = a; i < b; i++) pl += `${X(G.px[i])},${Z(G.pz[i])} `;
    trails += `<polyline points="${pl}" class="${G.flags[e] & 16 ? 'rd' : G.flags[e] & 8 ? 'mk' : 'tr'}"/>`;
  }
  // summits and huts, labels placed greedily without overlaps (summits first, by height)
  let pois = '';
  const boxes = [];
  const place = (x, z, text, sym) => {
    const px = +X(x), pz = +Z(z), tw = text.length * 4.3 + 4;
    for (const [dx, anchor] of [[5, 'start'], [-5, 'end']]) {
      const bx = anchor === 'start' ? px + dx : px + dx - tw, by = pz - 6;
      if (bx < 2 || bx + tw > MW - 2 || boxes.some((q) => bx < q[0] + q[2] && bx + tw > q[0] && by < q[1] + 10 && by + 10 > q[1])) continue;
      boxes.push([bx, by, tw]);
      pois += `${sym}<text x="${px + dx}" y="${pz + 3}" text-anchor="${anchor}" class="pt">${esc(text)}</text>`;
      return;
    }
    pois += sym;
  };
  const pk = (osmMeta.peakLabels || []).filter(([x, z]) => inBox(x, z)).sort((a, b) => b[2] - a[2]);
  for (const [x, z, ele, , name] of pk) place(x, z, `${name} ${Math.round(ele)}`, `<path d="M${X(x)} ${+Z(z) - 4}l4 7h-8z" class="pk"/>`);
  for (const hh of osm.huts) if (hh.name && inBox(hh.x, hh.z)) place(hh.x, hh.z, hh.name, `<rect x="${+X(hh.x) - 3}" y="${+Z(hh.z) - 3}" width="6" height="6" class="ht"/>`);
  const route = pts.map((p) => `${X(p.x)},${Z(p.z)}`).join(' ');
  const at = (s) => pts[Math.max(0, pts.findIndex((q) => q.s >= s - 1))];
  const dots = d.steps.map((st, i) => { if (r.loop && st.kind === 'end') return ''; const p = at(st.s); return `<circle cx="${X(p.x)}" cy="${Z(p.z)}" r="6.5" class="dot k${st.kind}"/><text x="${X(p.x)}" y="${+Z(p.z) + 3}" class="dn">${i + 1}</text>`; }).join('');
  const barM = [200, 500, 1000, 2000, 5000].find((m) => m * sc > 70) || 5000;
  const map = `<svg viewBox="0 0 ${MW} ${MH}" class="map"><rect width="${MW}" height="${MH}" class="bg"/>${trails}${pois}`
    + `<polyline points="${route}" class="rt"/>${dots}`
    + `<g transform="translate(14 ${MH - 16})"><rect width="${(barM * sc).toFixed(1)}" height="4" class="bar"/><text y="-4" class="pt">${barM >= 1000 ? `${barM / 1000} km` : `${barM} m`}</text></g>`
    + `<g transform="translate(${MW - 20} 24)"><path d="M0 -14l6 14h-12z" class="pk"/><text y="12" class="dn" style="fill:#333">N</text></g></svg>`;
  // ---- profile
  const PW = 680, PH = 150, ml = 38, mb = 18, mt = 8;
  const L = pts[pts.length - 1].s;
  let hMin = Infinity, hMax = -Infinity;
  for (const p of pts) { hMin = Math.min(hMin, p.h); hMax = Math.max(hMax, p.h); }
  const lo = Math.floor((hMin - 40) / 100) * 100, hi = Math.ceil((hMax + 40) / 100) * 100;
  const PX = (s) => (ml + (s / L) * (PW - ml - 6)).toFixed(1), PY = (hv) => (mt + (1 - (hv - lo) / (hi - lo)) * (PH - mt - mb)).toFixed(1);
  const stepH = hi - lo > 900 ? 500 : hi - lo > 400 ? 200 : 100;
  let grid = '';
  for (let v = Math.ceil(lo / stepH) * stepH; v <= hi; v += stepH) grid += `<line x1="${ml}" x2="${PW - 6}" y1="${PY(v)}" y2="${PY(v)}" class="gl"/><text x="${ml - 4}" y="${+PY(v) + 3}" class="ax" text-anchor="end">${v}</text>`;
  for (let s = 1000; s < L; s += L > 12000 ? 2000 : 1000) grid += `<text x="${PX(s)}" y="${PH - 4}" class="ax" text-anchor="middle">${s / 1000} km</text>`;
  const line = pts.map((p) => `${PX(p.s)},${PY(p.h)}`).join(' ');
  const pdots = d.steps.map((st, i) => `<circle cx="${PX(st.s)}" cy="${PY(st.h)}" r="6" class="dot k${st.kind}"/><text x="${PX(st.s)}" y="${+PY(st.h) + 3}" class="dn">${i + 1}</text>`).join('');
  const prof = `<svg viewBox="0 0 ${PW} ${PH}" class="prof">${grid}<polygon points="${ml},${PH - mb} ${line} ${PW - 6},${PH - mb}" class="pa"/><polyline points="${line}" class="pl"/>${pdots}</svg>`;
  // ---- steps
  const wm = (m) => (m ? `<span class="wm" style="background:linear-gradient(${m[0]} 0 33%, ${m[1]} 33% 67%, ${m[0]} 67%)"></span>` : '');
  const rows = d.steps.map((st, i) => `<tr><td class="n"><span class="dot k${st.kind}">${i + 1}</span></td><td class="km">${(st.s / 1000).toFixed(1).replace('.', ',')}</td>`
    + `<td class="q">${esc(st.sub || '')}</td><td><b>${esc(st.title)}</b>${st.text ? `<div>${wm(st.mark)}${plain(st.text)}</div>` : ''}${st.sign ? `<div><span class="sign">${esc(st.sign)}</span></div>` : ''}</td></tr>`).join('');
  const refs = [];
  for (const l of d.legs) if (l.ref && !refs.some((q) => q.ref === l.ref)) refs.push(l);
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${esc(r.title)}</title><style>
    @page { size: A4; margin: 12mm; }
    * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font: 10pt/1.35 system-ui, -apple-system, 'Segoe UI', sans-serif; color: #1b1b1b; margin: 0; }
    h1 { font-size: 15pt; margin: 0 0 2px; } .meta { color: #555; margin-bottom: 6px; }
    .d { font: 600 8.5pt ui-monospace, monospace; padding: 0 4px; border-radius: 3px; color: #111; }
    .dT { background: #4dcc66; } .dE { background: #ffb826; } .dEE { background: #f24533; color: #fff; } .dEEA { background: #b366ff; color: #fff; }
    .refs span { display: inline-flex; align-items: center; gap: 3px; font: 600 8.5pt ui-monospace, monospace; border: 1px solid #ccc; border-radius: 3px; padding: 0 4px; margin-right: 3px; }
    .wm { display: inline-block; width: 12px; height: 9px; border-radius: 1.5px; box-shadow: 0 0 0 .6px #888; vertical-align: -1px; margin-right: 3px; }
    .sum { margin: 6px 0 8px; }
    svg { width: 100%; display: block; } .map { border: 1px solid #bbb; border-radius: 4px; margin-bottom: 6px; }
    .bg { fill: #f6f4ee; } .tr { fill: none; stroke: #b9b3a6; stroke-width: .8; } .mk { fill: none; stroke: #c98b7a; stroke-width: 1; stroke-dasharray: 3 2; }
    .rd { fill: none; stroke: #9a9a9a; stroke-width: 1.4; }
    .rt { fill: none; stroke: #6a4dff; stroke-width: 3.2; stroke-linejoin: round; stroke-linecap: round; opacity: .9; }
    .pk { fill: #7a5a2b; } .ht { fill: #e08a00; } .pt { font-size: 8px; fill: #333; } .bar { fill: #333; }
    .dot { fill: #6a4dff; stroke: #fff; stroke-width: 1.2; } .dot.kstart { fill: #2fa35a; } .dot.kend { fill: #d9352b; }
    .dn { font: 700 7.5px system-ui, sans-serif; fill: #fff; text-anchor: middle; }
    .gl { stroke: #ddd; stroke-width: .6; } .ax { font-size: 8px; fill: #666; } .pa { fill: #6a4dff; fill-opacity: .12; } .pl { fill: none; stroke: #6a4dff; stroke-width: 1.6; }
    table { width: 100%; border-collapse: collapse; margin-top: 6px; } tr { break-inside: avoid; }
    td { vertical-align: top; padding: 3px 4px; border-bottom: 1px solid #e3e3e3; } td.km, td.q { white-space: nowrap; color: #555; font: 8.5pt ui-monospace, monospace; }
    td.n { width: 20px; } td.n .dot { display: inline-grid; place-items: center; width: 16px; height: 16px; border-radius: 50%; background: #6a4dff; color: #fff; font: 700 7.5pt system-ui; }
    td.n .dot.kstart { background: #2fa35a; } td.n .dot.kend { background: #d9352b; }
    .sign { display: inline-block; margin-top: 2px; font-size: 8.5pt; background: #fff; border: 1px solid #ccc; border-left: 4px solid #d33; border-radius: 2px 6px 6px 2px; padding: 0 6px; }
    .foot { margin-top: 8px; font-size: 7.5pt; color: #666; }
  </style></head><body>
    <h1>${esc(r.title)}</h1>
    <div class="meta">${r.loop ? `Anello da ${esc(r.startName)}` : `${esc(r.startName)} → ${esc(r.endName)}`} · ${fmtKm(r.L)} · +${Math.round(r.up)} m / −${Math.round(r.dn ?? r.up)} m · ${fmtTime(r.minutes)} (stima CAI) · <span class="d d${r.diff}">${r.diff}</span></div>
    ${refs.length ? `<div class="refs">${refs.map((l) => `<span>${wm(l.mark)}${esc(l.ref)}</span>`).join('')}</div>` : ''}
    <p class="sum">${d.summary}</p>
    ${map}${prof}
    <table>${rows}</table>
    <div class="foot">Montagne di Lecco · scheda generata il ${new Date().toLocaleDateString('it-IT')}. Percorso calcolato automaticamente sulla rete OpenStreetMap: tempi stimati (4 km/h, +400 m/h, −800 m/h);
      verifica sempre segnaletica, condizioni e difficoltà sul posto. Dati © OpenStreetMap contributors (ODbL), DTM © Regione Lombardia (IODL 2.0).</div>
  </body></html>`;
  const f = document.createElement('iframe');
  f.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
  document.body.appendChild(f);
  f.contentDocument.open(); f.contentDocument.write(html); f.contentDocument.close();
  window.__lastPrint = html;
  setTimeout(() => { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { console.warn(e); } setTimeout(() => f.remove(), 60000); }, 250);
}
function downloadGpx(r) {
  const pts = r.pts || (r.pts = routeGeometry(r.segs));
  const d = r.desc || (r.desc = describeRoute(graph(), r, pts, routeMarks()));
  const ll = new Float64Array(2);
  const x = (s) => String(s).replace(/[<&"]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '"': '&quot;' }[c]));
  const plain = (h) => h.replace(/<[^>]+>/g, '');
  let wpt = '';
  for (const st of d.steps) {
    const p = pts[Math.max(0, pts.findIndex((q) => q.s >= st.s - 1))];
    toLatLon(p.x, p.z, ll);
    wpt += `<wpt lat="${ll[0].toFixed(6)}" lon="${ll[1].toFixed(6)}"><ele>${p.h.toFixed(1)}</ele><name>${x(st.title)}</name>`
      + `<desc>${x(`km ${(st.s / 1000).toFixed(1)} · ${st.sub || ''}${st.text ? ` · ${plain(st.text)}` : ''}${st.sign ? ` · Cartello: ${st.sign}` : ''}`)}</desc></wpt>\n`;
  }
  let trk = '';
  for (const p of pts) { toLatLon(p.x, p.z, ll); trk += `<trkpt lat="${ll[0].toFixed(6)}" lon="${ll[1].toFixed(6)}"><ele>${p.h.toFixed(1)}</ele></trkpt>\n`; }
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="Montagne di Lecco" xmlns="http://www.topografix.com/GPX/1/1">\n`
    + `<metadata><name>${x(r.title)}</name><desc>${(r.L / 1000).toFixed(1)} km, +${Math.round(r.up)} m, ${fmtTime(r.minutes)} (stima), difficoltà ${r.diff}. ${x(plain(d.summary))} Dati © OpenStreetMap contributors (ODbL), DTM © Regione Lombardia.</desc></metadata>\n`
    + wpt + `<trk><name>${x(r.title)}</name><trkseg>\n${trk}</trkseg></trk>\n</gpx>\n`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([gpx], { type: 'application/gpx+xml' }));
  a.download = `${r.title.replace(/[^\w\-àèéìòù ]+/gi, '').replace(/\s+/g, '_').slice(0, 60) || 'itinerario'}.gpx`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
function buildCreate() {
  // start suggestions: trailheads, huts, hubs, localities (a filtered list: a datalist with ~1500
  // options made typing sluggish)
  const seen = new Set(), starts = [];
  const add = (n, x, z, what) => { if (n && !seen.has(n)) { seen.add(n); starts.push({ n, x, z, what, key: fold(n) }); } };
  for (const t of osm.trailheads) if (!t.connector && !/sentiero a|quota /.test(t.name || '')) add(t.name, t.x, t.z, 'partenza sentieri');
  for (const h of osm.huts) add(h.name, h.x, h.z, 'rifugio');
  for (const pl of osm.places) add(pl.name, pl.x, pl.z, 'località');
  const LK = ['paese', 'frazione', 'località', 'stazione', 'funivia'];
  for (const [n, x, z, k] of osmMeta.localities || []) add(n, x, z, LK[k] || 'località');
  starts.sort((a, b) => a.n.localeCompare(b.n, 'it'));
  const inp = $('cStart'), sug = $('cSug');
  let shown = [], hi = -1;
  const close = () => { sug.hidden = true; shown = []; hi = -1; };
  const choose = (st) => { close(); inp.value = st.n; prepareGenerator().then(() => setGenStart(st.x, st.z, st.n)); };
  const render = () => {
    const q = fold(inp.value.trim());
    if (!q) { close(); return; }
    const head = [], word = [], mid = [];
    for (const st of starts) {
      const i = st.key.indexOf(q);
      if (i < 0) continue;
      (i === 0 ? head : st.key[i - 1] === ' ' || st.key[i - 1] === "'" ? word : mid).push(st);
      if (head.length >= 12) break;
    }
    shown = head.concat(word, mid).slice(0, 12);
    hi = shown.length ? 0 : -1;
    sug.innerHTML = shown.map((st, i) => `<div data-i="${i}"${i === hi ? ' class="on"' : ''}>${esc(st.n)}<span>${st.what} · ${Math.round(groundHeight(st.x, st.z))} m</span></div>`).join('');
    sug.hidden = !shown.length;
  };
  inp.addEventListener('input', () => {
    if (!inp.value.trim()) { gen.start = -1; $('cStartInfo').textContent = 'ovunque nella zona'; setRouteLabels(null, null); }
    render();
  });
  inp.addEventListener('keydown', (e) => {
    if (sug.hidden) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      hi = (hi + (e.key === 'ArrowDown' ? 1 : shown.length - 1)) % shown.length;
      sug.querySelectorAll('div').forEach((d, i) => d.classList.toggle('on', i === hi));
      sug.children[hi]?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && hi >= 0) { e.preventDefault(); choose(shown[hi]); }
    else if (e.key === 'Escape') { e.stopPropagation(); close(); }
  });
  inp.addEventListener('blur', () => setTimeout(close, 150));
  sug.addEventListener('mousedown', (e) => { const d = e.target.closest('[data-i]'); if (d) { e.preventDefault(); choose(shown[Number(d.dataset.i)]); } });
  $('cPick').addEventListener('click', (e) => {
    e.stopPropagation();
    prepareGenerator();
    gen.picking = !gen.picking;
    document.body.classList.toggle('picking', gen.picking);
    $('cPick').classList.toggle('on', gen.picking);
    $('cStartInfo').textContent = gen.picking ? 'Clicca sulla mappa il punto di partenza.' : '';
  });
  const seg = (id, key) => $(id).querySelectorAll('button').forEach((b) => b.addEventListener('click', (e) => {
    e.stopPropagation();
    gen[key] = b.dataset.v;
    $(id).querySelectorAll('button').forEach((q) => q.classList.toggle('on', q === b));
  }));
  seg('cType', 'type'); seg('cDiff', 'diff');
  $('cMarked').addEventListener('change', () => { if (gen.start >= 0 && gen.startXZ) setGenStart(gen.startXZ[0], gen.startXZ[1], gen.startName); });
  $('cGo').addEventListener('click', (e) => { e.stopPropagation(); runGenerator(); });
  $('cBack').addEventListener('click', (e) => { e.stopPropagation(); $('cResults').hidden = true; $('cForm').hidden = false; gen.rb = false; clearItinerary(); layoutPanels(); });
  const rbBack = (e) => { e.stopPropagation(); gen.rb = false; showRoadbook(); const r = gen.routes[gen.sel]; if (r?.pts) frameItinerary(r.pts); };
  $('rbClose').addEventListener('click', rbBack);
  $('rbBack').addEventListener('click', rbBack);
  document.querySelector('#rail .ri[data-d="create"]').addEventListener('click', () => prepareGenerator());
}

function buildUI() {
  const list = $('peaks');
  peaks.forEach((p, i) => {
    const b = document.createElement('button');
    const elev = p.elev != null ? `${p.elev} m` : `≈${Math.round(p.h)} m`;
    b.innerHTML = `<kbd>${i + 1}</kbd><span class="n">${p.name}</span><span class="e">${elev}</span>`;
    b.addEventListener('click', (e) => { e.stopPropagation(); gotoPeak(i); b.blur(); });
    list.appendChild(b);
  });
  VIEWPOINTS.forEach((v, k) => {
    const b = document.createElement('button');
    b.innerHTML = `<kbd>⇧${k + 1}</kbd><span class="n">${esc(v.name)}</span><span class="e">${v.hfov}°</span>`;
    b.title = v.note;
    b.addEventListener('click', (e) => { e.stopPropagation(); gotoViewpoint(k); b.blur(); });
    $('views').appendChild(b);
  });
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.key === '/') { e.preventDefault(); ui.drawer = 'explore'; ui.peaksOpen = true; layoutPanels(); saveUi(); $('search').focus(); return; }
    if (e.code === 'KeyI') { openDrawer('create'); prepareGenerator(); return; }
    const k = e.key >= '1' && e.key <= '9' ? Number(e.key) - 1 : -1;
    if (k >= 0 && k < peaks.length) gotoPeak(k);
    if (e.code === 'KeyH') document.body.classList.toggle('nohud');
    if (e.code === 'KeyV' && activePeak >= 0) overview(activePeak);
    if (e.code === 'KeyL') togglePeakNames();
    if (e.code === 'KeyO') { const ks = Object.keys(QUALITY); setQualityName(ks[(ks.indexOf(qualityName) + 1) % ks.length]); }
    if (e.code === 'Escape' && !follow.active) { if (profile) clearItinerary(); else if (ui.drawer) { ui.drawer = ''; layoutPanels(); saveUi(); } else if (nav.mode === 'fly') orbitSelectedSummit(); }
    if (e.code === 'Space' && !follow.active && nav.mode === 'fly') { e.preventDefault(); orbitSelectedSummit(); }
    if (!follow.active && (e.key === '+' || e.code === 'NumpadAdd')) { camera.speedMul = Math.min(20, camera.speedMul * 1.25); toast(`Velocità di volo ×${camera.speedMul.toFixed(2)}`); }
    if (!follow.active && (e.key === '-' || e.code === 'NumpadSubtract')) { camera.speedMul = Math.max(0.05, camera.speedMul / 1.25); toast(`Velocità di volo ×${camera.speedMul.toFixed(2)}`); }
    if ((e.code === 'KeyP' || e.code === 'KeyK') && !follow.active) togglePlay();
    if (e.code === 'KeyN') {
      const steps = [0, 0.2, 0.35, 0.5, 0.65];
      const i = steps.findIndex((v) => v >= opts.clouds - 0.01);
      opts.clouds = steps[(i + 1) % steps.length];
      renderer.setClouds(opts.clouds);
      toast(opts.clouds ? `Nuvole: ${Math.round(opts.clouds * 100)}%` : 'Cielo sereno');
    }
    if (e.code === 'KeyB') { opts.trees = !opts.trees; renderer.setTrees(opts.trees); toast(opts.trees ? 'Boschi attivi' : 'Boschi nascosti'); }
    if (follow.active) {
      if (e.code === 'KeyF' || e.code === 'Escape') endFollow();
      if (e.code === 'Space') follow.auto = !follow.auto;
      if (e.key === '+' || e.code === 'NumpadAdd' || e.code === 'Equal') stepSpeed(1);
      if (e.key === '-' || e.code === 'NumpadSubtract' || e.code === 'Minus') stepSpeed(-1);
    }
  });
  $('version').textContent = `v${__APP_VERSION__} · aggiornato il ${__APP_DATE__}`;
  $('creditsText').textContent = `${meta.attribution} · ${osmMeta.attribution}`;
  buildHutSearch();
  buildSpeed();
  $('profClose').addEventListener('click', (e) => { e.stopPropagation(); clearItinerary(); });
  buildPeakLabels();
}

// ------------------------------------------------------------------ quality: UI, dynamic resolution
// Dynamic resolution: below ~28 fps the render scale drops (to the preset's minimum), above ~50 fps
// it climbs back to the preset's maximum. Checked a few times per second, outside the frame loop.
let dynLow = 0, dynHigh = 0;
function adaptResolution(fps) {
  if (shotMode || params.has('scale')) return;
  const maxS = Math.min(quality.scale, (window.devicePixelRatio || 1) * quality.scale);
  if (fps < 28) { dynHigh = 0; if (++dynLow >= 2 && opts.renderScale > quality.minScale) { opts.renderScale = Math.max(quality.minScale, opts.renderScale * 0.85); dynLow = 0; fitCanvas(); } }
  else if (fps > 50) { dynLow = 0; if (++dynHigh >= 5 && opts.renderScale < maxS) { opts.renderScale = Math.min(maxS, opts.renderScale * 1.1); dynHigh = 0; fitCanvas(); } }
  else { dynLow = 0; dynHigh = 0; }
  const rs = $('resLabel');
  if (rs) rs.textContent = `risoluzione ${Math.round(opts.renderScale * 100)}%`;
}
let fitCanvas = () => {};
function setQualityName(name) {
  if (!QUALITY[name] || name === qualityName) return;
  const old = quality;
  qualityName = name; quality = QUALITY[name];
  store.set(QKEY, name);
  if (old.msaa !== quality.msaa || old.pre !== quality.pre) {
    // anti-aliasing and precomputed textures are fixed when the renderer is created: reload in place
    const u = new URL(location.href); u.searchParams.delete('quality'); location.replace(u.href);
    return;
  }
  renderer.setQuality(quality);
  renderer.setClouds(quality.clouds ? opts.clouds || 0.35 : 0);
  opts.renderScale = Math.min(quality.scale, (window.devicePixelRatio || 1) * quality.scale);
  fitCanvas();
  markQuality();
  updateLightPill();
  toast(`Qualità ${quality.label}`);
}
function markQuality() {
  document.querySelectorAll('#quality button').forEach((b) => b.classList.toggle('on', b.dataset.q === qualityName));
}
function togglePeakNames() {
  showPeakNames = !showPeakNames;
  store.set(NKEY, showPeakNames ? '1' : '0');
  $('namesBtn').classList.toggle('on', showPeakNames);
  toast(showPeakNames ? 'Nomi delle cime visibili' : 'Nomi delle cime nascosti');
}
function buildQualityUI() {
  const box = $('quality');
  for (const [k, q] of Object.entries(QUALITY)) {
    const b = document.createElement('button');
    b.textContent = q.label; b.dataset.q = k;
    b.addEventListener('click', (e) => { e.stopPropagation(); setQualityName(k); b.blur(); });
    box.appendChild(b);
  }
  markQuality();
  const nb = $('namesBtn');
  nb.classList.toggle('on', showPeakNames);
  nb.addEventListener('click', (e) => { e.stopPropagation(); togglePeakNames(); nb.blur(); });
}

async function main() {
  try {
    status.textContent = 'Decompressione del terreno…';
    const data = await loadTerrain();
    osm = await loadOsm();
    console.info(`OSM: ${osm.nSeg} trail segments, ${osm.nPads} pads, max ${osm.maxPerCell} items/cell, ${osm.mesh.length / 10} mesh vertices`);
    if (!qualityName) { qualityName = shotMode ? 'alta' : await guessQuality(); quality = QUALITY[qualityName]; }
    opts.msaa = quality.msaa;
    if (!params.has('pre')) opts.precomputeSize = quality.pre;
    opts.quality = quality;
    if (!params.has('scale')) opts.renderScale = Math.min(quality.scale, (window.devicePixelRatio || 1) * quality.scale);
    if (!quality.clouds && !params.has('clouds')) opts.clouds = 0;
    renderer = await createRenderer(canvas, data, osm, opts);
    for (const k of ['setRouteLine', 'setQuality', 'setSelection', 'setRoutePins', 'setSun', 'setSeason', 'setTrees', 'setClouds', 'setItinerary', 'setCursor', 'resize']) {
      const f = renderer[k];
      renderer[k] = (...a) => { needRender = true; return f(...a); };
    }
    console.info(`precompute ${renderer.precomputeMs.toFixed(0)} ms`, renderer.adapterInfo);

    const fit = () => {
      const w = Math.max(1, Math.round(canvas.clientWidth * opts.renderScale));
      const h = Math.max(1, Math.round(canvas.clientHeight * opts.renderScale));
      if (w !== canvas.width || h !== canvas.height || !fit.done) { renderer.resize(w, h); fit.done = true; }
    };
    fitCanvas = fit;
    fit();
    window.addEventListener('resize', fit);

    buildUI();
    buildLight();
    buildQualityUI();
    buildClassics();
    buildCreate();
    if (params.has('drawer')) ui.drawer = params.get('drawer');
    buildPanels();
    attachInput(canvas, { onClick: sceneClick, onDblClick: sceneDblClick });
    nav.ivp = renderer.invViewProj;
    window.__gen = { gen, setGenStart, prepareGenerator, runGenerator, downloadGpx, startCandidates };
    window.__nav = { camera, nav, peaks, osm, groundHeight, vp: renderer.viewProj, get activePeak() { return activePeak; }, get profile() { return profile; } };   // debugging / tests
    const start = params.get('peak');
    const camParam = params.get('cam');
    if (camParam) {
      const [x, y, z, yaw, pitch, vfov] = camParam.split(',').map(Number);
      placeCamera(x, y, z, (yaw * Math.PI) / 180, (pitch * Math.PI) / 180, vfov ? (vfov * Math.PI) / 180 : Math.PI / 3, true);
    } else {
      const idx = Math.max(0, peaks.findIndex((p) => p.id === start || String(peaks.indexOf(p) + 1) === start));
      gotoPeak(idx);
      const fp = params.get('follow');           // "<itinerary index>:<metres along>[:down]"
      if (fp) {
        const [oi, along, dn] = fp.split(':');
        const it = (osm.byPeak.get(peaks[idx].id) || []).flatMap((t) => t.its)[Number(oi)];
        if (it) beginFollow(dn ? reversed(it) : it, Number(along) || 0);
      }
      if (params.has('overview')) overview(idx);
      if (params.has('it')) {
        const k = Number(params.get('it'));
        const all = (osm.byPeak.get(peaks[idx].id) || []).flatMap((t) => t.its.map((it) => [it, t.name]));
        if (all[k]) setTimeout(() => {}, 0), selectItinerary(all[k][0], document.querySelectorAll('#trails .it')[k] || document.body, all[k][1], peaks[idx].name);
      }
      if (params.has('place')) selectPlace(Number(params.get('place')) || 0);
      if (params.has('classic')) { const c = osm.classics[Number(params.get('classic'))]; if (c) { ui.classics = true; ui.drawer = 'explore'; layoutPanels(); selectClassic(c, c._row); } }
      if (params.has('vp')) { viewpointKeepsLight = params.has('season') || params.has('tod'); gotoViewpoint(Number(params.get('vp')) - 1); }
    }
    status.remove();

    // HUD (updated a few times per second, not per frame)
    const hudAlt = $('alt'), hudAgl = $('agl'), hudPos = $('pos'), hudFps = $('fps'), hudSpd = $('spd');
    const fProg = $('fProg'), fState = $('fState');
    const updateFollowHud = () => {
      if (!follow.active) return;
      const o = follow.opt;
      fProg.textContent = `${fmtKm(follow.s)} / ${fmtKm(follow.total)} · quota ${Math.round(camera.y - follow.eye)} m · arrivo ${Math.round(o.h1)} m`;
      const next = o.stops.find((s) => s.along > follow.s + 5);
      const here = o.stops.find((s) => Math.abs(s.along - follow.s) <= 25);
      fState.textContent = here ? `al ${here.name}` : follow.s >= follow.total ? 'arrivato'
        : `${follow.auto ? 'in cammino' : 'in pausa'}${next ? ` · ${next.name} tra ${fmtKm(next.along - follow.s)}` : ''}`;
    };
    const ll = new Float64Array(2);
    let frames = 0, hudT = 0, last = performance.now();
    const fixedTime = params.has('t') ? Number(params.get('t')) : -1;

    const lastCam = new Float64Array(6);
    let lastAuto = -1;
    const tick = (now) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      // typing in a form field: no animation frames (dashes, panorama), so a slow GPU never lags the keys
      const typing = !follow.active && document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'checkbox';
      if (!typing) updateCamera(dt);
      // water and clouds are static: with nothing moving no frame is drawn (GPU free, input responsive)
      const moved = camera.x !== lastCam[0] || camera.y !== lastCam[1] || camera.z !== lastCam[2] || camera.yaw !== lastCam[3] || camera.pitch !== lastCam[4] || camera.fov !== lastCam[5];
      // only the panorama, camera moves, UI changes and the dashes of a selected itinerary need frames
      if (typing ? needRender : auto.mode || moved || needRender || follow.active || profile) {
        renderer.render(camera, fixedTime >= 0 ? fixedTime : now / 1000);
        frames++;
        lastCam[0] = camera.x; lastCam[1] = camera.y; lastCam[2] = camera.z; lastCam[3] = camera.yaw; lastCam[4] = camera.pitch; lastCam[5] = camera.fov;
        needRender = false;
      }
      if (auto.mode !== lastAuto) { lastAuto = auto.mode; updatePlayBtn(); }
      if (now - hudT > 400) {
        const sec = (now - hudT) / 1000;
        const fpsNow = frames / sec;
        hudFps.textContent = fpsNow.toFixed(0);
        adaptResolution(fpsNow);
        frames = 0; hudT = now;
        toLatLon(camera.x, camera.z, ll);
        hudAlt.textContent = Math.round(camera.y);
        hudAgl.textContent = Math.round(camera.agl);
        hudSpd.textContent = camera.speedMul.toFixed(2);
        hudPos.textContent = `${ll[0].toFixed(5)}N ${ll[1].toFixed(5)}E`;
        updateFollowHud();
      }
      requestAnimationFrame(tick);
    };
    if (shotMode) {
      // single off-screen frame, shown in a 2D canvas so page screenshots include the HUD
      if (params.has('gen')) {
        const [stName, ...opts2] = params.get('gen').split('|');
        await prepareGenerator();
        ui.drawer = 'create'; layoutPanels();
        const st = gen.names || nameNear(0, 0, 1);
        void st;
        const cand = [...osm.trailheads, ...osm.huts, ...osm.places, ...(osmMeta.localities || []).map(([name, x, z]) => ({ name, x, z }))].find((q) => q.name === stName);
        if (cand && stName) setGenStart(cand.x, cand.z, cand.name);
        for (const o of opts2) {
          const m = /^([dlth])(\d*\.?\d*)-(\d*\.?\d*)$/.exec(o);
          if (/^r\d/.test(o)) $('cRad').value = o.slice(1);
          if (m) { const id = { d: 'cD', l: 'cL', t: 'cT', h: 'cH' }[m[1]]; $(id + 'min').value = m[2]; $(id + 'max').value = m[3]; }
          if (o === 'ab') gen.type = 'ab';
          if (o === 'poi') $('cPoi').checked = true;
        }
        await runGenerator();
        if (params.has('rb')) {                    // test hook: rb (road book open), rb=N (step N selected)
          gen.rb = true; gen.legend = params.has('leg'); showRoadbook(); frameItinerary(gen.routes[gen.sel].pts);
          if (params.get('rb')) selectStep(Number(params.get('rb')) - 1);
        }
        if (params.has('thenit') && activePeak >= 0) {   // test hook: then pick itinerary K of the selected summit
          const all = (osm.byPeak.get(peaks[activePeak].id) || []).flatMap((t) => t.its.map((it) => [it, t.name]));
          const k = Number(params.get('thenit')) || 0;
          if (all[k]) selectItinerary(all[k][0], document.querySelectorAll('#trails .it')[k] || document.body, all[k][1], peaks[activePeak].name);
        }
      }
      updateCamera(0);
      const img = await renderer.capture(camera, fixedTime >= 0 ? fixedTime : 10);
      const snap = document.createElement('canvas');
      snap.width = img.width; snap.height = img.height;
      snap.style.cssText = 'position:fixed;inset:0;width:100%;height:100%';
      snap.getContext('2d').putImageData(img, 0, 0);
      canvas.after(snap);
      updateLabels(renderer.viewProj, camera, canvas.clientWidth, canvas.clientHeight);
      updatePeakLabels(renderer.viewProj, camera, canvas.clientWidth, canvas.clientHeight);
      toLatLon(camera.x, camera.z, ll);
      hudAlt.textContent = Math.round(camera.y); hudAgl.textContent = Math.round(camera.agl);
      hudPos.textContent = `${ll[0].toFixed(5)}N ${ll[1].toFixed(5)}E`;
      updateFollowHud();
      console.info(`hero tiles: ${renderer.heroStats.tiles}, vertices: ${renderer.heroStats.verts}; clipmap blocks: ${renderer.clipStats.blocks}/160`);
      window.__ready = true;
      return;
    }
    const lblTimer = () => {
      updateLabels(renderer.viewProj, camera, canvas.clientWidth, canvas.clientHeight);
      updatePeakLabels(renderer.viewProj, camera, canvas.clientWidth, canvas.clientHeight);
    };
    setInterval(lblTimer, 100);
    requestAnimationFrame(tick);
  } catch (err) {
    console.error(err);
    status.classList.add('error');
    status.textContent = `Errore: ${err.message}`;
    window.__error = err.message;
  }
}

main();

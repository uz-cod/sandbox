// UZ Soccer: touch controls designed for a phone held in landscape.
//
//   Left thumb  - floating joystick: it appears wherever the thumb lands on the left half, so there is
//                 nothing to find; 8 directions, like the stick.
//   Right thumb - gestures:
//                 tap         = fire tap: pass in the joystick direction (or slide / change player);
//                 swipe       = shot in exactly the swipe's direction, harder the faster the swipe;
//                 curved swipe = banana shot: the ball starts out wide and bends back like the finger did;
//                 without the ball a swipe is a slide (or volley/header) in that direction.
//   Menu        - tap the rows; the duration row is left half shorter, right half longer.
//   Match       - pause button top right; in pause, RESUME / MENU (in the player's language).
//
// The game logic is in C#: taps become the Fire bit for a few frames, swipes go to
// GameHost.TouchSwipe(dx, dy, power, curl) with a free direction, power and curl.

import { T } from './i18n.js';

const BTN = { Up: 1, Down: 2, Left: 4, Right: 8, Fire: 16 };

let deps = null;       // { canvas, getHost, getFrame, view: () => [VW, VH], L, pressKey }
let overlay, octx, ui, pauseBtn, resumeBtn, menuBtn;
let enabled = false;   // turns on with the first touch (or on a coarse-pointer device)

const joy = { id: -1, ox: 0, oy: 0, x: 0, y: 0 };
const swipe = { id: -1, pts: [] };     // points {x, y, t} of the right thumb
let fireFrames = 0;                     // frames left to hold the Fire bit for a tap
let trail = null;                       // last swipe, drawn fading out { pts, until }

export function touchEnabled() { return enabled; }

export function initTouch(d) {
  deps = d;
  overlay = document.createElement('canvas');
  overlay.id = 'touch';
  document.body.appendChild(overlay);
  octx = overlay.getContext('2d');

  ui = document.createElement('div');
  ui.id = 'touch-ui';
  ui.innerHTML = '<button id="t-pause"><i></i><i></i></button>' +
    '<div id="t-paused"><button id="t-resume"></button><button id="t-menu"></button></div>';
  document.body.appendChild(ui);
  pauseBtn = ui.querySelector('#t-pause');
  resumeBtn = ui.querySelector('#t-resume');
  menuBtn = ui.querySelector('#t-menu');
  const tapKey = (el, code) => el.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); deps.pressKey(code); });
  tapKey(pauseBtn, 'KeyP');
  tapKey(resumeBtn, 'KeyP');
  tapKey(menuBtn, 'Escape');

  const rotate = document.createElement('div');
  rotate.id = 'rotate';
  document.body.appendChild(rotate);

  if (matchMedia('(pointer: coarse)').matches) enable();

  overlay.addEventListener('pointerdown', onDown);
  overlay.addEventListener('pointermove', onMove);
  overlay.addEventListener('pointerup', onUp);
  overlay.addEventListener('pointercancel', onUp);
  // Until touch is on, the overlay lets clicks through to the canvas (desktop with a mouse).
  addEventListener('touchstart', () => enable(), { passive: true, once: true });
  addEventListener('resize', sizeOverlay);
  sizeOverlay();
}

function enable() {
  if (enabled) return;
  enabled = true;
  document.body.classList.add('touch');
  sizeOverlay();
}

function sizeOverlay() {
  const dpr = devicePixelRatio || 1;
  overlay.width = Math.round(innerWidth * dpr);
  overlay.height = Math.round(innerHeight * dpr);
  octx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

let triedFullscreen = false;
function goFullscreen() {
  // Android: fullscreen, then landscape lock (only allowed while fullscreen). iPhone Safari has
  // neither for pages; the rotate hint covers it.
  if (triedFullscreen) return;
  triedFullscreen = true;
  const el = document.documentElement;
  if (!el.requestFullscreen || document.fullscreenElement) return;
  el.requestFullscreen({ navigationUI: 'hide' })
    .then(() => screen.orientation?.lock?.('landscape'))
    .catch(() => {});
}

const minDim = () => Math.min(innerWidth, innerHeight);
const inMatch = () => deps.getFrame()?.[deps.L.Screen] === 1;
const paused = () => !!deps.getFrame()?.[deps.L.Paused];
const inTutorial = () => !!deps.getFrame()?.[deps.L.TutorialStep];

function onDown(e) {
  if (e.pointerType !== 'touch' && !enabled) return;
  enable();
  goFullscreen();
  e.preventDefault();
  overlay.setPointerCapture?.(e.pointerId);

  if ([2, 3].includes(deps.getFrame()?.[deps.L.Screen])) {   // a cup or league page: its cards and buttons
    deps.cupTap?.(e.clientX, e.clientY);
    return;
  }
  if (!inMatch()) {
    menuTap(e.clientX, e.clientY);
    return;
  }
  if (paused()) return;
  if (deps.tabTap?.(e.clientX, e.clientY)) return;   // a training tab, not the stick

  if (e.clientX < innerWidth / 2) {
    if (joy.id === -1) Object.assign(joy, { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: e.clientX, y: e.clientY });
  } else if (swipe.id === -1) {
    swipe.id = e.pointerId;
    swipe.pts = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
  }
}

function onMove(e) {
  if (e.pointerId === joy.id) {
    joy.x = e.clientX;
    joy.y = e.clientY;
    // A floating stick follows the thumb if it is dragged far past the rim.
    const r = minDim() * 0.16, dx = joy.x - joy.ox, dy = joy.y - joy.oy, d = Math.hypot(dx, dy);
    if (d > r) { joy.ox = joy.x - dx / d * r; joy.oy = joy.y - dy / d * r; }
  } else if (e.pointerId === swipe.id) {
    swipe.pts.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
  }
}

let feedbackTap = false;   // FEEDBACK tapped: open on pointerup, which browsers count as a user gesture

function onUp(e) {
  if (feedbackTap) { feedbackTap = false; deps.openFeedback(); }
  if (e.pointerId === joy.id) {
    joy.id = -1;
    return;
  }
  if (e.pointerId !== swipe.id) return;
  swipe.id = -1;
  const pts = swipe.pts;
  pts.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
  finishGesture(pts);
}

/**
 * Tap or swipe? A swipe has a chord of at least 6% of the short side of the screen.
 *   direction = chord (start -> end);
 *   power     = the better of speed and length, so a firm flick or a long sweep both shoot hard:
 *               speed 0.4 -> 1.8 short-sides per second, or length 0.15 -> 0.5 short sides;
 *   curl      = how far the path bulges off the chord (signed), relative to its length: a bow of
 *               4% is ignored (a thumb pivoting always draws a slight arc), 18% is full curl.
 */
function finishGesture(pts) {
  const a = pts[0], b = pts[pts.length - 1];
  const dx = b.x - a.x, dy = b.y - a.y, chord = Math.hypot(dx, dy);
  const m = minDim();
  if (chord < m * 0.06) {
    fireFrames = 4;   // ~65 ms: a tap, well under the 0.2 s that would start a charged shot
    return;
  }
  const ux = dx / chord, uy = dy / chord;
  const secs = Math.max((b.t - a.t) / 1000, 0.03);
  const speed = chord / m / secs;
  const clamp01 = v => Math.min(1, Math.max(0, v));
  const power = Math.max(clamp01((speed - 0.4) / 1.4), clamp01((chord / m - 0.15) / 0.35));

  // Signed distance of each point from the chord, along Perp(u) = (-uy, ux) (y points down, as in the game).
  let bulge = 0;
  for (const p of pts) {
    const d = -uy * (p.x - a.x) + ux * (p.y - a.y);
    if (Math.abs(d) > Math.abs(bulge)) bulge = d;
  }
  // A path bowed towards +Perp starts that way and must bend back: negative curl. Small wobbles are ignored.
  const ratio = bulge / chord;
  const curl = -Math.sign(ratio) * clamp01((Math.abs(ratio) - 0.04) / 0.14);

  deps.getHost()?.TouchSwipe(ux, uy, power, curl);
  navigator.vibrate?.(12);
  trail = { pts, until: performance.now() + 450, power };
}

// Menu rows, shared with drawMenu in game.js.
/** First row's y: the main page sits further from the title (fewer stray taps on a phone). */
export const menuY0 = page => (page === 0 ? 94 : page === 1 ? 74 : 82);
/** Row spacing: roomier on the main page of a phone (a finger is wider than a cursor; on a PC the
 *  keys box below needs the room). */
export const menuDY = page => (page === 1 ? 20 : page === 0 ? (enabled ? 22 : 20) : 18);
const MENU_ROWS = [8, 6, 3];   // per page: main (with 2 PLAYERS), options, language

function menuTap(x, y) {
  const host = deps.getHost(), f = deps.getFrame();
  if (!host || !f) return;
  const r = deps.canvas.getBoundingClientRect();
  const [VW, VH] = deps.view();
  const vx = (x - r.left) / r.width * VW, vy = (y - r.top) / r.height * VH;
  // Rows as drawn by drawMenu: y = menuY0(page) + i * menuDY(page), text 10 px high at scale 2;
  // each row's tap band is centred on its text and as tall as the spacing.
  const page = f[deps.L.MenuPage];
  const rows = page === 0 ? (f[deps.L.TwoPlayers] ? 8 : 7) : MENU_ROWS[page];
  for (let i = 0; i < rows; i++) {
    const dy = menuDY(page), top = menuY0(page) + i * dy + 5 - dy / 2;
    if (vy >= top && vy < top + dy) {
      if (page === 0 && i === rows - 1) feedbackTap = true;   // the last row: FEEDBACK
      host.MenuTouch(i, vx < VW / 2 ? -1 : 1);
      return;
    }
  }
}

/** Buttons the touch controls hold this frame (ORed into player 1's input). */
export function touchButtons() {
  if (!enabled) return 0;
  let b = 0;
  if (fireFrames > 0) { fireFrames--; b |= BTN.Fire; }
  if (joy.id !== -1) {
    const dx = joy.x - joy.ox, dy = joy.y - joy.oy;
    if (Math.hypot(dx, dy) > minDim() * 0.035) {
      // 8 sectors of 45 degrees, so diagonals are as easy to hit as the axes.
      const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
      const dirs = [BTN.Right, BTN.Right | BTN.Down, BTN.Down, BTN.Down | BTN.Left, BTN.Left,
        BTN.Left | BTN.Up, BTN.Up, BTN.Up | BTN.Right];
      b |= dirs[(sector + 8) % 8];
    }
  }
  return b;
}

/** Called once per animation frame after the game is drawn. */
let textLang = null;
/** The HTML labels (pause buttons, rotate notice) follow the game's language. */
function updateLabels() {
  const tx = T();
  if (textLang === tx) return;
  textLang = tx;
  pauseBtn.setAttribute('aria-label', tx.pause);
  resumeBtn.textContent = tx.resume;
  menuBtn.textContent = tx.menu;
  document.getElementById('rotate').textContent = tx.rotate;
}

export function drawTouch() {
  if (!enabled) return;
  updateLabels();
  const w = innerWidth, h = innerHeight;
  octx.clearRect(0, 0, w, h);

  const match = inMatch(), isPaused = paused();
  pauseBtn.style.display = match && !isPaused ? 'block' : 'none';
  ui.querySelector('#t-paused').style.display = match && isPaused ? 'flex' : 'none';
  if (!match || isPaused) { joy.id = -1; swipe.id = -1; return; }

  const r = minDim() * 0.16;
  if (joy.id !== -1) {
    octx.lineWidth = 3;
    octx.strokeStyle = 'rgba(255,255,255,0.35)';
    octx.beginPath(); octx.arc(joy.ox, joy.oy, r, 0, Math.PI * 2); octx.stroke();
    octx.fillStyle = 'rgba(255,225,77,0.55)';
    octx.beginPath(); octx.arc(joy.x, joy.y, r * 0.42, 0, Math.PI * 2); octx.fill();
  } else if (!inTutorial()) {   // in the tour the caption explains, and a tap just moves on
    hint(w * 0.13, h * 0.78, r, T().move);
  }
  if (swipe.id === -1 && !trail && !inTutorial()) hint(w * 0.87, h * 0.78, r, T().tapPass, T().swipeShoot);

  // The finger's path: while drawing it, and fading out after the shot.
  const now = performance.now();
  const pts = swipe.id !== -1 ? swipe.pts : trail && now < trail.until ? trail.pts : null;
  if (trail && now >= trail.until) trail = null;
  if (pts && pts.length > 1) {
    const fade = swipe.id !== -1 ? 1 : (trail.until - now) / 450;
    // Colour shows the power: yellow (soft) to red (full); while drawing, a live estimate.
    let pw = trail && swipe.id === -1 ? trail.power : 0;
    if (swipe.id !== -1) {
      const a = pts[0], b = pts[pts.length - 1], m = minDim();
      const len = Math.hypot(b.x - a.x, b.y - a.y) / m, secs = Math.max((now - a.t) / 1000, 0.03);
      pw = Math.min(1, Math.max(0, (len / secs - 0.4) / 1.4, (len - 0.15) / 0.35));
    }
    const g = Math.round(225 - 175 * pw);
    octx.lineCap = 'round';
    octx.lineJoin = 'round';
    octx.lineWidth = 6 + 4 * pw;
    octx.strokeStyle = `rgba(255,${g},${Math.round(77 * (1 - pw))},${0.7 * fade})`;
    octx.beginPath();
    octx.moveTo(pts[0].x, pts[0].y);
    for (const p of pts) octx.lineTo(p.x, p.y);
    octx.stroke();
  }
}

function hint(x, y, r, ...lines) {
  octx.lineWidth = 2;
  octx.strokeStyle = 'rgba(255,255,255,0.12)';
  octx.beginPath(); octx.arc(x, y, r, 0, Math.PI * 2); octx.stroke();
  octx.fillStyle = 'rgba(255,255,255,0.3)';
  const size = Math.round(r * 0.2);
  octx.font = `bold ${size}px ui-monospace, Menlo, Consolas, monospace`;
  octx.textAlign = 'center';
  lines.forEach((l, i) => octx.fillText(l, x, y + size * 0.35 + (i - (lines.length - 1) / 2) * size * 1.3));
}

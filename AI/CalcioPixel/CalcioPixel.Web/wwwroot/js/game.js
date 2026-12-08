// Calcio Pixel: the thin JavaScript side.
// C# (WebAssembly) owns the game; this module only reads input, keeps the requestAnimationFrame
// loop, and draws the frame buffer that C# hands over once per frame (see RenderLayout.cs).

import { initTouch, touchButtons, drawTouch, touchEnabled, MENU_Y0, MENU_DY } from './touch.js';

// ---------------------------------------------------------------- layout (keep in sync with RenderLayout.cs)
const L = {
  Screen: 0, CamX: 1, CamY: 2, ScoreA: 3, ScoreB: 4, Minute: 5, Message: 6, MenuIndex: 7,
  Duration: 8, Half: 9, Phase: 10, PlayerCount: 11, BallX: 12, BallY: 13, BallZ: 14,
  Power1: 15, Power2: 16, Humans: 17, Events: 18, Paused: 19, TeamAAttacksUp: 20, Time: 21, WaitingTaker: 22,
  Card: 23, CardTeam: 24, CardNumber: 25,
  MenuPage: 26, OptWeather: 27, OptLong: 28, OptHoles: 29, OptFire: 30, Training: 31, PitchHalfLength: 32,
  Weather: 33, WindX: 34, WindY: 35, FireX: 36, FireY: 37, FireState: 38,
  HoleCount: 39, HolesStart: 40, HoleStride: 4, TraitKind: 64, TraitTeam: 65, TraitNumber: 66,
  PlayersStart: 72, Stride: 8,
};
const F = { Keeper: 1, Sliding: 2, Down: 4, Diving: 8, HasBall: 16, Celebrating: 32, Cone: 64 };
const WEATHER_NAMES = ['CASUALE', 'SERENO', 'PIOGGIA', 'NEVE', 'FANGO', 'VENTO'];
const SFX = { Kick: 1, Whistle: 2, Goal: 4, Bounce: 8, Post: 16, Save: 32, LongWhistle: 64, Tackle: 128 };
const BTN = { Up: 1, Down: 2, Left: 4, Right: 8, Fire: 16, Menu: 32, Pause: 64 };

// ---------------------------------------------------------------- screen and world
// Internal resolution, scaled up with nearest-neighbour. 384x288 (4:3) on a PC and in the menus; in a
// match on a phone held in landscape it takes the screen's shape (see layout()).
const BASE_W = 384, BASE_H = 288;
let VW = BASE_W, VH = BASE_H;
const S = 6;                  // pixels per metre
const HW = 34;                // pitch half width
let HL = 52.5;                // pitch half length: the match sets it (the long pitch option)
const W = { Sunny: 1, Rain: 2, Snow: 3, Mud: 4, Wind: 5 };
let pitchKey = '52.5|1';
const MARGIN = 8;             // metres of stadium drawn around the lines
const GOAL_HW = 3.66, GOAL_H = 2.44, GOAL_D = 2;

const TEAMS = ['ROSSI', 'AZZURRI'];
const KITS = [
  { shirt: '#d62828', shade: '#8f1a1a', trim: '#ffffff', shorts: '#ffffff', shortsShade: '#c4c4c4', socks: '#d62828', dot: '#ff4d4d' },
  { shirt: '#4aa3df', shade: '#2b6f9e', trim: '#1d3557', shorts: '#1d3557', shortsShade: '#0f1e33', socks: '#4aa3df', dot: '#7cc8ff' },
];
const KEEPER_KITS = [
  { shirt: '#2a9d3f', shade: '#1a6327', trim: '#111111', shorts: '#111111', shortsShade: '#000000', socks: '#2a9d3f', dot: '#2a9d3f' },
  { shirt: '#f4d03f', shade: '#b8951f', trim: '#111111', shorts: '#111111', shortsShade: '#000000', socks: '#f4d03f', dot: '#f4d03f' },
];
const SKINS = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#f6d3b3'];
const HAIRS = ['#2b1b0e', '#5a3a1a', '#111111', '#c9a227', '#7a3b12'];
const MARKERS = ['', '#ffe14d', '#4dd9ff'];

const MESSAGES = ['', "CALCIO D'INIZIO", 'GOL!', 'RIMESSA LATERALE', "CALCIO D'ANGOLO",
  'RINVIO DAL FONDO', 'FINE PRIMO TEMPO', 'FINALE', 'PARATA!', 'PALO!',
  'PUNIZIONE', 'RIGORE!', 'NELLA BUCA! GOL'];

let canvas, ctx, pitchImg, host, frame = null, last = 0, version = '', lastInput = 0;

// ---------------------------------------------------------------- entry points called from C#

export async function start() {
  canvas = document.getElementById('screen');
  ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = false;
  pitchImg = buildPitch();
  resize();
  addEventListener('resize', resize);
  setupInput();
  initTouch({
    canvas, L,
    view: () => [VW, VH],
    getHost: () => host,
    getFrame: () => frame,
    pressKey: code => { latched.add(code); audio.unlock(); },
  });
  canvas.focus();

  const runtime = globalThis.Blazor?.runtime ?? await globalThis.getDotnetRuntime(0);
  const exports = await runtime.getAssemblyExports('CalcioPixel.Web.dll');
  host = exports.CalcioPixel.Web.GameHost;
  try { version = host.Version(); } catch { version = ''; }
  resize();   // now C# can be told the view size
  // Test hook for automated browser checks: ?debug exposes the last frame buffer (read-only use).
  if (new URLSearchParams(location.search).has('debug')) globalThis.__calcio = { frame: () => frame, L };
  requestAnimationFrame(loop);
}

/** Called by C# from inside Frame(): copy the MemoryView, it is only valid during the call. */
export function render(view) {
  frame = view.slice();
}

function loop(ts) {
  const dt = last ? Math.min(ts - last, 100) : 1000 / 60;
  last = ts;
  const [p1, p2] = readInput();
  host.Frame(dt, p1, p2);
  layout();   // cheap unless the screen, the window or the input mode changed
  if (frame) {
    draw(frame);
    sound(frame);
  }
  drawTouch();
  requestAnimationFrame(loop);
}

// Phone layout: a touch screen whose short side is under 600 CSS px, in landscape, during a match.
// The view then matches the screen's aspect and is zoomed in (players bigger), while staying wide
// enough to show the whole width of the pitch, so it only scrolls up and down.
const PHONE_VIEW_W = 492;   // px: the pitch plus 1 m of stadium either side (the pitch image is 504 px)
let phone = false, layoutKey = '';

function layout() {
  const inMatch = frame ? frame[L.Screen] === 1 : false;
  phone = touchEnabled() && Math.min(innerWidth, innerHeight) < 600 && innerWidth > innerHeight;
  const key = `${phone && inMatch}|${innerWidth}x${innerHeight}`;
  if (key === layoutKey) return;
  layoutKey = key;

  let w = BASE_W, h = BASE_H;
  if (phone && inMatch) {
    const aspect = innerWidth / innerHeight;
    w = PHONE_VIEW_W;
    h = Math.round(w / aspect);
  }
  if (canvas.width !== w || canvas.height !== h) {
    VW = w; VH = h;
    canvas.width = w; canvas.height = h;
    ctx.imageSmoothingEnabled = false;   // reset by resizing the canvas
  }
  host?.SetView(VW / 2 / S, VH / 2 / S);

  // PC: whole-number scale (crisp pixels) when it fits; phone: fill the screen, menus included.
  const k = Math.min(innerWidth / VW, innerHeight / VH);
  const scale = k >= 1 && !phone ? Math.floor(k) : k;
  canvas.style.width = `${Math.round(VW * scale)}px`;
  canvas.style.height = `${Math.round(VH * scale)}px`;
  document.body.classList.toggle('phone', phone && inMatch);
}

function resize() { layoutKey = ''; if (canvas) layout(); }

// ---------------------------------------------------------------- input

const keys = new Set();
const latched = new Set();   // presses shorter than a frame still count once
const GAME_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'NumpadEnter',
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyP', 'Escape', 'ShiftRight', 'ShiftLeft', 'Numpad0']);

function setupInput() {
  addEventListener('keydown', e => {
    if (GAME_KEYS.has(e.code)) e.preventDefault();
    if (!e.repeat) latched.add(e.code);
    keys.add(e.code);
    audio.unlock();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  canvas.addEventListener('pointerdown', () => { canvas.focus(); audio.unlock(); });
}

const down = code => keys.has(code) || latched.has(code);

function readInput() {
  let p1 = 0, p2 = 0;
  if (down('KeyW')) p1 |= BTN.Up;
  if (down('KeyS')) p1 |= BTN.Down;
  if (down('KeyA')) p1 |= BTN.Left;
  if (down('KeyD')) p1 |= BTN.Right;
  // Spare fire keys elsewhere on the keyboard: many keyboards cannot report some three-key chords
  // (e.g. Down + Left + Space), and a second fire key on another part of the matrix gets round it.
  if (down('Space') || down('ShiftLeft')) p1 |= BTN.Fire;
  if (down('ArrowUp')) p2 |= BTN.Up;
  if (down('ArrowDown')) p2 |= BTN.Down;
  if (down('ArrowLeft')) p2 |= BTN.Left;
  if (down('ArrowRight')) p2 |= BTN.Right;
  if (down('Enter') || down('NumpadEnter') || down('ShiftRight') || down('Numpad0')) p2 |= BTN.Fire;
  if (down('Escape')) p1 |= BTN.Menu;
  if (down('KeyP')) p1 |= BTN.Pause;

  // Gamepads: first pad is player 1, second is player 2. Stick or d-pad, any face button fires.
  const pads = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
  pads.slice(0, 2).forEach((gp, i) => {
    let b = 0;
    const ax = gp.axes[0] ?? 0, ay = gp.axes[1] ?? 0, pressed = n => gp.buttons[n]?.pressed;
    if (ay < -0.4 || pressed(12)) b |= BTN.Up;
    if (ay > 0.4 || pressed(13)) b |= BTN.Down;
    if (ax < -0.4 || pressed(14)) b |= BTN.Left;
    if (ax > 0.4 || pressed(15)) b |= BTN.Right;
    if (pressed(0) || pressed(1) || pressed(2) || pressed(3)) b |= BTN.Fire;
    if (pressed(9)) b |= BTN.Pause;
    if (pressed(8)) b |= BTN.Menu;
    if (b) audio.unlock();
    if (i === 0) p1 |= b; else p2 |= b;
  });

  const t = touchButtons();
  if (t) audio.unlock();
  p1 |= t;

  latched.clear();
  lastInput = p1 | p2;
  return [p1, p2];
}

// ---------------------------------------------------------------- 3x5 bitmap font

const GLYPHS = {
  A: '010101111101101', B: '110101110101110', C: '011100100100011', D: '110101101101110',
  E: '111100110100111', F: '111100110100100', G: '011100101101011', H: '101101111101101',
  I: '111010010010111', J: '001001001101010', K: '101101110101101', L: '100100100100111',
  M: '101111111101101', N: '110101101101101', O: '010101101101010', P: '110101110100100',
  Q: '010101101110011', R: '110101110101101', S: '011100010001110', T: '111010010010010',
  U: '101101101101111', V: '101101101101010', W: '101101111111101', X: '101101010101101',
  Y: '101101010010010', Z: '111001010100111',
  0: '111101101101111', 1: '010110010010111', 2: '110001010100111', 3: '110001010001110',
  4: '101101111001001', 5: '111100110001110', 6: '011100111101111', 7: '111001010010010',
  8: '111101111101111', 9: '111101111001110',
  '!': '010010010000010', '-': '000000111000000', ':': '000010000010000', '.': '000000000000010',
  "'": '010010000000000', '/': '001001010100100', '>': '100010001010100', '<': '001010100010001',
  '+': '000010111010000', '=': '000111000111000', ',': '000000000010100', '(': '010100100100010',
  ')': '010001001001010', '?': '110001010000010',
  '#': '0101011111010101111101010',   // 5 px wide: glyph width = length / 5

};

const glyphWidth = ch => (GLYPHS[ch.toUpperCase()]?.length ?? 15) / 5;

function textWidth(str, scale = 1) {
  let w = 0;
  for (const ch of str) w += (glyphWidth(ch) + 1) * scale;
  return w - scale;
}

function text(str, x, y, color = '#fff', scale = 1, shadow = '#000') {
  // Big type gets a half-pixel drop shadow, so it reads as depth rather than a second copy.
  const off = scale >= 3 ? Math.ceil(scale / 2) : scale;
  if (shadow) drawText(str, x + off, y + off, shadow, scale);
  drawText(str, x, y, color, scale);
}

function textCentered(str, y, color, scale = 1, shadow = '#000') {
  text(str, Math.round((VW - textWidth(str, scale)) / 2), y, color, scale, shadow);
}

function drawText(str, x, y, color, scale) {
  ctx.fillStyle = color;
  for (const ch of str) {
    const g = GLYPHS[ch.toUpperCase()];
    const w = glyphWidth(ch);
    if (g) {
      for (let r = 0; r < 5; r++)
        for (let c = 0; c < w; c++)
          if (g[r * w + c] === '1') ctx.fillRect(x + c * scale, y + r * scale, scale, scale);
    }
    x += (w + 1) * scale;
  }
}

// ---------------------------------------------------------------- the pitch (drawn once)

function buildPitch(weather = W.Sunny) {
  const w = (2 * HW + 2 * MARGIN) * S, h = (2 * HL + 2 * MARGIN) * S;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const X = x => Math.round((x + HW + MARGIN) * S);
  const Y = y => Math.round((y + HL + MARGIN) * S);
  const px = (x, y, color) => { g.fillStyle = color; g.fillRect(x, y, 1, 1); };

  // Mown stripes across the whole bowl.
  const band = (2 * HL) / 20;
  for (let i = -4; i < 24; i++) {
    const stripes = weather === W.Snow ? ['#e6ecf2', '#f2f5f9'] : weather === W.Rain ? ['#357d33', '#3c8939']
      : weather === W.Mud ? ['#4a8436', '#52903c'] : ['#3f8f3a', '#479c41'];
    g.fillStyle = stripes[i & 1];
    g.fillRect(0, Y(-HL + i * band), w, Math.ceil(band * S) + 1);
  }

  // Crowd beyond the advertising boards.
  const boards = 5;
  const crowd = (x0, y0, cw, ch) => {
    g.fillStyle = '#1b1f2a';
    g.fillRect(x0, y0, cw, ch);
    const colors = ['#d62828', '#4aa3df', '#ffffff', '#f4d03f', '#e0ac69', '#8d5524', '#2b2f3a'];
    for (let y = y0; y < y0 + ch; y += 2)
      for (let x = x0 + ((y >> 1) & 1); x < x0 + cw; x += 2)
        px(x, y, colors[(x * 7 + y * 13 + ((x * y) >> 3)) % colors.length]);
  };
  crowd(0, 0, w, Y(-HL - boards) - 1);
  crowd(0, Y(HL + boards) + 2, w, h - Y(HL + boards) - 2);
  crowd(0, 0, X(-HW - boards) - 1, h);
  crowd(X(HW + boards) + 2, 0, w - X(HW + boards) - 2, h);

  // Advertising boards: coloured segments.
  const ads = ['#d62828', '#ffe14d', '#1d3557', '#ffffff', '#2a9d3f', '#4aa3df'];
  for (let i = 0, x = X(-HW - boards); x < X(HW + boards) + 2; x += 30, i++) {
    g.fillStyle = ads[i % ads.length];
    g.fillRect(x, Y(-HL - boards) - 1, 30, 3);
    g.fillRect(x, Y(HL + boards), 30, 3);
  }
  for (let i = 0, y = Y(-HL - boards); y < Y(HL + boards) + 2; y += 30, i++) {
    g.fillStyle = ads[(i + 3) % ads.length];
    g.fillRect(X(-HW - boards) - 1, y, 3, 30);
    g.fillRect(X(HW + boards), y, 3, 30);
  }

  // Lines.
  // Weather on the grass: worn mud in the goalmouths and the centre, puddles in the rain, footprints in the snow.
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const blob = (cx, cy, rx, ry, color, n) => {
    g.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd());
      const x = cx + Math.cos(a) * rx * r, y = cy + Math.sin(a) * ry * r;
      g.fillRect(X(x) - 2, Y(y) - 1, 4 + Math.floor(rnd() * 4), 2 + Math.floor(rnd() * 2));
    }
  };
  if (weather === W.Mud) {
    for (const s of [-1, 1]) { blob(0, s * (HL - 6), 9, 6, '#6b4a2b', 260); blob(0, s * (HL - 5), 5, 4, '#5a3c22', 120); }
    blob(0, 0, 10, 8, '#6b4a2b', 220);
    for (let i = 0; i < 40; i++) blob((rnd() - 0.5) * 2 * HW, (rnd() - 0.5) * 2 * HL, 2.5, 1.5, rnd() < 0.5 ? '#6b4a2b' : '#7a5733', 12);
  } else if (weather === W.Rain) {
    for (let i = 0; i < 30; i++) {
      const x = (rnd() - 0.5) * 2 * HW, y = (rnd() - 0.5) * 2 * HL;
      blob(x, y, 2 + rnd() * 2, 1 + rnd(), 'rgba(120,170,200,0.35)', 18);
    }
  } else if (weather === W.Snow) {
    for (let i = 0; i < 30; i++) blob((rnd() - 0.5) * 2 * HW, (rnd() - 0.5) * 2 * HL, 3, 2, 'rgba(160,175,195,0.35)', 10);
  }

  // Lines: white, or blue on snow so they can still be seen.
  const white = weather === W.Snow ? '#3060d0' : '#f4f4f4';
  g.fillStyle = white;
  const hline = (x1, x2, y) => g.fillRect(X(x1), Y(y), X(x2) - X(x1) + 1, 1);
  const vline = (x, y1, y2) => g.fillRect(X(x), Y(y1), 1, Y(y2) - Y(y1) + 1);
  const rect = (x1, y1, x2, y2) => { hline(x1, x2, y1); hline(x1, x2, y2); vline(x1, y1, y2); vline(x2, y1, y2); };
  const arc = (cx, cy, r, keep = () => true) => {
    const steps = Math.ceil(r * S * 8);
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (keep(x, y)) g.fillRect(X(x), Y(y), 1, 1);
    }
  };
  const spot = (x, y) => g.fillRect(X(x) - 1, Y(y) - 1, 2, 2);

  rect(-HW, -HL, HW, HL);
  hline(-HW, HW, 0);
  arc(0, 0, 9.15);
  spot(0, 0);
  for (const s of [-1, 1]) {
    const line = s * HL, box = s * (HL - 16.5), area = s * (HL - 5.5), pen = s * (HL - 11);
    rect(-20.16, Math.min(line, box), 20.16, Math.max(line, box));
    rect(-9.16, Math.min(line, area), 9.16, Math.max(line, area));
    spot(0, pen);
    arc(0, pen, 9.15, (x, y) => s < 0 ? y > box : y < box);
    for (const sx of [-1, 1]) arc(sx * HW, line, 1, (x, y) => Math.abs(x) <= HW && Math.abs(y) <= HL);
  }
  return c;
}

// ---------------------------------------------------------------- frame drawing

let camPx = 0, camPy = 0;
const SX = x => Math.round(x * S) - camPx + VW / 2;
const SY = y => Math.round(y * S) - camPy + VH / 2;

function draw(f) {
  camPx = Math.round(f[L.CamX] * S);
  camPy = Math.round(f[L.CamY] * S);
  const time = f[L.Time];
  const weather = f[L.Weather] || W.Sunny;
  const key = `${f[L.PitchHalfLength] || 52.5}|${weather}`;
  if (key !== pitchKey) {
    pitchKey = key;
    HL = f[L.PitchHalfLength] || 52.5;
    pitchImg = buildPitch(weather);
  }

  ctx.fillStyle = '#1b3a1f';   // behind the pitch image, in case the view is wider than the stadium
  ctx.fillRect(0, 0, VW, VH);
  ctx.drawImage(pitchImg, -Math.round((HW + MARGIN) * S) - camPx + VW / 2, -Math.round((HL + MARGIN) * S) - camPy + VH / 2);
  drawGoal(-1);
  drawHoles(f, time);

  // Gather sprites and draw them back to front.
  const n = f[L.PlayerCount];
  const sprites = [];
  for (let i = 0; i < n; i++) {
    const o = L.PlayersStart + i * L.Stride;
    sprites.push({ kind: 0, y: f[o + 1], o });
  }
  const ballY = f[L.BallY];
  if (f[L.Screen] === 1 || n > 0) sprites.push({ kind: 1, y: ballY + 0.01 });
  sprites.sort((a, b) => a.y - b.y);

  for (const s of sprites) {
    if (s.kind === 1) { if (f[L.BallZ] > -0.5) drawBall(f[L.BallX], ballY, f[L.BallZ], time, weather === W.Snow); }
    else if (f[s.o + 5] & F.Cone) drawCone(SX(f[s.o]), SY(f[s.o + 1]));
    else {
      const o = s.o;
      drawPlayer(SX(f[o]), SY(f[o + 1]), f[o + 2], f[o + 3], f[o + 4], f[o + 5], f[o + 6], f[o + 7],
        f[o + 7] === 1 ? f[L.Power1] : f[o + 7] === 2 ? f[L.Power2] : 0);
    }
  }
  drawGoal(1);
  drawTraitTag(f, time);
  drawWeather(f, weather, time);

  if (f[L.Screen] === 0) drawMenu(f, time);
  else drawHud(f, time);
}

function rectPx(x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

function drawGoal(side) {
  const xl = SX(-GOAL_HW), xr = SX(GOAL_HW), w = xr - xl + 1;
  const gy = SY(side * HL);
  const h = Math.round(GOAL_H * S), d = Math.round(GOAL_D * S);
  // Net region on screen: top goal sits "behind" the line (up), bottom goal sticks out below it.
  const top = side < 0 ? gy - h - d : gy - h;
  const bottom = side < 0 ? gy : gy + d;
  if (bottom < -20 || top > VH + 20) return;

  // The near (bottom) goal is between the camera and the players: keep its net see-through.
  ctx.fillStyle = side < 0 ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.05)';
  ctx.fillRect(xl, top, w, bottom - top);
  ctx.fillStyle = side < 0 ? 'rgba(255,255,255,0.35)' : 'rgba(255,255,255,0.22)';
  for (let x = xl + 2; x < xr; x += 3) ctx.fillRect(x, top, 1, bottom - top);
  for (let y = top + 2; y < bottom; y += 3) ctx.fillRect(xl, y, w, 1);

  // Frame: posts, crossbar, back of the net.
  const white = '#ffffff';
  rectPx(xl, gy - h, 1, h + 1, white);
  rectPx(xr, gy - h, 1, h + 1, white);
  rectPx(xl, gy - h, w, 1, white);
  ctx.fillStyle = 'rgba(220,220,220,0.8)';
  if (side < 0) {
    ctx.fillRect(xl, gy - h - d, w, 1);
    ctx.fillRect(xl, gy - h - d, 1, d);
    ctx.fillRect(xr, gy - h - d, 1, d);
  } else {
    ctx.fillRect(xl, gy + d, w, 1);
    ctx.fillRect(xl, gy - h + d, 1, h);
    ctx.fillRect(xr, gy - h + d, 1, h);
  }
}

// Holes: a flashing warning ring (with a "!") before they open, then a dark pit with an earth rim.
function drawHoles(f, time) {
  for (let i = 0; i < f[L.HoleCount]; i++) {
    const o = L.HolesStart + i * L.HoleStride;
    const cx = SX(f[o]), cy = SY(f[o + 1]), r = f[o + 2] * S, state = f[o + 3];
    if (r < 0.5) continue;
    if (state < 1) {
      if (Math.floor(time * 8) % 2 === 0) {
        ctx.fillStyle = '#ffe14d';
        for (let a = 0; a < 24; a += 2) {
          const t = a / 24 * Math.PI * 2;
          ctx.fillRect(Math.round(cx + Math.cos(t) * r), Math.round(cy + Math.sin(t) * r * 0.7), 2, 1);
        }
        text('!', cx - 2, cy - 4, '#ffe14d', 1, '#000');
      }
      continue;
    }
    const ell = (rx, ry, color) => {
      ctx.fillStyle = color;
      for (let y = -Math.floor(ry); y <= ry; y++) {
        const w = Math.round(rx * Math.sqrt(Math.max(0, 1 - (y * y) / (ry * ry))));
        ctx.fillRect(cx - w, cy + y, 2 * w + 1, 1);
      }
    };
    ell(r + 2, r * 0.7 + 1.5, '#6b4a2b');
    ell(r, r * 0.7, '#140c06');
    ell(r - 1.5, r * 0.7 - 2, '#000000');
    ctx.fillStyle = '#8a6440';
    ctx.fillRect(cx - Math.round(r), cy - Math.round(r * 0.7) - 1, Math.round(2 * r), 1);
  }
}

// A player's speciality, in a tag over his head when he gets the ball.
const TRAITS = [null,
  { name: 'BOMBER', color: '#ff5a3c' },
  { name: 'ALA VELOCE', color: '#4dd2ff' },
  { name: 'MACELLAIO', color: '#c08bff' },
  { name: 'SAPONETTA', color: '#ffe14d' }];

function drawTraitTag(f, time) {
  const tr = TRAITS[f[L.TraitKind]];
  if (!tr) return;
  for (let i = 0; i < f[L.PlayerCount]; i++) {
    const o = L.PlayersStart + i * L.Stride;
    if (f[o + 2] !== f[L.TraitTeam] || f[o + 6] !== f[L.TraitNumber] || (f[o + 5] & F.Cone)) continue;
    const label = `N.${f[o + 6]} ${tr.name}`;
    const w = textWidth(label, 1) + 4, x = SX(f[o]) - (w >> 1), y = SY(f[o + 1]) - 24 - (Math.floor(time * 4) & 1);
    rectPx(x - 1, y - 1, w + 2, 11, '#000000');
    rectPx(x, y, w, 9, tr.color);
    text(label, x + 2, y + 2, '#000000', 1, null);
    rectPx(SX(f[o]) - 1, y + 9, 3, 1, tr.color);
    rectPx(SX(f[o]), y + 10, 1, 1, tr.color);
    return;
  }
}

// Rain, snow and wind drawn over the pitch, in screen space; the flakes drift with the wind.
function hash(i) { const x = Math.sin(i * 127.1) * 43758.5453; return x - Math.floor(x); }

function drawWeather(f, weather, time) {
  const wx = f[L.WindX], wy = f[L.WindY];
  if (weather === W.Rain) {
    ctx.fillStyle = 'rgba(180,205,255,0.55)';
    for (let i = 0; i < 140; i++) {
      const x = Math.floor((hash(i) * VW + time * 60) % VW);
      const y = Math.floor((hash(i + 500) * VH + time * 340) % VH);
      ctx.fillRect(x, y, 1, 4);
      ctx.fillRect(x - 1, y + 4, 1, 2);
    }
    ctx.fillStyle = 'rgba(20,30,50,0.12)';
    ctx.fillRect(0, 0, VW, VH);
  } else if (weather === W.Snow) {
    ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 110; i++) {
      const sp = 18 + hash(i + 900) * 22;
      const x = Math.floor(((hash(i) * VW + Math.sin(time * 1.3 + i) * 6 - camPx * 0.3) % VW + VW) % VW);
      const y = Math.floor(((hash(i + 300) * VH + time * sp - camPy * 0.3) % VH + VH) % VH);
      ctx.fillRect(x, y, i % 3 === 0 ? 2 : 1, i % 3 === 0 ? 2 : 1);
    }
  } else if (weather === W.Wind) {
    // Streaks of air blowing with the wind, and the wind sock on the HUD shows how strong.
    const len = Math.hypot(wx, wy) || 1, ux = wx / len, uy = wy / len;
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    for (let i = 0; i < 24; i++) {
      const speed = 90 + hash(i + 40) * 60;
      const x = ((hash(i) * VW + ux * time * speed) % VW + VW) % VW;
      const y = ((hash(i + 70) * VH + uy * time * speed) % VH + VH) % VH;
      for (let k = 0; k < 8; k++) ctx.fillRect(Math.floor(x - ux * k * 2), Math.floor(y - uy * k * 2), 1, 1);
    }
  }
}

// HUD wind indicator: an arrow pointing where the wind blows, longer the stronger.
function drawWindSock(f, x, y) {
  const wx = f[L.WindX], wy = f[L.WindY], len = Math.hypot(wx, wy);
  if (len < 0.1) return;
  text('VENTO', x, y, '#cfe8ff', 1, null);
  const cx = x + textWidth('VENTO ') + 8, cy = y + 3, ux = wx / len, uy = wy / len, l = 3 + len;
  ctx.fillStyle = '#ffffff';
  for (let k = -l; k <= l; k++) ctx.fillRect(Math.round(cx + ux * k), Math.round(cy + uy * k), 1, 1);
  for (const side of [-1, 1]) {
    const bx = -ux * 3 + -uy * side * 2.5, by = -uy * 3 + ux * side * 2.5;
    for (let k = 0; k <= 3; k++) ctx.fillRect(Math.round(cx + ux * l + bx * k / 3), Math.round(cy + uy * l + by * k / 3), 1, 1);
  }
}

function drawBall(x, y, z, time, orange = false) {
  const sx = SX(x), sy = SY(y);
  const lift = Math.round(z * S);
  // The shadow slides away to the bottom right as the ball climbs (light from the top left).
  const off = Math.round(z * S * 0.35);
  ctx.fillStyle = 'rgba(0,0,0,0.4)';
  ctx.fillRect(sx - 2 + off, sy + (off >> 1), 4, 1);
  ctx.fillRect(sx - 1 + off, sy + 1 + (off >> 1), 2, 1);

  // A round ball: 4x4 with the corners knocked off, 5x5 when it is high (closer to the camera).
  const big = z > 2.5;
  const d = big ? 5 : 4;
  const left = sx - 2, top = sy - lift - d;
  const body = orange ? '#ff8a1e' : '#ffffff', shade = orange ? '#c35d00' : '#b8b8b8';
  rectPx(left + 1, top, d - 2, d, body);
  rectPx(left, top + 1, d, d - 2, body);
  // Shade on the side away from the light, and a dark panel that turns as it rolls.
  rectPx(left + d - 2, top + d - 1, 1, 1, shade);
  rectPx(left + d - 1, top + d - 2, 1, 1, shade);
  const t = Math.floor(time * 12) & 3;
  rectPx(left + 1 + (t & 1), top + 1 + (t >> 1), big ? 2 : 1, 1, '#333333');
}

function drawPlayer(sx, sy, team, dir, frameNo, flags, number, marker, power) {
  const keeper = flags & F.Keeper;
  const kit = keeper ? KEEPER_KITS[team] : KITS[team];
  const skin = SKINS[(number * 7 + team * 3) % SKINS.length];
  const hair = HAIRS[(number * 5 + team * 2) % HAIRS.length];

  // Cast shadow, falling diagonally to the bottom right (lying players get a flat one).
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  if (flags & (F.Sliding | F.Down | F.Diving)) ctx.fillRect(sx - 4, sy, 9, 1);
  else {
    ctx.fillRect(sx - 1, sy, 4, 1);
    ctx.fillRect(sx + 1, sy + 1, 4, 1);
    ctx.fillRect(sx + 3, sy + 2, 3, 1);
  }

  // The player you control: a coloured ring on the grass under the feet, drawn below the sprite.
  if (marker) {
    const c = MARKERS[marker];
    rectPx(sx - 2, sy - 1, 5, 1, c);
    rectPx(sx - 2, sy + 2, 5, 1, c);
    rectPx(sx - 4, sy, 1, 2, c);
    rectPx(sx + 4, sy, 1, 2, c);
    rectPx(sx - 3, sy - 1, 1, 1, c); rectPx(sx + 3, sy - 1, 1, 1, c);
    rectPx(sx - 3, sy + 2, 1, 1, c); rectPx(sx + 3, sy + 2, 1, 1, c);
  }

  if (flags & (F.Sliding | F.Down | F.Diving)) {
    drawLying(sx, sy, dir, flags, kit, skin, hair);
  } else {
    drawStanding(sx, sy, dir, frameNo, flags, kit, skin, hair);
  }

  if (marker) {
    // Arrow above the head, with a dark outline so it reads on any stripe of grass.
    const c = MARKERS[marker];
    rectPx(sx - 3, sy - 18, 7, 1, '#000000');
    rectPx(sx - 3, sy - 17, 7, 1, c);
    rectPx(sx - 2, sy - 16, 5, 1, c);
    rectPx(sx - 1, sy - 15, 3, 1, c);
    rectPx(sx, sy - 14, 1, 1, c);
    if (power > 0) {
      rectPx(sx - 5, sy - 22, 11, 3, '#000000');
      rectPx(sx - 4, sy - 21, Math.max(1, Math.round(9 * power)), 1, power < 0.5 ? '#ffe14d' : power < 0.85 ? '#ff9f1c' : '#ff3b30');
    }
  }
}

function drawStanding(sx, sy, dir, frameNo, flags, kit, skin, hair) {
  const horizontal = dir === 0 || dir === 4;
  const facingUp = dir >= 5 && dir <= 7;
  const stride = frameNo === 1 || frameNo === 3;

  // Legs: skin above a sock pixel; a lifted leg is drawn one pixel higher.
  let xl, xr, liftL = 0, liftR = 0;
  if (horizontal || dir === 1 || dir === 3 || dir === 5 || dir === 7) {
    xl = stride ? sx - 2 : sx - 1;
    xr = stride ? sx + 1 : sx;
  } else {
    xl = sx - 1; xr = sx;
    if (frameNo === 1) liftL = 1;
    if (frameNo === 3) liftR = 1;
  }
  for (const [x, lift] of [[xl, liftL], [xr, liftR]]) {
    rectPx(x, sy - 3 - lift, 1, 2, skin);
    rectPx(x, sy - 1 - lift, 1, 1, kit.socks);
  }

  rectPx(sx - 2, sy - 5, 4, 2, kit.shorts);
  rectPx(sx + 1, sy - 5, 1, 2, kit.shortsShade);
  rectPx(sx - 2, sy - 8, 4, 3, kit.shirt);
  rectPx(sx + 1, sy - 8, 1, 3, kit.shade);
  rectPx(sx - 2, sy - 6, 3, 1, kit.shade);
  if (!facingUp) rectPx(sx - 1, sy - 8, 2, 1, kit.trim);

  // Arms swing with the stride, or go up in celebration.
  if (flags & F.Celebrating) {
    rectPx(sx - 3, sy - 11, 1, 3, skin);
    rectPx(sx + 2, sy - 11, 1, 3, skin);
  } else {
    const swing = stride ? (frameNo === 1 ? 1 : -1) : 0;
    rectPx(sx - 3, sy - 8 + Math.max(0, swing), 1, 2, kit.shirt);
    rectPx(sx - 3, sy - 6 + Math.max(0, swing), 1, 1, skin);
    rectPx(sx + 2, sy - 8 + Math.max(0, -swing), 1, 2, kit.shade);
    rectPx(sx + 2, sy - 6 + Math.max(0, -swing), 1, 1, skin);
  }

  rectPx(sx - 1, sy - 10, 2, 2, skin);
  rectPx(sx - 1, sy - 11, 2, 1, hair);
  if (facingUp) rectPx(sx - 1, sy - 10, 2, 1, hair);
  else if (dir === 0) rectPx(sx - 1, sy - 10, 1, 1, hair);
  else if (dir === 4) rectPx(sx, sy - 10, 1, 1, hair);
}

function drawLying(sx, sy, dir, flags, kit, skin, hair) {
  // Direction vector from the 8-way index (0 = right, 2 = down).
  const a = dir * Math.PI / 4, fx = Math.cos(a), fy = Math.sin(a);
  const diving = flags & F.Diving;
  const lift = diving ? 4 : 0;
  // Slides go feet first, dives go hands first.
  const lead = diving ? -1 : 1;

  if (Math.abs(fx) >= Math.abs(fy)) {
    const s = fx >= 0 ? 1 : -1;        // +1 = feet to the right for a slide
    const k = s * lead;
    const y = sy - 3 - lift;
    const at = (dx, w, color, dy = 0, h = 2) => rectPx(k > 0 ? sx + dx : sx - dx - w + 1, y + dy, w, h, color);
    at(-5, 2, skin);           // head
    at(-6, 1, hair);
    at(-3, 4, kit.shirt);      // body
    at(1, 2, kit.shorts);
    at(3, 2, skin, 1, 1);      // legs
    at(5, 1, kit.socks, 1, 1);
    if (diving) at(-8, 2, skin, 0, 1);   // arms reaching out
  } else {
    const s = fy >= 0 ? 1 : -1;        // +1 = feet towards the bottom for a slide
    const k = s * lead;
    const at = (dy, h, color, dx = -1, w = 3) => rectPx(sx + dx, k > 0 ? sy - 6 + dy - lift : sy - 6 - dy - h + 1 - lift, w, h, color);
    at(-4, 2, skin, -1, 2);
    at(-5, 1, hair, -1, 2);
    at(-2, 3, kit.shirt);
    at(1, 2, kit.shorts);
    at(3, 2, skin, -1, 1);
    at(3, 2, skin, 1, 1);
    at(5, 1, kit.socks, -1, 1);
    at(5, 1, kit.socks, 1, 1);
  }
}

// ---------------------------------------------------------------- HUD, menu

// Training cone: orange, a white band, a dark base and a shadow cast like the players'.
function drawCone(sx, sy) {
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(sx - 1, sy, 6, 2);
  rectPx(sx - 3, sy - 1, 7, 2, '#2b2b2b');
  rectPx(sx - 2, sy - 3, 5, 2, '#ff7a1a');
  rectPx(sx - 1, sy - 5, 3, 2, '#ffffff');
  rectPx(sx - 1, sy - 7, 3, 2, '#ff7a1a');
  rectPx(sx, sy - 8, 1, 1, '#ff7a1a');
  rectPx(sx - 2, sy - 3, 1, 2, '#c95300');
}

const TRAINING_TIPS_KEYS = [
  'SLALOM TRA I BIRILLI: SE LI TOCCHI PERDI PALLA',
  'TOCCO BREVE DI FUOCO = PASSAGGIO A UN COMPAGNO',
  'TIENI PREMUTO FUOCO PER TIRARE: PIU A LUNGO, PIU FORTE',
  'DOPO IL TIRO: LEVA DI LATO = EFFETTO A GIRO',
  'DOPO IL TIRO: LEVA AVANTI = PALLA BASSA, INDIETRO = ALTA',
  'IL PORTIERE TI RIDA SEMPRE LA PALLA',
  'SENZA PALLA: FUOCO = SCIVOLATA O CAMBIO GIOCATORE',
];
const TRAINING_TIPS_TOUCH = [
  'SLALOM TRA I BIRILLI: SE LI TOCCHI PERDI PALLA',
  'TOCCO A DESTRA = PASSAGGIO A UN COMPAGNO',
  'SWIPE = TIRO NELLA DIREZIONE DEL DITO',
  'SWIPE VELOCE = TIRO FORTE',
  'SWIPE CURVO = TIRO A GIRO, LA PALLA SEGUE LA CURVA',
  'IL PORTIERE TI RIDA SEMPRE LA PALLA',
  'SENZA PALLA: SWIPE = SCIVOLATA',
];

function drawTrainingHud(f, time) {
  rectPx(0, 0, VW, 9, 'rgba(0,0,0,0.6)');
  rectPx(3, 2, 5, 5, '#ff7a1a');
  text('ALLENAMENTO', 10, 2, '#ffffff', 1, null);
  const goals = `GOL ${f[L.ScoreA]}`;
  text(goals, VW - textWidth(goals) - 4, 2, '#ffe14d', 1, null);
  const tips = touchEnabled() ? TRAINING_TIPS_TOUCH : TRAINING_TIPS_KEYS;
  const tip = tips[Math.floor(time / 6) % tips.length];
  // Under the scoreboard on a PC (the radar is bottom right), at the bottom on a phone (radar top right).
  const y = phone ? VH - 14 : 13;
  rectPx(0, y - 3, VW, 13, 'rgba(0,0,0,0.5)');
  textCentered(tip, y, '#ffe14d', 1, null);
}

function drawHud(f, time) {
  if (f[L.Training]) { drawTrainingHud(f, time); drawHudCommon(f, time); return; }
  // Scoreboard.
  rectPx(0, 0, VW, 9, 'rgba(0,0,0,0.6)');
  const sa = String(f[L.ScoreA]), sb = String(f[L.ScoreB]);
  rectPx(3, 2, 5, 5, KITS[0].shirt);
  text(`${TEAMS[0]} ${sa}`, 10, 2, '#ffffff', 1, null);
  const mid = 10 + textWidth(`${TEAMS[0]} ${sa}`) + 4;
  text('-', mid, 2, '#aaaaaa', 1, null);
  text(`${sb} ${TEAMS[1]}`, mid + 8, 2, '#ffffff', 1, null);
  rectPx(mid + 8 + textWidth(`${sb} ${TEAMS[1]}`) + 3, 2, 5, 5, KITS[1].shirt);
  const clock = `${f[L.Half] === 1 ? '1T' : '2T'} ${String(f[L.Minute]).padStart(2, '0')}'`;
  text(clock, VW - textWidth(clock) - 4, 2, '#ffe14d', 1, null);
  drawHudCommon(f, time);
}

// Messages, cards, prompts, pause and radar: the same in a match and in practice.
function drawHudCommon(f, time) {
  if (f[L.Weather] === W.Wind) drawWindSock(f, 4, f[L.Training] && !phone ? 26 : 13);

  // Big messages.
  const msg = MESSAGES[f[L.Message]] ?? '';
  if (msg === 'GOL!') {
    const colors = ['#ffe14d', '#ffffff', '#ff4d4d'];
    textCentered('GOL!', 96, colors[Math.floor(time * 8) % colors.length], 6, '#000');
  } else if (msg) {
    const isFull = msg === 'FINALE';
    if (f[L.Weather] === W.Snow) rectPx(0, (isFull ? 100 : 40) - 4, VW, isFull ? 28 : 18, 'rgba(0,0,0,0.35)');   // white on snow
    textCentered(msg, isFull ? 100 : 40, '#ffffff', isFull ? 4 : 2, '#000');
    if (isFull) {
      const a = f[L.ScoreA], b = f[L.ScoreB];
      const verdict = a === b ? 'PAREGGIO' : `VINCONO GLI ${a > b ? TEAMS[0] : TEAMS[1]}`;
      textCentered(`${TEAMS[0]} ${a} - ${b} ${TEAMS[1]}`, 128, '#ffe14d', 2);
      textCentered(verdict, 146, '#ffffff', 1);
      if (Math.floor(time * 2) % 2 === 0) textCentered(touchEnabled() ? 'TOCCA PER IL MENU' : 'PREMI FUOCO PER IL MENU', 170, '#ffffff', 1);
    }
  }

  const card = f[L.Card];
  if (card) {
    // The referee's card, held up, with who it is for.
    const label = `${card === 2 ? 'ESPULSO' : 'AMMONITO'} ${TEAMS[f[L.CardTeam]]} N.${f[L.CardNumber]}`;
    const w = textWidth(label, 1) + 16, x0 = Math.round((VW - w) / 2), y0 = 62;
    rectPx(x0 - 1, y0 - 1, w + 2, 13, '#000000');
    rectPx(x0, y0, w, 11, 'rgba(20,20,20,0.85)');
    rectPx(x0 + 3, y0 + 1, 6, 9, '#000000');
    rectPx(x0 + 3, y0 + 1, 5, 8, card === 2 ? '#e3262b' : '#ffd400');
    text(label, x0 + 12, y0 + 3, '#ffffff', 1, null);
  }

  const waiting = f[L.WaitingTaker];
  if (waiting && !msg && Math.floor(time * 2.5) % 2 === 0) {
    const who = f[L.Humans] === 2 ? `G${waiting}: ` : '';
    textCentered(touchEnabled() ? 'TOCCA O FAI SWIPE PER BATTERE' : `${who}PREMI FUOCO PER BATTERE`, 228, MARKERS[waiting], 2);
  }

  if (f[L.Paused]) {
    rectPx(0, 0, VW, VH, 'rgba(0,0,0,0.5)');
    textCentered('PAUSA', 120, '#ffffff', 4);
    if (!touchEnabled()) textCentered('P PER RIPRENDERE   ESC MENU', 150, '#cccccc', 1);
    if (!touchEnabled()) drawKeyTest(180);

  }

  drawRadar(f, time);
}

// Key test for the pause screen: what the game actually receives, live. If a direction + fire chord
// does not light FUOCO, the keyboard is dropping the key (ghosting), not the game.
function drawKeyTest(y) {
  const keyTest = [['SU', BTN.Up], ['GIU', BTN.Down], ['SIN', BTN.Left], ['DES', BTN.Right], ['FUOCO', BTN.Fire]];
  const line = 'PROVA TASTI: ' + keyTest.map(k => k[0]).join(' ');
  let kx = Math.round((VW - textWidth(line)) / 2);
  text('PROVA TASTI:', kx, y, '#cccccc', 1, null);
  kx += textWidth('PROVA TASTI: ');
  for (const [label, bit] of keyTest) {
    text(label, kx, y, lastInput & bit ? '#ffe14d' : '#55657a', 1, null);
    kx += textWidth(label + ' ');
  }
  textCentered('TIENI PREMUTI DIREZIONE E FUOCO: SE FUOCO NON SI ACCENDE', y + 12, '#999999', 1, null);
  textCentered('LA TASTIERA PERDE IL TASTO. PROVA INVIO, SHIFT O IL GAMEPAD', y + 22, '#999999', 1, null);
}

function drawRadar(f, time) {
  // The long pitch is squeezed lengthwise so the radar stays the size of a normal one.
  const k = 0.5, ky = Math.min(0.5, 52.5 / HL * 0.5), w = Math.round(2 * HW * k), h = Math.round(2 * HL * ky);
  // Bottom right on a PC; on a phone top right, out from under the right thumb.
  const x0 = VW - w - 4, y0 = phone ? 12 : VH - h - 4;
  rectPx(x0 - 1, y0 - 1, w + 2, h + 2, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  ctx.fillRect(x0, y0 + Math.round(h / 2), w, 1);
  ctx.fillRect(x0 + Math.round(w / 2 - GOAL_HW * k), y0 - 1, Math.round(2 * GOAL_HW * k), 1);
  ctx.fillRect(x0 + Math.round(w / 2 - GOAL_HW * k), y0 + h, Math.round(2 * GOAL_HW * k), 1);
  const RX = x => x0 + Math.round((x + HW) * k), RY = y => y0 + Math.round((y + HL) * ky);

  // What the camera sees.
  const vx = RX(f[L.CamX] - VW / 2 / S), vy = RY(f[L.CamY] - VH / 2 / S);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(vx, vy, Math.round(VW / S * k), Math.max(1, Math.round(VH / S * ky)));

  for (let i = 0; i < f[L.PlayerCount]; i++) {
    const o = L.PlayersStart + i * L.Stride;
    const kit = (f[o + 5] & F.Keeper) ? KEEPER_KITS[f[o + 2]] : KITS[f[o + 2]];
    const dot = (f[o + 5] & F.Cone) ? '#ff7a1a' : f[o + 7] ? MARKERS[f[o + 7]] : kit.dot;
    rectPx(RX(f[o]), RY(f[o + 1]), 1, 1, dot);
  }
  if (Math.floor(time * 6) % 2 === 0) rectPx(RX(f[L.BallX]), RY(f[L.BallY]), 1, 1, '#ffffff');
}

const OPTION_HELP = [
  ['PIOGGIA: LA PALLA SCIVOLA E RIMBALZA BASSA', 'NEVE: PALLA ARANCIONE, CAMPO LENTO', 'FANGO: LA PALLA SI FERMA PRIMA', 'VENTO: DEVIA I PALLONI ALTI'],
  ['UN CAMPO CHE NON FINISCE MAI, COME NEI CARTONI ANIMATI', 'TANTA CORSA PRIMA DI ARRIVARE IN PORTA'],
  ['OGNI TANTO SI APRE UNA BUCA: PRIMA LAMPEGGIA', 'SE LA PALLA CI CADE E GOL PER GLI AVVERSARI', 'DI CHI L HA TOCCATA PER ULTIMO'],
  ['OGNI TANTO COMPARE UNA PALLA INFUOCATA', 'CHI LA TOCCA VIENE ESPULSO: STALLE LONTANO!'],
];

function drawOptionsHelp(f, sel) {
  rectPx(0, 196, VW, 70, 'rgba(0,0,0,0.5)');
  textCentered('LE OPZIONI VALGONO PER PARTITE E ALLENAMENTO', 201, '#ffe14d', 1);
  const lines = OPTION_HELP[sel] ?? [touchEnabled() ? 'TOCCA PER TORNARE AL MENU' : 'FUOCO O ESC PER TORNARE AL MENU'];
  lines.forEach((s, i) => textCentered(s, 215 + i * 10, '#dddddd', 1));
  textCentered(touchEnabled() ? 'TOCCA A SINISTRA O A DESTRA DI UNA VOCE PER CAMBIARLA' : 'SINISTRA / DESTRA O FUOCO PER CAMBIARE', 256, '#8b98a9', 1);
}

function drawMenu(f, time) {
  rectPx(0, 0, VW, VH, 'rgba(5,10,20,0.55)');

  textCentered('CALCIO PIXEL', 26, '#ffe14d', 5, '#b3261e');
  textCentered(f[L.MenuPage] === 1 ? 'OPZIONI' : 'CALCIO ANNI 90 IN C# E WEBASSEMBLY', 60, '#cfe8ff', 1);

  const page = f[L.MenuPage];
  const yes = v => v ? 'SI' : 'NO';
  const items = page === 0 ? [
    'ALLENAMENTO',
    '1 GIOCATORE CONTRO CPU',
    '2 GIOCATORI',
    `DURATA PARTITA: < ${f[L.Duration]} MIN >`,
    'OPZIONI',
  ] : [
    `METEO: < ${WEATHER_NAMES[f[L.OptWeather]]} >`,
    `CAMPO LUNGHISSIMO: ${yes(f[L.OptLong])}`,
    `BUCHE NEL CAMPO: ${yes(f[L.OptHoles])}`,
    `PALLA DI FUOCO: ${yes(f[L.OptFire])}`,
    'INDIETRO',
  ];
  const sel = f[L.MenuIndex];
  items.forEach((s, i) => {
    const y = MENU_Y0 + i * MENU_DY;
    const on = i === sel;
    textCentered(s, y, on ? '#ffffff' : '#8b98a9', 2);
    if (on && Math.floor(time * 3) % 2 === 0) {
      const x = Math.round((VW - textWidth(s, 2)) / 2);
      text('>', x - 14, y, '#ffe14d', 2);
    }
  });
  if (page === 1) {
    drawOptionsHelp(f, sel);
    return;
  }

  const help = touchEnabled() ? [
    'TOCCA UNA VOCE PER SCEGLIERE',
    'POLLICE SINISTRO: JOYSTICK, APPARE DOVE APPOGGI IL DITO',
    'POLLICE DESTRO: TOCCO = PASSAGGIO   SWIPE = TIRO',
    'SWIPE VELOCE = TIRO FORTE   SWIPE CURVO = TIRO A GIRO',
    'SENZA PALLA: SWIPE = SCIVOLATA IN QUELLA DIREZIONE',
    'TIENI IL TELEFONO IN ORIZZONTALE',
  ] : [
    'MUOVI: FRECCE O WASD     FUOCO: SPAZIO O INVIO',
    '2 GIOCATORI: G1 WASD + SPAZIO   G2 FRECCE + INVIO',
    'TOCCO BREVE = PASSAGGIO     TIENI PREMUTO = TIRO',
    'SUBITO DOPO IL TIRO LA LEVA DA EFFETTO E ALZA/ABBASSA',
    'SENZA PALLA: FUOCO = SCIVOLATA   P PAUSA   ESC MENU',
    'GAMEPAD SUPPORTATI  -  CLICCA QUI SE I TASTI NON RISPONDONO',
  ];
  rectPx(0, 196, VW, 70, 'rgba(0,0,0,0.5)');
  help.forEach((s, i) => textCentered(s, 201 + i * 10, i === 3 ? '#ffe14d' : '#dddddd', 1));
  textCentered('ROSSI E AZZURRI SONO SQUADRE DI FANTASIA', 274, '#6e7d91', 1, null);
  // Which build is this? Lets testers see at a glance that the new version has loaded.
  if (version) text(version, VW - textWidth(version) - 3, 281, '#6e7d91', 1, null);
}

// ---------------------------------------------------------------- sound (WebAudio, synthesised)

const audio = (() => {
  let ac = null, master, crowdGain, noiseBuf;

  function unlock() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return;
    ac = new AC();
    master = ac.createGain();
    master.gain.value = 0.5;
    master.connect(ac.destination);

    noiseBuf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // Crowd murmur: looping band-passed noise.
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    const bp = ac.createBiquadFilter();
    bp.type = 'bandpass'; bp.frequency.value = 500; bp.Q.value = 0.6;
    crowdGain = ac.createGain();
    crowdGain.gain.value = 0;
    src.connect(bp).connect(crowdGain).connect(master);
    src.start();
  }

  function noise(dur, freq, gain, type = 'lowpass') {
    if (!ac) return;
    const t = ac.currentTime;
    const src = ac.createBufferSource();
    src.buffer = noiseBuf;
    const f = ac.createBiquadFilter();
    f.type = type; f.frequency.value = freq;
    const g = ac.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t, Math.random());
    src.stop(t + dur);
  }

  function tone(freq, dur, gain, type = 'sine', vibrato = 0) {
    if (!ac) return;
    const t = ac.currentTime;
    const o = ac.createOscillator();
    o.type = type; o.frequency.value = freq;
    if (vibrato) {
      const lfo = ac.createOscillator(), lg = ac.createGain();
      lfo.frequency.value = 28; lg.gain.value = vibrato;
      lfo.connect(lg).connect(o.frequency);
      lfo.start(t); lfo.stop(t + dur);
    }
    const g = ac.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.setValueAtTime(gain, t + dur * 0.8);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + dur);
  }

  function crowd(level, seconds = 0.4) {
    if (!ac) return;
    const t = ac.currentTime;
    crowdGain.gain.cancelScheduledValues(t);
    crowdGain.gain.setTargetAtTime(level, t, seconds);
  }

  return {
    unlock,
    kick: () => noise(0.07, 900, 0.9),
    bounce: () => noise(0.04, 500, 0.25),
    tackle: () => noise(0.12, 300, 0.7),
    post: () => { tone(820, 0.25, 0.35, 'triangle'); tone(1230, 0.18, 0.15, 'triangle'); },
    whistle: (long) => tone(2900, long ? 1.0 : 0.3, 0.18, 'sine', 120),
    goal: () => { crowd(0.9, 0.05); setTimeout(() => crowd(0.12, 1.2), 2200); },
    save: () => { crowd(0.45, 0.05); setTimeout(() => crowd(0.12, 0.8), 700); },
    crowd,
    get ready() { return !!ac; },
  };
})();

let lastScreen = -1;
function sound(f) {
  if (!audio.ready) return;
  const screen = f[L.Screen];
  if (screen !== lastScreen) {
    audio.crowd(screen === 1 ? 0.12 : 0.0, 0.5);
    lastScreen = screen;
  }
  const e = f[L.Events];
  if (!e) return;
  if (e & SFX.Kick) audio.kick();
  if (e & SFX.Bounce) audio.bounce();
  if (e & SFX.Tackle) audio.tackle();
  if (e & SFX.Post) audio.post();
  if (e & SFX.Whistle) audio.whistle(false);
  if (e & SFX.LongWhistle) audio.whistle(true);
  if (e & SFX.Goal) audio.goal();
  if (e & SFX.Save) audio.save();
}

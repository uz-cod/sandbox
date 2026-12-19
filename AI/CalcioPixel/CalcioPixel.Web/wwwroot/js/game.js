// UZ Soccer: the thin JavaScript side.
// C# (WebAssembly) owns the game; this module only reads input, keeps the requestAnimationFrame
// loop, and draws the frame buffer that C# hands over once per frame (see RenderLayout.cs).

import { initTouch, touchButtons, drawTouch, touchEnabled, menuY0, menuDY } from './touch.js';
import { T, setLang, langNames, guessLang } from './i18n.js';
import { buzz, showHapticsLab } from './haptics.js';

// ---------------------------------------------------------------- layout (keep in sync with RenderLayout.cs)
const L = {
  Screen: 0, CamX: 1, CamY: 2, ScoreA: 3, ScoreB: 4, Minute: 5, Message: 6, MenuIndex: 7,
  Duration: 8, Half: 9, Phase: 10, PlayerCount: 11, BallX: 12, BallY: 13, BallZ: 14,
  Power1: 15, Power2: 16, Humans: 17, Events: 18, Paused: 19, TeamAAttacksUp: 20, Time: 21, WaitingTaker: 22,
  Card: 23, CardTeam: 24, CardNumber: 25,
  MenuPage: 26, OptWeather: 27, OptLong: 28, OptHoles: 29, OptFire: 30, Training: 31, PitchHalfLength: 32,
  Weather: 33, WindX: 34, WindY: 35, FireX: 36, FireY: 37, FireState: 38,
  HoleCount: 39, HolesStart: 40, HoleStride: 4, TraitKind: 64, TraitTeam: 65, TraitNumber: 66, Language: 67, FeedbackRequests: 68, TwoPlayers: 69, OptMishaps: 70,
  FlairKind: 71, FlairX: 72, FlairY: 73, FlairZ: 74, FlairAge: 75, ExitAsk: 76, FlairReady: 77,
  KeeperGuess: 78, AddedMinutes: 79, HalfProgress: 92, AddedProgress: 93, SubsUsedA: 94, SubsUsedB: 95, ShootKicksA: 80, ShootGoalsA: 81, ShootResultsA: 82,
  ShootKicksB: 83, ShootGoalsB: 84, ShootResultsB: 85, ShootTurn: 86, ShootWinner: 87,
  TutorialStep: 88, TutorialTime: 89, TutorialSteps: 90, PenaltyKick: 91,
  CurvaTop: 96, CurvaCheer: 97, TeaserClip: 98, TeaserTime: 99, Haptics: 100, OptVibrate: 101, OptDifficulty: 102, Drill: 103,
  CupPage: 104, CupCursor: 105, CupPlayer: 106, CupRound: 107, CupAppeal: 108, CupSaves: 109, CupId: 110,
  CupKitA: 111, CupKitB: 112, CupStatus: 113, CupLast: 114, CupDraw: 115, CupResults: 123, CupSides: 151,
  Forfeit: 166, LeaguePage: 167, LeagueDivision: 168, LeagueRound: 169, LeagueSeason: 170, LeagueOpponent: 171,
  LeagueLevel: 172, LeagueOutcome: 173, LeagueId: 174, LeaguePosition: 175, LeagueTable: 176, LeagueLast: 240,
  LeagueMe: 256, CardCriminal: 257, PlayersStart: 264, Stride: 8,
};
const F = { Keeper: 1, Sliding: 2, Down: 4, Diving: 8, HasBall: 16, Celebrating: 32, Cone: 64, InHole: 128, Actor: 256, Flair: 512, Cuffed: 1024, Hurt: 2048 };
/** Showpiece finishes (FlairKind in Flair.cs); a player doing one has F.Flair, kind and stage in the marker slot. */
const FLAIR = { Bicycle: 1, DivingHeader: 2, Scissor: 3, SlideFinish: 4, FirstTime: 5, JumpHeader: 6 };
const ACTOR = { Monkey: 1, Stretcher: 2, Injured: 3, Cop: 4, Arrested: 5, Chaser: 6, Van: 7,
  Referee: 8, Coach: 9, Dog: 10, Steward: 11, BallBoy: 12, Mower: 13, Pigeon: 14, BurstBall: 15 };
const REF_STATE = { Normal: 0, Down: 1, Dizzy: 2, Pointing: 3 };
const MOOD = { Calm: 0, Joy: 1, Rage: 2, Shout: 3, Jacket: 7 };   // Jacket: not a mood, a flung jacket (RenderLayout.CoachJacket)
const ARREST = { VanIn: 0, CopsOut: 1, Cuffing: 2, Escort: 3, Boarding: 4, VanOut: 5 };   // Scene arrest phases
const STAGE = { Carry: 0, Fallen: 1, GetUp: 2, Chase: 3, SubWalk: 4, WarmUp: 5, WalkOff: 6 };   // Scene.StretcherStage, then a substitute's
const SFX = { Kick: 1, Whistle: 2, Goal: 4, Bounce: 8, Post: 16, Save: 32, LongWhistle: 64, Tackle: 128, Bang: 256, Flair: 512 };
const BTN = { Up: 1, Down: 2, Left: 4, Right: 8, Fire: 16, Menu: 32, Pause: 64 };

// ---------------------------------------------------------------- screen and world
// Internal resolution, scaled up with nearest-neighbour. 384x288 (4:3) on a PC and in the menus; in a
// match on a phone held in landscape it takes the screen's shape (see layout()).
const BASE_W = 384, BASE_H = 288;
let VW = BASE_W, VH = BASE_H;
/** Running inside the Android app (its WebView serves the game from this origin). */
const IN_APP = location.host === 'appassets.androidplatform.net';
const S = 6;                  // pixels per metre
const HW = 34;                // pitch half width
let HL = 52.5;                // pitch half length: the match sets it (the long pitch option)
const W = { Sunny: 1, Rain: 2, Mud: 3, Wind: 4 };
let pitchKey = '52.5|1';
const MARGIN = 8;             // metres of stadium drawn beside the touchlines
const MARGIN_END = 14;        // ...and behind the goal lines: the deeper end terraces (the teams' "curve")
const ADS = !new URLSearchParams(location.search).has('noads');   // advertising boards with made-up logos (?noads: plain strips)
const GOAL_HW = 3.66, GOAL_H = 2.44, GOAL_D = 2;

const KITS = [
  { shirt: '#d62828', shade: '#8f1a1a', trim: '#ffffff', shorts: '#ffffff', shortsShade: '#c4c4c4', socks: '#d62828', dot: '#ff4d4d' },
  { shirt: '#4aa3df', shade: '#2b6f9e', trim: '#1d3557', shorts: '#1d3557', shortsShade: '#0f1e33', socks: '#4aa3df', dot: '#7cc8ff' },
];
const KEEPER_KITS = [
  { shirt: '#2a9d3f', shade: '#1a6327', trim: '#111111', shorts: '#111111', shortsShade: '#000000', socks: '#2a9d3f', dot: '#2a9d3f' },
  { shirt: '#f4d03f', shade: '#b8951f', trim: '#111111', shorts: '#111111', shortsShade: '#000000', socks: '#f4d03f', dot: '#f4d03f' },
];
// ---------------------------------------------------------------- the cup's sides (COPPA DELLE SCHIAPPE)
// Same order as Cup.Styles in C#. Kits here; names (translated: the joke is in the name) and jokes in
// i18n.js. Scoreboard: the three-letter code; full-time panel: the short name.
function kitOf(shirt, shade, trim, shorts, shortsShade, socks = shirt, dot = trim) {
  return { shirt, shade, trim, shorts, shortsShade, socks, dot };
}
const CUP_TEAMS = [
  {
    kit: kitOf('#f4d03f', '#b8951f', '#111111', '#111111', '#000000', '#f4d03f', '#fff07a'),
    away: kitOf('#1c1c1c', '#000000', '#f4d03f', '#f4d03f', '#b8951f', '#1c1c1c', '#f4d03f') },
  {
    kit: kitOf('#8c929c', '#5c6270', '#2b2f36', '#2b2f36', '#15181d', '#8c929c', '#c3c8d0'),
    away: kitOf('#e9e4d8', '#b3ad9f', '#5c6270', '#5c6270', '#3b4048', '#e9e4d8', '#ffffff') },
  {
    kit: kitOf('#f0f0f0', '#b8b8c0', '#1d3557', '#1d3557', '#0f1e33', '#f0f0f0', '#ffffff'),
    away: kitOf('#1d3557', '#0f1e33', '#f0f0f0', '#f0f0f0', '#b8b8c0', '#1d3557', '#4f6f9f') },
  {
    kit: kitOf('#ff8c1e', '#b85f0e', '#ffffff', '#ffffff', '#c4c4c4', '#ff8c1e', '#ffb366'),
    away: kitOf('#fff3dc', '#d8c8a8', '#ff8c1e', '#ff8c1e', '#b85f0e', '#fff3dc', '#ffffff') },
  {
    kit: kitOf('#2a9d3f', '#1a6327', '#f4d03f', '#ffffff', '#c4c4c4', '#2a9d3f', '#5ed37a'),
    away: kitOf('#f4f4f4', '#c4c4c4', '#2a9d3f', '#2a9d3f', '#1a6327', '#f4f4f4', '#ffffff') },
  {
    kit: kitOf('#96b4cd', '#5f7f99', '#ffffff', '#3d4f61', '#232f3b', '#96b4cd', '#c6dcee'),
    away: kitOf('#3d4f61', '#232f3b', '#96b4cd', '#96b4cd', '#5f7f99', '#3d4f61', '#6f8aa3') },
  {
    kit: kitOf('#d62828', '#8f1a1a', '#111111', '#111111', '#000000', '#d62828', '#ff4d4d'),
    away: kitOf('#ffffff', '#c4c4c4', '#d62828', '#d62828', '#8f1a1a', '#ffffff', '#ffffff') },
  {
    kit: kitOf('#8a3cb0', '#5a2475', '#f4d03f', '#f4d03f', '#b8951f', '#8a3cb0', '#b77ad6'),
    away: kitOf('#f4d03f', '#b8951f', '#8a3cb0', '#8a3cb0', '#5a2475', '#f4d03f', '#fff07a') },
];
// The league's other sides (League.cs ids 8-23): yours, the MEDIOCRI, the QUASI BRAVI. Away kit: the
// trim colour as the shirt.
const shadeOf = (c, k) => '#' + [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)).map(v => Math.max(0, Math.min(255, Math.round(v * k))).toString(16).padStart(2, '0')).join('');
function sidePair(shirt, trim, shorts, away = trim) {
  return {
    kit: kitOf(shirt, shadeOf(shirt, 0.68), trim, shorts, shadeOf(shorts, 0.68), shirt, shadeOf(shirt, 1.3)),
    away: kitOf(away, shadeOf(away, 0.68), shirt, shirt, shadeOf(shirt, 0.68), away, shadeOf(away, 1.3)),
  };
}
CUP_TEAMS.push(
  sidePair('#3fa9f5', '#f2d16b', '#f2d16b', '#f2d16b'),   // A.S. ULTIMA SPIAGGIA: sea and sand
  sidePair('#6b4a2e', '#e0c08a', '#3a2818', '#e0c08a'),   // ATLETICO DIVANO: corduroy
  sidePair('#2e7d4f', '#ffffff', '#ffffff'),              // REAL PANCHINA: the bench is green
  sidePair('#f5a3c7', '#5a6ed8', '#5a6ed8', '#5a6ed8'),   // DINAMO PIGIAMA
  sidePair('#2ab0a0', '#111111', '#111111', '#f0f0f0'),   // SPORTING RITARDO
  sidePair('#7a1f3d', '#f0c0d0', '#ffffff'),              // UNIONE SUOCERE
  sidePair('#333333', '#ff7a1a', '#333333', '#ff7a1a'),   // CALCIO GRIGLIATA: charcoal and embers
  sidePair('#d9c7a0', '#6b4a2e', '#6b4a2e', '#6b4a2e'),   // ASD LOMBAGGINE: the colour of a back brace
  sidePair('#c0392b', '#ffffff', '#ffffff'),              // FC PALO E TRAVERSA
  sidePair('#22336b', '#c0c8d0', '#22336b', '#c0c8d0'),   // ATLETICO SECONDO POSTO: silver, never gold
  sidePair('#a7b0b5', '#4a5258', '#4a5258', '#4a5258'),   // SCARPINI DI LATTA: tin
  sidePair('#ff4fa3', '#ffffff', '#ffffff'),              // SPORTING SELFIE
  sidePair('#141414', '#3fd0ff', '#141414', '#3fd0ff'),   // OLIMPIA GEL: glossy
  sidePair('#e8be3c', '#111111', '#111111', '#111111'),   // UNIONE PROCURATORI: the money
  sidePair('#3b5bdb', '#d62828', '#3b5bdb', '#f0f0f0'),   // FC TIKI TAKA
  sidePair('#ffffff', '#e8be3c', '#ffffff', '#e8be3c'),   // A.C. PRIMEDONNE: all white, gold trim
);
/** A cup side in the current language: { name, short, code, kit, away }. */
function cupTeam(i) {
  const [name, short, code] = T().cup.teams[i];
  return { ...CUP_TEAMS[i], name, short, code };
}
/** The usual kits, fans and banners, kept to put back after a cup match. */
const DEFAULT_KITS = [];
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const colourGap = (a, b) => { const [p, q] = [rgb(a), rgb(b)]; return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };
const KEEPER_SHIRTS = [['#2a9d3f', '#1a6327'], ['#f4d03f', '#b8951f'], ['#ff7ab8', '#c4487f'], ['#30d5c8', '#1f8f87'], ['#111111', '#000000']];
let kitKey = '';
/**
 * A cup match: the two sides' kits (the second side changes to its away kit if the two clash), keepers
 * in colours neither side wears, and the fans and banners in the sides' colours. 0 = the usual reds and blues.
 */
function applyCupKits(f) {
  const a = f[L.CupKitA], b = f[L.CupKitB], key = `${a}|${b}`;
  if (key === kitKey) return;
  kitKey = key;
  if (!DEFAULT_KITS.length) DEFAULT_KITS.push(KITS[0], KITS[1], KEEPER_KITS[0], KEEPER_KITS[1], TEAM_FANS[0], TEAM_FANS[1], TEAM_BANNER[0], TEAM_BANNER[1]);
  if (!a || !b) {
    [KITS[0], KITS[1], KEEPER_KITS[0], KEEPER_KITS[1], TEAM_FANS[0], TEAM_FANS[1], TEAM_BANNER[0], TEAM_BANNER[1]] = DEFAULT_KITS;
    return;
  }
  const ka = CUP_TEAMS[a - 1].kit;
  let kb = CUP_TEAMS[b - 1].kit;
  if (colourGap(ka.shirt, kb.shirt) < 120) kb = CUP_TEAMS[b - 1].away;
  KITS[0] = ka; KITS[1] = kb;
  const free = KEEPER_SHIRTS.filter(([c]) => colourGap(c, ka.shirt) > 110 && colourGap(c, kb.shirt) > 110);
  [0, 1].forEach(t => {
    const [shirt, shade] = free[t] ?? KEEPER_SHIRTS[t];
    KEEPER_KITS[t] = kitOf(shirt, shade, '#111111', '#111111', '#000000', shirt, shirt);
    const k = KITS[t];
    TEAM_FANS[t] = [k.shirt, k.shirt, k.shade, k.dot, k.trim];
    TEAM_BANNER[t] = [k.shirt, k.trim, k.shade];
  });
}
/** Team names for the scoreboard, cards and shoot-out (short = the full-time panel). */
function teamNames(f, short = false) {
  const a = f[L.CupKitA], b = f[L.CupKitB];
  if (!a || !b) return T().teams;
  return [cupTeam(a - 1), cupTeam(b - 1)].map(t => short ? t.short : t.code);
}

const SKINS = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#f6d3b3'];
const HAIRS = ['#2b1b0e', '#5a3a1a', '#111111', '#c9a227', '#7a3b12'];
const MARKERS = ['', '#ffe14d', '#4dd9ff'];

const MSG = { Goal: 2, FullTime: 7 };
const PHASE = { Play: 0, GoalScored: 1, HalfTime: 2, FullTime: 3, Shootout: 4 };

// ---------------------------------------------------------------- testers' feedback form
const FEEDBACK_URL = 'https://docs.google.com/forms/d/e/1FAIpQLSds7uhNjF4mFjo6vbIlgyvww_qHhmTueQX5mP2a19ygvWIgYg/viewform';
const FIRE_CODES = new Set(['Space', 'Enter', 'NumpadEnter', 'ShiftLeft', 'ShiftRight', 'Numpad0', 'KeyX', 'KeyC', 'KeyM']);
let feedbackOpenedAt = -1e9, feedbackSeen = 0;
const feedbackSelected = () => !!frame && frame[L.Screen] === 0 && frame[L.MenuPage] === 0 && frame[L.MenuIndex] === mainRows(frame) - 1;
/** Main menu rows: 2 PLAYERS (item 2) is hidden unless C# says otherwise. */
export const mainRows = f => (f[L.TwoPlayers] ? 7 : 6);
function openFeedback() {
  if (performance.now() - feedbackOpenedAt < 1000) return;
  // Without a user gesture the browser returns null (blocked): only a real opening counts.
  const w = window.open(FEEDBACK_URL, '_blank');
  if (w) { w.opener = null; feedbackOpenedAt = performance.now(); }
}
/** Gamepad (no user gesture): try anyway when C# reports the row was chosen. */
function checkFeedback(f) {
  const n = f[L.FeedbackRequests];
  if (n > feedbackSeen) openFeedback();
  feedbackSeen = n;
}   // MatchMessage values that get their own layout

let canvas, ctx, pitchImg, host, frame = null, last = 0, version = '', lastInput = 0;

// ---------------------------------------------------------------- entry points called from C#

export async function start() {
  // ?haptics: the vibration test bench instead of the game (it has a PLAY button back to it).
  if (new URLSearchParams(location.search).has('haptics')) { showHapticsLab(); return; }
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
    openFeedback: () => openFeedback(),
    pressKey: code => { latched.add(code); audio.unlock(); },
    tabTap: (x, y) => drillTabTap(x, y),
    cupTap: (x, y) => cupTap(x, y),
  });
  canvas.focus();

  const runtime = globalThis.Blazor?.runtime ?? await globalThis.getDotnetRuntime(0);
  const exports = await runtime.getAssemblyExports('CalcioPixel.Web.dll');
  host = exports.CalcioPixel.Web.GameHost;
  // The Android app's back button asks here (MainActivity.onBackPressed): 'exit' closes the app.
  globalThis.uzBack = () => (host.Back() ? 'exit' : 'stay');
  try { version = host.Version(); } catch { version = ''; }
  restoreSettings();
  restoreCup();
  resize();   // now C# can be told the view size
  // Test hook for automated browser checks: ?debug exposes the last frame buffer (read-only use).
  if (new URLSearchParams(location.search).has('debug')) globalThis.__calcio = { frame: () => frame, L, debug: cmd => host?.Debug(cmd) };
  requestAnimationFrame(loop);
}

// ---------------------------------------------------------------- saved settings (localStorage)
// Language and options survive a reload. First visit: no saved language, so the game opens the
// language page on the browser's language.
const SAVE_KEY = 'uzsoccer.settings';
let savedJson = '';

function restoreSettings() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); } catch { s = null; }
  if (s && Number.isInteger(s.lang)) {
    host.SetLanguage(s.lang, false);
    // 'sky' replaced 'weather' when snow went (old values: 3 snow, 4 mud, 5 wind).
    const sky = s.sky ?? ({ 3: 0, 4: W.Mud, 5: W.Wind }[s.weather] ?? s.weather ?? 0);
    host.SetOptions(sky, !!s.long, !!s.holes, !!s.fire, s.minutes ?? 3, s.mishaps ?? 1, s.vibrate ?? true, s.cpu ?? 1);
  } else {
    host.SetLanguage(guessLang(), true);
  }
}

function saveSettings(f) {
  if (f[L.Screen] !== 0 || f[L.MenuPage] === 2) return;   // the language page is a choice in progress
  const json = JSON.stringify({
    lang: f[L.Language], sky: f[L.OptWeather], long: !!f[L.OptLong], holes: !!f[L.OptHoles],
    fire: !!f[L.OptFire], minutes: f[L.Duration], mishaps: f[L.OptMishaps], vibrate: !!f[L.OptVibrate], cpu: f[L.OptDifficulty],
  });
  if (json === savedJson) return;
  savedJson = json;
  try { localStorage.setItem(SAVE_KEY, json); } catch { /* private mode: just not saved */ }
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
  if (GALLERY && frame) { drawGallery(ts / 1000); requestAnimationFrame(loop); return; }
  if (frame) {
    setLang(frame[L.Language]);
    checkFeedback(frame);
    saveSettings(frame);
    saveCup(frame);
    draw(frame);
    sound(frame);
  }
  drawTouch();
  requestAnimationFrame(loop);
}

// ?debug&gallery: the side characters, drawn three times bigger and animated, to look at them closely.
const GALLERY = new URLSearchParams(location.search).has('gallery');
function drawGallery(time) {
  animTime = time;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#3f8f3a';
  ctx.fillRect(0, 0, VW, VH);
  const k = 3, walk = Math.floor(time * 6) % 4, dir = Math.floor(time / 2) % 2 ? 4 : 0;
  const items = [
    ['STEWARD', (x, y) => drawSteward(x, y, dir, walk, false, 1, time)],
    ['K.O.', (x, y) => drawSteward(x, y, 0, 0, true, 1, time)],
    ['RACCATTAPALLE', (x, y) => drawBallBoy(x, y, dir, walk, 0, time)],
    ['PALLA BUCATA', (x, y) => drawBallBoy(x, y, dir, walk, 2, time)],
    ['POLIZIOTTO', (x, y) => drawMonkey(x, y, dir, walk, 0, time, 'cop')],
    ['TOSAERBA', (x, y) => drawMower(x, y, dir, time)],
    ['BARELLIERE', (x, y) => drawMonkey(x, y, dir, walk, 0, time)],
    ['ALLENATORE', (x, y) => drawCoach(x, y, 0, 0, 0, MOOD.Shout, time)],
    ['RISCALDAMENTO', (x, y) => { const up = Math.floor(time * 7) % 2; drawStanding(x, y - up * 2, 0, up ? 1 : 3, up ? F.Celebrating : 0, KITS[0], SKINS[1], HAIRS[1]); }],
    ['ACCIACCATO', (x, y) => drawPlayer(x, y, 1, dir, walk, F.Hurt, 7, 0, 0)],
  ];
  const cols = 5, cw = VW / cols / k, rh = VH / 2 / k;
  items.forEach(([label, fn], i) => {
    const cx = Math.round((i % cols + 0.5) * cw), cy = Math.round((Math.floor(i / cols) + 0.75) * rh);
    ctx.setTransform(k, 0, 0, k, 0, 0);
    fn(cx, cy);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    text(label, Math.round(cx * k - textWidth(label) / 2), Math.round(cy * k + 8), '#ffffff', 1, '#000');
  });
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
  const aspect = innerWidth / innerHeight;
  if (phone && inMatch) {
    w = PHONE_VIEW_W;
    h = Math.round(w / aspect);
  } else if (phone) {
    // Menus on a phone held sideways: same 288 px height, as wide as the screen (no black bands).
    w = Math.max(BASE_W, Math.round(BASE_H * aspect));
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
  'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyP', 'Escape', 'ShiftRight', 'ShiftLeft', 'Numpad0', 'KeyX', 'KeyC', 'KeyM']);

// Your own fire key: some keyboards drop a third key (e.g. Up + Left + Space), and which chords they
// drop depends on the model. In the pause, K and then any key makes that key fire too (saved).
const FIRE_KEY_SAVE = 'uzsoccer.firekey';
const NOT_FIRE = new Set(['Escape', 'KeyP', 'KeyK', 'KeyT', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);
let myFireKey = '', pickingFireKey = false;
try { myFireKey = localStorage.getItem(FIRE_KEY_SAVE) || ''; } catch { /* no storage */ }

function setupInput() {
  addEventListener('keydown', e => {
    if (pickingFireKey) {
      e.preventDefault();
      if (e.repeat) return;
      pickingFireKey = false;
      if (e.code === 'Escape' || NOT_FIRE.has(e.code)) return;   // cancelled, or a key the game needs
      myFireKey = e.code;
      try { localStorage.setItem(FIRE_KEY_SAVE, myFireKey); } catch { /* not saved */ }
      return;
    }
    if (!e.repeat && e.code === 'KeyK' && frame?.[L.Paused] && !touchEnabled()) { pickingFireKey = true; e.preventDefault(); return; }
    if (GAME_KEYS.has(e.code) || e.code === myFireKey) e.preventDefault();
    // FEEDBACK row: open the form inside the key event, or the browser blocks the new tab.
    if (!e.repeat && (FIRE_CODES.has(e.code) || e.code === myFireKey) && feedbackSelected()) openFeedback();
    if (!e.repeat) latched.add(e.code);
    // T: next training tab (match, penalties, free kicks).
    if (!e.repeat && e.code === 'KeyT' && frame?.[L.Training] && host) host.SetDrill((frame[L.Drill] % 3 + 1) % 3);
    keys.add(e.code);
    audio.unlock();
  });
  addEventListener('keyup', e => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  canvas.addEventListener('pointerdown', e => { canvas.focus(); audio.unlock(); drillTabTap(e.clientX, e.clientY); });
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
  if (down('Space') || down('ShiftLeft') || down('KeyX') || down('KeyC')) p1 |= BTN.Fire;
  if (myFireKey && down(myFireKey)) { p1 |= BTN.Fire; p2 |= BTN.Fire; }
  if (down('ArrowUp')) p2 |= BTN.Up;
  if (down('ArrowDown')) p2 |= BTN.Down;
  if (down('ArrowLeft')) p2 |= BTN.Left;
  if (down('ArrowRight')) p2 |= BTN.Right;
  if (down('Enter') || down('NumpadEnter') || down('ShiftRight') || down('Numpad0') || down('KeyM')) p2 |= BTN.Fire;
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
  'Ñ': '111000110101101', '¡': '010000010010010',
  '#': '0101011111010101111101010',   // 5 px wide: glyph width = length / 5
  '@': '01101001101110000111',        // 4 px wide
  '%': '101001010100101', '*': '000101010101000', '$': '011110010011110',
  '&': '01001010010010110110',        // 4 px wide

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

// Main-page tagline: a new one every TAG_PERIOD seconds (never the same twice running; the first is
// always the plain one), typed out like on an old computer, with a beat before each "(" so the
// asides land as afterthoughts, and a blinking block cursor.
const TAG_PERIOD = 6.5, TAG_CPS = 22, TAG_BEAT = 0.5;
const tagOrder = [0];
function tagIndex(slot, n) {
  while (tagOrder.length <= slot) {
    const prev = tagOrder[tagOrder.length - 1];
    let k = Math.floor(Math.random() * (n - 1));
    tagOrder.push(k >= prev ? k + 1 : k);
  }
  return tagOrder[slot] % n;
}
function drawTagline(taglines, t) {
  const slot = Math.floor(t / TAG_PERIOD), s = taglines[tagIndex(slot, taglines.length)];
  let left = t - slot * TAG_PERIOD, shown = 0;
  for (const ch of s) {
    left -= (ch === '(' ? TAG_BEAT : 0) + 1 / TAG_CPS;
    if (left < 0) break;
    shown++;
  }
  // Big type (as the menu rows); where a line is too wide, its asides go to a second line.
  const lines = tagLayout(s);
  let cx = 0, cy = TAG_Y;
  lines.forEach((ln, i) => {
    const y = TAG_Y + i * 12, x = Math.round((VW - textWidth(ln, 2)) / 2);
    const part = ln.slice(0, Math.max(0, shown));
    if (part) text(part, x, y, '#cfe8ff', 2);
    if (shown >= 0 && (shown <= ln.length || i === lines.length - 1)) { cx = x + (part ? textWidth(part, 2) + 3 : 0); cy = y; }
    shown -= ln.length + (i < lines.length - 1 ? 1 : 0);   // the space the wrap ate
  });
  if (Math.floor(t * 3) % 2 === 0) rectPx(cx, cy, 5, 10, '#ffe14d');
}
const TAG_Y = 60;
function tagLayout(s) {
  const max = VW - 48;
  if (textWidth(s, 2) <= max) return [s];
  let cut = -1;
  for (let i = s.indexOf(' ('); i > 0; i = s.indexOf(' (', i + 1)) if (textWidth(s.slice(0, i), 2) <= max) { cut = i; break; }
  if (cut < 0) for (let i = s.lastIndexOf(' '); i > 0; i = s.lastIndexOf(' ', i - 1)) if (textWidth(s.slice(0, i), 2) <= max) { cut = i; break; }
  return cut < 0 ? [s] : [s.slice(0, cut), s.slice(cut + 1)];
}

// The title has its own, bigger letters (5x7): in the 3x5 font the Z of UZ read as a 2.
const LOGO_GLYPHS = {
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
};
function drawLogo(str, y, scale, color, shadow) {
  const w = str.length * 6 * scale - scale;
  const x0 = Math.round((VW - w) / 2), off = Math.ceil(scale / 2);
  for (const [dx, col] of [[off, shadow], [0, color]]) {
    ctx.fillStyle = col;
    let x = x0 + dx;
    for (const ch of str) {
      const g = LOGO_GLYPHS[ch];
      if (g) for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++)
        if (g[r][c] === '1') ctx.fillRect(x + c * scale, y + dx + r * scale, scale, scale);
      x += 6 * scale;
    }
  }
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

// ------------------------------------------------------------------ stands

/** A hash of a position: the crowd is the same every time, with no regular pattern (a lattice read as a flag). */
function hash2(x, y) {
  let h = (x * 374761393 + y * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
const FAN_SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'];
const FAN_SHIRTS = ['#d62828', '#b81f1f', '#4aa3df', '#2f7fbf', '#ffffff', '#f4d03f', '#2a9d3f', '#6b4fa0', '#e76f51', '#3a3f4b', '#9aa3ad'];
const TEAM_FANS = [['#d62828', '#d62828', '#b81f1f', '#ff4d4d', '#ffffff'], ['#4aa3df', '#4aa3df', '#2f7fbf', '#7cc8ff', '#1d3557']];
const TEAM_BANNER = [['#d62828', '#ffffff', '#8f1a1a'], ['#4aa3df', '#1d3557', '#ffffff']];

/** The four stands, in pitch-canvas pixels: the ends are the curve (team, front edge towards the pitch). */
function standRects(w, h, X, Y, boards, curvaTop) {
  const top = Y(-HL - boards) - 1, bottom = Y(HL + boards) + 2, left = X(-HW - boards) - 1, right = X(HW + boards) + 2;
  return [
    { x0: 0, y0: 0, cw: w, ch: top, team: curvaTop, front: 'bottom' },
    { x0: 0, y0: bottom, cw: w, ch: h - bottom, team: 1 - curvaTop, front: 'top' },
    { x0: 0, y0: top, cw: left, ch: bottom - top, team: -1, front: null },
    { x0: right, y0: top, cw: w - right, ch: bottom - top, team: -1, front: null },
  ];
}

function fanShirt(i, row, y, st) {
  const pick = hash2(i * 3 + 1, row * 5 + 2), any = FAN_SHIRTS[Math.floor(hash2(i * 5 + 7, row * 3 + 1) * FAN_SHIRTS.length)];
  if (st.team >= 0) {
    const pal = TEAM_FANS[st.team];
    return pick < 0.82 ? pal[Math.floor(hash2(i * 11 + 2, row * 7 + 3) * pal.length)] : any;
  }
  // Side stands: patches of red, of blue, and mixed ones.
  const z = hash2(Math.floor(y / 54) * 17 + 3, st.x0 + 11);
  const zt = z < 0.38 ? 0 : z < 0.76 ? 1 : -1;
  if (zt >= 0 && pick < 0.6) { const pal = TEAM_FANS[zt]; return pal[Math.floor(hash2(i * 11 + 2, row * 7 + 3) * pal.length)]; }
  return any;
}

/**
 * Fans on a stand: rows of steps, each with a line of fans (a head over a shirt). On the curve, banners
 * along the front and big two-tone flags. With a time (the terrace going wild) they jump, raise their
 * arms and scarves, and the flags wave; a clip window [yMin, yMax] skips the rows out of sight.
 */
function drawFans(g, st, time, yMin = -1e9, yMax = 1e9, xMin = -1e9, xMax = 1e9) {
  const { x0, y0, cw, ch } = st, wild = time !== null, curva = st.team >= 0;
  g.fillStyle = '#20242e';
  g.fillRect(Math.max(x0, xMin), Math.max(y0, yMin), Math.min(x0 + cw, xMax) - Math.max(x0, xMin), Math.min(y0 + ch, yMax) - Math.max(y0, yMin));
  for (let y = y0, row = 0; y < y0 + ch; y += 4, row++) {
    if (y + 4 < yMin || y - 4 > yMax) continue;
    g.fillStyle = '#2c313d';                       // the step's edge
    g.fillRect(x0, y + 3, cw, 1);
    const shift = Math.floor(hash2(row, 7) * 3);   // seats do not line up row to row
    for (let x = x0 - shift, i = 0; x < x0 + cw; x += 3, i++) {
      if (x + 4 < xMin || x - 4 > xMax) continue;
      const r = hash2(i + x0, row + y0);
      if (r < (curva ? 0.05 : 0.14)) continue;     // an empty seat (the curve are packed)
      const shirt = fanShirt(i, row, y, st);
      const skin = FAN_SKIN[Math.floor(hash2(i * 7 + 3, row * 11 + 5) * FAN_SKIN.length)];
      const hx = x + (r < 0.5 ? 1 : r < 0.8 ? 0 : 2); // heads at slightly different places
      let up = 0, arms = hash2(i, row * 3 + 9) < 0.05, scarf = false;
      if (wild) {
        const ph = hash2(i * 5 + 1, row * 13 + 4);
        up = Math.sin(time * 11 + ph * 6.283) > 0.1 ? 1 : 0;
        arms = ph < 0.6 && up === 1;
        scarf = curva && ph >= 0.6 && ph < 0.8;
      }
      const yy = y - up;
      g.fillStyle = shirt;
      g.fillRect(Math.max(x0, x), yy + 1, Math.min(2, x0 + cw - x), 2);
      if (hx >= x0 && hx < x0 + cw) { g.fillStyle = skin; g.fillRect(hx, yy, 1, 1); }
      if (scarf) {
        // A scarf held up over the head, in the team's colours.
        const pal = TEAM_BANNER[st.team];
        g.fillStyle = pal[0]; g.fillRect(x - 1, yy - 2, 4, 1);
        g.fillStyle = pal[1]; g.fillRect(x - 1 + ((Math.floor(time * 6) + i) & 1) * 2, yy - 2, 1, 1);
      } else if (arms && wild) {
        g.fillStyle = skin; g.fillRect(x - 1, yy - 1, 1, 2); g.fillRect(x + 2, yy - 1, 1, 2);
      } else if (arms && x + 2 < x0 + cw) { g.fillStyle = shirt; g.fillRect(x + 2, yy, 1, 2); }
    }
  }
  if (curva) drawCurvaBanners(g, st, time);
}

/** The curva's banners along the front (blocks for letters, just hinted) and its big flags. */
function drawCurvaBanners(g, st, time) {
  const { x0, y0, cw, ch, team } = st, pal = TEAM_BANNER[team], wild = time !== null;
  // Big flags on poles, here and there in the terrace.
  for (let k = 0, fx = x0 + 18; fx < x0 + cw - 14; k++, fx += 46 + Math.floor(hash2(k, team + 3) * 30)) {
    const fy = y0 + 4 + Math.floor(hash2(k, team + 9) * Math.max(1, ch - 26));
    const sway = wild ? Math.round(Math.sin(time * 7 + k * 1.9)) : 0;
    g.fillStyle = '#15171d'; g.fillRect(fx, fy, 1, 10);
    for (let yy = 0; yy < 6; yy++) {
      const off = wild && yy % 3 === Math.floor(time * 8 + k) % 3 ? sway : 0;
      for (let xx = 0; xx < 9; xx++) {
        g.fillStyle = xx + yy * 1.5 < 8 ? pal[0] : pal[1];    // diagonal split, two colours
        g.fillRect(fx + 1 + xx + off, fy + yy, 1, 1);
      }
    }
  }
  // Banners along the front rail: long cloths with hinted lettering.
  const by = st.front === 'bottom' ? y0 + ch - 6 : y0 + 1;
  for (let k = 0, bx = x0 + 6; bx < x0 + cw - 20; k++) {
    const len = 34 + Math.floor(hash2(k, team * 7 + 1) * 46);
    const end = Math.min(bx + len, x0 + cw - 4);
    const bg = pal[k % 2 === 0 ? 0 : 1], fg = k % 2 === 0 ? pal[1] : pal[0];
    g.fillStyle = '#0d0f14'; g.fillRect(bx - 1, by - 1, end - bx + 2, 7);
    g.fillStyle = bg; g.fillRect(bx, by, end - bx, 5);
    for (let lx = bx + 3; lx + 3 < end - 2; lx += 4) {
      if (hash2(lx, k + team * 31) < 0.12) continue;          // a gap between words
      g.fillStyle = fg; g.fillRect(lx, by + 1, 3, 3);
      g.fillStyle = bg;                                        // a notch: it reads as a letter
      const n = Math.floor(hash2(lx * 3, k) * 4);
      g.fillRect(lx + (n & 1 ? 2 : 0) - (n === 2 ? 1 : 0) + (n === 3 ? 1 : 0), by + 1 + (n >> 1), 1, 1);
    }
    bx = end + 8 + Math.floor(hash2(k, team * 5 + 2) * 14);
  }
}

/** Board panels with made-up brands: a little symbol and a hinted word, in quiet colours. */
const AD_PANELS = [
  ['#ececec', '#d62828', '#3a3f4b'], ['#1d3557', '#ffe14d', '#ffffff'], ['#2a9d3f', '#ffffff', '#ffffff'],
  ['#f4d03f', '#1d3557', '#1d3557'], ['#3a3f4b', '#ff9f1c', '#ececec'], ['#ececec', '#2f7fbf', '#2f7fbf'],
  ['#b81f1f', '#ffffff', '#ffffff'],
];
function drawAdBoards(g, X, Y, boards) {
  const L0 = X(-HW - boards), R0 = X(HW + boards), T0 = Y(-HL - boards), B0 = Y(HL + boards), len = 44;
  const panel = (k, x, y, horizontal) => {
    const [bg, mark, word] = AD_PANELS[k % AD_PANELS.length];
    const pw = horizontal ? len : 5, ph = horizontal ? 5 : len;
    g.fillStyle = bg; g.fillRect(x, y, pw, ph);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    if (horizontal) g.fillRect(x + pw - 1, y, 1, ph); else g.fillRect(x, y + ph - 1, pw, 1);   // seam between boards
    const shape = k % 3;
    const P = (a, b, w2, h2, c) => { g.fillStyle = c; horizontal ? g.fillRect(x + a, y + b, w2, h2) : g.fillRect(x + b, y + a, h2, w2); };
    // Symbol: a dot, a pair of bars or a little triangle.
    if (shape === 0) { P(4, 1, 3, 3, mark); P(5, 0, 1, 5, mark); P(3, 2, 5, 1, mark); }
    else if (shape === 1) { P(3, 1, 1, 3, mark); P(5, 1, 1, 3, mark); P(7, 1, 1, 3, mark); }
    else { P(3, 3, 5, 1, mark); P(4, 2, 3, 1, mark); P(5, 1, 1, 1, mark); }
    // The brand name, hinted: a few blocks.
    for (let a = 11, j = 0; a < len - 4; j++) {
      const lw = 2 + Math.floor(hash2(k * 13 + j, 5) * 3);
      if (a + lw > len - 4) break;
      P(a, 1, lw, 3, word);
      a += lw + (hash2(k, j) < 0.2 ? 3 : 1);
    }
  };
  for (let k = 0, x = L0; x < R0; x += len, k++) { panel(k, x, T0 - 2, true); panel(k + 3, x, B0 - 1, true); }
  for (let k = 0, y = T0; y < B0; y += len, k++) { panel(k + 1, L0 - 3, y, false); panel(k + 5, R0 - 1, y, false); }
}

/** The terrace of the team celebrating goes wild: redrawn every frame, only the part in sight. */
function drawCurvaCheer(f, time) {
  const cheer = f[L.CurvaCheer];
  if (!cheer || !pitchImg) return;
  const team = cheer - 1, curvaTop = f[L.CurvaTop];
  const ox = -Math.round((HW + MARGIN) * S) - camPx + VW / 2, oy = -Math.round((HL + MARGIN_END) * S) - camPy + VH / 2;
  const w = pitchImg.width, h = pitchImg.height;
  const X = x => Math.round((x + HW + MARGIN) * S), Y = y => Math.round((y + HL + MARGIN_END) * S);
  const st = standRects(w, h, X, Y, 5, curvaTop)[team === curvaTop ? 0 : 1];
  const yMin = -oy, yMax = VH - oy;
  if (st.y0 + st.ch < yMin || st.y0 > yMax) return;
  ctx.save();
  ctx.translate(ox, oy);
  ctx.beginPath(); ctx.rect(st.x0, st.y0, st.cw, st.ch); ctx.clip();
  drawFans(ctx, st, time, yMin, yMax, -ox, VW - ox);
  ctx.restore();
}

function buildPitch(weather = W.Sunny, curvaTop = 1) {
  const w = (2 * HW + 2 * MARGIN) * S, h = (2 * HL + 2 * MARGIN_END) * S;
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  const X = x => Math.round((x + HW + MARGIN) * S);
  const Y = y => Math.round((y + HL + MARGIN_END) * S);

  // Mown stripes across the whole bowl.
  // Stripes as wide as on a normal pitch (5.25 m), however long the pitch is.
  const band = 105 / 20, nBands = Math.ceil((2 * HL) / band);
  for (let i = -4; i < nBands + 4; i++) {
    const stripes = weather === W.Rain ? ['#357d33', '#3c8939']
      : weather === W.Mud ? ['#4a8436', '#52903c'] : ['#3f8f3a', '#479c41'];
    g.fillStyle = stripes[i & 1];
    g.fillRect(0, Y(-HL + i * band), w, Math.ceil(band * S) + 1);
  }

  // Crowd beyond the advertising boards: the two end terraces are the teams' curve, the sides
  // are mixed, in red and blue patches.
  const boards = 5;
  for (const st of standRects(w, h, X, Y, boards, curvaTop)) drawFans(g, st, null);

  // Advertising boards.
  if (ADS) drawAdBoards(g, X, Y, boards);
  else {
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
  }

  // Lines.
  // Weather on the grass: worn mud in the goalmouths and the centre, puddles in the rain.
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
  }

  const white = '#f4f4f4';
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
  animTime = time;
  const weather = f[L.Weather] || W.Sunny;
  applyCupKits(f);
  const key = `${f[L.PitchHalfLength] || 52.5}|${weather}|${f[L.CurvaTop]}|${kitKey}`;
  if (key !== pitchKey) {
    pitchKey = key;
    HL = f[L.PitchHalfLength] || 52.5;
    pitchImg = buildPitch(weather, f[L.CurvaTop]);
  }

  ctx.fillStyle = '#1b3a1f';   // behind the pitch image, in case the view is wider than the stadium
  ctx.fillRect(0, 0, VW, VH);
  ctx.drawImage(pitchImg, -Math.round((HW + MARGIN) * S) - camPx + VW / 2, -Math.round((HL + MARGIN_END) * S) - camPy + VH / 2);
  drawCurvaCheer(f, time);
  trackNet(f, time);
  drawGoal(-1, time);
  drawHoles(f, time);
  drawMownStripes(f);
  if (!f[L.Training]) drawBenches(f);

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
  drawFlairEffects(f, false);
  drawBallTrail(f);

  for (const s of sprites) {
    if (s.kind === 1) { if (f[L.BallZ] > -0.5) drawBall(f[L.BallX], ballY, f[L.BallZ], time, false, f[L.FireState]); }
    else if (f[s.o + 5] & F.Cone) drawCone(SX(f[s.o]), SY(f[s.o + 1]));
    else if (f[s.o + 5] & F.Actor) drawActor(f, s.o, time);
    else if (f[s.o + 5] & F.InHole) drawInHole(SX(f[s.o]), SY(f[s.o + 1]), f[s.o + 2], f[s.o + 6], time);
    else {
      const o = s.o;
      const hm = f[o + 7] & 3;
      drawPlayer(SX(f[o]), SY(f[o + 1]), f[o + 2], f[o + 3], f[o + 4], f[o + 5], f[o + 6], f[o + 7],
        hm === 1 ? f[L.Power1] : hm === 2 ? f[L.Power2] : 0, hm && (f[L.FlairReady] & hm) ? time : -1);
    }
  }
  drawGoal(1, time);
  drawFlairEffects(f, true);
  drawTraitTag(f, time);
  drawWeather(f, weather, time);

  if (f[L.Screen] === 0) drawMenu(f, time);
  else if (f[L.Screen] === 2) drawCup(f, time);
  else if (f[L.Screen] === 3) drawLeague(f, time);
  else drawHud(f, time);
}

function rectPx(x, y, w, h, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

// ---------------------------------------------------------------- goals
// A goal in the same cheap 3D as everything else: screen y = ground y - height. Posts and bar two
// pixels thick, a mesh on the back, sides and roof, and a net that bulges where the ball hits it.

let netHit = null;              // { side, x, z, t, amp }: the last time the ball hit the back of a net
let prevBall = null;            // { x, y, t } for the ball's speed between frames

/** Watches the ball: when it reaches the back of a net, the net bulges there. */
function trackNet(f, time) {
  const bx = f[L.BallX], by = f[L.BallY], bz = f[L.BallZ];
  const back = HL + GOAL_D - 0.45;
  const speed = prevBall && time > prevBall.t ? Math.hypot(bx - prevBall.x, by - prevBall.y) / (time - prevBall.t) : 0;
  const wasIn = prevBall && Math.abs(prevBall.y) >= back;
  prevBall = { x: bx, y: by, t: time };
  if (Math.abs(by) < back || Math.abs(bx) > GOAL_HW || wasIn || speed < 3) return;
  netHit = { side: Math.sign(by), x: bx, z: Math.min(Math.max(bz, 0.3), GOAL_H - 0.3), t: time, amp: Math.min(0.8 + speed / 20, 2.2) };
}

/** How far (m) the back net is pushed out at (x, z): a bump round the hit that springs back. */
function netBulge(side, x, z, time) {
  if (!netHit || netHit.side !== side) return 0;
  const age = time - netHit.t;
  if (age > 1.6) return 0;
  const spring = Math.exp(-age * 3.2) * (0.8 + 0.2 * Math.cos(age * 18));
  const dx = (x - netHit.x) / 1.3, dz = (z - netHit.z) / 0.9;
  return netHit.amp * spring * Math.exp(-(dx * dx + dz * dz) / 2);
}

function drawGoal(side, time) {
  const gy = SY(side * HL), h = Math.round(GOAL_H * S), d = Math.round(GOAL_D * S);
  if (gy + d + 8 < 0 || gy - h - d - 8 > VH) return;
  const lineY = side * HL;
  const P = (x, y, z) => [SX(x), SY(y) - Math.round(z * S)];
  const backY = (x, z) => side * (HL + GOAL_D + netBulge(side, x, z, time));
  const near = side > 0;   // the bottom goal is between the camera and the players: lighter net

  // Shadow of the goal frame on the grass.
  ctx.fillStyle = 'rgba(0,0,0,0.18)';
  const [sx0, sy0] = P(-GOAL_HW, lineY, 0), [, sy1] = P(GOAL_HW, side * (HL + GOAL_D), 0);
  ctx.fillRect(sx0 + 2, Math.min(sy0, sy1) + 1, SX(GOAL_HW) - sx0, Math.abs(sy1 - sy0));

  const mesh = near ? 'rgba(235,240,245,0.30)' : 'rgba(235,240,245,0.55)';
  const line = (pts) => {           // polyline of 1 px dots
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
      const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
      for (let k = 0; k <= n; k++) ctx.fillRect(Math.round(x0 + (x1 - x0) * k / n), Math.round(y0 + (y1 - y0) * k / n), 1, 1);
    }
  };
  ctx.fillStyle = mesh;
  const step = 0.5;
  // Back of the net: where it bulges the mesh is stretched taut and catches the light.
  const tight = (x, z) => {
    const b = netBulge(side, x, z, time);
    ctx.fillStyle = b > 0.12 ? `rgba(255,255,255,${Math.min(0.55 + b * 0.35, 0.95)})` : mesh;
  };
  for (let x = -GOAL_HW; x <= GOAL_HW + 0.01; x += step)
    for (let z = 0; z < GOAL_H - 0.01; z += GOAL_H / 6) {
      tight(x, z + GOAL_H / 12);
      line([P(x, backY(x, z), z), P(x, backY(x, z + GOAL_H / 6), z + GOAL_H / 6)]);
    }
  for (let z = 0; z <= GOAL_H + 0.01; z += step)
    for (let x = -GOAL_HW; x < GOAL_HW - 0.01; x += step) {
      tight(x + step / 2, z);
      line([P(x, backY(x, z), z), P(x + step, backY(x + step, z), z + 0)]);
    }
  ctx.fillStyle = mesh;
  // Roof and sides.
  for (let y = 0; y <= GOAL_D + 0.01; y += step) {
    const wy = side * (HL + y);
    line([P(-GOAL_HW, wy, GOAL_H), P(GOAL_HW, wy, GOAL_H)]);
    for (const x of [-GOAL_HW, GOAL_HW]) line([P(x, wy, 0), P(x, wy, GOAL_H)]);
  }
  for (let z = 0; z <= GOAL_H + 0.01; z += step)
    for (const x of [-GOAL_HW, GOAL_HW]) line([P(x, lineY, z), P(x, side * (HL + GOAL_D), z)]);
  for (let x = -GOAL_HW; x <= GOAL_HW + 0.01; x += step) line([P(x, lineY, GOAL_H), P(x, backY(x, GOAL_H), GOAL_H)]);

  // Back stanchions and top bars of the net frame, in grey.
  ctx.fillStyle = near ? 'rgba(190,195,205,0.7)' : '#b9c0cc';
  for (const x of [-GOAL_HW, GOAL_HW]) {
    line([P(x, lineY, GOAL_H), P(x, side * (HL + GOAL_D), GOAL_H)]);
    line([P(x, side * (HL + GOAL_D), 0), P(x, side * (HL + GOAL_D), GOAL_H)]);
  }

  // Posts and crossbar: 2 px, white with a grey shaded edge (light from the top left).
  const xl = SX(-GOAL_HW), xr = SX(GOAL_HW);
  rectPx(xl - 1, gy - h, 2, h + 1, '#ffffff');
  rectPx(xr, gy - h, 2, h + 1, '#ffffff');
  rectPx(xl, gy - h + 1, 1, h, '#c8ccd4');
  rectPx(xr + 1, gy - h + 1, 1, h, '#c8ccd4');
  rectPx(xl - 1, gy - h - 1, xr - xl + 3, 2, '#ffffff');
  rectPx(xl, gy - h, xr - xl + 1, 1, '#d9dde3');
}

// Holes: a flashing round warning (with a "!") before they open, then a round black pit with an
// earth rim, impossible to miss.
function disc(cx, cy, r, color) {
  ctx.fillStyle = color;
  for (let y = -Math.floor(r); y <= r; y++) {
    const w = Math.round(Math.sqrt(Math.max(0, r * r - y * y)));
    ctx.fillRect(cx - w, cy + y, 2 * w + 1, 1);
  }
}

function drawHoles(f, time) {
  for (let i = 0; i < f[L.HoleCount]; i++) {
    const o = L.HolesStart + i * L.HoleStride;
    const cx = SX(f[o]), cy = SY(f[o + 1]), r = f[o + 2] * S, state = f[o + 3];
    if (r < 0.5) continue;
    if (state < 1) {
      if (Math.floor(time * 8) % 2 === 0) {
        ctx.fillStyle = '#ffe14d';
        const n = 28;
        for (let a = 0; a < n; a += 2) {
          const t = a / n * Math.PI * 2;
          ctx.fillRect(Math.round(cx + Math.cos(t) * r), Math.round(cy + Math.sin(t) * r), 2, 2);
        }
        text('!', cx - 2, cy - 4, '#ffe14d', 1, '#000');
      }
      continue;
    }
    disc(cx + 1, cy + 1, r + 2, 'rgba(0,0,0,0.35)');
    disc(cx, cy, r + 2, '#7a5530');
    disc(cx, cy, r + 0.5, '#2a1a0c');
    disc(cx, cy, r - 1, '#000000');
    ctx.fillStyle = '#a07448';
    ctx.fillRect(cx - Math.round(r * 0.6), cy - Math.round(r) - 2, Math.round(r * 1.2), 1);
  }
}

// ---------------------------------------------------------------- scene actors (stretcher, arrest)


function shadow(sx, sy) {
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(sx - 1, sy, 4, 1);
  ctx.fillRect(sx + 1, sy + 1, 4, 1);
}

// The police car: an American black-and-white cruiser, known all over the world from the films.
// Same cheap 3D as the goals: (sx, sy) is the middle of its side towards the camera, at ground level.
// Black bonnet, boot and wings, white doors and roof, a gold star on the front door, a red and blue
// light bar across the roof and a push bar on the nose. Nose towards dir (0 right, 4 left).
function drawVan(sx, sy, dir, doorOpen, phase, time) {
  const nose = dir >= 3 && dir <= 5 ? -1 : 1;
  const len = 34, x0 = sx - (len >> 1);
  // R(x, ...) measures x from the tail, so the same drawing works facing either way.
  const R = (x, y, w, h, c) => rectPx(nose > 0 ? x0 + x : x0 + len - x - w, y, w, h, c);
  const BLACK = '#15171c', BLACK_HI = '#3a3f4a', WHITE = '#f4f4f4', WHITE_SH = '#c9ced8';
  const GLASS = '#8fb6dc', GLASS_HI = '#c8e0f5', DARK = '#06080d', GOLD = '#f2c200';
  // A low saloon: the side up to bodyTop, the bonnet and boot seen from above behind it, the cabin
  // (side windows, then the white roof seen from above) standing in the middle.
  const bodyTop = sy - 8, cabTop = bodyTop - 4, dep = 5;
  const C0 = 9, CW = 17;                                     // cabin from the tail, and its length

  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x0 + 3, sy - 2, len, 4);
  // Boot and bonnet from above (rounded ends).
  R(1, bodyTop - dep, len - 2, dep, BLACK);
  R(0, bodyTop - dep + 1, 1, dep - 1, BLACK);
  R(len - 1, bodyTop - dep + 1, 1, dep - 1, BLACK);
  R(2, bodyTop - dep, len - 4, 1, BLACK_HI);
  // Cabin: white roof from above, glass at the front and back, side windows below it.
  R(C0 + 2, cabTop - dep, CW - 4, dep, WHITE);
  R(C0 + 2, cabTop - dep, CW - 4, 1, '#ffffff');
  R(C0, cabTop - dep + 1, 2, dep - 1, GLASS);                // rear window
  R(C0 + CW - 2, cabTop - dep + 1, 2, dep - 1, GLASS);       // windscreen
  R(C0 + CW - 2, cabTop - dep + 1, 1, dep - 2, GLASS_HI);
  R(C0, cabTop, CW, 4, WHITE);                               // window frame
  R(C0 + 1, cabTop + 1, CW - 2, 3, GLASS);                   // side windows
  R(C0 + 2, cabTop + 1, 3, 1, GLASS_HI);
  R(C0 + 8, cabTop, 1, 4, WHITE);                            // pillar between the doors
  // The side: black wings, two white doors.
  R(0, bodyTop, len, 5, BLACK);
  R(0, bodyTop, len, 1, BLACK_HI);
  R(C0, bodyTop, CW, 5, WHITE);
  R(C0, bodyTop + 4, CW, 1, WHITE_SH);
  R(C0 + 8, bodyTop, 1, 5, WHITE_SH);                        // the gap between the doors
  R(C0 + 6, bodyTop + 1, 1, 1, '#8a8f99');                   // handles
  R(C0 + 15, bodyTop + 1, 1, 1, '#8a8f99');
  // Gold star on the front door: law and order, in any language.
  const STAR = ['00100', '11111', '01110', '01010'];
  STAR.forEach((row, r) => [...row].forEach((c, k) => c === '1' && R(C0 + 10 + k, bodyTop + r, 1, 1, GOLD)));
  // Rear door open: a dark gap, the door swung out towards the tail.
  if (doorOpen) {
    R(C0 + 1, cabTop + 1, 7, 8, DARK);
    R(C0 - 5, cabTop + 2, 4, 3, GLASS);
    R(C0 - 5, cabTop + 5, 4, 5, WHITE);
    R(C0 - 5, cabTop + 9, 4, 1, WHITE_SH);
  }
  // Wheels under arches, push bar on the nose, lights.
  for (const wx of [3, len - 9]) {
    R(wx - 1, sy - 4, 8, 1, DARK);
    R(wx, sy - 4, 6, 4, '#0b0b0b');
    R(wx + 2, sy - 3, 2, 2, '#9a9a9a');
  }
  R(len, bodyTop, 2, 5, '#2a2d33');                          // push bar
  R(len, bodyTop + 1, 2, 1, '#555a63');
  R(len - 1, bodyTop + 1, 1, 1, '#fff1b0');                  // headlight
  R(0, bodyTop + 1, 1, 1, '#d0202a');                        // tail light
  // Light bar across the roof: red on the far side, blue on the near side, always flashing at a scene.
  const blink = Math.floor(time * 8) % 2, ly = cabTop - dep - 1;
  const lx = C0 + (CW >> 1) - 1;
  R(lx, ly, 3, 3, blink ? '#ff3030' : '#7a1010');
  R(lx, ly + 3, 3, 3, blink ? '#10307a' : '#3aa0ff');
  const moving = phase === ARREST.VanIn || phase === ARREST.VanOut;
  ctx.fillStyle = blink ? `rgba(255,60,60,${moving ? 0.3 : 0.2})` : `rgba(60,160,255,${moving ? 0.3 : 0.2})`;
  ctx.fillRect(nose > 0 ? x0 + lx - 3 : x0 + len - lx - 6, ly - 3, 9, 12);
}


// ---------------------------------------------------------------- the people of the mishaps

const REF_KIT = { shirt: '#161616', shade: '#000000', trim: '#ffffff', shorts: '#161616', shortsShade: '#000000', socks: '#161616' };

function stars(cx, cy, time) {
  for (let k = 0; k < 3; k++) {
    const a = time * 5 + k * 2.1;
    rectPx(Math.round(cx + Math.cos(a) * 4), Math.round(cy + Math.sin(a) * 1.5), 1, 1, '#ffe14d');
  }
}

function drawReferee(sx, sy, dir, frameNo, state, card, cardUp, time) {
  const skin = '#e0ac69', hair = '#2b1b0e';
  if (state === REF_STATE.Down) {
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(sx - 6, sy - 1, 12, 2);
    drawLying(sx, sy, 0, 0, REF_KIT, skin, hair);
    stars(sx - 5, sy - 6, time);
    return;
  }
  shadow(sx, sy);
  drawStanding(sx, sy, dir, frameNo, 0, REF_KIT, skin, hair);
  if (cardUp) {
    // Arm straight up, the card held high.
    rectPx(sx + 2, sy - 12, 1, 4, skin);
    rectPx(sx + 2, sy - 16, 3, 4, card === 2 ? '#e3262b' : '#ffe14d');
  }
  if (state === REF_STATE.Dizzy) stars(sx, sy - 14, time);
  if (state === REF_STATE.Pointing) {
    // Arm out, whistle in his mouth... pointing at the crowd.
    const left = dir >= 3 && dir <= 5;
    rectPx(left ? sx - 7 : sx + 2, sy - 8, 5, 1, skin);
    rectPx(sx, sy - 9, 1, 1, '#d8dde6');
    if (Math.floor(time * 4) % 2) text('?', sx - 1, sy - 22, '#ffe14d', 1, '#000');
  }
}

/** A coach's jacket, flung in a rant: tumbling through the air, then lying crumpled on the grass. */
function drawJacket(sx, sy, team, z, landed, frame) {
  const k = KITS[team], dark = '#1a1a1a', lining = k.shade;
  if (landed) {
    // Crumpled on the grass: body, a sleeve flung out, the lining showing.
    rectPx(sx - 3, sy - 2, 6, 3, dark);
    rectPx(sx - 5, sy - 1, 2, 1, dark);
    rectPx(sx + 3, sy, 3, 1, dark);
    rectPx(sx - 1, sy - 1, 2, 2, lining);
    return;
  }
  const lift = Math.round(z * S);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(sx - 2, sy, 5, 1);
  const y = sy - lift;
  // Four tumble frames: spread out, edge on, upside down, sleeves flapping.
  if (frame === 0) { rectPx(sx - 3, y - 3, 6, 3, dark); rectPx(sx - 5, y - 3, 2, 1, dark); rectPx(sx + 3, y - 3, 2, 1, dark); rectPx(sx - 1, y - 2, 2, 1, lining); }
  else if (frame === 1) { rectPx(sx - 1, y - 5, 2, 5, dark); rectPx(sx, y - 4, 1, 2, lining); }
  else if (frame === 2) { rectPx(sx - 3, y - 3, 6, 3, lining); rectPx(sx - 3, y - 3, 6, 1, dark); rectPx(sx - 5, y - 1, 2, 1, dark); }
  else { rectPx(sx - 2, y - 4, 4, 4, dark); rectPx(sx - 4, y - 5, 2, 1, dark); rectPx(sx + 2, y - 2, 2, 1, dark); }
}

function drawCoach(sx, sy, team, dir, frameNo, mood, time, shirtsleeves = false) {
  const k = KITS[team];
  const skin = team ? '#c68642' : '#f1c27d', hair = team ? '#111111' : '#9a9a9a';
  const jacket = { shirt: k.shade, shade: '#1a1a1a', trim: '#ffffff', shorts: '#2b2b33', shortsShade: '#1c1c22', socks: '#111111', legs: '#2b2b33' };
  // Once he has flung his jacket, a white shirt (tie still on) for the rest of the match.
  const suit = shirtsleeves ? { ...jacket, shirt: '#f2f2f2', shade: '#c9ced8' } : jacket;
  if (mood === MOOD.Joy) {
    // Jumping for joy, arms in the air.
    const lift = Math.round(Math.abs(Math.sin(time * 9)) * 5);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(sx - 1, sy, 4, 1);
    drawStanding(sx, sy - lift, 2, 0, F.Celebrating, suit, skin, hair);
    return;
  }
  if (mood === MOOD.Rage) {
    // The jacket is on the ground and he is stamping on it, in his shirtsleeves, swearing.
    rectPx(sx - 4, sy - 1, 8, 2, k.shade);
    rectPx(sx - 1, sy - 1, 2, 1, '#ffffff');
    const stamp = Math.floor(time * 10) % 2;
    const shirt = { ...suit, shirt: '#f2f2f2', shade: '#c9ced8', trim: k.shirt };
    drawStanding(sx, sy - stamp, 2, stamp ? 1 : 3, 0, shirt, '#e8735a', hair);
    if (Math.floor(time * 4) % 2) text('#@!', sx - 6, sy - 22, '#ffffff', 1, '#000');
    return;
  }
  if (mood === MOOD.Shout) {
    // On the pitch, nose to nose with one of his players: red in the face, both arms going.
    shadow(sx, sy);
    drawStanding(sx, sy, dir, 0, 0, suit, '#e8735a', hair);
    rectPx(sx, sy - 8, 1, 2, k.shirt);
    const a = Math.floor(time * 8) % 2;
    rectPx(sx - 2, sy - 11 - a, 1, 3, '#e8735a');
    rectPx(sx + 2, sy - 11 - (1 - a), 1, 3, '#e8735a');
    if (Math.floor(time * 5) % 3 !== 0) text('#@!', sx - 6, sy - 22, '#ffffff', 1, '#000');
    return;
  }
  shadow(sx, sy);
  drawStanding(sx, sy, dir, frameNo, 0, suit, skin, hair);
  rectPx(sx, sy - 8, 1, 2, k.shirt);   // tie in the team's colour
  // Now and then he shouts instructions, waving an arm at the pitch.
  if (Math.floor(time * 0.7 + team * 0.5) % 3 === 0) {
    const up = Math.floor(time * 6) % 2;
    rectPx(sx + 2, sy - 10 - up, 1, 3, skin);
  }
}

function drawDog(sx, sy, dir, frameNo, sitting, time) {
  const WHITE = '#f2efe6', BROWN = '#8a5a2b', BLACK = '#161616';
  const s = dir >= 3 && dir <= 5 ? -1 : 1;
  const R = (x, y, w, h, c) => rectPx(s > 0 ? sx + x : sx - x - w + 1, y, w, h, c);
  const wag = Math.floor(time * 14) % 2;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(sx - 4, sy, 9, 1);
  if (sitting) {
    R(-5 + wag, sy - 1, 2, 1, WHITE);            // tail sweeping the grass
    R(-3, sy - 3, 3, 3, WHITE);                  // haunch
    R(-2, sy - 5, 4, 3, WHITE);                  // body, upright
    R(-2, sy - 5, 2, 2, BROWN);
    R(1, sy - 3, 1, 3, WHITE);                   // front legs
    R(2, sy - 3, 1, 3, WHITE);
    R(1, sy - 8, 3, 3, WHITE);                   // head
    R(1, sy - 9, 1, 2, BROWN);                   // ear
    R(3, sy - 7, 1, 1, BLACK);                   // eye
    R(4, sy - 6, 1, 1, BLACK);                   // nose
    R(3, sy - 5, 1, 1, '#e3262b');               // tongue out
    return;
  }
  const step = frameNo === 1 || frameNo === 3;
  const a = step ? 1 : 0;
  R(-3, sy - 2 - a, 1, 2, WHITE);                // legs, trotting in pairs
  R(-2, sy - 2 - (1 - a), 1, 2, WHITE);
  R(2, sy - 2 - (1 - a), 1, 2, WHITE);
  R(3, sy - 2 - a, 1, 2, WHITE);
  R(-3, sy - 5, 7, 3, WHITE);                    // body
  R(-2, sy - 5, 3, 2, BROWN);                    // patch
  R(-4, sy - 6 - wag, 1, 2, WHITE);              // tail, wagging
  R(4, sy - 7, 3, 3, WHITE);                     // head
  R(4, sy - 8, 1, 2, BROWN);                     // ear
  R(6, sy - 7, 1, 1, BLACK);                     // eye
  R(7, sy - 6, 1, 1, BLACK);                     // nose
}

function drawSteward(sx, sy, dir, frameNo, down, number, time) {
  if (down) { drawMonkeyDown(sx, sy, dir, 'steward', time); return; }
  shadow(sx, sy);
  drawMonkey(sx, sy, dir, frameNo, 0, time, 'steward');
}

function drawBallBoy(sx, sy, dir, frameNo, carry, time) {
  shadow(sx, sy);
  drawMonkey(sx, sy, dir, frameNo, 0, time, 'ballboy');
  const side = dir >= 3 && dir <= 5 ? -1 : 1, x = side > 0 ? sx + 4 : sx - 7;
  if (carry === 0) {
    // The new ball, held out in front in one long arm.
    rectPx(x + 1, sy - 8, 2, 3, '#ffffff');
    rectPx(x, sy - 7, 4, 1, '#ffffff');
    rectPx(x + 1, sy - 7, 1, 1, '#333333');
  } else if (carry === 2) {
    // The dead one, dangling like a rag.
    rectPx(x, sy - 7, 4, 1, '#e6e6e6');
    rectPx(x + (side > 0 ? 2 : 0), sy - 6, 2, 2, '#c8c8c8');
  }
}

function drawBurstBall(sx, sy, dir, z, phase, time) {
  const lift = Math.round(z * S);
  if (phase === 2) {
    // BANG: a burst of white and yellow.
    const r = 4 + Math.floor(time * 30) % 4;
    disc(sx, sy - lift - 3, 3, '#ffffff');
    for (let k = 0; k < 8; k++) {
      const a = k * Math.PI / 4;
      rectPx(Math.round(sx + Math.cos(a) * r), Math.round(sy - lift - 3 + Math.sin(a) * r), 2, 2, k % 2 ? '#ffffff' : '#ffe14d');
    }
    text('BANG!', sx - 10, sy - lift - 18, '#ffe14d', 1, '#b3261e');
    return;
  }
  if (phase === 1) {
    // Flat on the grass.
    rectPx(sx - 3, sy - 1, 6, 2, '#e8e8e8');
    rectPx(sx - 1, sy - 1, 2, 1, '#b8b8b8');
    return;
  }
  // Pfffff: a wrinkled ball that whizzes about like a let-go balloon, a trail of puffs behind it.
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(sx - 2 + (lift >> 2), sy, 5, 1);
  const a = dir * Math.PI / 4;
  for (let k = 1; k <= 5; k++)
    rectPx(Math.round(sx - Math.cos(a) * k * 3), Math.round(sy - lift - 2 - Math.sin(a) * k * 1.5), k < 3 ? 2 : 1, k < 3 ? 2 : 1, `rgba(255,255,255,${0.75 - k * 0.12})`);
  const wob = Math.floor(time * 20) % 2;
  rectPx(sx - 2, sy - lift - 4 + wob, 5, 4 - wob, '#f4f4f4');
  rectPx(sx - 1, sy - lift - 5 + wob, 3, 1, '#f4f4f4');
  rectPx(sx - 1 + wob, sy - lift - 3, 2, 1, '#9a9a9a');   // wrinkles
  rectPx(sx + 1, sy - lift - 2 + wob, 1, 1, '#333333');
}

// The groundsman's ride-on mower: yellow body, grey cutting deck, big back wheels, and at the wheel a
// monkey in blue overalls and a cap, eyes on the horizon.
function drawMower(sx, sy, dir, time) {
  const s = dir >= 3 && dir <= 5 ? -1 : 1;
  const R = (x, y, w, h, c) => rectPx(s > 0 ? sx + x : sx - x - w + 1, y, w, h, c);
  const shake = Math.floor(time * 12) % 2;
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(sx - 7, sy - 1, 16, 3);
  R(-5, sy - 3, 12, 2, '#555a63');               // cutting deck
  R(-7, sy - 4, 4, 4, '#111111');                // big back wheel
  R(-6, sy - 3, 2, 2, '#ffe14d');
  R(4, sy - 3, 3, 3, '#111111');                 // front wheel
  R(-6, sy - 8 - shake, 13, 4, '#f2c200');       // body: yellow, like a tractor
  R(-6, sy - 8 - shake, 13, 1, '#ffe680');
  R(-6, sy - 5 - shake, 13, 1, '#b38f00');
  R(3, sy - 9 - shake, 4, 1, '#f2c200');         // bonnet
  R(-4, sy - 10 - shake, 4, 2, '#222222');       // seat
  // The driver: a monkey in blue overalls, sitting, long arms to the wheel, tail over the back.
  const FUR = '#6e4220', DARK = '#4a2a12', FACE = '#f0c9a0';
  const y = sy - shake;
  R(-6, y - 11, 1, 1, DARK); R(-7, y - 12, 1, 2, DARK); R(-6, y - 14, 1, 2, DARK);   // tail
  R(-4, y - 15, 5, 5, '#2f5fb3');                // overalls
  R(-4, y - 15, 1, 5, '#244a8c');
  R(-4, y - 20, 5, 5, FUR);                      // head
  R(-6, y - 19, 2, 2, FUR);                      // ears
  R(1, y - 19, 2, 2, FUR);
  R(-2, y - 19, 3, 3, FACE);                     // face, looking ahead
  R(0, y - 18, 1, 1, '#1a1a1a');                 // eye
  R(1, y - 17, 1, 1, FACE);                      // muzzle
  R(-4, y - 21, 5, 1, '#2a6b2a');                // cap
  R(0, y - 20, 3, 1, '#2a6b2a');                 // peak, forwards
  R(0, y - 13, 3, 1, FUR);                       // arms to the wheel
  R(3, sy - 14 - shake, 1, 3, '#333333');        // steering column
  R(2, sy - 14 - shake, 3, 1, '#111111');        // wheel
  if (Math.floor(time * 6) % 2) R(-8, sy - 10, 1, 1, 'rgba(200,200,200,0.7)');   // exhaust puff
}

// The two benches, on the left past the coaches, level with each side's own half: a dugout with a
// clear roof, the substitutes still sitting there in their kit (one fewer for each one used).
function drawBenches(f) {
  const upA = f[L.TeamAAttacksUp];
  for (let t = 0; t < 2; t++) {
    const sign = (t === 0) === !!upA ? 1 : -1;     // own goal at the bottom (+y) for the side attacking up
    const cx = -HW - 4.4, cy = sign * 15;
    const x0 = SX(cx - 0.9), y0 = SY(cy - 3.0), w = Math.round(1.8 * S), h = Math.round(6 * S);
    if (x0 > VW || x0 + w < 0 || y0 > VH || y0 + h < 0) continue;
    rectPx(x0, y0, w, h, '#3a3f4a');                         // floor
    rectPx(x0, y0, 2, h, KITS[t].shade);                      // back wall, team colour
    const used = f[t === 0 ? L.SubsUsedA : L.SubsUsedB];
    for (let seat = 0; seat < 3; seat++) {
      const sy = SY(cy + (seat - 1) * 1.6), sx = x0 + 4;
      rectPx(sx - 1, sy - 2, 3, 4, '#1c1f26');                // seat
      if (seat < used) continue;                              // he has gone on
      const k = KITS[t], skin = SKINS[(seat * 5 + t) % SKINS.length];
      rectPx(sx, sy - 2, 3, 3, k.shirt);                      // sitting: shirt, shorts on the knees, head
      rectPx(sx + 2, sy - 2, 1, 3, k.shade);
      rectPx(sx + 3, sy - 1, 2, 2, k.shorts);
      rectPx(sx, sy - 5, 3, 3, skin);
      rectPx(sx, sy - 5, 3, 1, HAIRS[(seat * 3 + t) % HAIRS.length]);
    }
    rectPx(x0 - 1, y0 - 1, w + 2, 1, 'rgba(210,230,255,0.55)');   // clear roof, edge on
    ctx.fillStyle = 'rgba(190,215,240,0.18)';
    ctx.fillRect(x0 - 1, y0, w + 2, h);
  }
}

function drawMownStripes(f) {
  for (let i = 0; i < f[L.PlayerCount]; i++) {
    const o = L.PlayersStart + i * L.Stride;
    if (!(f[o + 5] & F.Actor) || (f[o + 7] & 15) !== ACTOR.Mower) continue;
    const x0 = SX(f[o + 2]), x1 = SX(f[o]), y = SY(f[o + 1]);
    ctx.fillStyle = 'rgba(210,255,170,0.16)';
    ctx.fillRect(Math.min(x0, x1), y - 6, Math.abs(x1 - x0), 8);
  }
}

function drawPigeon(sx, sy, dir, z, flying, time, seed) {
  const s = dir >= 3 && dir <= 5 ? -1 : 1;
  const y = sy - Math.round(z * S);
  const R = (x, yy, w, h, c) => rectPx(s > 0 ? sx + x : sx - x - w + 1, yy, w, h, c);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(sx - 1 + Math.round(z * 2), sy, 3, 1);
  const GREY = '#9aa0ad', DARK = '#4b5160';
  if (flying) {
    const flap = Math.floor(time * 14 + seed) % 2;
    R(-1, y - 3, 4, 2, GREY);
    R(3, y - 4, 2, 2, DARK);
    if (flap) { R(-1, y - 6, 2, 3, '#c3c8d2'); R(1, y - 6, 2, 3, GREY); }
    else { R(-3, y - 2, 3, 1, '#c3c8d2'); R(2, y - 2, 3, 1, GREY); }
    return;
  }
  const peck = Math.floor(time * 3 + seed * 1.7) % 4 === 0;
  R(0, y - 1, 1, 1, '#e07070');                  // legs
  R(2, y - 1, 1, 1, '#e07070');
  R(-1, y - 4, 4, 3, GREY);                      // body
  R(-2, y - 3, 1, 1, DARK);                      // tail
  R(0, y - 4, 2, 1, '#c3c8d2');                  // wing
  if (peck) { R(3, y - 2, 2, 2, DARK); R(5, y - 1, 1, 1, '#e0b060'); }
  else { R(2, y - 6, 2, 2, DARK); R(2, y - 4, 1, 1, '#5fa36a'); R(4, y - 5, 1, 1, '#e0b060'); }
}

// A monkey, not a man in a brown kit: big round head with a pale heart-shaped face and big ears,
// hunched furry body with a pale belly, long arms, short bowed legs and a long curly tail.
// grip = -1 / +1: both arms stretched that way to the stretcher poles (hand height, sy - 8); 0 = free.
function drawMonkey(sx, sy, dir, frameNo, grip, time, outfit = null) {
  const FUR = '#6e4220', DARK = '#4a2a12', FACE = '#f0c9a0', MUZZLE = '#ddae80', EYE = '#1a1a1a';
  const side = dir === 0 || dir === 1 || dir === 7 ? 1 : dir >= 3 && dir <= 5 ? -1 : 0;   // which way it looks
  const back = dir === 5 || dir === 6 || dir === 7;                                      // walking away
  const step = frameNo === 1 ? 1 : frameNo === 3 ? -1 : 0;
  const bob = step !== 0 ? 1 : 0;   // a bouncy, loping walk
  const y = sy - bob;

  // Tail first (behind): a long S-curve from the lower back, opposite to the face, curling at the tip.
  const ts = side === 0 ? 1 : -side, wag = Math.floor(time * 5) % 2;
  for (const [tx, ty] of [[2, -4], [3, -4], [4, -5], [4, -6], [5, -7], [5, -8 - wag], [4, -9 - wag], [3, -9 - wag]])
    rectPx(sx + ts * tx - (ts < 0 ? 1 : 0), y + ty, 1, 1, DARK);

  // Short bowed legs and big feet.
  rectPx(sx - 2, sy - 3 + (step > 0 ? -1 : 0), 1, 2, FUR);
  rectPx(sx + 1, sy - 3 + (step < 0 ? -1 : 0), 1, 2, FUR);
  rectPx(sx - 3, sy - 1 + (step > 0 ? -1 : 0), 2, 1, DARK);
  rectPx(sx + 1, sy - 1 + (step < 0 ? -1 : 0), 2, 1, DARK);

  // Hunched body with a pale belly (not from behind).
  rectPx(sx - 2, y - 8, 5, 5, FUR);
  rectPx(sx - 3, y - 7, 1, 3, FUR);
  rectPx(sx + 3, y - 7, 1, 3, FUR);
  if (!back) rectPx(sx - 1, y - 7, 3, 3, MUZZLE);
  rectPx(sx + 2, y - 8, 1, 5, DARK);   // shade on the right

  // Long arms: out to the poles when carrying, otherwise hanging down to the knees and swinging.
  if (grip) {
    // Two arms reaching out together, one per pole (the stretcher's poles are 4 px apart).
    const x0 = grip > 0 ? sx + 3 : sx - 5;
    rectPx(x0, y - 8, 3, 1, FUR);
    rectPx(x0, y - 5, 3, 1, FUR);
    rectPx(grip > 0 ? sx + 5 : sx - 5, y - 8, 1, 1, DARK);
    rectPx(grip > 0 ? sx + 5 : sx - 5, y - 5, 1, 1, DARK);
  } else {
    rectPx(sx - 4, y - 7, 1, 5 + (step > 0 ? 1 : 0), FUR);
    rectPx(sx + 4, y - 7, 1, 5 + (step < 0 ? 1 : 0), FUR);
    rectPx(sx - 4, y - 2 + (step > 0 ? 1 : 0), 1, 1, DARK);
    rectPx(sx + 4, y - 2 + (step < 0 ? 1 : 0), 1, 1, DARK);
  }

  // Big round head, big round ears.
  rectPx(sx - 2, y - 13, 5, 5, FUR);
  rectPx(sx - 1, y - 14, 3, 1, FUR);
  rectPx(sx - 4, y - 12, 2, 2, FUR);
  rectPx(sx + 3, y - 12, 2, 2, FUR);
  if (!back) {
    rectPx(sx - 4 + (side > 0 ? 1 : 0), y - 12, 1, 1, FACE);   // inner ears
    rectPx(sx + 4 - (side < 0 ? 1 : 0), y - 12, 1, 1, FACE);
    // Pale face, shifted the way it looks; eyes, and a muzzle sticking out.
    const fx = sx + side;
    rectPx(fx - 2, y - 12, 2, 2, FACE);
    rectPx(fx + 1, y - 12, 2, 2, FACE);
    rectPx(fx - 1, y - 11, 3, 3, FACE);
    rectPx(fx - 1, y - 9, 3, 1, MUZZLE);
    if (side >= 0) rectPx(fx + 1, y - 11, 1, 1, EYE);
    if (side <= 0) rectPx(fx - 1, y - 11, 1, 1, EYE);
    rectPx(fx, y - 9, 1, 1, DARK);   // nostrils / grin
  }
  if (outfit) dressMonkey(sx, y, side, back, outfit, time);
}

// The support staff are monkeys too, each in the clothes of the job (drawn over drawMonkey's body
// and head, same coordinates: y is the bobbing body line).
function dressMonkey(sx, y, side, back, outfit, time) {
  if (outfit === 'steward') {
    // Hi-vis vest with a reflective band.
    rectPx(sx - 2, y - 8, 5, 5, '#c8e62a');
    rectPx(sx - 2, y - 6, 5, 1, '#e8e8e8');
    rectPx(sx + 2, y - 8, 1, 5, '#9bb31f');
  } else if (outfit === 'ballboy') {
    // Orange top and an orange cap, peak the way he looks.
    rectPx(sx - 2, y - 8, 5, 5, '#e07a1a');
    rectPx(sx + 2, y - 8, 1, 5, '#b35f10');
    rectPx(sx - 2, y - 14, 5, 2, '#e07a1a');
    if (!back) rectPx(side < 0 ? sx - 4 : side > 0 ? sx + 2 : sx - 2, y - 12, side === 0 ? 5 : 3, 1, '#b35f10');
  } else if (outfit === 'cop') {
    // Navy shirt, gold badge, duty belt; peaked cap with a badge; dark glasses.
    rectPx(sx - 2, y - 8, 5, 5, '#1f3160');
    rectPx(sx + 2, y - 8, 1, 5, '#131f40');
    rectPx(sx - 2, y - 4, 5, 1, '#0a0a0a');
    rectPx(sx - 3, y - 15, 7, 2, '#131f40');
    rectPx(sx - 3, y - 15, 7, 1, '#1f3160');
    if (!back) {
      rectPx(sx - 1, y - 7, 1, 1, '#f2c200');
      rectPx(sx, y - 15, 1, 1, '#f2c200');
      rectPx(side < 0 ? sx - 5 : side > 0 ? sx + 1 : sx - 3, y - 13, side === 0 ? 7 : 4, 1, '#06080d');   // peak
      rectPx(sx + side - 2, y - 11, 5, 1, '#0a0a0a');                                                 // sunglasses
    }
  }
}

// A monkey flat on its back (a steward after the crash), stars round its head.
function drawMonkeyDown(sx, sy, dir, outfit, time) {
  const FUR = '#6e4220', DARK = '#4a2a12', FACE = '#f0c9a0';
  const s = dir >= 3 && dir <= 5 ? -1 : 1;
  const R = (x, y, w, h, c) => rectPx(s > 0 ? sx + x : sx - x - w + 1, y, w, h, c);
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(sx - 6, sy - 1, 13, 2);
  R(-6, sy - 2, 3, 1, FUR);                                   // legs in the air... nearly
  R(-6, sy - 3, 1, 1, DARK);
  R(-3, sy - 4, 6, 3, outfit === 'steward' ? '#c8e62a' : outfit === 'cop' ? '#1f3160' : FUR);
  if (outfit === 'steward') R(-1, sy - 4, 1, 3, '#e8e8e8');
  R(3, sy - 5, 4, 4, FUR);                                    // head
  R(4, sy - 4, 2, 2, FACE);
  R(2, sy - 6, 2, 2, FUR);                                    // ears
  R(6, sy - 6, 2, 2, FUR);
  R(-5 + (Math.floor(time * 3) % 2), sy - 5, 1, 2, DARK);    // tail twitching
  stars(s > 0 ? sx + 5 : sx - 5, sy - 6, time);
}

function drawActor(f, o, time) {
  const sx = SX(f[o]), sy = SY(f[o + 1]), team = f[o + 2], dir = f[o + 3], frameNo = f[o + 4], number = f[o + 6];
  const kind = f[o + 7] & 15, loaded = (f[o + 7] & 16) !== 0, phase = (f[o + 7] >> 5) & 7, stage = f[o + 7] >> 8;
  const skin = SKINS[(number * 7 + team * 3) % SKINS.length];
  const hair = HAIRS[(number * 5 + team * 2) % HAIRS.length];
  switch (kind) {
    case ACTOR.Monkey: {
      shadow(sx, sy);
      // Which side is the stretcher? Both hands reach for its poles on that side.
      let grip = 0, best = 1e9;
      for (let i = 0; i < f[L.PlayerCount]; i++) {
        const q = L.PlayersStart + i * L.Stride;
        if (!(f[q + 5] & F.Actor) || (f[q + 7] & 15) !== ACTOR.Stretcher) continue;
        const dx = SX(f[q]) - sx, d = Math.abs(dx) + Math.abs(SY(f[q + 1]) - sy);
        if (d < best && d < 30) { best = d; grip = Math.sign(dx); }
      }
      drawMonkey(sx, sy, dir, frameNo, grip, time);
      // They turn round and see him getting up: uh-oh!
      if (phase === 2 && (stage === STAGE.GetUp || (stage === STAGE.Chase && Math.floor(time * 6) % 2)))
        text('!', sx, sy - 22, '#ffe14d', 1, '#000');
      break;
    }
    case ACTOR.Stretcher: {
      // Carried at hand height between the two monkeys, lengthwise towards the touchline (dir 0 or 4).
      const side = dir === 4 ? -1 : 1;
      // Tilt (frame): 1 wobbling just before he falls, 2 the back end dropped as he slides off.
      const wob = frameNo === 1 ? (Math.floor(time * 14) % 2 ? 1 : -1) : 0;
      const y0 = sy - 8 + (frameNo === 1 && wob > 0 ? 1 : 0);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.fillRect(sx - 5, sy, 13, 2);
      if (frameNo === 2) {
        // Back end (away from the touchline) down: drawn in three steps, like a slope.
        for (let k = 0; k < 3; k++) {
          const xs = side > 0 ? sx - 8 + k * 6 : sx + 3 - k * 6, dy = 2 - k;
          rectPx(xs, y0 + dy, 6, 1, '#8a5a2b');
          rectPx(xs, y0 + 4 + dy, 6, 1, '#8a5a2b');
          rectPx(xs, y0 + 1 + dy, 6, 3, '#eeeeee');
        }
        break;
      }
      rectPx(sx - 8, y0, 17, 1, '#8a5a2b');                  // poles, sticking out at both ends
      rectPx(sx - 8, y0 + 4 + (wob < 0 ? 1 : 0), 17, 1, '#8a5a2b');
      rectPx(sx - 6, y0 + 1, 13, 3, '#eeeeee');               // canvas
      if (loaded) {
        // Lying along it, head at the front end: x offsets for side +1, mirrored for -1.
        const kit = KITS[team];
        const r = (x, y, w, h, c) => rectPx(side > 0 ? sx + x : sx - x - w + 1, y, w, h, c);
        r(4, y0, 3, 3, skin);
        r(6, y0, 1, 3, hair);
        r(0, y0 + 1, 4, 3, kit.shirt);
        r(-2, y0 + 1, 2, 3, kit.shorts);
        r(-5, y0 + 1, 3, 1, skin);
        r(-5, y0 + 3, 3, 1, skin);
        if (frameNo === 1) { r(-8, y0 - 6, 1, 3, '#ffffff'); r(-8, y0 - 2, 1, 1, '#ffffff'); }   // uh-oh: "!"
        else if (Math.floor(time * 2) % 2) r(7, y0 - 3, 1, 2, '#ffffff');   // "ahi"
      } else {
        rectPx(sx, y0 + 1, 1, 3, '#e3262b');                  // red cross
        rectPx(sx - 1, y0 + 2, 3, 1, '#e3262b');
      }
      break;
    }
    case ACTOR.Injured: {
      // Just come off the stretcher (frame = 1 + twentieths of a second since): flying, tumbling, BUMP.
      if (frameNo > 0) {
        const t = (frameNo - 1) / 20, kit = KITS[team];
        if (t < 0.6) {
          // An arc from stretcher height, up a little and down hard, turning over as he goes.
          const u = t / 0.6, h = Math.round(8 + 10 * u - 18 * u * u);
          ctx.fillStyle = 'rgba(0,0,0,0.3)';
          ctx.fillRect(sx - 4, sy, 9, 2);
          const spin = [0, 6, 4, 2, 0][Math.min(4, Math.floor(u * 5))];   // head over heels
          drawLying(sx, sy - h, (dir + spin) % 8, 0, kit, skin, hair);
          // Arms and legs everywhere.
          if (Math.floor(t * 20) % 2) { rectPx(sx - 6, sy - h - 8, 1, 2, skin); rectPx(sx + 6, sy - h - 7, 1, 2, skin); }
          break;
        }
        // Landed: a little bounce, a cloud of dust and the noise.
        const since = t - 0.6, hop = since < 0.18 ? Math.round(Math.sin(since / 0.18 * Math.PI) * 3) : 0;
        drawPlayer(sx, sy - hop, team, dir === 4 ? 4 : 0, 0, F.Down, number, 0, 0);
        if (since < 0.5) {
          const r = 2 + since * 18;
          for (let k = 0; k < 8; k++) {
            const a = k * Math.PI / 4;
            rectPx(Math.round(sx + Math.cos(a) * r), Math.round(sy - 1 + Math.sin(a) * r * 0.4), 2, 1, k % 2 ? '#d9d2c0' : '#b8ae98');
          }
        }
        if (since < 0.9) {
          const word = T().thud, w = textWidth(word, 2);
          text(word, Math.round(sx - w / 2), sy - 26 - Math.round(since * 6), since < 0.3 && Math.floor(since * 20) % 2 ? '#ffffff' : '#ffe14d', 2, '#000');
        }
      } else drawPlayer(sx, sy, team, dir, 0, F.Down, number, 0, 0);
      // Stars going round his head.
      for (let k = 0; k < 3; k++) {
        const a = time * 5 + k * 2.1;
        rectPx(Math.round(sx - 4 + Math.cos(a) * 4), Math.round(sy - 4 + Math.sin(a) * 1.5), 1, 1, '#ffe14d');
      }
      break;
    }
    case ACTOR.Chaser: {
      if (stage === STAGE.WarmUp) {
        // The substitute warming up on the touchline: star jumps, arms up and down.
        const up = Math.floor(time * 7) % 2;
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(sx - 1, sy, 4, 1);
        drawStanding(sx, sy - up * 2, 0, up ? 1 : 3, up ? F.Celebrating : 0, KITS[team], skin, hair);
        break;
      }
      if (stage === STAGE.WalkOff) {
        // Sent off (no police): stomping off, and every few steps he turns round to protest.
        shadow(sx, sy);
        const flail = Math.floor(time * 8) % 2;
        drawStanding(sx, sy, dir, loaded ? 0 : frameNo, 0, KITS[team], skin, hair);
        if (loaded) {
          // Both arms up and down: "but I got the ball!"
          rectPx(sx - 3, sy - 12 - flail * 2, 1, 4, skin);
          rectPx(sx + 3, sy - 14 + flail * 2, 1, 4, skin);
          rectPx(sx - 4, sy - 13 - flail * 2, 2, 2, skin);
          rectPx(sx + 3, sy - 15 + flail * 2, 2, 2, skin);
        } else if (Math.floor(time * 1.5) % 2) {
          // A dismissive wave over his shoulder.
          const fx = dir >= 3 && dir <= 5 ? sx + 3 : sx - 3;
          rectPx(fx, sy - 11 - flail, 1, 3, skin);
        }
        // The angry cloud: curses in a speech bubble, steaming red while he protests.
        const words = ['#@!', '%&*!', '@#$!'][Math.floor(time * 2.5) % 3];
        const w = textWidth(words, 1) + 6, bx = sx - (w >> 1), by = sy - 30;
        rectPx(bx - 1, by - 1, w + 2, 11, '#000000');
        rectPx(bx, by, w, 9, loaded && flail ? '#ffd2cc' : '#ffffff');
        rectPx(sx - 1, by + 9, 3, 1, '#000000');
        rectPx(sx, by + 10, 1, 2, '#000000');
        rectPx(sx, by + 9, 1, 1, '#ffffff');
        text(words, bx + 3, by + 2, '#e3262b', 1, null);
        if (loaded && flail) { rectPx(sx - 5, sy - 18, 1, 1, '#ffffff'); rectPx(sx + 5, sy - 19, 1, 1, '#ffffff'); }   // steam
        break;
      }
      if (stage === STAGE.SubWalk) {
        shadow(sx, sy);
        drawStanding(sx, sy, dir, frameNo, 0, KITS[team], skin, hair);
        break;
      }
      // Back on his feet and furious: fist in the air, cursing, after the monkeys.
      shadow(sx, sy);
      const running = stage === STAGE.Chase;
      drawStanding(sx, sy, dir, running ? frameNo : 0, 0, KITS[team], skin, hair);
      const shake = Math.floor(time * 10) % 2;
      const fx = dir >= 3 && dir <= 5 ? sx + 2 : sx - 3;   // the arm away from where he looks
      rectPx(fx, sy - 12 - shake, 1, 4, skin);
      rectPx(fx - (fx < sx ? 1 : 0), sy - 13 - shake, 2, 2, skin);
      if (Math.floor(time * 4) % 2) text('#@!', sx - 6, sy - 22, '#ffffff', 1, '#000');
      break;
    }
    case ACTOR.Referee:
      drawReferee(sx, sy, dir, frameNo, phase, number, loaded, time);
      break;
    case ACTOR.Coach:
      if (phase === MOOD.Jacket) drawJacket(sx, sy, team, number / 10, loaded, stage);
      else drawCoach(sx, sy, team, dir, frameNo, phase, time, loaded);
      break;
    case ACTOR.Dog:
      drawDog(sx, sy, dir, frameNo, phase === 1, time);
      break;
    case ACTOR.Steward:
      drawSteward(sx, sy, dir, frameNo, loaded, number, time);
      break;
    case ACTOR.BallBoy:
      drawBallBoy(sx, sy, dir, frameNo, phase, time);
      break;
    case ACTOR.Mower:
      drawMower(sx, sy, dir, time);
      break;
    case ACTOR.Pigeon:
      drawPigeon(sx, sy, dir, number / 10, phase === 1, time, o);
      break;
    case ACTOR.BurstBall:
      drawBurstBall(sx, sy, dir, number / 10, phase, time);
      break;
    case ACTOR.Van:
      drawVan(sx, sy, dir, number === 1, phase, time);
      break;
    case ACTOR.Cop:
      shadow(sx, sy);
      drawMonkey(sx, sy, dir, frameNo, 0, time, 'cop');
      break;
    case ACTOR.Arrested: {
      shadow(sx, sy);
      drawStanding(sx, sy, dir, frameNo, loaded ? F.Cuffed : 0, KITS[team], skin, hair);
      if (phase === ARREST.Cuffing && !loaded) {
        // Being handcuffed: CLICK!
        if (Math.floor(time * 8) % 2) text(T().click, sx - 12, sy - 22, '#ffffff', 1, '#000');
      } else if (loaded && Math.floor(time * 3) % 2) {
        const label = T().arrested;
        const w = textWidth(label, 1) + 4, x = sx - (w >> 1), y = sy - 24;
        rectPx(x - 1, y - 1, w + 2, 11, '#000000');
        rectPx(x, y, w, 9, '#e3262b');
        text(label, x + 2, y + 2, '#ffffff', 1, null);
      }
      break;
    }
  }
}

// Fell in a hole: just his head and arms waving out of it.
function drawInHole(sx, sy, team, number, time) {
  const skin = SKINS[(number * 7 + team * 3) % SKINS.length];
  const hair = HAIRS[(number * 5 + team * 2) % HAIRS.length];
  const up = Math.floor(time * 6) % 2;
  rectPx(sx - 1, sy - 3, 3, 3, skin);
  rectPx(sx - 1, sy - 4, 3, 1, hair);
  rectPx(sx - 3, sy - 4 - up, 1, 3, skin);
  rectPx(sx + 3, sy - 3 - (1 - up), 1, 3, skin);
  rectPx(sx - 2, sy, 5, 1, KITS[team].shirt);
}

// A player's speciality, in a tag over his head when he gets the ball.
const TRAIT_COLORS = [null, '#ff5a3c', '#4dd2ff', '#c08bff', '#ffe14d'];

function drawTraitTag(f, time) {
  const kind = f[L.TraitKind];
  if (!TRAIT_COLORS[kind]) return;
  const tr = { name: T().traits[kind - 1], color: TRAIT_COLORS[kind] };
  for (let i = 0; i < f[L.PlayerCount]; i++) {
    const o = L.PlayersStart + i * L.Stride;
    if (f[o + 2] !== f[L.TraitTeam] || f[o + 6] !== f[L.TraitNumber] || (f[o + 5] & (F.Cone | F.Actor))) continue;
    const label = `${T().number(f[o + 6])} ${tr.name}`;
    const w = textWidth(label, 1) + 4, x = SX(f[o]) - (w >> 1), y = SY(f[o + 1]) - 24 - (Math.floor(time * 4) & 1);
    rectPx(x - 1, y - 1, w + 2, 11, '#000000');
    rectPx(x, y, w, 9, tr.color);
    text(label, x + 2, y + 2, '#000000', 1, null);
    rectPx(SX(f[o]) - 1, y + 9, 3, 1, tr.color);
    rectPx(SX(f[o]), y + 10, 1, 1, tr.color);
    return;
  }
}

// Rain and wind drawn over the pitch, in screen space.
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
  text(T().wind, x, y, '#cfe8ff', 1, null);
  const cx = x + textWidth(T().wind + ' ') + 8, cy = y + 3, ux = wx / len, uy = wy / len, l = 3 + len;
  ctx.fillStyle = '#ffffff';
  for (let k = -l; k <= l; k++) ctx.fillRect(Math.round(cx + ux * k), Math.round(cy + uy * k), 1, 1);
  for (const side of [-1, 1]) {
    const bx = -ux * 3 + -uy * side * 2.5, by = -uy * 3 + ux * side * 2.5;
    for (let k = 0; k <= 3; k++) ctx.fillRect(Math.round(cx + ux * l + bx * k / 3), Math.round(cy + uy * l + by * k / 3), 1, 1);
  }
}

// Smoke trail and flames for the fire ball. Puffs are remembered in world space so they trail behind.
const puffs = [];
function drawFire(sx, top, state, time, x, y) {
  if (state === 0) { puffs.length = 0; return; }
  if (puffs.length === 0 || Math.hypot(puffs[puffs.length - 1].x - x, puffs[puffs.length - 1].y - y) > 0.4 || Math.random() < 0.3)
    puffs.push({ x, y, t: time, dy: top - SY(y) });
  while (puffs.length && time - puffs[0].t > (state === 2 ? 0.9 : 0.6)) puffs.shift();
  for (const p of puffs) {
    const age = time - p.t, px = SX(p.x), py = SY(p.y) + p.dy - Math.round(age * 14);
    const c = Math.round(age * 4) % 2 ? '#6a6a6a' : '#9a9a9a';
    ctx.fillStyle = state === 2 ? (age < 0.25 ? '#ff9a1a' : c) : c;
    const sz = 1 + Math.floor(age * 4);
    ctx.fillRect(px - (sz >> 1), py, sz, sz);
  }
  if (state === 2) {
    // Flames licking up off the ball.
    const cols = ['#ffef5a', '#ffb21a', '#ff5a1a', '#e3262b'];
    for (let i = 0; i < 7; i++) {
      const h = 2 + Math.floor(hash(i + Math.floor(time * 15) * 7) * 6);
      const fx = sx - 3 + i;
      for (let k = 0; k < h; k++) rectPx(fx, top - 1 - k, 1, 1, cols[Math.min(3, Math.floor(k / h * 4))]);
    }
  }
}

// HOW TO PLAY, banana shot and long ball: a dotted trail behind the ball, so the curve (and the arc
// of the long ball, its shadow on the grass) reads at a glance.
const TRAIL_STEPS = new Set([4, 5]);   // TutorialStep = lesson + 1: Curl, LongBall
let trail = [], trailStep = 0;
function drawBallTrail(f) {
  const step = f[L.TutorialStep];
  if (!TRAIL_STEPS.has(step)) { trail = []; trailStep = 0; return; }
  if (step !== trailStep) { trail = []; trailStep = step; }
  const x = f[L.BallX], y = f[L.BallY], z = f[L.BallZ], last = trail.at(-1);
  if (!last || Math.hypot(x - last.x, y - last.y) > 0.6) trail.push({ x, y, z });
  if (last && Math.hypot(x - last.x, y - last.y) > 8) trail = [{ x, y, z }];   // a jump (kick-off): start again
  if (trail.length > 160) trail.shift();
  trail.forEach((p, i) => {
    if (i % 2) return;
    const sx = SX(p.x), sy = SY(p.y);
    if (p.z > 0.3) rectPx(sx + Math.round(p.z * S * 0.35), sy, 1, 1, 'rgba(0,0,0,0.35)');   // the shadow under the arc
    rectPx(sx - 1, sy - Math.round(p.z * S) - 1, 2, 2, step === 4 ? '#ffe14d' : '#ffffff');
  });
}

function drawBall(x, y, z, time, orange = false, fire = 0) {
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
  if (fire === 2) {
    rectPx(left + 1, top, d - 2, d, Math.floor(time * 10) % 2 ? '#ff6a00' : '#ffb000');
    rectPx(left, top + 1, d, d - 2, Math.floor(time * 10) % 2 ? '#ff6a00' : '#ffb000');
    rectPx(left + 1, top + 1, 1, 1, '#ffff9a');
  }
  drawFire(sx, top, fire, time, x, y);
}

function drawPlayer(sx, sy, team, dir, frameNo, flags, number, slot, power, readyTime = -1) {
  const marker = slot & 3;
  const flair = (flags & F.Flair) ? (slot >> 2) & 15 : 0, flairStage = (slot >> 6) & 3;
  const keeper = flags & F.Keeper;
  const kit = keeper ? KEEPER_KITS[team] : KITS[team];
  const skin = SKINS[(number * 7 + team * 3) % SKINS.length];
  const hair = HAIRS[(number * 5 + team * 2) % HAIRS.length];

  // Cast shadow, falling diagonally to the bottom right (lying players get a flat one).
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  if (flags & (F.Sliding | F.Down | F.Diving | F.Flair)) ctx.fillRect(sx - 4, sy, 9, 1);
  else {
    ctx.fillRect(sx - 1, sy, 4, 1);
    ctx.fillRect(sx + 1, sy + 1, 4, 1);
    ctx.fillRect(sx + 3, sy + 2, 3, 1);
  }

  // The player you control: a coloured ring on the grass under the feet, drawn below the sprite.
  if (marker) {
    // A showpiece is on (swipe now!): the ring flashes gold and white, with a wider halo round it.
    const ready = readyTime >= 0, blink = ready && Math.floor(readyTime * 12) % 2 === 0;
    const c = ready ? (blink ? '#ffe14d' : '#ffffff') : MARKERS[marker];
    if (ready) {
      const h = blink ? '#ffffff' : '#ffe14d';
      rectPx(sx - 4, sy - 3, 9, 1, h);
      rectPx(sx - 4, sy + 4, 9, 1, h);
      rectPx(sx - 7, sy - 1, 1, 4, h);
      rectPx(sx + 7, sy - 1, 1, 4, h);
      rectPx(sx - 6, sy - 2, 2, 1, h); rectPx(sx + 5, sy - 2, 2, 1, h);
      rectPx(sx - 6, sy + 3, 2, 1, h); rectPx(sx + 5, sy + 3, 2, 1, h);
    }
    rectPx(sx - 2, sy - 1, 5, 1, c);
    rectPx(sx - 2, sy + 2, 5, 1, c);
    rectPx(sx - 4, sy, 1, 2, c);
    rectPx(sx + 4, sy, 1, 2, c);
    rectPx(sx - 3, sy - 1, 1, 1, c); rectPx(sx + 3, sy - 1, 1, 1, c);
    rectPx(sx - 3, sy + 2, 1, 1, c); rectPx(sx + 3, sy + 2, 1, 1, c);
  }

  const pose = (flags & F.Celebrating) && !flair ? (slot >> 8) & 7 : 0;
  if (pose) {
    drawParty(sx, sy, dir, frameNo, pose, kit, skin, hair);
  } else if (flair) {
    drawFlair(sx, sy, dir, flair, flairStage, kit, skin, hair);
  } else if (flags & (F.Sliding | F.Down | F.Diving)) {
    drawLying(sx, sy, dir, flags, kit, skin, hair);
  } else {
    drawStanding(sx, sy, dir, frameNo, flags, kit, skin, hair);
  }

  if ((flags & F.Hurt) && !(flags & (F.Sliding | F.Down | F.Diving)) && !flair) {
    // Took a knock: a little red cross on white beside his head, while he is slower.
    const cx = sx + 5, cy = sy - 15;
    rectPx(cx - 2, cy - 1, 5, 3, '#ffffff');
    rectPx(cx - 1, cy - 2, 3, 5, '#ffffff');
    rectPx(cx - 1, cy, 3, 1, '#e3262b');
    rectPx(cx, cy - 1, 1, 3, '#e3262b');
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

/** Final-whistle celebrations (PartyKind in Party.cs): huddle jumps, conga, aeroplanes, a bow to the crowd. */
const PARTY = { Jump: 1, Conga: 2, Plane: 3, Bow: 4 };
let animTime = 0;           // the frame's clock, for poses that move on their own
const NO_ARMS = 1 << 20;   // drawStanding without arms (the pose draws its own)

function drawParty(sx, sy, dir, frameNo, pose, kit, skin, hair) {
  if (pose === PARTY.Jump) {
    // All together: up, arms up; down, arms down.
    const lift = Math.round(Math.abs(Math.sin(animTime * 7)) * 4);
    drawStanding(sx, sy - lift, dir, 0, lift > 1 ? F.Celebrating : 0, kit, skin, hair);
  } else if (pose === PARTY.Conga) {
    // One, two, three, kick! Hands forward on the shoulders of the one in front.
    const beat = Math.floor(animTime * 4) % 4, bob = beat % 2;
    const a = dir * Math.PI / 4, fx = Math.round(Math.cos(a)), fy = Math.round(Math.sin(a));
    drawStanding(sx, sy - bob, dir, frameNo, NO_ARMS, kit, skin, hair);
    rectPx(sx - 2 + fx * 2, sy - 8 - bob + fy, 1, 1, skin);
    rectPx(sx + 1 + fx * 2, sy - 8 - bob + fy, 1, 1, skin);
    if (beat === 3) {
      const side = fx !== 0 ? -fx : 1;   // the kick goes out sideways, away from the way he walks
      rectPx(side > 0 ? sx + 1 : sx - 3, sy - 3, 3, 1, kit.legs || skin);
      rectPx(side > 0 ? sx + 4 : sx - 4, sy - 3, 1, 1, kit.socks);
    }
  } else if (pose === PARTY.Plane) {
    // Arms out like wings, banking as he swoops round.
    const bank = Math.sin(animTime * 3 + sx * 0.05) > 0 ? 1 : -1;
    drawStanding(sx, sy, dir, frameNo, NO_ARMS, kit, skin, hair);
    rectPx(sx - 5, sy - 8 + bank, 3, 1, kit.shirt);
    rectPx(sx - 6, sy - 8 + bank, 1, 1, skin);
    rectPx(sx + 2, sy - 8 - bank, 3, 1, kit.shade);
    rectPx(sx + 5, sy - 8 - bank, 1, 1, skin);
  } else if (pose === PARTY.Bow) {
    // Facing the crowd: arms up, then a deep bow, rippling along the line like a wave.
    const t = Math.sin(animTime * 2.6 - sx * 0.05), back = dir >= 5 && dir <= 7;   // back: bowing to the top terrace
    if (t > -0.35) {
      drawStanding(sx, sy, back ? 6 : 2, 0, t > 0.35 ? F.Celebrating : 0, kit, skin, hair);
    } else {
      for (const x of [sx - 1, sx]) { rectPx(x, sy - 3, 1, 2, kit.legs || skin); rectPx(x, sy - 1, 1, 1, kit.socks); }
      rectPx(sx - 2, sy - 5, 4, 2, kit.shorts);
      rectPx(sx - 2, sy - 7, 4, 2, kit.shirt);       // back bent forward: shorter torso
      rectPx(sx + 1, sy - 7, 1, 2, kit.shade);
      rectPx(sx - 3, sy - 6, 1, 2, skin);            // arms hanging in front
      rectPx(sx + 2, sy - 6, 1, 2, skin);
      rectPx(sx - 1, sy - 8, 2, 1, back ? hair : skin);   // head down: forehead (or the back of it) and the top
      rectPx(sx - 1, sy - 9, 2, 1, hair);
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
    rectPx(x, sy - 3 - lift, 1, 2, kit.legs || skin);
    rectPx(x, sy - 1 - lift, 1, 1, kit.socks);
  }

  rectPx(sx - 2, sy - 5, 4, 2, kit.shorts);
  rectPx(sx + 1, sy - 5, 1, 2, kit.shortsShade);
  rectPx(sx - 2, sy - 8, 4, 3, kit.shirt);
  rectPx(sx + 1, sy - 8, 1, 3, kit.shade);
  rectPx(sx - 2, sy - 6, 3, 1, kit.shade);
  if (!facingUp) rectPx(sx - 1, sy - 8, 2, 1, kit.trim);

  // Arms swing with the stride, go up in celebration, or are cuffed behind the back.
  if (flags & F.Cuffed) {
    rectPx(sx - 2, sy - 7, 1, 1, kit.shade);
    rectPx(sx + 1, sy - 7, 1, 1, kit.shade);
    if (!facingUp) rectPx(sx - 1, sy - 5, 2, 1, '#d8dde6');   // the handcuffs, glinting at the back
    else rectPx(sx - 1, sy - 6, 2, 1, '#d8dde6');
  } else if (flags & F.Celebrating) {
    rectPx(sx - 3, sy - 11, 1, 3, skin);
    rectPx(sx + 2, sy - 11, 1, 3, skin);
  } else if (!(flags & NO_ARMS)) {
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

/**
 * A showpiece, by stage 0-3 (take-off, the strike, coming down, on the floor). The acrobatic ones are
 * drawn side-on, towards the side the player faces; the dive and the slide reuse the lying poses.
 */
function drawFlair(sx, sy, dir, kind, stage, kit, skin, hair) {
  const a = dir * Math.PI / 4, fx = Math.cos(a);
  const s = fx < -0.3 ? -1 : 1;
  if (kind === FLAIR.DivingHeader) {
    const air = [2, 4, 2, 0][stage];
    drawLying(sx, sy + 4 - air, dir, F.Diving, kit, skin, hair);
    return;
  }
  if (kind === FLAIR.SlideFinish) {
    drawLying(sx, sy, dir, F.Sliding, kit, skin, hair);
    return;
  }
  if (kind === FLAIR.JumpHeader) {
    const air = [3, 6, 4, 1][stage];
    drawStanding(sx, sy - air, dir, 0, F.Celebrating, kit, skin, hair);   // arms up for the leap
    return;
  }
  if (kind === FLAIR.FirstTime) {
    drawStanding(sx, sy, dir, 0, 0, kit, skin, hair);
    const P = (dx, dy, w, h, c) => rectPx(s > 0 ? sx + dx : sx - dx - w + 1, sy + dy, w, h, c);
    if (stage < 2) { P(1, -4, 3, 1, kit.legs || skin); P(4, -4, 1, 1, kit.socks); }    // the boot goes through the ball
    else { P(1, -6, 2, 1, kit.legs || skin); P(3, -7, 1, 1, kit.socks); }              // follow-through, high
    return;
  }
  if (stage === 3) {   // back down on the grass
    drawLying(sx, sy, kind === FLAIR.Bicycle ? (dir + 4) & 7 : dir, F.Sliding, kit, skin, hair);
    return;
  }
  const air = kind === FLAIR.Bicycle ? [3, 6, 4][stage] : [2, 4, 2][stage];
  const y0 = sy - air;
  const P = (dx, dy, w, h, c) => rectPx(s > 0 ? sx + dx : sx - dx - w + 1, y0 + dy, w, h, c);
  const leg = kit.legs || skin;
  if (kind === FLAIR.Bicycle) {
    if (stage === 0) {        // leaning back, one leg swinging up
      P(-3, -10, 2, 2, skin); P(-3, -11, 2, 1, hair);
      P(-2, -8, 3, 3, kit.shirt); P(-1, -5, 3, 2, kit.shorts);
      P(2, -6, 3, 1, leg); P(5, -6, 1, 1, kit.socks);
      P(-1, -3, 1, 2, leg); P(-1, -1, 1, 1, kit.socks);
      P(-4, -8, 1, 2, skin);
    } else {                  // flat in the air, back to the ground, the boot up over the head
      P(-7, -3, 2, 2, skin); P(-8, -3, 1, 2, hair);
      P(-5, -4, 4, 3, kit.shirt); P(-1, -4, 2, 3, kit.shorts);
      if (stage === 1) { P(1, -9, 1, 5, leg); P(0, -10, 2, 1, kit.socks); P(1, -3, 3, 1, leg); P(4, -3, 1, 1, kit.socks); }
      else { P(-1, -8, 1, 4, leg); P(-2, -9, 2, 1, kit.socks); P(1, -2, 3, 1, leg); P(4, -2, 1, 1, kit.socks); }
      P(-4, -1, 1, 2, skin); P(-2, -1, 1, 2, skin);   // arms down to break the fall
    }
  } else {   // scissor kick: side-on, tilted, the striking leg straight out at ball height
    P(-4, -9, 2, 2, skin); P(-4, -10, 2, 1, hair);
    P(-3, -7, 3, 3, kit.shirt); P(0, -6, 2, 2, kit.shorts);
    if (stage === 1) { P(2, -6, 4, 1, leg); P(6, -6, 1, 1, kit.socks); P(0, -4, 1, 3, leg); P(0, -1, 1, 1, kit.socks); }
    else { P(2, -5, 2, 1, leg); P(4, -5, 1, 1, kit.socks); P(-1, -4, 1, 3, leg); P(-1, -1, 1, 1, kit.socks); }
    P(-5, -7, 1, 2, skin); P(1, -9, 1, 2, skin);
  }
}

// Showpiece effects: an impact flash where the ball was struck and a streak behind the ball.
const flairTrail = [];
function drawFlairEffects(f, front) {
  const kind = f[L.FlairKind], age = f[L.FlairAge];
  if (!front) {
    if (!kind) { flairTrail.length = 0; return; }
    const z = Math.max(0, f[L.BallZ]);
    flairTrail.push([SX(f[L.BallX]), SY(f[L.BallY]) - Math.round(z * S) - 2]);
    if (flairTrail.length > 12) flairTrail.shift();
    const fade = Math.max(0, 1 - age / 1.2);
    for (let i = 0; i < flairTrail.length - 1; i++) {
      const [x, y] = flairTrail[i], k = i / flairTrail.length;
      ctx.globalAlpha = fade * (0.25 + 0.6 * k);
      rectPx(x - 1, y - 1, 3, 3, k > 0.6 ? '#fff4a0' : '#ffb000');
    }
    ctx.globalAlpha = 1;
    return;
  }
  if (!kind || age > 0.4) return;
  const cx = SX(f[L.FlairX]), cy = SY(f[L.FlairY]) - Math.round(f[L.FlairZ] * S) - 2;
  const r = 3 + Math.round(age * 40);
  for (let i = 0; i < 8; i++) {
    const an = i * Math.PI / 4 + 0.2, dx = Math.cos(an), dy = Math.sin(an);
    for (let k = 0; k < 3; k++) {
      const rr = r + k * 2;
      rectPx(cx + Math.round(dx * rr), cy + Math.round(dy * rr), 1, 1, (i + k) % 2 ? '#ffffff' : '#ffe14d');
    }
  }
  if (age < 0.07) {   // one frame of white: the impact
    ctx.globalAlpha = 0.35;
    rectPx(0, 0, VW, VH, '#ffffff');
    ctx.globalAlpha = 1;
  }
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

// Training tabs (match against cones, penalties, free kicks, then HOW TO PLAY) under the top bar, left:
// tap, or T for the three drills.
const TAB_Y = 12, TAB_H = 11;
function drillTabs() {
  let x = 4;
  return T().drills.map((label, i) => {
    if (i === 3) x += touchEnabled() ? 6 : textWidth('(T)') + 10;   // HOW TO PLAY stands apart (T is for the drills)
    const w = textWidth(label) + 10, r = { i, label, x, w };
    x += w + 3;
    return r;
  });
}
/** A tap / click on a training tab: switches the drill. Returns true if it was one. */
function drillTabTap(clientX, clientY) {
  const f = frame;
  if (!f || !host || f[L.Screen] !== 1 || !f[L.Training] || f[L.Paused]) return false;
  const r = canvas.getBoundingClientRect();
  const vx = (clientX - r.left) / r.width * VW, vy = (clientY - r.top) / r.height * VH;
  // The touch band is taller than the tab (a finger is not a cursor).
  if (vy < TAB_Y - 3 || vy > TAB_Y + TAB_H + (touchEnabled() ? 10 : 2)) return false;
  const tab = drillTabs().find(t => vx >= t.x - 2 && vx < t.x + t.w + 2);
  if (!tab) return false;
  if (tab.i !== f[L.Drill] % 3) host.SetDrill(tab.i);
  return true;
}
function drawTrainingHud(f, time) {
  rectPx(0, 0, VW, 9, 'rgba(0,0,0,0.6)');
  rectPx(3, 2, 5, 5, '#ff7a1a');
  text(T().training, 10, 2, '#ffffff', 1, null);
  const drill = f[L.Drill] % 3, shots = Math.floor(f[L.Drill] / 3);
  const goals = T().goals(f[L.ScoreA]) + (drill ? ` / ${shots}` : '');
  text(goals, VW - textWidth(goals) - 4, 2, '#ffe14d', 1, null);
  for (const t of drillTabs()) {
    const on = t.i === drill;
    rectPx(t.x, TAB_Y, t.w, TAB_H, on ? '#ffe14d' : '#5a6e82');
    rectPx(t.x + 1, TAB_Y + 1, t.w - 2, TAB_H - 2, on ? '#ffe14d' : 'rgba(10,16,28,0.85)');
    text(t.label, t.x + 5, TAB_Y + 3, on ? '#14181f' : '#dce6f0', 1, on ? null : '#000');
  }
  if (!touchEnabled()) {
    const last = drillTabs()[2];
    text('(T)', last.x + last.w + 4, TAB_Y + 3, '#8b98a9', 1, null);
  }
  const tips = touchEnabled() ? T().tipsTouch : T().tipsKeys;
  const tip = tips[Math.floor(time / 6) % tips.length];
  // Under the tabs on a PC (the radar is bottom right), at the bottom on a phone (radar top right).
  const y = phone ? VH - 14 : TAB_Y + TAB_H + 5;
  rectPx(0, y - 3, VW, 13, 'rgba(0,0,0,0.5)');
  textCentered(tip, y, '#ffe14d', 1, null);
}

function drawHud(f, time) {
  if (f[L.TutorialStep]) { drawTutorial(f, time); drawHudCommon(f, time); return; }
  if (f[L.Training]) { drawTrainingHud(f, time); drawHudCommon(f, time); return; }
  // Scoreboard.
  rectPx(0, 0, VW, 9, 'rgba(0,0,0,0.6)');
  const sa = String(f[L.ScoreA]), sb = String(f[L.ScoreB]), TEAMS = teamNames(f);
  rectPx(3, 2, 5, 5, KITS[0].shirt);
  text(`${TEAMS[0]} ${sa}`, 10, 2, '#ffffff', 1, null);
  const mid = 10 + textWidth(`${TEAMS[0]} ${sa}`) + 4;
  text('-', mid, 2, '#aaaaaa', 1, null);
  text(`${sb} ${TEAMS[1]}`, mid + 8, 2, '#ffffff', 1, null);
  rectPx(mid + 8 + textWidth(`${sb} ${TEAMS[1]}`) + 3, 2, 5, 5, KITS[1].shirt);
  // Added time shows as 45'+2; in the shootout the clock gives way to the penalty count.
  const added = f[L.AddedMinutes], shootout = f[L.Phase] === PHASE.Shootout || f[L.ShootKicksA] + f[L.ShootKicksB] > 0;
  const clock = f[L.Phase] === PHASE.Shootout || (f[L.Phase] === PHASE.FullTime && shootout) ? T().pens
    : `${T().half(f[L.Half])} ${String(f[L.Minute]).padStart(2, '0')}'${added ? '+' + added : ''}`;
  drawClock(f, time, clock, !shootout && f[L.Phase] !== PHASE.FullTime);
  if (shootout) drawShootout(f, time);
  drawHudCommon(f, time);
}

// The clock, in the middle of the scoreboard strip where the eye finds it, written over a bar that
// shows how far into the half we are and changes colour: green, yellow from 70%, red for the last
// 10%; in added time it starts again, blinking red/orange, for the minutes added. On a phone the
// middle is the pause button's, so clock and bar take the empty stretch between it and the edge.
function drawClock(f, time, clock, withBar) {
  const x0 = phone ? Math.round(VW / 2) + 22 : Math.round(VW / 2) - 60;
  const w = phone ? VW - 6 - x0 : 120, h = 9, y0 = 0;
  if (withBar) {
    const p = f[L.HalfProgress], ap = f[L.AddedProgress];
    const added = p >= 1 && f[L.AddedMinutes] > 0;
    const fill = added ? ap : p;
    const color = added ? (Math.floor(time * 3) % 2 === 0 ? '#d42a2a' : '#e07a1a')
      : p < 0.7 ? '#2f9e47' : p < 0.9 ? '#c9a21e' : '#d42a2a';
    rectPx(x0, y0 + 1, w, h - 2, 'rgba(0,0,0,0.55)');
    const fw = Math.round(w * fill);
    if (fw > 0) {
      rectPx(x0, y0 + 1, fw, h - 2, color);
      rectPx(x0, y0 + 1, fw, 1, 'rgba(255,255,255,0.3)');   // a highlight on top, arcade style
    }
  }
  text(clock, x0 + Math.round((w - textWidth(clock)) / 2), 2, withBar ? '#ffffff' : '#ffe14d', 1, '#000');
}

// HOW TO PLAY: the caption of the scene on show, with how to do it on this device, and progress.
/**
 * HOW TO PLAY teaser: a quick light flash at each cut, then the gag's name on a dark band across the
 * top, sliding in from the side, with a thin yellow rule under it.
 */
function drawTeaserCaption(f) {
  const clip = f[L.TeaserClip], t = f[L.TeaserTime];
  if (!clip) return;
  if (t < 0.12) { ctx.fillStyle = `rgba(255,255,255,${(0.35 * (1 - t / 0.12)).toFixed(2)})`; ctx.fillRect(0, 0, VW, VH); }
  const caption = T().tutorial.clips?.[clip - 1] ?? '';
  const scale = Math.max(1, Math.min(2, Math.floor((VW - 40) / textWidth(caption, 1))));
  const w = textWidth(caption, scale), y0 = 22, h = 7 * scale + 10;
  const slide = Math.min(1, t / 0.18), ease = 1 - (1 - slide) * (1 - slide);
  const x = Math.round((VW - w) / 2 - (1 - ease) * (VW / 2 + w));
  rectPx(0, y0, VW, h, 'rgba(0,0,0,0.6)');
  rectPx(Math.round((VW - w) / 2) - 6, y0 + h - 2, Math.round((w + 12) * ease), 1, '#ffe14d');
  text(caption, x, y0 + 5, '#ffffff', scale, '#000');
  // Shot counter, small, on the band's right: the trailer goes on.
  const n = T().tutorial.clips?.length ?? 0;
  for (let i = 0; i < n; i++) rectPx(VW - 6 - (n - i) * 5, y0 + 3, 4, 1, i < clip ? '#ffe14d' : '#5a6676');
}

function drawTutorial(f, time) {
  drawTeaserCaption(f);
  const tut = T().tutorial, step = f[L.TutorialStep], n = f[L.TutorialSteps];
  const [title, keys, touch] = tut.steps[step - 1] ?? ['', '', ''];
  // At the bottom: the scenes attack the goal at the top, and the camera leans that way.
  const top = VH - 46;
  rectPx(0, top, VW, 46, 'rgba(0,0,0,0.7)');
  text(`${tut.title}  ${step}/${n}`, 4, top + 3, '#8b98a9', 1, null);
  if (Math.floor(time * 2) % 2 === 0) {
    const next = touchEnabled() ? tut.nextTouch : tut.nextKeys;
    text(next, VW - textWidth(next) - 4, top + 3, '#ffe14d', 1, null);
  }
  textCentered(title, top + 12, '#ffe14d', 2);
  textCentered(touchEnabled() ? touch : keys, top + 29, '#ffffff', 1);
  // Progress through the tour: a thin bar, this scene filling up.
  const seg = (VW - 8) / n;
  for (let i = 0; i < n; i++) {
    const done = i < step - 1 ? 1 : i === step - 1 ? f[L.TutorialTime] : 0;
    rectPx(4 + Math.round(i * seg), top + 40, Math.round(seg) - 2, 2, '#3a4656');
    if (done > 0) rectPx(4 + Math.round(i * seg), top + 40, Math.max(1, Math.round((seg - 2) * done)), 2, '#ffe14d');
  }
}

// Penalty shootout: a row of dots per team under the scoreboard (green = scored, red = missed,
// hollow = still to take); the side to kick next blinks.
function drawShootout(f, time) {
  const TEAMS = teamNames(f);
  const rows = [[f[L.ShootKicksA], f[L.ShootGoalsA], f[L.ShootResultsA]], [f[L.ShootKicksB], f[L.ShootGoalsB], f[L.ShootResultsB]]];
  const n = Math.max(5, rows[0][0], rows[1][0]);
  const shown = Math.min(n, 10), first = n - shown;   // in a long sudden death, the last ten
  const nameW = Math.max(textWidth(TEAMS[0]), textWidth(TEAMS[1])) + 4;
  // At the bottom, clear of the goal at the top of the screen and of the hints above it.
  const w = nameW + shown * 7 + 16, x0 = Math.round((VW - w) / 2), y0 = VH - 25;
  rectPx(x0, y0, w, 21, 'rgba(0,0,0,0.6)');
  rows.forEach(([kicks, goals, mask], t) => {
    const y = y0 + 3 + t * 9;
    const turn = !f[L.ShootWinner] && f[L.Phase] === PHASE.Shootout && f[L.ShootTurn] === t;
    rectPx(x0 + 3, y, 5, 5, KITS[t].shirt);
    text(TEAMS[t], x0 + 10, y, turn && Math.floor(time * 3) % 2 === 0 ? '#ffe14d' : '#ffffff', 1, null);
    for (let i = 0; i < shown; i++) {
      const k = first + i, x = x0 + 10 + nameW + i * 7;
      if (k >= kicks) {
        rectPx(x, y, 5, 1, '#8b98a9'); rectPx(x, y + 4, 5, 1, '#8b98a9');
        rectPx(x, y, 1, 5, '#8b98a9'); rectPx(x + 4, y, 1, 5, '#8b98a9');
      } else if (mask & (1 << Math.min(k, 30))) {
        rectPx(x, y, 5, 5, '#3ddc5a');
      } else {
        for (let j = 0; j < 5; j++) { rectPx(x + j, y + j, 1, 1, '#ff4d4d'); rectPx(x + 4 - j, y + j, 1, 1, '#ff4d4d'); }
      }
    }
    text(String(goals), x0 + w - 7, y, '#ffe14d', 1, null);
  });
}

// Messages, cards, prompts, pause and radar: the same in a match and in practice.
function drawHudCommon(f, time) {
  const fire = f[L.FireState];
  if (fire && !f[L.TeaserClip] && Math.floor(time * 4) % 2 === 0) {   // (the teaser has its own caption there)
    const label = fire === 2 ? T().fireBurning : T().fireSmoking;
    const y = phone ? 34 : 26;   // on a phone, clear of the pause button
    rectPx(0, y - 3, VW, 13, fire === 2 ? 'rgba(160,20,0,0.75)' : 'rgba(60,60,60,0.7)');
    textCentered(label, y, fire === 2 ? '#ffe14d' : '#ffffff', 1, null);
  }
  if (f[L.Weather] === W.Wind) drawWindSock(f, 4, f[L.Training] ? (phone ? 27 : 42) : 13);

  // Big messages.
  const tx = T(), TEAMS = teamNames(f), LONG = teamNames(f, true), cupMatch = f[L.CupKitA] > 0;
  const msgId = f[L.Message], msg = tx.messages[msgId] ?? '';
  if (msgId === MSG.Goal) {
    const colors = ['#ffe14d', '#ffffff', '#ff4d4d'];
    textCentered(msg, 96, colors[Math.floor(time * 8) % colors.length], 6, '#000');
  } else if (msg) {
    const isFull = msgId === MSG.FullTime;
    // Full time: the panel goes to the bottom when the winners celebrate under the top terrace.
    // (and goes up a little when they celebrate under the bottom one).
    const party = isFull && f[L.CurvaCheer] ? (f[L.CurvaCheer] - 1 === f[L.CurvaTop] ? -1 : 1) : 0;
    const fy = party < 0 ? VH - 182 : party > 0 ? -44 : 0;
    textCentered(msg, isFull ? 100 + fy : 40, '#ffffff', isFull ? 4 : 2, '#000');
    if (isFull) {
      const a = f[L.ScoreA], b = f[L.ScoreB];
      const pw = f[L.ShootWinner];
      // The score says who won, so it is big; only a shoot-out gets a line (the score is level).
      const line = `${LONG[0]} ${a} - ${b} ${LONG[1]}`;
      textCentered(line, 132 + fy, '#ffe14d', textWidth(line, 3) <= VW - 8 ? 3 : 2);
      const pa = Math.max(f[L.ShootGoalsA], f[L.ShootGoalsB]), pb = Math.min(f[L.ShootGoalsA], f[L.ShootGoalsB]);
      if (pw) textCentered(cupMatch ? tx.cup.winsOnPens(LONG[pw - 1], pa, pb) : tx.winsOnPens(TEAMS[pw - 1], pa, pb), 158 + fy, '#ffffff', 1);
      const next = cupMatch ? (touchEnabled() ? tx.cup.tapNext : tx.cup.fireNext) : (touchEnabled() ? tx.tapForMenu : tx.fireForMenu);
      if (Math.floor(time * 2) % 2 === 0) textCentered(next, 172 + fy, '#ffffff', 1);
    }
  }

  const card = f[L.Card];
  if (card) {
    // The referee's card, held up, with who it is for.
    const label = `${card === 2 ? tx.sentOff : tx.booked} ${TEAMS[f[L.CardTeam]]} ${tx.number(f[L.CardNumber])}`;
    const w = textWidth(label, 1) + 16, x0 = Math.round((VW - w) / 2), y0 = 62;
    rectPx(x0 - 1, y0 - 1, w + 2, 13, '#000000');
    rectPx(x0, y0, w, 11, 'rgba(20,20,20,0.85)');
    rectPx(x0 + 3, y0 + 1, 6, 9, '#000000');
    rectPx(x0 + 3, y0 + 1, 5, 8, card === 2 ? '#e3262b' : '#ffd400');
    text(label, x0 + 12, y0 + 3, '#ffffff', 1, null);
    // Half the reds: a criminal foul, and the police are on their way.
    if (card === 2 && f[L.CardCriminal]) textCentered(tx.criminal, y0 - 20, Math.floor(time * 6) % 2 ? '#ff3b30' : '#ffffff', 2);
  }

  const waiting = f[L.WaitingTaker];
  if (waiting && !msg && !f[L.TutorialStep] && Math.floor(time * 2.5) % 2 === 0) {
    const who = f[L.Humans] === 2 ? tx.player(waiting) : '';
    textCentered(touchEnabled() ? tx.tapToTake : tx.fireToTake(who), VH - 44, MARKERS[waiting], 2);   // from the bottom: phones are short
  }

  // Penalties: how to shoot, and (against you) how to dive, with the dive you have chosen.
  if (f[L.PenaltyKick] && !msg && !f[L.TutorialStep]) {
    const guess = f[L.KeeperGuess];
    const y = VH - 70;
    if (guess) {
      rectPx(0, y, VW, 26, 'rgba(0,0,0,0.55)');
      textCentered(tx.dive[guess - 1], y + 4, '#ffe14d', 1);
      textCentered(touchEnabled() ? tx.penSaveTouch : tx.penSaveKeys, y + 15, '#ffffff', 1);
    } else if (waiting) {
      rectPx(0, y + 6, VW, 14, 'rgba(0,0,0,0.55)');
      textCentered(touchEnabled() ? tx.penShootTouch : tx.penShootKeys, y + 10, '#ffffff', 1);
    }
  }

  if (f[L.Paused]) {
    rectPx(0, 0, VW, VH, 'rgba(0,0,0,0.5)');
    textCentered(tx.paused, 120, '#ffffff', 4);
    if (!touchEnabled()) textCentered(tx.pauseKeys, 150, '#cccccc', 1);
    if (!touchEnabled()) drawKeyTest(180);
    if (IN_APP) textCentered(tx.backToMenu, VH - 30, '#ffe14d', 1);
    if (f[L.Forfeit]) textCentered(tx.cupQuit, IN_APP ? VH - 42 : VH - 30, '#ff8a6b', 1);   // a cup or league match

  }

  if (!f[L.TutorialStep]) drawRadar(f, time);   // in the tour the caption sits there
}

// Key test for the pause screen: what the game actually receives, live. If a direction + fire chord
// does not light FUOCO, the keyboard is dropping the key (ghosting), not the game.
function drawKeyTest(y) {
  const tx = T(), bits = [BTN.Up, BTN.Down, BTN.Left, BTN.Right, BTN.Fire];
  const keyTest = tx.keyNames.map((k, i) => [k, bits[i]]);
  const line = tx.keyTest + ' ' + tx.keyNames.join(' ');
  let kx = Math.round((VW - textWidth(line)) / 2);
  text(tx.keyTest, kx, y, '#cccccc', 1, null);
  kx += textWidth(tx.keyTest + ' ');
  for (const [label, bit] of keyTest) {
    text(label, kx, y, lastInput & bit ? '#ffe14d' : '#55657a', 1, null);
    kx += textWidth(label + ' ');
  }
  tx.keyTestHelp.forEach((s, i) => textCentered(s, y + 12 + i * 10, '#999999', 1, null));
  const mine = pickingFireKey ? tx.fireKeyPress
    : `${tx.fireKeyPick}${myFireKey ? '   ' + tx.fireKeyNow + ' ' + myFireKey.replace(/^(Key|Digit)/, '').toUpperCase() : ''}`;
  textCentered(mine, y + 12 + tx.keyTestHelp.length * 10 + 4, pickingFireKey ? '#ffe14d' : '#cfe8ff', 1, null);
}

function drawRadar(f, time) {
  // Same scale and size as on a normal pitch; on the long one it shows the 105 m around the camera
  // and scrolls with it.
  const k = 0.5, ky = k, w = Math.round(2 * HW * k), h = Math.round(105 * k);
  const top = Math.max(-HL, Math.min(HL - 105, f[L.CamY] - 52.5));
  // Bottom right on a PC; on a phone top right, out from under the right thumb.
  const x0 = VW - w - 4, y0 = phone ? 12 : VH - h - 4;
  const RX = x => x0 + Math.round((x + HW) * k), RY = y => y0 + Math.round((y - top) * ky);
  const inRadar = y => y >= top - 0.5 && y <= top + 105.5;
  rectPx(x0 - 1, y0 - 1, w + 2, h + 2, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = 'rgba(255,255,255,0.25)';
  if (inRadar(0)) ctx.fillRect(x0, RY(0), w, 1);
  for (const gy of [-HL, HL])
    if (inRadar(gy)) ctx.fillRect(x0 + Math.round(w / 2 - GOAL_HW * k), RY(gy) + (gy < 0 ? -1 : 0), Math.round(2 * GOAL_HW * k), 1);

  // What the camera sees.
  const vx = RX(f[L.CamX] - VW / 2 / S), vy = RY(f[L.CamY] - VH / 2 / S);
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.fillRect(vx, vy, Math.round(VW / S * k), Math.max(1, Math.round(VH / S * ky)));

  for (let i = 0; i < f[L.PlayerCount]; i++) {
    const o = L.PlayersStart + i * L.Stride;
    const kit = (f[o + 5] & F.Keeper) ? KEEPER_KITS[f[o + 2]] : KITS[f[o + 2]];
    const dot = (f[o + 5] & F.Cone) ? '#ff7a1a' : (f[o + 7] & 3) ? MARKERS[f[o + 7] & 3] : kit.dot;
    if (inRadar(f[o + 1]) && !(f[o + 5] & F.Actor)) rectPx(RX(f[o]), RY(f[o + 1]), 1, 1, dot);
  }
  if (inRadar(f[L.BallY]) && Math.floor(time * 6) % 2 === 0) rectPx(RX(f[L.BallX]), RY(f[L.BallY]), f[L.FireState] === 2 ? 2 : 1, f[L.FireState] === 2 ? 2 : 1, f[L.FireState] === 2 ? '#ff5a1a' : '#ffffff');
}

function drawOptionsHelp(f, sel) {
  rectPx(0, 200, VW, 68, 'rgba(0,0,0,0.5)');
  const tx = T();
  textCentered(tx.optionsApply, 204, '#ffe14d', 1);
  const lines = tx.optionHelp[sel] ?? [touchEnabled() ? tx.tapBack : tx.fireBack];
  lines.forEach((s, i) => textCentered(s, 216 + i * 10, '#dddddd', 1));
  textCentered(touchEnabled() ? tx.tapChange : tx.keysChange, 256, '#8b98a9', 1);
}

function drawMenu(f, time) {
  rectPx(0, 0, VW, VH, 'rgba(5,10,20,0.55)');
  const tx = T(), page = f[L.MenuPage];

  drawLogo('UZ SOCCER', 16, 5, '#ffe14d', '#b3261e');
  if (page === 0) drawTagline(tx.taglines, time);
  else textCentered(page === 1 ? tx.options : 'LINGUA - LANGUAGE - IDIOMA', 60, '#cfe8ff', 1);

  const rows = tx.optionRows;
  // Main page in Game.MainItems order (item ids index tx.main; 8 = TOURNAMENT, 6 = HOW TO PLAY).
  const items = page === 0 ? (f[L.TwoPlayers] ? [1, 9, 8, 2, 0, 4, 5] : [1, 9, 8, 0, 4, 5]).map(i => tx.main[i]) : page === 1 ? [
    `${rows[0]}: < ${tx.weather[f[L.OptWeather]]} >`,
    `${rows[1]}: < ${tx.mishaps[f[L.OptMishaps]]} >`,
    `${rows[2]}: < ${f[L.Duration]} MIN >`,
    `${rows[3]}: < ${tx.cpuLevels[f[L.OptDifficulty]]} >`,
    `${rows[4]}: < ${tx.langName} >`,
    rows[5],
  ] : langNames;
  const sel = f[L.MenuIndex];
  items.forEach((s, i) => {
    const y = menuY0(page) + i * menuDY(page);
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
  if (page === 2) {
    // Arcade-style blinking prompt, in the language under the cursor.
    if (Math.floor(time * 2) % 2 === 0)
      textCentered(touchEnabled() ? tx.languageHelpTouch : tx.languageHelpKeys, 150, '#ffe14d', 1);
    drawLogoBall(VW / 2, 222, time);
    return;
  }

  // How to play is a menu item now: on a PC only the keys and the "keys not responding?" line stay
  // (the line is also the click that gives the page focus); on a phone nothing.
  if (!touchEnabled()) {
    const help = [tx.helpKeys[0], ...(f[L.TwoPlayers] ? [tx.helpKeys[1]] : []), tx.helpKeys[2]];
    const y0 = 262 - help.length * 10;
    rectPx(0, y0 - 5, VW, help.length * 10 + 8, 'rgba(0,0,0,0.5)');
    help.forEach((s, i) => textCentered(s, y0 + i * 10, '#dddddd', 1));
  }
  // Credits and build (version and date: testers see at a glance that the new one has loaded),
  // centred, clear of the phone's rounded corners and of the stands.
  textCentered('UZ-CODE PRODUCTION' + (version ? ' - ' + version.trim().replace(/\s+/, ' - ') : ''), 276, '#b8c4d4', 1);
  // Android back on the main page: a second press within a few seconds closes the app.
  if (f[L.ExitAsk] > 0) {
    rectPx(0, 184, VW, 13, 'rgba(0,0,0,0.85)');
    textCentered(tx.backToQuit, 187, '#ffe14d', 1);
  }
}

// ---------------------------------------------------------------- the cup (COPPA DELLE SCHIAPPE)
// Four pages over the attract match: pick a side, the chalkboard with the draw, knocked out,
// champions. C# owns the state (Cup.cs); here only the drawing, the taps, the save and the roll of
// honour (which is the browser's: dates and sides of the cups and league titles you won). The league
// (League.cs) is saved the same way.

const CUP_PAGE = { Teams: 1, Bracket: 2, Out: 3, Champions: 4 };
const CUP_SAVE_KEY = 'uzsoccer.cup', LEAGUE_SAVE_KEY = 'uzsoccer.league', ALBO_KEY = 'uzsoccer.albo';
const CHALK = '#e8ece4', CHALK_DIM = '#8fa596', YEL = '#ffe14d';
let cupSaved = -1, cupHits = [];

/** The cup and the league where they were left (a missing or bad save: none). */
function restoreCup() {
  try { host.SetSaves(localStorage.getItem(CUP_SAVE_KEY) || '', localStorage.getItem(LEAGUE_SAVE_KEY) || ''); } catch { /* no storage */ }
  cupSaved = -1;
}

const todayText = () => { const d = new Date(), p = n => String(n).padStart(2, '0'); return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`; };

/** After every match (and every choice) C# bumps CupSaves: store the cup and the league, and a title won in the roll of honour. */
function saveCup(f) {
  if (f[L.CupSaves] === cupSaved) return;
  const first = cupSaved < 0;
  cupSaved = f[L.CupSaves];
  if (first) return;   // nothing changed since the load
  try {
    localStorage.setItem(CUP_SAVE_KEY, host.CupState());
    localStorage.setItem(LEAGUE_SAVE_KEY, host.LeagueState());
    const albo = readAlbo();
    let id = 0, entry = null;
    if (f[L.CupStatus] === 3) { id = f[L.CupId]; entry = { id, team: f[L.CupPlayer], date: todayText() }; }   // a cup won
    else if (f[L.LeagueRound] >= 7 && f[L.LeaguePosition] === 1) {   // a league won (the division it was won in)
      id = f[L.LeagueId]; entry = { id, team: f[L.LeagueMe], div: f[L.LeagueDivision], date: todayText() };
    }
    if (entry && !albo.some(e => e.id === id)) {
      albo.unshift(entry);
      localStorage.setItem(ALBO_KEY, JSON.stringify(albo.slice(0, 30)));
    }
  } catch { /* private mode: just not saved */ }
}

function readAlbo() {
  try {
    const a = JSON.parse(localStorage.getItem(ALBO_KEY) || '[]');
    return Array.isArray(a) ? a.filter(e => e && Number.isInteger(e.team) && e.team >= 0 && e.team < CUP_TEAMS.length && typeof e.date === 'string') : [];
  } catch { return []; }
}

/** One of several lines for a moment, the same for as long as the page is up (seeded by the cup and the round). */
function pickLine(lines, ...seed) {
  let h = 7;
  for (const s of seed) h = (h * 31 + (s | 0)) >>> 0;
  return lines[h % lines.length];
}

function cupResult(f, k) {
  const o = L.CupResults + k * 4;
  return f[o] < 0 ? null : { ga: f[o], gb: f[o + 1], pa: f[o + 2], pb: f[o + 3] };
}
function cupSides(f, k) {
  const a = f[L.CupSides + 2 * k], b = f[L.CupSides + 2 * k + 1];
  return a < 0 ? null : [a, b];
}
const resultWinner = (s, r) => (r.ga !== r.gb ? (r.ga > r.gb ? s[0] : s[1]) : (r.pa > r.pb ? s[0] : s[1]));
const scoreText = r => (r.ga === r.gb ? `${r.ga}-${r.gb} (${r.pa}-${r.pb} R)` : `${r.ga}-${r.gb}`);

/** The player's match in the round being played: its index, or -1. */
function cupNext(f) {
  const round = f[L.CupRound], first = [0, 4, 6][round] ?? -1, count = [4, 2, 1][round] ?? 0, me = f[L.CupPlayer];
  for (let k = first; k >= 0 && k < first + count; k++) { const s = cupSides(f, k); if (s && s.includes(me) && !cupResult(f, k)) return k; }
  return -1;
}

function cupTap(clientX, clientY) {
  const r = canvas.getBoundingClientRect();
  const x = (clientX - r.left) / r.width * VW, y = (clientY - r.top) / r.height * VH;
  const hit = cupHits.find(h => x >= h.x && x < h.x + h.w && y >= h.y && y < h.y + h.h);
  if (!hit || !host) return;
  // A second tap on the side already chosen plays, like the button.
  if (hit.kind === 0 && frame && frame[L.CupCursor] === hit.index) host.CupTouch(1, 0);
  else host.CupTouch(hit.kind, hit.index);
  navigator.vibrate?.(10);
}

/** A button: rounded-ish box, label centred; registered for taps. */
function cupButton(label, cx, y, w, h, kind, on, style = 'green', scale = 2) {
  const x = Math.round(cx - w / 2);
  const [bg, edge] = style === 'green' ? ['#2a9d3f', '#78e68c'] : style === 'blue' ? ['#1d3557', YEL] : ['rgba(10,16,28,0.88)', '#5a6e82'];
  rectPx(x + 1, y, w - 2, h, on ? edge : style === 'plain' ? edge : '#0b0f16');
  rectPx(x, y + 1, w, h - 2, on ? edge : style === 'plain' ? edge : '#0b0f16');
  rectPx(x + 2, y + 2, w - 4, h - 4, bg);
  const ty = y + Math.round((h - 5 * scale) / 2);
  text(label, Math.round(cx - textWidth(label, scale) / 2), ty, on || style !== 'plain' ? '#ffffff' : '#dce6f0', scale, style === 'plain' ? null : '#000');
  cupHits.push({ x, y, w, h, kind, index: 0 });
}

/** A little 9x8 shirt (scale k), as on the team cards. */
function drawShirtIcon(x, y, kit, k = 2) {
  const rows = ['..XX.XX..', 'XXXXXXXXX', 'XXXXXXXXX', '.XXXXXXX.', '.XXXXXXX.', '.XXXXXXX.', '.XXXXXXX.', '.XXXXXXX.'];
  rows.forEach((row, r) => {
    for (let c = 0; c < 9; c++) if (row[c] === 'X') rectPx(x + c * k, y + r * k, k, k, c === 0 || c === 8 || r === 7 ? kit.shade : kit.shirt);
  });
  rectPx(x + 4 * k, y, k, k, kit.trim);
  rectPx(x + 4 * k, y + 2 * k, k, 3 * k, kit.trim);   // a stripe of the trim colour
}

function drawCupTitle(y, scale = 3) { textCentered(T().cup.title, y, YEL, scale, '#b3261e'); }

function drawCupCorner() {
  const tx = T();
  const label = '< ' + tx.menu, w = textWidth(label) + 10;
  rectPx(4, 4, w, 13, 'rgba(0,0,0,0.55)');
  text(label, 9, 8, '#cfe8ff', 1, null);
  cupHits.push({ x: 0, y: 0, w: w + 10, h: 22, kind: 3, index: 0 });
}

function drawCupKeys(s) {
  if (touchEnabled()) return;
  textCentered(s, VH - 14, '#8b98a9', 1, null);
}

function drawCup(f, time) {
  cupHits = [];
  const page = f[L.CupPage];
  if (page === CUP_PAGE.Teams) drawCupTeams(f, time);
  else if (page === CUP_PAGE.Bracket) drawCupBracket(f, time);
  else if (page === CUP_PAGE.Out) drawCupOut(f, time);
  else if (page === CUP_PAGE.Champions) drawCupChampions(f, time);
  drawCupCorner();
}

// 1. Pick a side: two rows of four cards, the side's joke under them, PLAY.
function drawCupTeams(f, time) {
  const tx = T(), c = tx.cup, sel = f[L.CupCursor];
  rectPx(0, 0, VW, VH, 'rgba(5,10,20,0.72)');
  drawCupTitle(8);
  textCentered(c.pick, 30, '#cfe8ff', 1, null);
  const gap = 6, cw = Math.min(108, Math.floor((VW - 16 - 3 * gap) / 4)), ch = 62;
  const x0 = Math.round((VW - (4 * cw + 3 * gap)) / 2), y0 = 42;
  CUP_TEAMS.slice(0, 8).map((_, i) => cupTeam(i)).forEach((t, i) => {
    const x = x0 + (i % 4) * (cw + gap), y = y0 + Math.floor(i / 4) * (ch + gap), on = i === sel;
    rectPx(x, y, cw, ch, on ? YEL : '#46546a');
    rectPx(x + (on ? 2 : 1), y + (on ? 2 : 1), cw - (on ? 4 : 2), ch - (on ? 4 : 2), on ? '#141d2e' : 'rgba(10,16,28,0.92)');
    const bob = on ? Math.round(Math.abs(Math.sin(time * 5))) * -2 : 0;
    drawShirtIcon(x + Math.round(cw / 2) - 9, y + 8 + bob, t.kit);
    const words = t.name.split(' '), l1 = words[0], l2 = words.slice(1).join(' ');
    text(l1, x + Math.round((cw - textWidth(l1)) / 2), y + 32, on ? '#ffffff' : '#8b98a9', 1, null);
    text(l2, x + Math.round((cw - textWidth(l2)) / 2), y + 41, on ? YEL : '#c8cdd7', 1, null);
    text(c.traits[i], x + Math.round((cw - textWidth(c.traits[i])) / 2), y + 52, on ? '#9fe0ae' : '#5f6f84', 1, null);
    cupHits.push({ x, y, w: cw, h: ch, kind: 0, index: i });
  });
  rectPx(0, 180, VW, 18, 'rgba(0,0,0,0.6)');
  textCentered(c.desc[sel], 187, YEL, 1, null);
  cupButton(c.play, VW / 2, 206, 100, 22, 1, true);
  textCentered(c.rampNote, 236, '#8b98a9', 1, null);
  drawCupKeys(c.keysTeams);
}

// 2. The chalkboard: the draw in chalk, the final in the middle under the cup, your next match and
// the chairman's sticky note, PLAY.
function drawCupBracket(f, time) {
  const tx = T(), c = tx.cup, me = f[L.CupPlayer], round = Math.min(f[L.CupRound], 2);
  rectPx(0, 0, VW, VH, '#1d3a2e');
  for (let i = 0; i < 700; i++) {   // chalk dust, the same every frame
    const x = Math.floor(hash(i * 2 + 1) * VW), y = Math.floor(hash(i * 2 + 2) * VH);
    rectPx(x, y, 1, 1, i % 3 ? '#2a4a3c' : '#355a49');
  }
  rectPx(0, 0, VW, 4, '#6e4a28'); rectPx(0, VH - 4, VW, 4, '#6e4a28');
  rectPx(0, 0, 4, VH, '#6e4a28'); rectPx(VW - 4, 0, 4, VH, '#6e4a28');
  textCentered(c.title, 10, CHALK, 2, null);
  textCentered(c.rounds[round], 26, YEL, 1, null);

  const line = (x1, y1, x2, y2) => rectPx(Math.min(x1, x2), Math.min(y1, y2), Math.abs(x2 - x1) + 1, Math.abs(y2 - y1) + 1, CHALK_DIM);
  const wide = VW >= 480, mid = Math.round(VW / 2);
  const name = (t, lvl) => (lvl === 0 || wide ? (lvl === 0 ? cupTeam(t).name : cupTeam(t).short) : cupTeam(t).code);
  // One slot: a side's name (yellow if it is you, dim and crossed out once beaten) and its score.
  const slot = (t, x, y, right, lvl, k, idx) => {
    if (t < 0) { text('?', right ? x - 3 : x, y, CHALK_DIM, 1, null); return; }
    const r = cupResult(f, k), s = cupSides(f, k);
    const lost = r && resultWinner(s, r) !== t;
    const label = name(t, lvl);
    const col = t === me ? YEL : lost ? '#6f8a7c' : CHALK;
    const w = textWidth(label), lx = right ? x - w : x;
    text(label, lx, y, col, 1, null);
    if (lost) rectPx(lx - 1, y + 2, w + 2, 1, '#b8c8bc');
    if (r) {
      const g = idx === 0 ? r.ga : r.gb, p = idx === 0 ? r.pa : r.pb;
      const sc = r.ga === r.gb ? `${g}(${p})` : `${g}`;
      text(sc, right ? lx - 4 - textWidth(sc) : lx + w + 4, y, '#ff9c8a', 1, null);
    }
  };
  const L0 = 12, R0 = VW - 12;
  const qfW = Math.max(...CUP_TEAMS.slice(0, 8).map((_, i) => textWidth(cupTeam(i).name))) + 26;   // name + score
  const sfX = L0 + qfW + 10, sfW = wide ? 58 : 34;
  for (let k = 0; k < 4; k++) {
    const right = k >= 2, x = right ? R0 : L0, y = 46 + (k % 2) * 46, s = cupSides(f, k);
    slot(s[0], x, y, right, 0, k, 0);
    slot(s[1], x, y + 14, right, 0, k, 1);
    const jx = right ? R0 - qfW : L0 + qfW;
    line(jx, y + 2, jx, y + 16); line(jx, y + 9, right ? jx - 6 : jx + 6, y + 9);
  }
  for (let j = 0; j < 2; j++) {
    const k = 4 + j, right = j === 1, s = cupSides(f, k), x = right ? R0 - qfW - 10 : sfX;
    slot(s ? s[0] : -1, x, 53, right, 1, k, 0);
    slot(s ? s[1] : -1, x, 99, right, 1, k, 1);
    const jx = right ? x - sfW : x + sfW;
    line(jx, 55, jx, 101); line(jx, 78, right ? jx - 8 : jx + 8, 78);
  }
  // The cup in the middle, the final under it.
  const fx = mid, ty = 54;
  rectPx(fx - 9, ty, 18, 14, '#e8be3c'); rectPx(fx - 9, ty, 4, 14, '#b8901e');
  rectPx(fx - 13, ty + 2, 4, 2, '#e8be3c'); rectPx(fx - 13, ty + 2, 2, 8, '#e8be3c'); rectPx(fx - 13, ty + 8, 4, 2, '#e8be3c');
  rectPx(fx + 9, ty + 2, 4, 2, '#e8be3c'); rectPx(fx + 11, ty + 2, 2, 8, '#e8be3c'); rectPx(fx + 9, ty + 8, 4, 2, '#e8be3c');
  rectPx(fx - 2, ty + 14, 4, 6, '#c8a032'); rectPx(fx - 8, ty + 20, 16, 4, '#7a5030');
  const fs = cupSides(f, 6), fr = cupResult(f, 6);
  textCentered(c.finalWord, 84, CHALK, 1, null);
  textCentered(c.finalAside, 92, CHALK_DIM, 1, null);
  if (fs) {
    const label = `${cupTeam(fs[0]).code} - ${cupTeam(fs[1]).code}`;
    textCentered(fr ? `${cupTeam(fs[0]).code} ${scoreText(fr)} ${cupTeam(fs[1]).code}` : label, 102, fs.includes(me) ? YEL : CHALK, 1, null);
  }

  // Your next match and the note from the chairman.
  const k = cupNext(f);
  rectPx(20, 120, VW - 40, 72, 'rgba(0,0,0,0.28)');
  if (k >= 0) {
    const s = cupSides(f, k), opp = s[0] === me ? s[1] : s[0];
    const level = tx.cpuLevels[Math.max(0, Math.min(tx.cpuLevels.length - 1, f[L.OptDifficulty] + round - 1))];
    textCentered(`${c.next} - CPU: ${level}`, 126, CHALK_DIM, 1, null);
    const vs = `${cupTeam(me).name}  -  ${cupTeam(opp).name}`;
    textCentered(vs, 138, YEL, textWidth(vs, 2) <= VW - 48 ? 2 : 1, null);
    const note = `${c.chairman} ${pickLine(c.notes[round], f[L.CupId], round, f[L.CupAppeal])}`;
    const nw = Math.min(VW - 48, textWidth(note) + 24), nx = Math.round((VW - nw) / 2), ny = 160;
    rectPx(nx, ny, nw, 22, '#f6e27a');
    rectPx(nx, ny + 20, nw, 2, '#c9b450');
    rectPx(nx + Math.round(nw / 2) - 8, ny - 2, 16, 4, 'rgba(255,255,255,0.5)');   // the tape
    textCentered(note, ny + 8, '#3c3214', 1, null);
    cupButton(c.play, VW / 2, 202, 100, 22, 1, true);
  }
  textCentered(c.appealsLeft(f[L.CupAppeal]), 234, CHALK_DIM, 1, null);
  drawCupKeys(c.keysBracket);
}

// 3. Knocked out: whose fault it was, the score, RICORSO AL TAR (once), back to the menu.
function drawCupOut(f, time) {
  const tx = T(), c = tx.cup, me = f[L.CupPlayer], k = f[L.CupLast], sel = f[L.CupCursor];
  rectPx(0, 0, VW, VH, 'rgba(40,4,4,0.78)');
  const seed = [f[L.CupId], k, f[L.CupAppeal]];
  textCentered(c.out, 30, '#ff5a50', 4, '#3c0000');
  textCentered(pickLine(c.outWhy, ...seed), 62, '#ffffff', 2);
  if (k >= 0) {
    const s = cupSides(f, k), r = cupResult(f, k);
    if (s && r) {
      const roundName = c.roundNames[k < 4 ? 0 : k < 6 ? 1 : 2];
      textCentered(`${roundName}: ${cupTeam(s[0]).short} ${scoreText(r)} ${cupTeam(s[1]).short}`, 86, '#c8cdd7', 1, null);
      const opp = s[0] === me ? s[1] : s[0];
      textCentered(pickLine(c.outAside, ...seed, opp), 96, '#8b98a9', 1, null);
    }
  }
  if (f[L.CupAppeal]) {
    cupButton(c.appeal, VW / 2, 116, 220, 26, 1, sel === 0, 'blue');
    textCentered(c.appealHelp, 148, '#cfe8ff', 1, null);
  } else {
    textCentered(c.appealUsed, 128, '#c8a0a0', 1, null);
  }
  cupButton(c.toMenu, VW / 2, 172, 160, 20, 2, sel === 1 || !f[L.CupAppeal], 'plain', 1);
  textCentered(pickLine(c.outFoot, ...seed), 222, '#b48c8c', 1, null);
  drawCupKeys(c.keysOut);
}

// 4. Champions: confetti, the cup with your shirt in it, the roll of honour, a new cup.
function drawCupChampions(f, time) {
  const tx = T(), c = tx.cup, me = f[L.CupPlayer];
  rectPx(0, 0, VW, VH, 'rgba(5,10,20,0.62)');
  const cols = ['#ffe14d', '#d62828', '#4aa3df', '#2a9d3f', '#ffffff', '#ff8c1e'];
  for (let i = 0; i < 140; i++) {
    const x = Math.floor(hash(i * 3 + 1) * VW + Math.sin(time * 2 + i) * 4);
    const y = Math.floor((hash(i * 3 + 2) * VH + time * (24 + 30 * hash(i * 3 + 3))) % VH);
    rectPx(x, y, 2, (i + Math.floor(time * 6)) % 3 ? 3 : 1, cols[i % cols.length]);
  }
  textCentered(c.champions, 12, YEL, 3, '#b3261e');
  const cx = Math.round(VW / 2), ty = 36, gold = '#f0c43c', dark = '#b0821e';
  rectPx(cx - 22, ty, 44, 30, gold); rectPx(cx - 22, ty, 6, 30, dark);
  for (const sx of [-1, 1]) {   // the handles
    const hx = sx < 0 ? cx - 34 : cx + 22;
    rectPx(hx, ty + 3, 12, 3, gold); rectPx(sx < 0 ? hx : hx + 9, ty + 3, 3, 15, gold); rectPx(hx, ty + 15, 12, 3, gold);
  }
  rectPx(cx - 6, ty + 30, 12, 12, dark); rectPx(cx - 20, ty + 42, 40, 8, '#6e4628'); rectPx(cx - 14, ty + 44, 28, 4, '#c8c8c8');
  rectPx(cx - 15, ty + 6, 3, 10, '#fff0aa');
  drawShirtIcon(cx - 9, ty + 7, CUP_TEAMS[me].kit);
  textCentered(cupTeam(me).name, 96, '#ffffff', 2);
  textCentered(pickLine(c.champLines, f[L.CupId]), 114, '#cfe8ff', 1, null);
  const albo = readAlbo().slice(0, 4);
  rectPx(Math.round(VW / 2) - 150, 128, 300, 18 + Math.max(1, albo.length) * 11, 'rgba(0,0,0,0.55)');
  textCentered(c.albo, 133, YEL, 1, null);
  albo.forEach((e, i) => {
    const s = Number.isInteger(e.div)
      ? `${e.date}  ${tx.league.albo(tx.league.divisions[e.div] ?? '')}`
      : `${e.date}  ${cupTeam(e.team).name} ${pickLine(c.alboAsides, e.id, e.team)}`;
    textCentered(s, 146 + i * 11, i === 0 ? '#dce6f0' : '#8b98a9', 1, null);
  });
  cupButton(c.newCup, VW / 2, 206, 140, 20, 1, true, 'green', 1);
  drawCupKeys(c.keysChampions);
}

// ---------------------------------------------------------------- the league (CAMPIONATO)
// Two pages over the attract match: the table with the next match, and the end of the season. C# owns
// the state (League.cs); the save goes with the cup's (saveCup).

const LEAGUE_PAGE = { Table: 1, End: 2, Teams: 3 };
const LEAGUE_CHOICES = [8, 0, 1, 2, 3, 4, 5, 6];   // League.Choices

function leagueRow(f, r) {
  const o = L.LeagueTable + r * 8;
  return { team: f[o], p: f[o + 1], w: f[o + 2], d: f[o + 3], l: f[o + 4], gf: f[o + 5], ga: f[o + 6], pts: f[o + 7] };
}

/** The table, best first: place, shirt, name, played, goal difference, points. Zones: up green, down red. */
function drawLeagueTable(f, y0, dy) {
  const lg = T().league, div = f[L.LeagueDivision], wide = VW >= 480;
  const x0 = Math.max(12, Math.round(VW / 2) - 170), x1 = VW - x0;
  const colX = [x1 - 86, x1 - 52, x1 - 14];   // right edges of P, GD, PTS
  lg.cols.forEach((c, i) => text(c, colX[i] - textWidth(c), y0 - 11, CHALK_DIM, 1, null));
  for (let r = 0; r < 8; r++) {
    const row = leagueRow(f, r), y = y0 + r * dy, me = row.team === f[L.LeagueMe];
    const up = div < 2 && r < 2, down = div > 0 && r >= 6;
    rectPx(x0 - 4, y - 2, x1 - x0 + 8, dy - 1, me ? 'rgba(255,225,77,0.16)' : r % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(255,255,255,0.07)');
    if (up || down) rectPx(x0 - 4, y - 2, 3, dy - 1, up ? '#5ed37a' : '#ff5a50');
    const t = cupTeam(row.team), col = me ? YEL : '#dce6f0';
    text(String(r + 1), x0 + 2, y, CHALK_DIM, 1, null);
    drawShirtIcon(x0 + 14, y - 1, t.kit, 1);
    text(wide ? t.name : t.short, x0 + 28, y, col, 1, null);
    const gd = row.gf - row.ga, vals = [String(row.p), (gd > 0 ? '+' : '') + gd, String(row.pts)];
    vals.forEach((v, i) => text(v, colX[i] - textWidth(v), y, i === 2 ? col : '#aab4c2', 1, null));
  }
}

/** The last matchday, two results a line (three-letter codes). */
function drawLeagueLast(f, y) {
  if (f[L.LeagueLast] < 0) return;
  const lg = T().league;
  textCentered(lg.last, y, CHALK_DIM, 1, null);
  for (let k = 0; k < 4; k++) {
    const o = L.LeagueLast + 4 * k, a = f[o], b = f[o + 1];
    const s = `${cupTeam(a).code} ${f[o + 2]}-${f[o + 3]} ${cupTeam(b).code}`;
    const x = Math.round(VW / 2) + (k % 2 ? 12 : -12 - textWidth(s));
    text(s, x, y + 11 + Math.floor(k / 2) * 10, a === f[L.LeagueMe] || b === f[L.LeagueMe] ? YEL : '#c8cdd7', 1, null);
  }
}

// Pick a side (a new league): the bottom division's eight, as cards like the cup's.
function drawLeagueTeams(f, time) {
  const tx = T(), c = tx.cup, lg = tx.league, sel = f[L.CupCursor];
  rectPx(0, 0, VW, VH, 'rgba(5,10,20,0.72)');
  textCentered(lg.title, 8, YEL, 3, '#b3261e');
  textCentered(`${c.pick} - ${lg.divisions[0]}`, 30, '#cfe8ff', 1, null);
  const gap = 6, cw = Math.min(108, Math.floor((VW - 16 - 3 * gap) / 4)), ch = 62;
  const x0 = Math.round((VW - (4 * cw + 3 * gap)) / 2), y0 = 42;
  const trait = id => (id === 8 ? lg.mineTrait : c.traits[id]);
  LEAGUE_CHOICES.forEach((id, i) => {
    const t = cupTeam(id), x = x0 + (i % 4) * (cw + gap), y = y0 + Math.floor(i / 4) * (ch + gap), on = i === sel;
    rectPx(x, y, cw, ch, on ? YEL : '#46546a');
    rectPx(x + (on ? 2 : 1), y + (on ? 2 : 1), cw - (on ? 4 : 2), ch - (on ? 4 : 2), on ? '#141d2e' : 'rgba(10,16,28,0.92)');
    const bob = on ? Math.round(Math.abs(Math.sin(time * 5))) * -2 : 0;
    drawShirtIcon(x + Math.round(cw / 2) - 9, y + 8 + bob, t.kit);
    const words = t.name.split(' '), l1 = words[0], l2 = words.slice(1).join(' ');
    text(l1, x + Math.round((cw - textWidth(l1)) / 2), y + 32, on ? '#ffffff' : '#8b98a9', 1, null);
    text(l2, x + Math.round((cw - textWidth(l2)) / 2), y + 41, on ? YEL : '#c8cdd7', 1, null);
    text(trait(id), x + Math.round((cw - textWidth(trait(id))) / 2), y + 52, on ? '#9fe0ae' : '#5f6f84', 1, null);
    cupHits.push({ x, y, w: cw, h: ch, kind: 0, index: i });
  });
  const id = LEAGUE_CHOICES[sel] ?? 8;
  rectPx(0, 180, VW, 18, 'rgba(0,0,0,0.6)');
  textCentered(id === 8 ? lg.mineDesc : c.desc[id], 187, YEL, 1, null);
  cupButton(lg.play, VW / 2, 206, 100, 22, 1, true);
  textCentered(lg.pickNote, 236, '#8b98a9', 1, null);
  drawCupKeys(c.keysTeams);
}

function drawLeague(f, time) {
  cupHits = [];
  const lg = T().league, tx = T();
  if (f[L.LeaguePage] === LEAGUE_PAGE.Teams) { drawLeagueTeams(f, time); drawCupCorner(); return; }
  rectPx(0, 0, VW, VH, 'rgba(5,10,20,0.8)');
  const div = f[L.LeagueDivision];
  textCentered(lg.divisions[div], 8, YEL, 2, '#b3261e');
  if (f[L.LeaguePage] === LEAGUE_PAGE.Table) {
    textCentered(`${lg.season(f[L.LeagueSeason])}  -  ${lg.matchday(f[L.LeagueRound] + 1)}`, 26, '#cfe8ff', 1, null);
    drawLeagueTable(f, 50, 12);
    drawLeagueLast(f, 150);
    const opp = f[L.LeagueOpponent];
    if (opp >= 0) {
      rectPx(0, 180, VW, 18, 'rgba(0,0,0,0.6)');
      const vs = `${lg.next}: ${cupTeam(f[L.LeagueMe]).short} - ${cupTeam(opp).short}  (CPU: ${tx.cpuLevels[f[L.LeagueLevel]]})`;
      textCentered(vs, 187, YEL, 1, null);
      cupButton(lg.play, VW / 2, 204, 100, 22, 1, true);
    }
    textCentered(lg.rule, 234, '#8b98a9', 1, null);
    textCentered(lg.forfeit, 244, '#8b98a9', 1, null);
    drawCupKeys(lg.keys);
  } else {
    const out = f[L.LeagueOutcome], pos = f[L.LeaguePosition], good = out === 1 || out === 2;
    textCentered(lg.season(f[L.LeagueSeason]), 26, '#cfe8ff', 1, null);
    const big = lg.outcome[out] ?? '';
    textCentered(big, 38, good ? (Math.floor(time * 4) % 2 ? YEL : '#ffffff') : out === 4 ? '#ff5a50' : '#dce6f0', 3, '#000');
    textCentered(lg.place(pos), 62, '#ffffff', 1, null);
    const line = div === 0 && pos === 8 ? lg.spoon : pickLine(lg.lines[out] ?? [''], f[L.LeagueId]);
    textCentered(line, 74, '#cfe8ff', 1, null);
    drawLeagueTable(f, 98, 11);
    const nextDiv = Math.max(0, Math.min(2, div + (out === 2 ? 1 : out === 4 ? -1 : 0)));
    textCentered(lg.nextIn(lg.divisions[nextDiv]), 190, YEL, 1, null);
    const sel = f[L.CupCursor];
    cupButton(lg.nextSeason, VW / 2, 202, 160, 22, 1, sel === 0, 'green', 1);
    cupButton(lg.newLeague, VW / 2, 230, 160, 16, 2, sel === 1, 'plain', 1);
    drawCupKeys(lg.keysEnd);
  }
  drawCupCorner();
}

// The game's emblem, as in the icon: a big pixel ball with UZ on it, bouncing.
function drawLogoBall(cx, cy, time) {
  const r = 14, bob = Math.round(Math.abs(Math.sin(time * 3)) * -8);
  const x0 = Math.round(cx), y0 = Math.round(cy) + bob;
  rectPx(x0 - r + 3, Math.round(cy) + r + 1, 2 * r - 6, 3, 'rgba(0,0,0,0.4)');
  for (let y = -r; y <= r; y++) {
    const w = Math.round(Math.sqrt(r * r - y * y));
    rectPx(x0 - w, y0 + y, 2 * w + 1, 1, y > r * 0.55 ? '#c9c9c9' : '#ffffff');
  }
  for (const [px, py] of [[-9, -7], [7, -9], [-10, 6], [9, 5], [-1, 10]]) rectPx(x0 + px - 1, y0 + py - 1, 3, 3, '#1b1b1b');
  text('UZ', x0 - 7, y0 - 4, '#e3262b', 2, null);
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
    bang: () => { noise(0.3, 2600, 1.4); noise(0.45, 180, 1.1); },
    post: () => { tone(820, 0.25, 0.35, 'triangle'); tone(1230, 0.18, 0.15, 'triangle'); },
    whistle: (long) => tone(2900, long ? 1.0 : 0.3, 0.18, 'sine', 120),
    goal: () => { crowd(0.9, 0.05); setTimeout(() => crowd(0.12, 1.2), 2200); },
    save: () => { crowd(0.45, 0.05); setTimeout(() => crowd(0.12, 0.8), 700); },
    flair: () => {
      noise(0.4, 2500, 0.5, 'highpass');
      [523, 659, 784, 1047].forEach((n, i) => setTimeout(() => tone(n, 0.09, 0.12, 'square'), i * 55));
      crowd(0.6, 0.05); setTimeout(() => crowd(0.12, 1.0), 1300);
    },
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
  if (f[L.OptVibrate]) buzz(f[L.Haptics]);
  const e = f[L.Events];
  if (!e) return;
  if (e & SFX.Kick) audio.kick();
  if (e & SFX.Bounce) audio.bounce();
  if (e & SFX.Tackle) audio.tackle();
  if (e & SFX.Bang) audio.bang();
  if (e & SFX.Post) audio.post();
  if (e & SFX.Whistle) audio.whistle(false);
  if (e & SFX.LongWhistle) audio.whistle(true);
  if (e & SFX.Goal) audio.goal();
  if (e & SFX.Save) audio.save();
  if (e & SFX.Flair) audio.flair();
}

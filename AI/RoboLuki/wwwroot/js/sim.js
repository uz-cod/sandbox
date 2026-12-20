// Simulatore 2D visto dall'alto. Unità: centimetri, secondi. Angolo 0 = verso destra,
// gira a sinistra = angolo che diminuisce (asse y verso il basso, come sullo schermo).

import { LIGHT_COLORS, SPEED_CM_PER_UNIT } from './blocks.js';

export { SPEED_CM_PER_UNIT };   // definita in blocks.js (serve anche al menu delle velocità)
const TRACK = 13;                       // distanza tra le ruote (cm)
const BODY_L = 24, BODY_W = 16;         // ingombro della macchinina
const CMD_COST_MS = 30;                 // tempo di un comando via Wi-Fi (come la macchina vera)
const STEP_MS = 10;
export const LINE_ON = 720, LINE_OFF = 60;

// ---------------------------------------------------------------- Ambienti

const border = (w, h) => [
  { x: -10, y: -10, w: w + 20, h: 10 }, { x: -10, y: h, w: w + 20, h: 10 },
  { x: -10, y: 0, w: 10, h }, { x: w, y: 0, w: 10, h },
];

function ovalTrack(cx, cy, rx, ry, n = 72) {
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}

/** Crea un ambiente: { w, h, start, boxes, lines, patches, zones }. */
export function makeScene(def) {
  return {
    w: def.w ?? 300, h: def.h ?? 200,
    start: def.start ?? { x: 40, y: 100, deg: 0 },
    boxes: [...border(def.w ?? 300, def.h ?? 200), ...(def.boxes ?? [])],
    lines: def.lines ?? [], patches: def.patches ?? [], zones: def.zones ?? [],
    name: def.name ?? '',
  };
}

export const FREE_SCENES = {
  stanza: () => makeScene({ name: 'Stanza vuota', w: 300, h: 200, start: { x: 60, y: 100, deg: 0 } }),
  ostacoli: () => makeScene({ name: 'Stanza con ostacoli', w: 320, h: 220, start: { x: 40, y: 110, deg: 0 },
    boxes: [{ x: 130, y: 40, w: 30, h: 50 }, { x: 210, y: 130, w: 50, h: 30 }, { x: 120, y: 160, w: 25, h: 25 }] }),
  pista: () => makeScene({ name: 'Pista con la linea', w: 320, h: 220, start: { x: 160, y: 40, deg: 0 },
    lines: [{ pts: ovalTrack(160, 110, 120, 70), closed: true, width: 2.4 }] }),
  labirinto: () => makeScene({ name: 'Labirinto', w: 320, h: 240, start: { x: 35, y: 35, deg: 0 },
    boxes: [{ x: 0, y: 75, w: 230, h: 12 }, { x: 90, y: 160, w: 230, h: 12 }],
    zones: [{ x: 250, y: 190, w: 60, h: 45, label: 'uscita' }] }),
  muro: () => makeScene({ name: 'Muro davanti', w: 300, h: 200, start: { x: 40, y: 100, deg: 0 },
    boxes: [{ x: 230, y: 20, w: 14, h: 160 }] }),
};

// ---------------------------------------------------------------- Geometria

function rayBox(ox, oy, dx, dy, b) {
  let tmin = -Infinity, tmax = Infinity;
  for (const [o, d, lo, hi] of [[ox, dx, b.x, b.x + b.w], [oy, dy, b.y, b.y + b.h]]) {
    if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) return Infinity; continue; }
    let t1 = (lo - o) / d, t2 = (hi - o) / d;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  return tmax < 0 ? Infinity : Math.max(0, tmin);
}

function circleHitsBox(cx, cy, r, b) {
  const nx = Math.max(b.x, Math.min(cx, b.x + b.w)), ny = Math.max(b.y, Math.min(cy, b.y + b.h));
  return (cx - nx) ** 2 + (cy - ny) ** 2 < r * r;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax, vy = by - ay, l2 = vx * vx + vy * vy;
  let t = l2 ? ((px - ax) * vx + (py - ay) * vy) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  return { d: Math.hypot(px - ax - t * vx, py - ay - t * vy), t };
}

// ---------------------------------------------------------------- Mondo

export class SimWorld {
  constructor(scene) {
    this.scene = scene;
    const s = scene.start;
    this.x = s.x; this.y = s.y; this.th = (s.deg ?? 0) * Math.PI / 180;
    this.vl = 0; this.vr = 0;          // velocità ruote, cm/s
    this.cmdL = 0; this.cmdR = 0;      // ultimo comando 0–255 (per il pannello)
    this.servo = 90;
    this.led = null;                   // { name, rgb }
    this.t = 0;                        // ms simulati
    this.collisions = 0; this.touching = false;
    this.traveled = 0; this.rotAbs = 0;
    this.trail = [[this.x, this.y]];
    this.ledLog = [{ t: 0, name: 'spenta' }];
    this.servoLog = [{ t: 0, angle: 90 }];
    this.samples = [];                 // { t, front, v } per le verifiche
    this.offLineMs = 0;
    this.zonesVisited = new Set();
    this.track = scene.lines.find(l => l.closed) ?? null;
    if (this.track) { this.trackLen = this.#polyLength(this.track); this.trackPos = this.#trackPosition(); this.trackProgress = 0; }
  }

  // Sensori ---------------------------------------------------------
  sensorPos() { return [this.x + Math.cos(this.th) * BODY_L / 2, this.y + Math.sin(this.th) * BODY_L / 2]; }

  /** Distanza dal sensore a ultrasuoni (segue la testa), in cm interi come il firmware. */
  distance() {
    const [ox, oy] = this.sensorPos();
    const dir = this.th - (this.servo - 90) * Math.PI / 180;
    let best = Infinity;
    for (const spread of [-0.12, 0, 0.12]) {
      const dx = Math.cos(dir + spread), dy = Math.sin(dir + spread);
      for (const b of this.scene.boxes) best = Math.min(best, rayBox(ox, oy, dx, dy, b));
    }
    return Math.max(2, Math.min(400, Math.round(best)));
  }

  /** Distanza geometrica davanti al muso (per le verifiche, indipendente dalla testa). */
  frontGap() {
    const [ox, oy] = this.sensorPos();
    let best = Infinity;
    for (const spread of [-0.3, 0, 0.3]) {
      const dx = Math.cos(this.th) , dy = Math.sin(this.th);
      const px = ox + Math.cos(this.th + Math.PI / 2) * spread * BODY_W, py = oy + Math.sin(this.th + Math.PI / 2) * spread * BODY_W;
      for (const b of this.scene.boxes) best = Math.min(best, rayBox(px, py, dx, dy, b));
    }
    return best;
  }

  /** Valore grezzo 0–1023 dei tre sensori di linea [sinistra, centro, destra]. */
  lineValues() {
    const fx = this.x + Math.cos(this.th) * (BODY_L / 2 - 3), fy = this.y + Math.sin(this.th) * (BODY_L / 2 - 3);
    const lx = Math.sin(this.th), ly = -Math.cos(this.th);
    return [1, 0, -1].map(k => this.#isBlack(fx + lx * 1.8 * k, fy + ly * 1.8 * k) ? LINE_ON : LINE_OFF);
  }

  #isBlack(px, py) {
    for (const p of this.scene.patches) if (px >= p.x && px <= p.x + p.w && py >= p.y && py <= p.y + p.h) return true;
    for (const l of this.scene.lines) {
      const pts = l.pts, n = pts.length, segs = l.closed ? n : n - 1;
      for (let i = 0; i < segs; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        if (distToSegment(px, py, a[0], a[1], b[0], b[1]).d <= l.width / 2) return true;
      }
    }
    return false;
  }

  #polyLength(l) {
    let s = 0;
    for (let i = 0; i < l.pts.length; i++) { const a = l.pts[i], b = l.pts[(i + 1) % l.pts.length]; s += Math.hypot(b[0] - a[0], b[1] - a[1]); }
    return s;
  }

  #trackPosition() {
    const l = this.track; let best = Infinity, pos = 0, acc = 0;
    for (let i = 0; i < l.pts.length; i++) {
      const a = l.pts[i], b = l.pts[(i + 1) % l.pts.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const r = distToSegment(this.x, this.y, a[0], a[1], b[0], b[1]);
      if (r.d < best) { best = r.d; pos = acc + r.t * len; }
      acc += len;
    }
    return { pos, dist: best };
  }

  // Attuatori -------------------------------------------------------
  setWheels(l, r) {
    this.cmdL = l; this.cmdR = r;
    this.vl = l * SPEED_CM_PER_UNIT; this.vr = r * SPEED_CM_PER_UNIT;
    this.turnLeft = null;
  }
  /** «gira di N gradi»: la rotazione si ferma esattamente all'angolo chiesto (anche a metà di un passo). */
  setTurnTarget(rad) { this.turnLeft = Math.abs(rad); }
  setServo(a) { this.servo = Math.max(0, Math.min(180, a)); this.servoLog.push({ t: this.t, angle: this.servo }); }
  setLed(name, rgb) { this.led = rgb ? { name, rgb } : null; this.ledLog.push({ t: this.t, name: rgb ? name : 'spenta' }); }

  // Fisica ----------------------------------------------------------
  step(dtMs) {
    let dt = dtMs / 1000;
    const v = (this.vl + this.vr) / 2, w = (this.vl - this.vr) / TRACK;
    let reached = false;
    if (this.turnLeft != null && w !== 0 && Math.abs(w * dt) >= this.turnLeft) { dt = this.turnLeft / Math.abs(w); reached = true; }
    const nth = this.th + w * dt;
    const nx = this.x + Math.cos(nth) * v * dt, ny = this.y + Math.sin(nth) * v * dt;
    const hit = this.#collides(nx, ny, nth);
    if (hit) {
      if (!this.touching) this.collisions++;
      this.touching = true;
    } else {
      this.touching = false;
      this.traveled += Math.hypot(nx - this.x, ny - this.y);
      this.rotAbs += Math.abs(nth - this.th);
      this.x = nx; this.y = ny; this.th = nth;
      if (this.turnLeft != null) this.turnLeft = Math.max(0, this.turnLeft - Math.abs(w * dt));
      if (reached) { this.setWheels(0, 0); this.turnLeft = 0; }
      const last = this.trail[this.trail.length - 1];
      if (Math.hypot(last[0] - nx, last[1] - ny) > 1.5) this.trail.push([nx, ny]);
    }
    this.t += dtMs;
    this.scene.zones.forEach((z, i) => { if (this.inZone(z)) this.zonesVisited.add(i); });
    if (this.t % 50 === 0) this.samples.push({ t: this.t, front: this.frontGap(), v: Math.max(this.cmdL, this.cmdR) });
    if (this.track) {
      const np = this.#trackPosition();
      let d = np.pos - this.trackPos.pos;
      if (d > this.trackLen / 2) d -= this.trackLen; else if (d < -this.trackLen / 2) d += this.trackLen;
      this.trackProgress += d; this.trackPos = np;
      if (np.dist > 6) this.offLineMs += dtMs;
    }
  }

  #collides(x, y, th) {
    const c = Math.cos(th), s = Math.sin(th);
    for (const k of [-1, 0, 1]) {
      const cx = x + c * k * (BODY_L / 2 - BODY_W / 2), cy = y + s * k * (BODY_L / 2 - BODY_W / 2);
      for (const b of this.scene.boxes) if (circleHitsBox(cx, cy, BODY_W / 2, b)) return true;
    }
    return false;
  }

  inZone(z) { return this.x >= z.x && this.x <= z.x + z.w && this.y >= z.y && this.y <= z.y + z.h; }
}

// ---------------------------------------------------------------- Orologio e robot simulato

class StopSignal extends Error { constructor() { super('fermato'); this.name = 'StopSignal'; } }

/**
 * Robot simulato: stessa interfaccia della macchinina vera. Il tempo è "simulato": in modalità
 * visibile scorre come quello reale, in verifica scorre il più veloce possibile.
 */
export class SimRobot {
  constructor(world, { calib } = {}) {
    this.world = world;
    this.waiters = [];
    this.calib = calib ?? { turnSpeed: 150 };
    this.listeners = new Set();
    this.prints = [];
  }

  onEvent(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  #emit(e) { for (const fn of this.listeners) fn(e); }

  // Orologio: chi chiama sleep resta in attesa finché il tempo simulato non arriva.
  sleep(ms, signal) {
    const until = this.world.t + Math.max(0, ms);
    return new Promise((resolve, reject) => {
      const w = { until, resolve, reject };
      this.waiters.push(w);
      signal?.addEventListener('abort', () => reject(new StopSignal()), { once: true });
    });
  }

  /** Avanza la simulazione di un passo; true se qualcuno è stato svegliato. */
  advance() {
    this.world.step(STEP_MS);
    const due = this.waiters.filter(w => w.until <= this.world.t);
    if (due.length === 0) return false;
    this.waiters = this.waiters.filter(w => w.until > this.world.t);
    for (const w of due) w.resolve();
    return true;
  }

  cancelAll() { for (const w of this.waiters) w.reject(new StopSignal()); this.waiters = []; }

  time() { return Math.round(this.world.t / 100) / 10; }

  async #cmd(signal) { await this.sleep(CMD_COST_MS, signal); }

  // API del programma ------------------------------------------------
  async move(dir, speed, signal) {
    await this.#cmd(signal);
    const v = clamp255(speed);
    const map = { avanti: [v, v], indietro: [-v, -v], sinistra: [-v, v], destra: [v, -v] };
    this.world.setWheels(...map[dir]);
  }
  async wheels(l, r, signal) { await this.#cmd(signal); this.world.setWheels(clamp255(l), clamp255(r)); }
  async stop(signal) { await this.#cmd(signal); this.world.setWheels(0, 0); }
  async turn(dir, degrees, signal) {
    const v = clamp255(this.calib.turnSpeed ?? 150);
    const rad = Math.abs(Number(degrees) || 0) * Math.PI / 180;
    await this.move(dir, v, signal);
    // Come un giro col giroscopio: il mondo ferma le ruote esattamente all'angolo chiesto.
    // (A tempo, con passi di 10 ms, ogni «gira di 90» faceva 92-93° e il quadrato non si chiudeva.)
    this.world.setTurnTarget(rad);
    const omega = (2 * v * SPEED_CM_PER_UNIT) / TRACK; // rad/s
    const limit = this.world.t + rad / omega * 1000 + 500;   // contro un muro non gira: non aspettare per sempre
    while (this.world.turnLeft > 0 && this.world.t < limit) await this.sleep(STEP_MS, signal);
    await this.stop(signal);
  }
  async head(angle, signal) { await this.#cmd(signal); this.world.setServo(Math.round((Number(angle) || 0) / 10) * 10); }
  async light(name, signal) { await this.#cmd(signal); this.world.setLed(name, LIGHT_COLORS[name]); }
  async lightRgb(r, g, b, signal) {
    await this.#cmd(signal);
    const rgb = [r, g, b].map(clamp255);
    this.world.setLed(nameOf(rgb), rgb);
  }
  async lightOff(signal) { await this.#cmd(signal); this.world.setLed('spenta', null); }
  async distance(signal) {
    await this.#cmd(signal);
    const d = this.world.distance();
    this.#emit({ type: 'sensor', distance: d });
    return d;
  }
  async line(i, signal) { await this.#cmd(signal); const v = this.world.lineValues()[i]; this.#emit({ type: 'sensor', line: [i, v] }); return v; }
  async onLine(i, signal) { const v = await this.line(i, signal); return v >= 250 && v <= 850; }
  async lifted(signal) { await this.#cmd(signal); return false; }
  async print(text) { this.prints.push(String(text)); this.#emit({ type: 'print', text: String(text) }); }
  async tick(signal) { await this.sleep(0, signal); }
}

function clamp255(v) { return Math.max(0, Math.min(255, Math.round(Number(v) || 0))); }

function nameOf(rgb) {
  let best = 'colorato', bd = Infinity;
  for (const [n, c] of Object.entries(LIGHT_COLORS)) {
    const d = c.reduce((s, x, i) => s + (x - rgb[i]) ** 2, 0);
    if (d < bd) { bd = d; best = n; }
  }
  return rgb.every(x => x === 0) ? 'spenta' : best;
}

// ---------------------------------------------------------------- Disegno

export function drawWorld(ctx, world, { width, height, beam = true } = {}) {
  const sc = world.scene;
  const W = width ?? ctx.canvas.width, H = height ?? ctx.canvas.height;
  const k = Math.min(W / sc.w, H / sc.h);
  const ox = (W - sc.w * k) / 2, oy = (H - sc.h * k) / 2;
  ctx.save();
  ctx.clearRect(0, 0, W, H);
  ctx.fillStyle = '#E4DFD3'; ctx.fillRect(0, 0, W, H);
  ctx.translate(ox, oy); ctx.scale(k, k);
  ctx.fillStyle = '#F3F0E8'; ctx.fillRect(0, 0, sc.w, sc.h);
  ctx.strokeStyle = '#E2DCCD'; ctx.lineWidth = 0.5;
  for (let x = 0; x <= sc.w; x += 20) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, sc.h); ctx.stroke(); }
  for (let y = 0; y <= sc.h; y += 20) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(sc.w, y); ctx.stroke(); }

  for (const z of sc.zones) {
    ctx.fillStyle = 'rgba(46,158,79,0.18)'; ctx.fillRect(z.x, z.y, z.w, z.h);
    ctx.setLineDash([3, 2]); ctx.strokeStyle = '#2E8048'; ctx.lineWidth = 1; ctx.strokeRect(z.x, z.y, z.w, z.h); ctx.setLineDash([]);
    if (z.label) { ctx.fillStyle = '#1C5E31'; ctx.font = '600 7px Segoe UI, sans-serif'; ctx.fillText(z.label, z.x + 3, z.y + 9); }
  }
  ctx.fillStyle = '#1B2230';
  for (const p of sc.patches) ctx.fillRect(p.x, p.y, p.w, p.h);
  for (const l of sc.lines) {
    ctx.strokeStyle = '#1B2230'; ctx.lineWidth = l.width; ctx.lineJoin = 'round';
    ctx.beginPath(); l.pts.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
    if (l.closed) ctx.closePath(); ctx.stroke();
  }
  ctx.fillStyle = '#8A6F4E';
  for (const b of sc.boxes) ctx.fillRect(b.x, b.y, b.w, b.h);

  // scia
  ctx.strokeStyle = 'rgba(31,79,168,0.45)'; ctx.lineWidth = 1; ctx.beginPath();
  world.trail.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.stroke();

  // raggio ultrasuoni
  if (beam) {
    const [sx, sy] = world.sensorPos();
    const dir = world.th - (world.servo - 90) * Math.PI / 180, d = world.distance();
    ctx.fillStyle = 'rgba(18,128,111,0.14)'; ctx.beginPath(); ctx.moveTo(sx, sy);
    ctx.arc(sx, sy, d, dir - 0.13, dir + 0.13); ctx.closePath(); ctx.fill();
  }

  // macchinina
  ctx.translate(world.x, world.y); ctx.rotate(world.th);
  ctx.fillStyle = '#4A5568';
  for (const [wx, wy] of [[-8, -BODY_W / 2 - 2], [4, -BODY_W / 2 - 2], [-8, BODY_W / 2 - 1], [4, BODY_W / 2 - 1]]) ctx.fillRect(wx, wy, 7, 3);
  ctx.fillStyle = world.touching ? '#C62F2F' : '#1B2230';
  roundRect(ctx, -BODY_L / 2, -BODY_W / 2, BODY_L, BODY_W, 3); ctx.fill();
  // testa (servo)
  ctx.save(); ctx.translate(BODY_L / 2 - 3, 0); ctx.rotate(-(world.servo - 90) * Math.PI / 180);
  ctx.fillStyle = '#C9D2E0'; ctx.fillRect(-1, -4, 3, 8); ctx.restore();
  // LED
  ctx.fillStyle = world.led ? `rgb(${world.led.rgb.join(',')})` : '#5A6578';
  ctx.beginPath(); ctx.arc(-2, 0, 3, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

export { StopSignal, STEP_MS };

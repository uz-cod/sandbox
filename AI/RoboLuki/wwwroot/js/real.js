// Macchinina vera: i comandi passano dal WebSocket /ws al programma RoboLuki sul PC,
// che li inoltra via TCP all'ESP32 (192.168.4.1:100) e poi all'Arduino UNO.

import { LIGHT_COLORS } from './blocks.js';
import { StopSignal } from './sim.js';

export class Bridge {
  constructor() {
    this.ws = null; this.nextId = 1; this.pending = new Map();
    this.connected = false; this.endpoint = '';
    this.listeners = new Set();
    this.#open();
  }
  onStatus(fn) { this.listeners.add(fn); fn(this.connected, this.endpoint); }
  #open() {
    const ws = new WebSocket(`ws://${location.host}/ws`);
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'status') {
        this.connected = m.connected; this.endpoint = m.endpoint;
        for (const fn of this.listeners) fn(this.connected, this.endpoint);
      } else if (m.t === 'res') {
        const p = this.pending.get(m.id);
        if (p) { this.pending.delete(m.id); p(m); }
      }
    };
    ws.onclose = () => {
      this.ws = null; this.connected = false;
      for (const fn of this.listeners) fn(false, this.endpoint);
      for (const p of this.pending.values()) p({ ok: false, error: 'RoboLuki non risponde' });
      this.pending.clear();
      setTimeout(() => this.#open(), 1500);
    };
    this.ws = ws;
  }
  send(cmd) {
    return new Promise((resolve) => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) { resolve({ ok: false, error: 'RoboLuki non risponde' }); return; }
      const id = this.nextId++;
      this.pending.set(id, resolve);
      this.ws.send(JSON.stringify({ t: 'cmd', id, cmd }));
    });
  }
}

/** Errore mostrato all'utente quando la macchinina non c'è o non risponde. */
export class RobotError extends Error {}

export class RealRobot {
  constructor(bridge, calib) {
    this.bridge = bridge;
    this.calib = calib;      // { msPerDeg, turnSpeed, swapLR }
    this.lastMotion = null;  // ultimo comando di moto, da rimandare dopo servo e luci
    this.t0 = performance.now();
    this.listeners = new Set();
  }
  onEvent(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }
  #emit(e) { for (const fn of this.listeners) fn(e); }

  async #send(cmd) {
    const r = await this.bridge.send(cmd);
    if (!r.ok) throw new RobotError(r.error === 'Macchinina non collegata'
      ? 'La macchinina non è collegata: accendila e collega il PC al suo Wi-Fi (ELEGOO-…).'
      : `La macchinina non ha risposto (${r.error}).`);
    return r.value;
  }

  // Nel firmware N:5 e N:8 cambiano modalità e fermano il movimento: lo rimandiamo.
  async #resumeMotion() { if (this.lastMotion) await this.#send(this.lastMotion); }

  sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      if (signal?.aborted) { reject(new StopSignal()); return; }
      const h = setTimeout(resolve, Math.max(0, ms));
      signal?.addEventListener('abort', () => { clearTimeout(h); reject(new StopSignal()); }, { once: true });
    });
  }
  time() { return Math.round((performance.now() - this.t0) / 100) / 10; }
  async tick(signal) { await this.sleep(0, signal); }

  /**
   * Sotto una certa soglia i motori con riduttore ronzano ma non partono (la spinta non vince l'attrito):
   * le velocità tra 1 e la minima (Taratura) vengono alzate alla minima. I valori del menu sono già sopra.
   */
  #pwm(v) {
    if (v <= 0) return 0;
    const min = Math.max(0, Math.min(200, Number(this.calib.minSpeed ?? 70)));
    return Math.max(v, min);
  }

  /** Stato di partenza a ogni «Avvia»: tutto fermo, luce spenta, testa dritta. */
  async reset() {
    this.lastMotion = null;
    await this.#send({ N: 100 });
    await this.#send({ N: 5, D1: 1, D2: 90 });
    this.#emit({ type: 'motors', l: 0, r: 0 });
    this.#emit({ type: 'led', rgb: [0, 0, 0] });
    await this.sleep(300);   // il servo ci mette un attimo a raddrizzarsi
  }

  async move(dir, speed, { raw = false } = {}) {
    const v = clamp255(speed);
    if (v === 0) return this.stop();
    const d1 = { sinistra: 1, destra: 2, avanti: 3, indietro: 4 }[dir];
    this.lastMotion = { N: 3, D1: d1, D2: raw ? v : this.#pwm(v) };
    this.#emit({ type: 'motors', l: dir === 'sinistra' ? -v : (dir === 'indietro' ? -v : v), r: dir === 'destra' ? -v : (dir === 'indietro' ? -v : v) });
    await this.#send(this.lastMotion);
  }
  async wheels(l, r) {
    const L = clamp255(l), R = clamp255(r);
    if (L === 0 && R === 0) return this.stop();
    const pL = this.#pwm(L), pR = this.#pwm(R);
    // N:4: D1 = motore A, D2 = motore B. Il cablaggio dichiara A = destra (DeviceDriverSet);
    // se la macchinina curva al contrario, «scambia sinistra/destra» nella Taratura.
    this.lastMotion = this.calib.swapLR ? { N: 4, D1: pL, D2: pR } : { N: 4, D1: pR, D2: pL };
    this.#emit({ type: 'motors', l: L, r: R });
    await this.#send(this.lastMotion);
  }
  async stop() {
    this.lastMotion = null;
    this.#emit({ type: 'motors', l: 0, r: 0 });
    await this.#send({ N: 4, D1: 0, D2: 0 });
  }
  async turn(dir, degrees, signal) {
    await this.move(dir, this.calib.turnSpeed ?? 150, { raw: true });
    await this.sleep(Math.abs(Number(degrees) || 0) * (this.calib.msPerDeg ?? 6), signal);
    await this.stop();
  }
  async head(angle) {
    const a = Math.max(0, Math.min(180, Math.round((Number(angle) || 0) / 10) * 10));
    await this.#send({ N: 5, D1: 1, D2: a });
    await this.#resumeMotion();
  }
  async light(name) { return this.lightRgb(...LIGHT_COLORS[name]); }
  async lightRgb(r, g, b) {
    const rgb = [r, g, b].map(clamp255);
    this.#emit({ type: 'led', rgb });
    await this.#send({ N: 8, D1: 0, D2: rgb[0], D3: rgb[1], D4: rgb[2] });
    await this.#resumeMotion();
  }
  async lightOff() { return this.lightRgb(0, 0, 0); }
  async distance() {
    const v = parseInt(await this.#send({ N: 21, D1: 2 }), 10);
    const d = Number.isFinite(v) ? v : 0;
    this.#emit({ type: 'sensor', distance: d });
    return d;
  }
  async line(i) {
    const v = parseInt(await this.#send({ N: 22, D1: i }), 10);
    const val = Number.isFinite(v) ? v : 0;
    this.#emit({ type: 'sensor', line: [i, val] });
    return val;
  }
  async onLine(i) { const v = await this.line(i); return v >= 250 && v <= 850; }
  async lifted() { return (await this.#send({ N: 23 })) === 'true'; }
  async print(text) { this.#emit({ type: 'print', text: String(text) }); }

  /** Arresto di sicurezza (Ferma): ferma tutto, luce compresa. */
  async emergencyStop() { this.lastMotion = null; await this.bridge.send({ N: 100 }); }
}

function clamp255(v) { return Math.max(0, Math.min(255, Math.round(Number(v) || 0))); }

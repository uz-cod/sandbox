// Esecuzione dei programmi: lo stesso codice gira sul simulatore (visibile o veloce, per le
// verifiche) e sulla macchinina vera.

import { StopSignal } from './sim.js';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

class EndSignal extends Error { constructor() { super('fine'); this.name = 'EndSignal'; } }

/** Metodi del robot che il programma può chiamare (ricevono il segnale di stop in coda). */
const API = ['move', 'wheels', 'stop', 'turn', 'head', 'light', 'lightRgb', 'lightOff',
  'distance', 'line', 'onLine', 'lifted', 'print', 'sleep'];

/**
 * Esegue `code` sul robot dato. Restituisce { stop(), done } dove done si risolve con
 * { reason: 'fine' | 'fermato' | 'errore', error? }.
 */
export function runProgram(code, robot, { onHighlight, highlightDelayMs = 0 } = {}) {
  const ac = new AbortController();
  const signal = ac.signal;
  const check = () => { if (signal.aborted) throw new StopSignal(); };

  const proxy = { time: () => robot.time() };
  for (const name of API) {
    proxy[name] = async (...args) => {
      check();
      const r = name === 'sleep' ? await robot.sleep(args[0], signal) : await robot[name](...args, signal);
      check();
      return r;
    };
  }
  let ticks = 0;
  const __tick = async () => {
    check();
    // Su simulatore ogni giro di ciclo costa un po' di tempo simulato: niente cicli infiniti "gratis".
    if (robot.tick && (++ticks % 1 === 0)) await robot.tick(signal);
    check();
  };
  const __hl = async (id) => {
    check();
    onHighlight?.(id);
    if (highlightDelayMs) await robot.sleep(highlightDelayMs, signal);
  };
  const __fine = async () => { throw new EndSignal(); };

  let fn;
  try {
    fn = new AsyncFunction('robot', '__hl', '__tick', '__fine', code);
  } catch (e) {
    return { stop() {}, done: Promise.resolve({ reason: 'errore', error: 'Il programma ha un errore: ' + e.message }) };
  }

  const done = (async () => {
    try {
      await fn(proxy, __hl, __tick, __fine);
      return { reason: 'fine' };
    } catch (e) {
      if (e instanceof EndSignal) return { reason: 'fine' };
      if (e instanceof StopSignal || e?.name === 'StopSignal') return { reason: 'fermato' };
      return { reason: 'errore', error: e?.message ?? String(e) };
    } finally {
      onHighlight?.(null);
      // A programma finito i motori si fermano: niente macchinina che corre da sola.
      try { await robot.stop(); } catch { /* macchinina scollegata */ }
    }
  })();

  return { stop: () => ac.abort(), done };
}

/**
 * Fa girare il programma nel simulatore "al massimo della velocità" (per le verifiche):
 * il tempo simulato avanza solo quando il programma aspetta. Limite: `limitMs` simulati.
 */
export async function runFast(code, simRobot, limitMs) {
  const run = runProgram(code, simRobot);
  let finished = null;
  run.done.then(r => { finished = r; });
  const yieldNow = () => new Promise(r => { const ch = new MessageChannel(); ch.port1.onmessage = () => r(); ch.port2.postMessage(0); });
  await yieldNow();
  let steps = 0;
  while (!finished && simRobot.world.t < limitMs) {
    const woke = simRobot.advance();
    if (woke || ++steps % 500 === 0) await yieldNow();
  }
  let timedOut = false;
  if (!finished) { timedOut = true; run.stop(); simRobot.cancelAll(); }
  // lascia completare lo stop finale
  for (let i = 0; i < 50 && !finished; i++) { simRobot.advance(); await yieldNow(); }
  const result = await Promise.race([run.done, new Promise(r => setTimeout(() => r({ reason: 'fermato' }), 500))]);
  return { ...result, timedOut };
}

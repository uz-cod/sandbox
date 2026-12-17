// «Telecomando»: si guida la macchinina vera tenendo premuti i tasti (o le frecce della
// tastiera) mentre si guarda la camera. Si lascia il tasto → la macchinina si ferma.
// Ogni comando passa da RealRobot, quindi vale la stessa taratura dei blocchi.

import { RealRobot } from './real.js';

const SPEEDS = [['piano', 80], ['normale', 120], ['veloce', 180], ['massima', 255]];
const COLORS = [['rosso', '#E53935'], ['verde', '#2E9E44'], ['blu', '#2F5BEA'], ['giallo', '#F2B705'], ['viola', '#8E3BEA'], ['bianco', '#FFFFFF']];
// Direzioni del pad: [riga, colonna] → azione. Le curve in avanti usano le due ruote a velocità diverse.
const PAD = [
  ['curva-sx', '↖', 'Curva a sinistra'], ['avanti', '▲', 'Avanti'], ['curva-dx', '↗', 'Curva a destra'],
  ['sinistra', '⟲', 'Ruota a sinistra'], ['stop', '■', 'Ferma'], ['destra', '⟳', 'Ruota a destra'],
  [null], ['indietro', '▼', 'Indietro'], [null],
];
const KEYS = { ArrowUp: 'su', KeyW: 'su', ArrowDown: 'giu', KeyS: 'giu', ArrowLeft: 'sx', KeyA: 'sx', ArrowRight: 'dx', KeyD: 'dx' };
const BRAKE_CM = 15;

export function createTelecomando(root, { bridge, calib, attachCamera, detachCamera, onError }) {
  root.innerHTML = `
    <section class="card tele-stage">
      <div class="tele-view">
        <div class="camera tele-cam" id="tele-cam"></div>
        <div class="tele-hud"><span id="tele-dist" class="tele-dist">– cm</span><span id="tele-warn" class="tele-warn" hidden>Attento: ostacolo!</span></div>
      </div>
      <p class="small muted tele-help">Tieni premuto un tasto per muoverti, lascialo per fermarti. Con la tastiera: <b>frecce</b> o <b>W A S D</b>
        (anche due insieme, es. ▲+◀ per curvare), <b>Q</b>/<b>E</b> girano la testa, <b>spazio</b> ferma.</p>
    </section>
    <aside class="card tele-side">
      <div class="tele-pad" id="tele-pad">${PAD.map(([a, s, t]) => a
        ? `<button type="button" class="tele-key ${a === 'stop' ? 'stop' : ''}" data-act="${a}" title="${t}" aria-label="${t}">${s}</button>`
        : '<span></span>').join('')}</div>
      <div><h3>Velocità</h3><div class="tele-seg" id="tele-speed">${SPEEDS.map(([n, v]) =>
        `<button type="button" data-v="${v}" class="${v === 120 ? 'on' : ''}">${n}<small>${v}</small></button>`).join('')}</div></div>
      <div><h3>Testa</h3><div class="row tele-head">
        <button type="button" class="btn line" data-head="150">◀ sinistra</button>
        <button type="button" class="btn line" data-head="90">dritta</button>
        <button type="button" class="btn line" data-head="30">destra ▶</button></div></div>
      <div><h3>Luce</h3><div class="row tele-lights">${COLORS.map(([n, c]) =>
        `<button type="button" class="swatch" data-col="${n}" title="${n}" aria-label="luce ${n}" style="background:${c}"></button>`).join('')}
        <button type="button" class="btn line" data-col="spegni">spegni</button></div></div>
      <label class="tele-brake"><input type="checkbox" id="tele-brake" checked> <span><b>Frenata automatica</b><br>
        <span class="small muted">Se davanti c’è qualcosa a meno di ${BRAKE_CM} cm non va avanti: la decide il sensore a ultrasuoni, non tu. È un pezzetto di automazione!</span></span></label>
      <p class="small" id="tele-note"></p>
    </aside>`;

  const $ = (s) => root.querySelector(s);
  let robot = null;
  let active = false;
  let speed = 120;
  let head = 90;
  let drive = 'stop';          // azione di moto in corso
  let queue = Promise.resolve();
  let poll = null;
  let lastDist = null;
  const held = new Set();      // tasti della tastiera premuti

  const enqueue = (fn) => { queue = queue.then(fn).catch((e) => onError?.(e)); return queue; };

  function apply(action) {
    if (action === drive) return;
    // Frenata automatica: niente avanti se l'ostacolo è vicino.
    if (isForward(action) && brakeOn() && lastDist != null && lastDist > 0 && lastDist < BRAKE_CM) { flashWarn(); action = 'stop'; }
    drive = action;
    for (const b of root.querySelectorAll('.tele-key')) b.classList.toggle('on', b.dataset.act === action && action !== 'stop');
    if (!robot) return;
    const r = robot, v = speed, slow = Math.round(v * 0.45);
    enqueue(() => {
      switch (action) {
        case 'avanti': case 'indietro': case 'sinistra': case 'destra': return r.move(action, v);
        case 'curva-sx': return r.wheels(slow, v);
        case 'curva-dx': return r.wheels(v, slow);
        default: return r.stop();
      }
    });
  }
  const isForward = (a) => a === 'avanti' || a === 'curva-sx' || a === 'curva-dx';
  const brakeOn = () => $('#tele-brake').checked;
  function flashWarn() { $('#tele-warn').hidden = false; clearTimeout(flashWarn.h); flashWarn.h = setTimeout(() => { $('#tele-warn').hidden = true; }, 1500); }

  function fromKeys() {
    const su = held.has('su'), giu = held.has('giu'), sx = held.has('sx'), dx = held.has('dx');
    if (su && sx) return 'curva-sx';
    if (su && dx) return 'curva-dx';
    if (su) return 'avanti';
    if (giu) return 'indietro';
    if (sx) return 'sinistra';
    if (dx) return 'destra';
    return 'stop';
  }

  // ---- pad con mouse / dito: premi e tieni premuto
  for (const b of root.querySelectorAll('.tele-key')) {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); apply(b.dataset.act); });
    const release = () => apply('stop');
    b.addEventListener('pointerup', release);
    b.addEventListener('pointercancel', release);
    b.addEventListener('lostpointercapture', release);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
  $('#tele-speed').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-v]');
    if (!b) return;
    speed = Number(b.dataset.v);
    for (const x of $('#tele-speed').children) x.classList.toggle('on', x === b);
    if (drive !== 'stop') { const a = drive; drive = null; apply(a); }   // vale subito
    b.blur();
  });
  const setHead = (a) => {
    head = Math.max(0, Math.min(180, a));
    if (robot) { const r = robot; enqueue(() => r.head(head)); }
  };
  root.querySelectorAll('[data-head]').forEach(b => b.onclick = () => { setHead(Number(b.dataset.head)); b.blur(); });
  root.querySelectorAll('[data-col]').forEach(b => b.onclick = () => {
    if (robot) { const r = robot; enqueue(() => (b.dataset.col === 'spegni' ? r.lightOff() : r.light(b.dataset.col))); }
    b.blur();
  });

  // ---- tastiera
  function onKey(e) {
    if (!active || e.target.closest?.('input, textarea, select')) return;
    if (e.code === 'Space') { e.preventDefault(); if (e.type === 'keydown') { held.clear(); apply('stop'); } return; }
    if (e.type === 'keydown' && (e.code === 'KeyQ' || e.code === 'KeyE')) { if (!e.repeat) setHead(head + (e.code === 'KeyQ' ? 30 : -30)); return; }
    const k = KEYS[e.code];
    if (!k) return;
    e.preventDefault();
    if (e.type === 'keydown') held.add(k); else held.delete(k);
    apply(fromKeys());
  }
  // Se la finestra perde il fuoco mentre si tiene premuto, i keyup non arrivano: meglio fermarsi.
  function onBlur() { held.clear(); apply('stop'); }
  function onVisibility() { if (document.hidden) onBlur(); }

  // ---- distanza: letta di continuo (N:21 non interrompe il moto)
  async function readDistance() {
    if (!robot) return;
    try {
      const d = await robot.distance();
      lastDist = d;
      $('#tele-dist').textContent = d > 0 ? `${d} cm` : '– cm';
      $('#tele-dist').classList.toggle('near', d > 0 && d < 30);
      if (isForward(drive) && brakeOn() && d > 0 && d < BRAKE_CM) { flashWarn(); drive = null; apply('stop'); }
    } catch { /* scollegata: lo dice la barra in alto */ }
  }

  function refresh() {
    const ok = bridge.connected;
    root.classList.toggle('off', !ok);
    $('#tele-note').textContent = ok ? '' : 'Il telecomando guida la macchinina vera: accendila e collega il PC al suo Wi-Fi (ELEGOO-…).';
    if (ok && !robot && active) start();
    if (!ok && robot) { robot = null; clearInterval(poll); poll = null; }
    attachCamera($('#tele-cam'), ok);
  }

  async function start() {
    robot = new RealRobot(bridge, calib());
    drive = 'stop'; head = 90; lastDist = null;
    const r = robot;
    enqueue(() => r.reset());
    clearInterval(poll);
    let reading = false;   // una lettura alla volta, anche se la macchinina risponde lenta
    poll = setInterval(() => {
      if (robot !== r || reading) return;
      reading = true;
      enqueue(readDistance).finally(() => { reading = false; });
    }, 350);
  }

  return {
    async show() {
      active = true;
      window.addEventListener('keydown', onKey);
      window.addEventListener('keyup', onKey);
      window.addEventListener('blur', onBlur);
      document.addEventListener('visibilitychange', onVisibility);
      refresh();
    },
    refresh,
    /** Uscita dal telecomando: tutto fermo, testa dritta. */
    async hide() {
      if (!active) return;
      active = false;
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKey);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      held.clear();
      clearInterval(poll); poll = null;
      const r = robot;
      robot = null;
      drive = 'stop';
      if (r && bridge.connected) { try { await enqueue(() => r.reset()); } catch { /* */ } }
      detachCamera($('#tele-cam'));
    },
  };
}

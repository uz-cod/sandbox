// UZ Soccer: phone vibration on the big moments.
//
// The C# match raises Haptic flags (Haptics.cs) at the moments worth a buzz, from the human side's
// point of view; here they become navigator.vibrate patterns (milliseconds on, off, on...). Only one
// pattern plays at a time: a stronger moment (a goal) cuts in over a weaker one (a tackle), never the
// other way round. Android only: iPhone Safari has no Vibration API, and a PC has nothing to shake.
//
// ?haptics opens a test bench instead of the game: a button per moment, with its pattern editable,
// to tune them by feel on the phone.

export const HAPTIC = { GoalFor: 1, GoalAgainst: 2, Post: 4, Save: 8, Tackle: 16, Flair: 32, Boom: 64, Win: 128, Miss: 256 };

/** In priority order: the first flag set in a tick wins. */
export const PATTERNS = [
  { key: 'GoalFor', it: 'GOL TUO', pattern: [80, 60, 80, 60, 250] },
  { key: 'Win', it: 'VITTORIA (FISCHIO FINALE)', pattern: [60, 80, 60, 80, 60, 80, 300] },
  { key: 'GoalAgainst', it: 'GOL SUBITO', pattern: [150] },
  { key: 'Boom', it: 'ROSSO / PALLA ESPLOSA', pattern: [200] },
  { key: 'Miss', it: 'RIGORE SBAGLIATO', pattern: [150] },
  { key: 'Post', it: 'PALO / TRAVERSA', pattern: [40, 30, 40] },
  { key: 'Flair', it: "COLPO D'AUTORE", pattern: [30, 40, 120] },
  { key: 'Save', it: 'PARATA TUA', pattern: [60] },
  { key: 'Tackle', it: 'CONTRASTO VINTO', pattern: [25] },
];

const TUNED_KEY = 'uzsoccer.haptics';   // patterns tuned on the test bench, if any
let busyUntil = 0, busyRank = 99;

export const canVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

function loadTuned() {
  try {
    const t = JSON.parse(localStorage.getItem(TUNED_KEY) || 'null');
    if (!t) return;
    for (const p of PATTERNS) if (Array.isArray(t[p.key])) p.pattern = t[p.key].map(Number).filter(n => n >= 0 && n <= 2000);
  } catch { /* a broken save: keep the defaults */ }
}
loadTuned();

function play(rank) {
  const p = PATTERNS[rank], now = performance.now();
  if (now < busyUntil && rank > busyRank) return;   // something bigger is still buzzing
  try { navigator.vibrate(p.pattern); } catch { return; }
  busyRank = rank;
  busyUntil = now + p.pattern.reduce((a, b) => a + b, 0);
}

/** One frame's Haptic flags: buzz the most important one (if vibration is on and possible). */
export function buzz(flags) {
  if (!flags || !canVibrate()) return;
  const rank = PATTERNS.findIndex(p => flags & HAPTIC[p.key]);
  if (rank >= 0) play(rank);
}

// ---------------------------------------------------------------- ?haptics test bench

export function showHapticsLab() {
  const app = document.getElementById('app');
  if (app) app.style.display = 'none';
  const root = document.createElement('div');
  root.style.cssText = 'position:fixed;inset:0;overflow:auto;background:#0d1420;color:#fff;font:15px monospace;padding:14px;z-index:10';
  const ok = canVibrate();
  root.innerHTML = `
    <div style="font-size:20px;color:#ffe14d;margin-bottom:4px">UZ SOCCER - PROVA VIBRAZIONI</div>
    <div style="color:${ok ? '#3ddc5a' : '#ff6b5a'};margin-bottom:10px">${ok ? 'Vibrazione disponibile su questo dispositivo.' : 'Questo dispositivo/browser NON supporta la vibrazione (iPhone, PC).'}</div>
    <div style="color:#aab;margin-bottom:12px">Tocca un momento per sentirlo. I numeri sono millisecondi: vibra, pausa, vibra... Modificali e ritocca per provare: restano salvati e il gioco usa i tuoi.</div>
    <div id="hl-rows"></div>
    <div style="margin-top:14px;display:flex;gap:10px;flex-wrap:wrap">
      <button id="hl-seq">SEQUENZA PARTITA</button>
      <button id="hl-reset">RIPRISTINA DEFAULT</button>
      <button id="hl-play">GIOCA &gt;</button>
    </div>
    <pre id="hl-out" style="margin-top:12px;color:#8b98a9;white-space:pre-wrap"></pre>`;
  document.body.appendChild(root);
  const style = document.createElement('style');
  style.textContent = '#hl-rows button,#hl-seq,#hl-reset,#hl-play{font:15px monospace;padding:12px 14px;border:0;border-radius:6px;background:#1d3557;color:#fff}'
    + '#hl-play{background:#2a9d3f}#hl-rows input{font:15px monospace;width:12em;padding:10px;margin-left:8px;background:#20242e;color:#ffe14d;border:1px solid #3a4656;border-radius:6px}';
  document.head.appendChild(style);

  const rows = root.querySelector('#hl-rows'), out = root.querySelector('#hl-out');
  const save = () => {
    const t = Object.fromEntries(PATTERNS.map(p => [p.key, p.pattern]));
    try { localStorage.setItem(TUNED_KEY, JSON.stringify(t)); } catch { /* not saved */ }
    out.textContent = PATTERNS.map(p => `${p.it.padEnd(26)} ${p.pattern.join(', ')}`).join('\n');
  };
  const render = () => {
    rows.innerHTML = '';
    PATTERNS.forEach((p, rank) => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;margin:6px 0';
      const b = document.createElement('button');
      b.textContent = p.it;
      b.style.minWidth = '15em';
      const inp = document.createElement('input');
      inp.value = p.pattern.join(', ');
      inp.inputMode = 'numeric';
      inp.onchange = () => {
        const v = inp.value.split(/[^0-9]+/).filter(Boolean).map(Number).filter(n => n <= 2000);
        if (v.length) { p.pattern = v; save(); }
        inp.value = p.pattern.join(', ');
      };
      b.onclick = () => { inp.onchange(); busyUntil = 0; play(rank); };
      row.append(b, inp);
      rows.appendChild(row);
    });
    save();
  };
  render();
  // A little match in a few seconds: tackle, save, post, showpiece, goal.
  root.querySelector('#hl-seq').onclick = () => {
    const seq = [['Tackle', 0], ['Save', 900], ['Post', 1800], ['Flair', 2900], ['GoalFor', 3600], ['Win', 5200]];
    for (const [k, t] of seq) setTimeout(() => { busyUntil = 0; play(PATTERNS.findIndex(p => p.key === k)); }, t);
  };
  root.querySelector('#hl-reset').onclick = () => {
    try { localStorage.removeItem(TUNED_KEY); } catch { /* ignore */ }
    location.reload();
  };
  root.querySelector('#hl-play').onclick = () => { location.href = 'index.html'; };
}

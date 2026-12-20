// RoboLuki — collega schermate, editor Blockly, simulatore, macchinina vera, missioni e progetti.
/* global Blockly */

import { defineBlocks, makeTheme, TOOLBOX, START_WORKSPACE, compile, usedBlockTypes, LIGHT_COLORS } from './blocks.js';
import { SimWorld, SimRobot, FREE_SCENES, drawWorld, STEP_MS } from './sim.js';
import { Bridge, RealRobot } from './real.js';
import { runProgram, runFast } from './runtime.js';
import { MISSIONS, missionById, SKILLS } from './missions.js';
import { toArduino, highlightCpp } from './arduino.js';
import { SCHEDE } from './schede.js';
import { Plotter } from './plot.js';
import { createLab, PARTS, SCHEDA_TO_PART } from './laboratorio.js';
import { ACTS, runDemo } from './demo.js';
import { ESEMPI } from './esempi.js';
import { createTelecomando } from './telecomando.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// ------------------------------------------------------------------ Dati (salvati dal programma sul PC)

const api = {
  async doc(name) { const r = await fetch(`/api/doc/${name}`); return r.status === 200 ? r.json() : null; },
  async saveDoc(name, doc) { await fetch(`/api/doc/${name}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(doc) }); },
  async projects() { return (await fetch('/api/projects')).json(); },
  async project(id) { const r = await fetch(`/api/projects/${id}`); return r.ok ? r.json() : null; },
  async saveProject(id, doc) { await fetch(`/api/projects/${id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(doc) }); },
  async deleteProject(id) { await fetch(`/api/projects/${id}`, { method: 'DELETE' }); },
  async info() { return (await fetch('/api/info')).json(); },
};

const DEFAULT_PROFILE = { nome: '', taratura: { msPerDeg: 3, turnSpeed: 150, minSpeed: 70, swapLR: false }, sbloccate: [] };
const state = {
  profile: structuredClone(DEFAULT_PROFILE),
  progress: { completate: {}, lavoro: {}, tentativi: {}, scoperti: [] },
  screen: 'home',
  editor: null,        // { kind: 'missione', mission } | { kind: 'libera', project }
  runMode: 'sim',
  run: null,           // esecuzione in corso
  sceneIndex: 0, sceneKey: 'stanza',
  world: null, simRobot: null,
  info: null,
};

const saveProfile = () => api.saveDoc('profilo', state.profile);
const saveProgress = debounce(() => api.saveDoc('missioni', state.progress), 400);

function debounce(fn, ms) { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; }

// ------------------------------------------------------------------ Missioni: chi è sbloccata

const isDone = (id) => !!state.progress.completate[id];
function currentMission() { return MISSIONS.find(m => !isDone(m.id)) ?? null; }
function isUnlocked(m) {
  if (isDone(m.id) || state.profile.sbloccate.includes(m.id)) return true;
  return currentMission()?.id === m.id;
}

// ------------------------------------------------------------------ Barra in alto

const bridge = new Bridge();
bridge.onStatus((connected, endpoint) => {
  $('#robot-status').classList.toggle('on', connected);
  $('#robot-status .label').textContent = connected ? `Macchinina collegata · ${endpoint.split(':')[0]}` : 'Macchinina non collegata';
  if (state.screen === 'demo') refreshDemo();
  if (state.screen === 'tele') tele.refresh();
  if (state.screen === 'editor') updateCamera();
});

function setHeader({ back = null, eyebrow = '', title = '', editableTitle = false, editor = false, libera = false, missione = false }) {
  $('#btn-back').hidden = !back;
  if (back) $('#back-label').textContent = back.label;
  $('#btn-back').onclick = back?.go ?? null;
  $('#title-block').hidden = !title;
  $('#title-eyebrow').textContent = eyebrow;
  $('#title-text').textContent = title;
  $('#title-text').classList.toggle('editable', editableTitle);
  $('#mode-switch').hidden = !editor;
  $('#run-tools').hidden = !editor;
  $('#btn-verify').hidden = !missione;
  $('#libera-tools').hidden = !libera;
}

function show(screen) {
  state.screen = screen;
  for (const s of ['home', 'missioni', 'lab', 'demo', 'tele', 'editor']) $(`#scr-${s}`).hidden = s !== screen;
  document.body.classList.toggle('in-editor', screen === 'editor');
  // Chiude gli stream delle schermate lasciate (vedi attachCamera).
  if (screen !== 'demo') detachCamera($('#demo-cam'));
  if (screen !== 'tele') detachCamera($('#tele-cam'));
  if (screen !== 'editor') detachCamera($('#camera-box'));
  if (screen === 'editor') requestAnimationFrame(() => Blockly.svgResize(workspace));
  if (screen === 'editor') updateCamera();
}

// ------------------------------------------------------------------ Home

async function goHome() {
  await stopRun();
  setHeader({});
  show('home');
  const nome = state.profile.nome;
  $('#hello-title').textContent = nome ? `Ciao ${nome}! Cosa facciamo oggi?` : 'Ciao! Cosa facciamo oggi?';
  const done = MISSIONS.filter(m => isDone(m.id)).length;
  $('#home-progress-label').textContent = `${done} di ${MISSIONS.length}`;
  $('#home-progress-bar').style.width = `${(done / MISSIONS.length) * 100}%`;
  const next = currentMission();
  $('#home-next-title').textContent = next ? `${MISSIONS.indexOf(next) + 1} · ${next.title}` : 'Tutte completate!';
  $('#home-next-concept').textContent = next ? next.concept : 'Sei un vero ingegnere.';
  const seen = state.progress.scoperti.length;
  $('#home-lab-label').textContent = `${seen} di ${PARTS.length}`;
  $('#home-lab-bar').style.width = `${(seen / PARTS.length) * 100}%`;

  const skills = new Set(MISSIONS.filter(m => isDone(m.id)).map(m => m.skill));
  $('#home-skills').innerHTML = Object.entries(SKILLS).map(([k, label]) =>
    `<span class="chip ${skills.has(k) ? 'ok' : 'todo'}">${skills.has(k) ? '✓ ' : ''}${esc(label)}</span>`).join('');

  const projects = (await api.projects()).slice(0, 4);
  $('#home-projects').innerHTML = projects.length
    ? projects.map(p => `<button class="proj" data-id="${esc(p.id)}"><span class="sq"></span><b>${esc(p.nome)}</b><span class="muted small">${when(p.modificato)}</span></button>`).join('')
    : '<span class="muted small">Ancora nessun progetto: creane uno!</span>';
  $$('#home-projects .proj').forEach(b => b.onclick = () => openProject(b.dataset.id));
}

function when(iso) {
  const d = new Date(iso), today = new Date();
  const days = Math.floor((today.setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 86400000);
  if (days === 0) return 'oggi';
  if (days === 1) return 'ieri';
  return d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}

// ------------------------------------------------------------------ Mappa missioni

async function goMissions() {
  await stopRun();
  setHeader({ back: { label: 'Home', go: goHome }, title: 'Missioni', eyebrow: `${MISSIONS.filter(m => isDone(m.id)).length} DI ${MISSIONS.length} COMPLETATE` });
  show('missioni');
  const cur = currentMission();
  $('#mission-grid').innerHTML = MISSIONS.map((m, i) => {
    const done = isDone(m.id), current = cur?.id === m.id, open = isUnlocked(m);
    const cls = done ? '' : current ? 'current' : open ? 'current' : 'locked';
    const right = done ? '<span class="check" aria-label="Superata">✓</span>' : current ? '<span class="badge-now">ORA</span>'
      : open ? '<span class="badge-now">SBLOCCATA</span>' : '<span aria-label="Bloccata">🔒︎</span>';
    const foot = done ? 'Superata · riapri' : open ? 'Inizia ›' : 'Supera la precedente per sbloccarla';
    return `<button class="mcard ${cls}" data-id="${m.id}" ${open ? '' : 'disabled'}>
      <span class="mhead"><span>Missione ${i + 1}</span>${right}</span>
      <span class="mtitle">${esc(m.title)}</span><span class="mconcept">${esc(m.concept)}</span><span class="mfoot">${foot}</span></button>`;
  }).join('');
  $$('#mission-grid .mcard').forEach(b => { if (!b.disabled) b.onclick = () => openMission(missionById(b.dataset.id)); });
}

// ------------------------------------------------------------------ Editor Blockly

defineBlocks();
const workspace = Blockly.inject('blockly', {
  toolbox: TOOLBOX, theme: makeTheme(), renderer: 'zelos', media: 'lib/blockly/media/',
  zoom: { controls: true, wheel: true, startScale: 0.8, maxScale: 2, minScale: 0.4 },
  trashcan: true, move: { scrollbars: true, drag: true, wheel: false },
  grid: { spacing: 24, length: 2, colour: '#D5DBE4', snap: false },
});
let loading = false;

function loadWorkspace(json) {
  loading = true;
  workspace.clear();
  try { Blockly.serialization.workspaces.load(json ?? START_WORKSPACE, workspace); }
  catch { Blockly.serialization.workspaces.load(START_WORKSPACE, workspace); }
  loading = false;
  // Mostra l'inizio del programma (il blocco «Avvia» in alto a sinistra), non il centro.
  const hat = workspace.getTopBlocks(true).find(bl => bl.type === 'rl_avvio');
  if (hat) {
    const xy = hat.getRelativeToSurfaceXY(), s = workspace.scale;
    workspace.scroll(30 - xy.x * s, 30 - xy.y * s);
  } else workspace.scrollCenter();
  refreshArduino();
}
const saveWorkspace = () => Blockly.serialization.workspaces.save(workspace);

const autosave = debounce(async () => {
  const ed = state.editor;
  if (!ed) return;
  if (ed.kind === 'missione') {
    state.progress.lavoro[ed.mission.id] = saveWorkspace();
    saveProgress();
  } else {
    ed.project.workspace = saveWorkspace();
    ed.project.scena = state.sceneKey;
    await api.saveProject(ed.project.id, ed.project);
    $('#title-eyebrow').textContent = 'LIBERA · salvato';
  }
}, 1200);

workspace.addChangeListener((e) => {
  if (loading || e.isUiEvent) return;
  autosave();
  refreshArduino();
});

const refreshArduino = debounce(() => {
  if ($('[data-panel="codice"]').hidden) return;
  $('#arduino-code').innerHTML = highlightCpp(toArduino(workspace));
}, 250);

// ------------------------------------------------------------------ Simulatore visibile

const simCanvas = $('#sim-canvas');
const simCtx = simCanvas.getContext('2d');
const plotter = new Plotter($('#plot-canvas'));

function currentScenes() {
  const ed = state.editor;
  if (ed?.kind === 'missione') return ed.mission.scenarios();
  return [FREE_SCENES[state.sceneKey]()];
}

function resetWorld() {
  const scenes = currentScenes();
  const scene = scenes[Math.min(state.sceneIndex, scenes.length - 1)];
  state.world = new SimWorld(scene);
  state.simRobot = new SimRobot(state.world, { calib: state.profile.taratura });
  state.simRobot.onEvent(onRobotEvent);
  plotter.clear();
  drawSim();
}

function fillSceneSelect() {
  const sel = $('#scene-select');
  if (state.editor?.kind === 'missione') {
    const n = state.editor.mission.scenarios().length;
    sel.innerHTML = Array.from({ length: n }, (_, i) => `<option value="${i}">Percorso ${i + 1}</option>`).join('');
    sel.value = String(state.sceneIndex);
  } else {
    sel.innerHTML = Object.entries(FREE_SCENES).map(([k, f]) => `<option value="${k}">${esc(f().name)}</option>`).join('');
    sel.value = state.sceneKey;
  }
}
$('#scene-select').onchange = async (e) => {
  await stopRun();
  if (state.editor?.kind === 'missione') state.sceneIndex = Number(e.target.value);
  else { state.sceneKey = e.target.value; autosave(); }
  resetWorld();
};

function drawSim() {
  if (!state.world) return;
  drawWorld(simCtx, state.world);
  const w = state.world;
  $('#sim-info').textContent = `${(w.t / 1000).toFixed(1)} s · ${Math.round(w.traveled)} cm` + (w.collisions ? ` · urti: ${w.collisions}` : '');
  if (state.runMode === 'sim') {
    showSensors(w.distance(), w.lineValues(), [w.cmdL, w.cmdR], w.led?.rgb ?? null, w.led?.name);
  }
}

let lastFrame = 0, lastSample = 0;
function frame(ts) {
  const dt = Math.min(100, ts - (lastFrame || ts));
  lastFrame = ts;
  if (state.run?.mode === 'sim' && state.simRobot) {
    let todo = dt;
    while (todo >= STEP_MS) { state.simRobot.advance(); todo -= STEP_MS; }
    lastFrame -= todo; // il resto al prossimo fotogramma
    const w = state.world;
    if (w.t - lastSample >= 100) {
      lastSample = w.t;
      const lv = w.lineValues();
      plotter.push(w.t / 1000, { distance: w.distance(), line: lv });
    }
    drawSim();
    if ($('[data-panel="grafico"]').hidden === false) plotter.draw();
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ------------------------------------------------------------------ Pannello sensori e messaggi

function showSensors(dist, line, motors, rgb, ledName) {
  $('#s-dist').innerHTML = dist == null ? '–' : `${dist} <span style="font-size:14px">cm</span>`;
  $('#s-line').textContent = line ? line.join(' · ') : '–';
  $('#s-motors').textContent = motors ? motors.map(Math.round).join(' · ') : '0 · 0';
  const dot = rgb ? `<span class="led-dot" style="background:rgb(${rgb.join(',')})"></span>` : '<span class="led-dot"></span>';
  $('#s-led').innerHTML = dot + esc(ledName ?? (rgb ? 'accesa' : 'spenta'));
}

const realSensors = { dist: null, line: [null, null, null], motors: [0, 0], rgb: null };
function onRobotEvent(e) {
  if (e.type === 'print') log(e.text, 'me');
  if (state.runMode !== 'real') return;
  if (e.type === 'sensor') {
    if (e.distance != null) realSensors.dist = e.distance;
    if (e.line) realSensors.line[e.line[0]] = e.line[1];
    plotter.push(performance.now() / 1000, { distance: e.distance, line: e.line ? realSensors.line : null });
    plotter.draw();
  }
  if (e.type === 'motors') realSensors.motors = [e.l, e.r];
  if (e.type === 'led') realSensors.rgb = e.rgb.every(x => x === 0) ? null : e.rgb;
  showSensors(realSensors.dist, realSensors.line.map(v => v ?? '–'), realSensors.motors, realSensors.rgb);
}

function log(text, cls = '') {
  const box = $('#console-lines');
  const line = document.createElement('div');
  line.textContent = text;
  if (cls) line.className = cls;
  box.appendChild(line);
  while (box.children.length > 200) box.firstChild.remove();
  $('#console').scrollTop = $('#console').scrollHeight;
}
const clearLog = () => { $('#console-lines').innerHTML = ''; };

// ------------------------------------------------------------------ Avvia / Ferma

$$('#mode-switch button').forEach(b => b.onclick = async () => {
  await stopRun();
  state.runMode = b.dataset.mode;
  $$('#mode-switch button').forEach(x => x.classList.toggle('on', x === b));
  if (state.runMode === 'real' && !bridge.connected) log('La macchinina non è collegata: accendila e collega il PC al Wi-Fi ELEGOO-…', 'err');
  updateCamera();
  if (state.runMode === 'sim') drawSim();
});

let realRobot = null;
async function startRun() {
  await stopRun();
  const c = compile(workspace);
  if (c.error) { log(c.error, 'err'); return; }
  clearLog();
  if (state.runMode === 'sim') {
    resetWorld();
    lastSample = 0;
    log(`▶ Avvio nel simulatore${state.editor?.kind === 'missione' ? ` (percorso ${state.sceneIndex + 1})` : ''}`);
    const run = runProgram(c.code, state.simRobot, { onHighlight: (id) => workspace.highlightBlock(id) });
    state.run = { ...run, mode: 'sim' };
    finishRun(run);
  } else {
    if (!bridge.connected) { log('La macchinina non è collegata: accendila e collega il PC al Wi-Fi ELEGOO-…', 'err'); return; }
    realRobot = new RealRobot(bridge, state.profile.taratura);
    realRobot.onEvent(onRobotEvent);
    plotter.clear();
    log('▶ Avvio sulla macchinina vera');
    try { await realRobot.reset(); }
    catch (e) { log(e.message ?? String(e), 'err'); return; }
    const run = runProgram(c.code, realRobot, { onHighlight: (id) => workspace.highlightBlock(id) });
    state.run = { ...run, mode: 'real' };
    finishRun(run);
  }
}

async function finishRun(run) {
  const r = await run.done;
  if (state.run?.done !== run.done) return;
  state.run = null;
  workspace.highlightBlock(null);
  if (r.reason === 'fine') log('■ Programma finito', 'ok');
  else if (r.reason === 'fermato') log('■ Programma fermato');
  else log('⚠ ' + r.error, 'err');
  drawSim();
}

async function stopRun() {
  await stopDemo();
  await tele.hide();
  const run = state.run;
  if (!run) return;
  run.stop();
  state.simRobot?.cancelAll();
  if (run.mode === 'real' && realRobot) { try { await realRobot.emergencyStop(); } catch { /* scollegata */ } }
  await Promise.race([run.done, new Promise(r => setTimeout(r, 800))]);
  state.run = null;
  workspace.highlightBlock(null);
}

$('#btn-run').onclick = startRun;
$('#btn-stop').onclick = async () => {
  const wasRunning = !!state.run;
  await stopRun();
  if (!wasRunning && state.runMode === 'real') { try { await bridge.send({ N: 100 }); } catch { /* */ } }
  if (state.runMode === 'sim') { resetWorld(); }
};

// ------------------------------------------------------------------ Schede a destra

$$('.tabs button').forEach(b => b.onclick = () => {
  $$('.tabs button').forEach(x => x.classList.toggle('on', x === b));
  $$('.tab-panel').forEach(p => p.hidden = p.dataset.panel !== b.dataset.tab);
  if (b.dataset.tab === 'codice') refreshArduino();
  if (b.dataset.tab === 'grafico') plotter.draw();
  updateCamera();
});

function updateCamera() {
  const visible = state.screen === 'editor' && !$('[data-panel="camera"]').hidden;
  attachCamera($('#camera-box'), visible && state.runMode === 'real' && bridge.connected,
    'La camera funziona solo con «Macchinina vera» scelto e la macchinina collegata.');
}

// ------------------------------------------------------------------ Aprire missioni e progetti

async function openEditor(editor) {
  await stopRun();
  state.editor = editor;
  state.sceneIndex = 0;
  clearLog();
  show('editor');
  fillSceneSelect();
  resetWorld();
  if (editor.kind === 'missione') {
    const m = editor.mission, n = MISSIONS.indexOf(m) + 1;
    setHeader({ back: { label: 'Missioni', go: goMissions }, eyebrow: `MISSIONE ${n}${isDone(m.id) ? ' · SUPERATA' : ''}`, title: m.title, editor: true, missione: true });
    $('#mission-card').hidden = false;
    $('#mc-text').textContent = m.text;
    $('#mc-goals').innerHTML = m.goals.map(g => `<li>${esc(g)}</li>`).join('');
    const sc = SCHEDE[m.scheda];
    $('#mc-scheda').hidden = !sc;
    if (sc) { $('#mc-scheda').textContent = sc.title + ' ›'; $('#mc-scheda').onclick = () => openScheda(m.scheda); }
    loadWorkspace(state.progress.lavoro[m.id] ?? state.progress.completate[m.id]?.workspace ?? START_WORKSPACE);
  } else {
    const p = editor.project;
    setHeader({ back: { label: 'Home', go: goHome }, eyebrow: 'LIBERA', title: p.nome, editableTitle: true, editor: true, libera: true });
    $('#mission-card').hidden = true;
    loadWorkspace(p.workspace ?? START_WORKSPACE);
  }
}

const openMission = (m) => openEditor({ kind: 'missione', mission: m });

async function openProject(id) {
  const p = await api.project(id);
  if (!p) return;
  p.id = id;
  state.sceneKey = FREE_SCENES[p.scena] ? p.scena : 'stanza';
  await openEditor({ kind: 'libera', project: p });
}

const newId = () => 'p-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

async function newProject(name = 'Nuovo progetto', workspaceJson = null, scena = 'stanza') {
  const id = newId();
  const p = { formato: 'roboluki', versione: 1, nome: name, workspace: workspaceJson ?? START_WORKSPACE, scena };
  await api.saveProject(id, p);
  await openProject(id);
}

$('#card-missioni').onclick = goMissions;
$('#card-lab').onclick = () => goLab();
$('#card-demo').onclick = () => goDemo();

// ------------------------------------------------------------------ Spettacolo

let demo = null;   // { ctrl, robot, done }

async function goDemo() {
  await stopRun();
  setHeader({ back: { label: 'Home', go: goHome }, eyebrow: 'SPETTACOLO', title: 'La macchinina dà spettacolo' });
  show('demo');
  setDemoAct(-1);
  $('#demo-say').textContent = 'Pronti per lo spettacolo?';
  $('#demo-info').textContent = '';
  refreshDemo();
}

function refreshDemo() {
  const ok = bridge.connected;
  $('#demo-start').disabled = !ok || !!demo;
  $('#demo-note').textContent = ok
    ? 'Metti la macchinina per terra con almeno un metro di spazio libero intorno. «Ferma» la blocca subito.'
    : 'Lo spettacolo lo fa la macchinina vera: accendila e collega il PC al suo Wi-Fi (ELEGOO-…).';
  attachCamera($('#demo-cam'), ok);
}

// ------------------------------------------------------------------ Camera
// Il video arriva da RoboLuki (/camera/stream), che tiene una sola connessione verso la camera.
// Sopra il video c'è una scritta di stato (da /api/camera/status) finché non arrivano immagini.

const cams = new Map();   // riquadro → { img, timer, retry }

function attachCamera(box, ok, offText = 'La camera si accende con la macchinina vera collegata.') {
  if (!(ok && state.info?.cameraUrl)) {
    detachCamera(box);
    box.innerHTML = `<span>${esc(offText)}</span>`;
    return;
  }
  if (cams.has(box)) return;
  box.innerHTML = '<img alt="Video in diretta dalla camera della macchinina"><span class="cam-msg">Collego la camera…</span>';
  box.classList.add('live');
  const img = box.querySelector('img'), msg = box.querySelector('.cam-msg');
  const cam = { img, timer: 0, retry: 0 };
  cams.set(box, cam);
  const load = () => { img.src = `${state.info.cameraUrl}?t=${Date.now()}`; };
  img.onerror = () => { if (cams.get(box) === cam) cam.retry = setTimeout(load, 2000); };   // es. RoboLuki riavviato
  load();
  const check = async () => {
    try {
      const st = await (await fetch('/api/camera/status')).json();
      if (cams.get(box) !== cam) return;
      const live = st.frameAgeMs != null && st.frameAgeMs < 2500;
      msg.hidden = live;
      if (!live) {
        msg.textContent = st.error
          ? `La camera non risponde (${st.error}). Controlla che l’interruttore sulla scheda sia su «Cam» e che l’app ELEGOO sul telefono sia chiusa. Nelle Impostazioni (l’ingranaggio in alto a destra) c’è «Prova la camera».`
          : 'Collego la camera…';
      }
    } catch { /* RoboLuki non risponde: ci riprova */ }
  };
  cam.timer = setInterval(check, 1000);
  check();
}

/** Toglie il video. Edge non sempre chiude uno stream MJPEG se l'immagine sparisce: si svuota prima src. */
function detachCamera(box) {
  const cam = cams.get(box);
  if (cam) {
    clearInterval(cam.timer);
    clearTimeout(cam.retry);
    cam.img.onerror = null;
    cam.img.removeAttribute('src');
    cam.img.src = 'data:,';
    cams.delete(box);
  }
  box.classList.remove('live');
  box.innerHTML = '';
}

// ------------------------------------------------------------------ Telecomando

const tele = createTelecomando($('#tele-root'), {
  bridge,
  calib: () => state.profile.taratura,
  attachCamera,
  detachCamera,
  onError: (e) => { const n = $('#tele-note'); if (n && bridge.connected) n.textContent = e?.message ?? String(e); },
});

async function goTele() {
  await stopRun();
  setHeader({ back: { label: 'Home', go: goHome }, eyebrow: 'TELECOMANDO', title: 'Guida tu la macchinina' });
  show('tele');
  await tele.show();
}
$('#card-tele').onclick = () => goTele();

function setDemoAct(i) {
  $('#demo-acts').innerHTML = ACTS.map((a, k) =>
    `<li class="${k === i ? 'now' : k < i ? 'done' : ''}"><b>${k + 1}. ${esc(a.title)}</b><span>Blocchi: ${esc(a.how)}</span></li>`).join('');
  if (i >= 0 && i < ACTS.length) $('#demo-say').textContent = ACTS[i].say;
}

function onDemoEvent(e) {
  if (e.type === 'led') {
    const [r, g, b] = e.rgb, on = r + g + b > 0;
    $('#demo-led').style.background = on ? `rgb(${r},${g},${b})` : '';
    $('#demo-led-txt').textContent = on ? `luce ${r}, ${g}, ${b}` : 'luce spenta';
  } else if (e.type === 'sensor' && e.distance !== undefined) {
    $('#demo-dist').textContent = `distanza: ${e.distance} cm`;
  }
}

$('#demo-start').onclick = async () => {
  if (demo || !bridge.connected) return;
  const robot = new RealRobot(bridge, state.profile.taratura);
  robot.onEvent(onDemoEvent);
  const ctrl = new AbortController();
  demo = { ctrl, robot };
  refreshDemo();
  demo.done = runDemo(robot, ctrl.signal, { onAct: setDemoAct, onInfo: (t) => { $('#demo-info').textContent = t; } })
    .then(() => { setDemoAct(ACTS.length); $('#demo-say').textContent = 'Fine dello spettacolo! Applausi!'; })
    .catch((e) => {
      if (ctrl.signal.aborted) { $('#demo-say').textContent = 'Spettacolo interrotto.'; return; }
      $('#demo-say').textContent = 'Ops, qualcosa non va.';
      $('#demo-info').textContent = e?.message ?? String(e);
    })
    .finally(() => { demo = null; if (state.screen === 'demo') refreshDemo(); });
};
$('#demo-stop').onclick = () => stopDemo();

async function stopDemo() {
  if (!demo) return;
  const d = demo;
  d.ctrl.abort();
  try { await d.robot.emergencyStop(); } catch { /* scollegata */ }
  await Promise.race([d.done, new Promise(r => setTimeout(r, 1000))]);
  try { await d.robot.head(90); } catch { /* */ }
}

// ------------------------------------------------------------------ Laboratorio «Come funziona la macchinina»

const lab = createLab($('#lab-root'), {
  visited: () => state.progress.scoperti,
  onVisit: (id) => { if (!state.progress.scoperti.includes(id)) { state.progress.scoperti.push(id); saveProgress(); } },
});

async function goLab(tab = 'pezzi', partId = null, back = { label: 'Home', go: goHome }) {
  await stopRun();
  setHeader({ back, eyebrow: 'LABORATORIO', title: 'Come funziona la macchinina' });
  show('lab');
  $('#scr-lab').scrollTop = 0;
  lab.show(tab, partId);
}
$('#btn-nuovo').onclick = () => askText('Nuovo progetto', 'Come lo chiami?', 'Il mio progetto', (name) => newProject(name));
$('#btn-importa').onclick = () => $('#file-input').click();
function openEsempi() {
  openModal('Esempi da cui partire', `
    <p class="muted">Ogni esempio si apre come <b>nuovo progetto</b>: guardalo, avvialo, poi cambialo come vuoi. Il foglietto giallo spiega cosa fa; i blocchi con il «?» hanno una spiegazione in più.</p>
    <div class="proj-list">${ESEMPI.map(e => `<button class="proj ex" data-ex="${e.id}"><span class="ex-ico">${e.icona}</span><span><b>${esc(e.nome)}</b><br><span class="muted small">${esc(e.descr)}</span></span></button>`).join('')}</div>`);
  $$('[data-ex]').forEach(b => b.onclick = async () => {
    const e = ESEMPI.find(x => x.id === b.dataset.ex);
    closeModal();
    await newProject(`${e.nome} (esempio)`, e.workspace(), e.scena);
  });
}
$('#btn-esempi').onclick = openEsempi;
$('#file-input').onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const doc = JSON.parse(await file.text());
    if (!doc.workspace) throw new Error();
    await newProject(doc.nome || file.name.replace(/\.[^.]+$/, ''), doc.workspace, doc.scena);
  } catch { alertBox('File non valido', 'Questo file non sembra un progetto di RoboLuki.'); }
};
$('#btn-esporta').onclick = () => {
  const p = state.editor?.project;
  if (!p) return;
  const doc = { formato: 'roboluki', versione: 1, nome: p.nome, scena: state.sceneKey, workspace: saveWorkspace() };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));
  a.download = `${p.nome.replace(/[\\/:*?"<>|]/g, '_')}.roboluki`;
  a.click();
  URL.revokeObjectURL(a.href);
};
$('#title-text').onclick = () => {
  const p = state.editor?.kind === 'libera' ? state.editor.project : null;
  if (!p) return;
  askText('Rinomina progetto', 'Nuovo nome', p.nome, async (name) => {
    p.nome = name; $('#title-text').textContent = name;
    await api.saveProject(p.id, { ...p, workspace: saveWorkspace() });
  });
};
$('#btn-progetti').onclick = async () => {
  const list = await api.projects();
  openModal('I miei progetti', `
    <div class="proj-list">${list.map(p => `<div class="row"><button class="proj" style="flex:1" data-open="${esc(p.id)}"><span class="sq"></span><b>${esc(p.nome)}</b><span class="muted small">${when(p.modificato)}</span></button>
    <button class="btn line" data-dup="${esc(p.id)}">Duplica</button><button class="btn danger" data-del="${esc(p.id)}">Elimina</button></div>`).join('') || '<span class="muted">Nessun progetto.</span>'}</div>
    <div class="row"><button class="btn dark" id="pm-new">+ Nuovo progetto</button><button class="btn line" id="pm-import">Apri da file…</button><button class="btn line" id="pm-ex">Esempi…</button></div>`);
  $$('[data-open]').forEach(b => b.onclick = () => { closeModal(); openProject(b.dataset.open); });
  $$('[data-dup]').forEach(b => b.onclick = async () => {
    const p = await api.project(b.dataset.dup);
    closeModal();
    await newProject(p.nome + ' (copia)', p.workspace, p.scena);
  });
  $$('[data-del]').forEach(b => b.onclick = () => confirmBox('Eliminare il progetto?', 'Il progetto va nel cestino di RoboLuki.', async () => {
    await api.deleteProject(b.dataset.del);
    if (state.editor?.project?.id === b.dataset.del) goHome(); else $('#btn-progetti').click();
  }));
  $('#pm-new').onclick = () => { closeModal(); $('#btn-nuovo').click(); };
  $('#pm-ex').onclick = () => { closeModal(); openEsempi(); };
  $('#pm-import').onclick = () => { closeModal(); $('#file-input').click(); };
};

// ------------------------------------------------------------------ Verifica della missione

$('#btn-verify').onclick = async () => {
  const m = state.editor?.mission;
  if (!m) return;
  await stopRun();
  const c = compile(workspace);
  if (c.error) { log(c.error, 'err'); return; }
  openModal('Verifica in corso…', '<p class="muted">Provo il tuo programma in tutti i percorsi…</p>');
  const results = [];
  for (const scene of m.scenarios()) {
    const world = new SimWorld(scene);
    const robot = new SimRobot(world, { calib: state.profile.taratura });
    const r = await runFast(c.code, robot, m.limitS * 1000);
    results.push({ ...r, world });
  }
  const used = usedBlockTypes(workspace);
  const ev = m.check(results, used);
  const err = results.find(r => r.reason === 'errore');
  if (err) ev.items.push({ ok: false, text: 'Il programma si è bloccato: ' + err.error });
  const passed = ev.items.every(i => i.ok);
  state.progress.tentativi[m.id] = (state.progress.tentativi[m.id] ?? 0) + (passed ? 0 : 1);
  let unlocked = null;
  if (passed && !isDone(m.id)) {
    state.progress.completate[m.id] = { quando: new Date().toISOString(), workspace: saveWorkspace() };
    unlocked = currentMission();
  } else if (passed) {
    state.progress.completate[m.id].workspace = saveWorkspace();
  }
  saveProgress();
  showVerifyResult(m, results, ev, passed, unlocked);
};

function showVerifyResult(m, results, ev, passed, unlocked) {
  const fails = state.progress.tentativi[m.id] ?? 0;
  const hintIdx = Math.min(m.hints.length, fails) - 1;
  const runOk = ev.runOk ?? results.map(() => passed);
  const okCount = runOk.filter(Boolean).length;
  const head = passed
    ? `<div class="result-head ok"><svg class="robo-face big" viewBox="0 0 120 120" aria-hidden="true"><use href="#robo"/></svg>
        <div style="flex:1 1 360px"><h3>Missione superata!</h3><p>Nuova abilità nel quaderno: <b>${esc(SKILLS[m.skill])}</b>.${unlocked ? ` Si è sbloccata la missione <b>${esc(unlocked.title)}</b>.` : ''} Ora prova anche sulla macchinina vera!</p></div>
        <div class="row" style="flex-direction:column;align-items:stretch">${unlocked ? '<button class="btn blue" id="vr-next">Prossima missione ›</button>' : '<button class="btn blue" id="vr-map">Torna alle missioni</button>'}<button class="btn line" id="vr-close">Resta qui</button></div></div>`
    : `<div class="result-head"><svg class="robo-face big" viewBox="0 0 120 120" aria-hidden="true"><use href="#robo"/></svg>
        <div style="flex:1 1 360px"><h3>${results.length > 1 && okCount > 0 ? `Quasi! ${okCount} percorsi su ${results.length}` : 'Non ancora…'}</h3><p>Guarda cosa non è andato e correggi i blocchi. Puoi rivedere ogni percorso nel simulatore.</p></div>
        <button class="btn blue" id="vr-close">Correggi i blocchi</button></div>`;
  const runs = results.map((r, i) => `<div class="run ${runOk[i] ? '' : 'bad'}"><div class="rhead"><span>Percorso ${i + 1}</span><span class="tag">${runOk[i] ? 'Ok' : 'Da rivedere'}</span></div>
      <canvas width="480" height="300" data-run="${i}"></canvas><span class="small">${esc(ev.perRun?.[i] ?? ev.notes?.[i] ?? '')}</span>
      <button class="btn line" data-replay="${i}">Rivedi nel simulatore</button></div>`).join('');
  const hint = !passed && hintIdx >= 0
    ? `<div class="hint"><b>Suggerimento:</b> ${esc(m.hints[hintIdx])}</div>`
    : (!passed ? '<div class="hint">Se riprovi e non va ancora, comparirà un suggerimento.</div>' : '');
  openModal(passed ? 'Verifica: superata' : 'Verifica: da rivedere', `${head}<div class="runs">${runs}</div>
    <div><b>Cosa ho controllato</b><ul class="checks">${ev.items.map(i => `<li class="${i.ok ? 'y' : 'n'}">${esc(i.text)}</li>`).join('')}</ul></div>${hint}`);
  $$('canvas[data-run]').forEach(cv => drawWorld(cv.getContext('2d'), results[Number(cv.dataset.run)].world, { beam: false }));
  $$('[data-replay]').forEach(b => b.onclick = async () => {
    closeModal();
    state.sceneIndex = Number(b.dataset.replay);
    $('#scene-select').value = String(state.sceneIndex);
    state.runMode = 'sim';
    $$('#mode-switch button').forEach(x => x.classList.toggle('on', x.dataset.mode === 'sim'));
    await startRun();
  });
  $('#vr-close')?.addEventListener('click', closeModal);
  $('#vr-next')?.addEventListener('click', () => { closeModal(); openMission(unlocked); });
  $('#vr-map')?.addEventListener('click', () => { closeModal(); goMissions(); });
}

// ------------------------------------------------------------------ Schede «Come funziona»

function openScheda(key) {
  const s = SCHEDE[key];
  const part = SCHEDA_TO_PART[key];
  openModal(s.title, `<div class="scheda">${s.svg}<div>${s.html}</div></div>${part ? '<button class="btn line scheda-lab" id="scheda-lab">Scopri tutto nel laboratorio «Come funziona» ›</button>' : ''}`);
  if (part) {
    const m = state.editor?.kind === 'missione' ? state.editor.mission : null;
    $('#scheda-lab').onclick = () => {
      closeModal();
      goLab('pezzi', part, m ? { label: 'Missione', go: () => openMission(m) } : { label: 'Home', go: goHome });
    };
  }
}

// ------------------------------------------------------------------ Modali

let modalLocked = false;
function openModal(title, html, { narrow = false, locked = false } = {}) {
  $('#modal-title').textContent = title;
  $('#modal-body').innerHTML = html;
  $('#modal .modal').classList.toggle('narrow', narrow);
  $('#modal-close').hidden = locked;
  modalLocked = locked;
  $('#modal').hidden = false;
}
function closeModal() { $('#modal').hidden = true; modalLocked = false; }
$('#modal-close').onclick = closeModal;
$('#modal').addEventListener('click', (e) => { if (e.target.id === 'modal' && !modalLocked) closeModal(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#modal').hidden && !modalLocked) closeModal(); });

function askText(title, label, value, onOk, { locked = false } = {}) {
  openModal(title, `<form id="ask-form" class="modal-body" style="padding:0"><label class="field">${esc(label)}<input id="ask-input" maxlength="40" required value="${esc(value)}"></label>
    <div class="row"><button class="btn blue" type="submit">Ok</button>${locked ? '' : '<button class="btn line" type="button" id="ask-cancel">Annulla</button>'}</div></form>`, { narrow: true, locked });
  const input = $('#ask-input');
  input.focus(); input.select();
  $('#ask-cancel')?.addEventListener('click', closeModal);
  $('#ask-form').onsubmit = (e) => { e.preventDefault(); const v = input.value.trim(); if (!v) return; closeModal(); onOk(v); };
}
function alertBox(title, text) {
  openModal(title, `<p>${esc(text)}</p><div class="row"><button class="btn blue" id="al-ok">Ok</button></div>`, { narrow: true });
  $('#al-ok').onclick = closeModal;
}
function confirmBox(title, text, onYes) {
  openModal(title, `<p>${esc(text)}</p><div class="row"><button class="btn danger" id="cf-yes">Sì</button><button class="btn line" id="cf-no">No</button></div>`, { narrow: true });
  $('#cf-yes').onclick = () => { closeModal(); onYes(); };
  $('#cf-no').onclick = closeModal;
}

// ------------------------------------------------------------------ Impostazioni
// Aperte a tutti (niente PIN): non ci sono dati delicati e Luca può guardare la taratura.

$('#btn-impostazioni').onclick = () => openImpostazioni();

function updateText(u) {
  if (!u) return '';
  const when = u.lastCheck ? ` (controllato alle ${new Date(u.lastCheck).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' })})` : '';
  switch (u.state) {
    case 'pronto': return `pronta la ${esc(u.newVersion)}: si installa quando chiudi RoboLuki${when}`;
    case 'download': return `scarico la ${esc(u.newVersion)}…`;
    case 'sviluppo': return 'non installata (sviluppo)';
    case 'offline': return `Internet non raggiungibile${when}: per aggiornare collega il PC al Wi-Fi di casa`;
    default: return u.lastCheck ? `nessun aggiornamento${when}` : 'controllo in corso…';
  }
}

async function openImpostazioni() {
  state.info = await api.info().catch(() => state.info);
  const t = state.profile.taratura, u = state.info?.update;
  const upd = updateText(u);
  openModal('Impostazioni', `
    <div class="row"><label class="field" style="flex:1">Nome<input id="pp-nome" value="${esc(state.profile.nome)}" maxlength="30"></label></div>
    <h2>Taratura della macchinina vera</h2>
    <div class="row">
      <label class="field">Millisecondi per grado<input id="pp-ms" type="number" step="0.1" min="1" max="40" value="${t.msPerDeg}"></label>
      <label class="field">Velocità di rotazione (0–255)<input id="pp-ts" type="number" min="60" max="255" value="${t.turnSpeed}"></label>
      <label class="field">Velocità minima di partenza (0–200)<input id="pp-min" type="number" min="0" max="200" value="${t.minSpeed ?? 70}"></label>
      <label class="field" style="flex-direction:row;align-items:center;gap:8px;margin-top:22px"><input id="pp-swap" type="checkbox" ${t.swapLR ? 'checked' : ''}>Scambia sinistra/destra (ruote)</label>
    </div>
    <div class="row"><button class="btn line" id="pp-test">Prova: gira di 360°</button><button class="btn line" id="pp-test90">Prova: gira di 90°</button><span class="small muted">Con la macchinina collegata, sul pavimento dove giocate (sul tappeto gira meno).</span></div>
    <div class="row" id="pp-giro" hidden><span class="small"><b>Quanto ha girato davvero?</b></span><span id="pp-giro-btns"></span><span class="small muted" id="pp-giro-out"></span></div>
    <div class="row"><button class="btn line" id="pp-slow">Prova: avanti alla velocità minima per 2 s</button><span class="small muted">Se ronza ma non parte, aumenta la velocità minima; se parte bene, puoi provare a diminuirla. I programmi non andranno mai più piano di così.</span></div>
    <h2>Camera</h2>
    <div class="row"><button class="btn line" id="pp-cam">Prova la camera</button><span class="small muted">Con la macchinina collegata: mostra cosa risponde a ogni indirizzo (finisce anche nel log).</span></div>
    <div id="pp-cam-out" class="small"></div>
    <h2>Missioni</h2>
    <div class="row"><label class="field">Sblocca fino alla missione<select id="pp-unlock">${MISSIONS.map((m, i) => `<option value="${i}">${i + 1} · ${esc(m.title)}</option>`).join('')}</select></label>
      <button class="btn line" id="pp-unlock-go" style="margin-top:22px">Sblocca</button>
      <button class="btn danger" id="pp-reset" style="margin-top:22px">Azzera i progressi</button></div>
    <p class="small muted">RoboLuki ${esc(state.info?.version ?? '')} · aggiornamenti: <span id="pp-upd">${upd}</span> · macchinina: ${esc(state.info?.robot?.endpoint ?? '')}
      <button class="linklike" id="pp-upd-check" type="button">Controlla adesso</button></p>
    <div class="row"><button class="btn blue" id="pp-save">Salva e chiudi</button></div>`);
  const read = () => ({
    msPerDeg: Math.max(1, Number($('#pp-ms').value) || 3),
    turnSpeed: Math.max(60, Math.min(255, Number($('#pp-ts').value) || 150)),
    minSpeed: Math.max(0, Math.min(200, Number($('#pp-min').value) || 0)),
    swapLR: $('#pp-swap').checked,
  });
  // Taratura guidata: dopo la prova si dice quanto ha girato e i ms/grado si correggono in proporzione
  // (la rotazione è a tempo: gradi fatti ∝ millisecondi).
  const tryTurn = async (btn, asked, choices) => {
    if (!bridge.connected) { btn.textContent = 'Macchinina non collegata'; return; }
    const r = new RealRobot(bridge, read());
    await r.turn('destra', asked);
    $('#pp-giro').hidden = false; $('#pp-giro-out').textContent = '';
    $('#pp-giro-btns').innerHTML = choices.map(([label, deg]) => `<button class="btn line" type="button" data-deg="${deg}">${label}</button>`).join(' ');
    $('#pp-giro-btns').querySelectorAll('button').forEach(b => b.onclick = () => {
      const done = Number(b.dataset.deg), old = read().msPerDeg;
      if (done === asked) { $('#pp-giro-out').textContent = 'Perfetto, la taratura va bene.'; return; }
      const nu = Math.max(1, Math.min(40, Math.round(old * asked / done * 10) / 10));
      $('#pp-ms').value = nu;
      $('#pp-giro-out').textContent = `Millisecondi per grado: ${old} → ${nu}. Riprova la prova per controllare, poi «Salva e chiudi».`;
    });
  };
  $('#pp-test').onclick = () => tryTurn($('#pp-test'), 360, [['mezzo giro', 180], ['¾ di giro', 270], ['un giro giusto', 360], ['un giro e ¼', 450], ['un giro e mezzo', 540], ['due giri', 720]]);
  $('#pp-test90').onclick = () => tryTurn($('#pp-test90'), 90, [['45°', 45], ['60°', 60], ['90° giusto', 90], ['120°', 120], ['135°', 135], ['180°', 180]]);
  $('#pp-slow').onclick = async () => {
    if (!bridge.connected) { $('#pp-slow').textContent = 'Macchinina non collegata'; return; }
    const r = new RealRobot(bridge, read());
    await r.move('avanti', 1); await r.sleep(2000); await r.stop();
  };
  $('#pp-upd-check').onclick = async () => {
    $('#pp-upd').textContent = 'controllo…';
    await fetch('/api/update/check', { method: 'POST' });
    // il controllo (ed eventuale download) prende qualche secondo: si aggiorna la scritta finché cambia
    for (let i = 0; i < 30; i++) {
      await new Promise(r => setTimeout(r, 1000));
      const info = await api.info().catch(() => null);
      if (!info || !$('#pp-upd')) return;
      state.info = info;
      $('#pp-upd').innerHTML = updateText(info.update);
      if (info.update.state !== 'download' && info.update.lastCheck && Date.now() - new Date(info.update.lastCheck) < 15000) break;
    }
  };
  $('#pp-cam').onclick = async () => {
    $('#pp-cam-out').textContent = 'Provo…';
    try {
      const res = await (await fetch('/api/camera/test')).json();
      const v = res.video;
      const video = v.running
        ? (v.frameAgeMs != null && v.frameAgeMs < 2500
          ? `<li class="y">Video in corso da <span class="mono">${esc(v.url)}</span>: ${v.fps} immagini al secondo (${Math.round(v.frameBytes / 1024)} KB l’una). Mentre il video è aperto quel server non si riprova.</li>`
          : `<li class="n">Video aperto ma senza immagini${v.error ? ': ' + esc(v.error) : ''}${v.head ? `<br><span class="mono small">${esc(v.head)}</span>` : ''}</li>`)
        : '';
      $('#pp-cam-out').innerHTML = '<ul class="checks">' + video + res.results.map(r => `<li class="${r.ok && r.jpeg ? 'y' : 'n'}"><span class="mono">${esc(r.url)}</span> → ${r.ok
        ? `HTTP ${r.status}, ${esc(r.type ?? '?')}, ${r.bytes} byte in ${r.ms} ms${r.jpeg ? ', contiene immagini JPEG' : ', <b>nessuna immagine JPEG</b>'}${!r.jpeg && r.head ? `<br><span class="mono small">${esc(r.head)}</span>` : ''}`
        : esc(r.error ?? `HTTP ${r.status}`)}</li>`).join('') + '</ul>';
    } catch (e) { $('#pp-cam-out').textContent = 'Errore: ' + e.message; }
  };
  $('#pp-unlock-go').onclick = async () => {
    const upTo = Number($('#pp-unlock').value);
    state.profile.sbloccate = MISSIONS.slice(0, upTo + 1).map(m => m.id);
    await saveProfile();
    $('#pp-unlock-go').textContent = 'Sbloccate ✓';
  };
  $('#pp-reset').onclick = () => confirmBox('Azzerare i progressi?', 'Le missioni superate tornano da fare. I progetti della modalità Libera restano.', async () => {
    state.progress = { completate: {}, lavoro: {}, tentativi: {}, scoperti: state.progress.scoperti ?? [] };
    state.profile.sbloccate = [];
    await api.saveDoc('missioni', state.progress); await saveProfile();
    goHome();
  });
  $('#pp-save').onclick = async () => {
    state.profile.nome = $('#pp-nome').value.trim() || state.profile.nome;
    state.profile.taratura = read();
    await saveProfile();
    closeModal();
    if (state.screen === 'home') goHome();
  };
}

// ------------------------------------------------------------------ Aggiornamenti

async function pollInfo() {
  try {
    state.info = await api.info();
    const u = state.info.update;
    const bar = $('#update-bar');
    bar.hidden = u?.state !== 'pronto';
    if (!bar.hidden) bar.textContent = `È pronta una nuova versione di RoboLuki (${u.newVersion}): chiudi e riapri il programma per usarla.`;
  } catch { /* RoboLuki in chiusura */ }
}

// ------------------------------------------------------------------ Avvio

window.addEventListener('resize', () => Blockly.svgResize(workspace));

(async function start() {
  const [profile, progress] = await Promise.all([api.doc('profilo'), api.doc('missioni')]);
  if (profile) state.profile = { ...structuredClone(DEFAULT_PROFILE), ...profile, taratura: { ...DEFAULT_PROFILE.taratura, ...profile.taratura } };
  delete state.profile.pin;   // il PIN delle versioni ≤ 0.1.9 non serve più: sparisce al prossimo salvataggio
  // Fino alla 0.1.10 il valore di partenza era 6 ms/grado: sulla macchinina vera faceva mezzo giro invece di 90°.
  // Chi non l'aveva mai cambiato (6 a velocità 150) passa al nuovo valore di partenza.
  if (state.profile.taratura.msPerDeg === 6 && state.profile.taratura.turnSpeed === 150) state.profile.taratura.msPerDeg = 3;
  if (progress) state.progress = { completate: {}, lavoro: {}, tentativi: {}, scoperti: [], ...progress };
  await pollInfo();
  setInterval(pollInfo, 120000);
  await goHome();
  if (!state.profile.nome) {
    askText('Benvenuto!', 'Ciao! Sono RoboLuki. Come ti chiami?', '', async (nome) => {
      state.profile.nome = nome; await saveProfile(); goHome();
    }, { locked: true });
  }
})();

// Per i test automatici.
window.__roboluki = { state, workspace, MISSIONS, compile, runFast, SimWorld, SimRobot, usedBlockTypes, loadWorkspace, LIGHT_COLORS };

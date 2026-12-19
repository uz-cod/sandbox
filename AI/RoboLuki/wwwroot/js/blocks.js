// Blocchi di RoboLuki: definizioni, toolbox, tema e generatore JavaScript (async).
/* global Blockly, javascript */

export const COLORS = {
  movimento: '#2F5FC4', testa: '#6A48C9', luci: '#9A6A00', sensori: '#12806F',
  controllo: '#B5560C', logica: '#4C7A2E', numeri: '#4A5568', variabili: '#B3365F',
  funzioni: '#7A3E9D', messaggi: '#3D4757',
};

// Colori della luce: nome mostrato → RGB inviato al LED WS2812.
export const LIGHT_COLORS = {
  rosso: [255, 0, 0], verde: [0, 255, 0], blu: [0, 0, 255], giallo: [255, 200, 0],
  arancione: [255, 100, 0], viola: [160, 0, 255], azzurro: [0, 200, 255], bianco: [255, 255, 255],
};

const num = (name, value) => ({ type: 'input_value', name, check: 'Number' });
const shadowNum = (v) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
/** Velocità che i motori reggono davvero: sotto ~70 ronzano senza partire. */
/** Velocità nel simulatore: cm al secondo per ogni unità di comando (0–255). 255 ≈ 64 cm/s. */
export const SPEED_CM_PER_UNIT = 0.25;
const cmS = (v) => Math.round(v * SPEED_CM_PER_UNIT);
// Nel menu anche i cm/s (del simulatore: sulla macchinina vera vanno misurati), per fare i conti tempo = distanza ÷ velocità.
export const SPEED_OPTIONS = [['piano', 80], ['normale', 120], ['veloce', 180], ['massima', 255]]
  // Il numero tra parentesi in fondo: se tutte le voci finissero con «cm/s», Blockly toglierebbe la parola
  // comune dal menu e la metterebbe dopo la freccetta («normale ≈ 30 ▾ cm/s»).
  .map(([name, v]) => [`${name} ≈ ${cmS(v)} cm/s (${v})`, String(v)]);
const shadowVel = (v = '120') => ({ shadow: { type: 'rl_vel', fields: { V: v } } });
const shadowVelRuota = (v) => ({ shadow: { type: 'rl_vel_ruota', fields: { V: v } } });

const DEFS = [
  // Controllo
  { type: 'rl_avvio', message0: 'quando premo ▶ Avvia', nextStatement: null, colour: COLORS.controllo,
    tooltip: 'Il programma parte da qui quando premi Avvia.' },
  { type: 'rl_aspetta', message0: 'aspetta %1 secondi', args0: [num('S')], previousStatement: null, nextStatement: null,
    colour: COLORS.controllo, inputsInline: true, tooltip: 'Aspetta prima di passare al blocco successivo.' },
  { type: 'rl_aspetta_finche', message0: 'aspetta finché %1', args0: [{ type: 'input_value', name: 'C', check: 'Boolean' }],
    previousStatement: null, nextStatement: null, colour: COLORS.controllo, tooltip: 'Aspetta finché la condizione diventa vera.' },
  { type: 'rl_per_sempre', message0: 'per sempre %1 %2', args0: [{ type: 'input_dummy' }, { type: 'input_statement', name: 'DO' }],
    previousStatement: null, colour: COLORS.controllo, tooltip: 'Ripete i blocchi dentro senza mai fermarsi.' },
  { type: 'rl_ferma_programma', message0: 'ferma il programma', previousStatement: null, colour: COLORS.controllo,
    tooltip: 'Ferma subito tutto il programma.' },

  // Movimento
  { type: 'rl_vai', message0: 'vai %1 a velocità %2', args0: [
      { type: 'field_dropdown', name: 'DIR', options: [['avanti', 'avanti'], ['indietro', 'indietro']] }, num('V')],
    previousStatement: null, nextStatement: null, colour: COLORS.movimento, inputsInline: true,
    tooltip: 'Parte e continua a muoversi finché non cambi comando. Velocità da 0 a 255.' },
  { type: 'rl_vai_per', message0: 'vai %1 per %2 secondi a velocità %3', args0: [
      { type: 'field_dropdown', name: 'DIR', options: [['avanti', 'avanti'], ['indietro', 'indietro']] }, num('S'), num('V')],
    previousStatement: null, nextStatement: null, colour: COLORS.movimento, inputsInline: true,
    tooltip: 'Si muove per un certo tempo e poi si ferma.' },
  { type: 'rl_gira', message0: 'gira a %1 di %2 gradi', args0: [
      { type: 'field_dropdown', name: 'DIR', options: [['sinistra', 'sinistra'], ['destra', 'destra']] }, num('G')],
    previousStatement: null, nextStatement: null, colour: COLORS.movimento, inputsInline: true,
    tooltip: 'Ruota sul posto di un certo angolo (90 = un quarto di giro).' },
  { type: 'rl_ruota', message0: 'ruota verso %1 a velocità %2', args0: [
      { type: 'field_dropdown', name: 'DIR', options: [['sinistra', 'sinistra'], ['destra', 'destra']] }, num('V')],
    previousStatement: null, nextStatement: null, colour: COLORS.movimento, inputsInline: true,
    tooltip: 'Ruota sul posto e continua finché non cambi comando.' },
  { type: 'rl_ruote', message0: 'ruote: sinistra %1 destra %2', args0: [num('L'), num('R')],
    previousStatement: null, nextStatement: null, colour: COLORS.movimento, inputsInline: true,
    tooltip: 'Velocità separate per le due ruote (solo in avanti, 0–255): con valori diversi la macchinina curva.' },
  { type: 'rl_ferma', message0: 'ferma i motori', previousStatement: null, nextStatement: null, colour: COLORS.movimento,
    tooltip: 'Ferma le ruote.' },

  // Testa
  { type: 'rl_testa', message0: 'gira la testa a %1', args0: [
      { type: 'field_dropdown', name: 'POS', options: [['sinistra', '150'], ['avanti', '90'], ['destra', '30']] }],
    previousStatement: null, nextStatement: null, colour: COLORS.testa, tooltip: 'Muove il servo che porta il sensore a ultrasuoni.' },
  { type: 'rl_testa_gradi', message0: 'gira la testa a %1 gradi', args0: [num('G')],
    previousStatement: null, nextStatement: null, colour: COLORS.testa, inputsInline: true,
    tooltip: '0–180 gradi: 90 = avanti, 150 = sinistra, 30 = destra.' },

  // Luci
  { type: 'rl_luce', message0: 'luce %1', args0: [{ type: 'field_dropdown', name: 'COL',
      options: Object.keys(LIGHT_COLORS).map(k => [k, k]) }],
    previousStatement: null, nextStatement: null, colour: COLORS.luci, tooltip: 'Accende il LED colorato.' },
  { type: 'rl_luce_rgb', message0: 'luce rosso %1 verde %2 blu %3', args0: [num('R'), num('G'), num('B')],
    previousStatement: null, nextStatement: null, colour: COLORS.luci, inputsInline: true,
    tooltip: 'Mescola i tre colori del LED, ognuno da 0 a 255.' },
  { type: 'rl_luce_spegni', message0: 'spegni la luce', previousStatement: null, nextStatement: null, colour: COLORS.luci },

  // Velocità a scelta: valori «ombra» nell'input, si possono sempre sostituire con una variabile o un calcolo.
  { type: 'rl_vel', message0: '%1', args0: [{ type: 'field_dropdown', name: 'V', options: SPEED_OPTIONS }],
    output: 'Number', colour: COLORS.movimento, tooltip: 'Velocità dei motori (su 255). Puoi anche agganciarci un numero o una variabile.' },
  { type: 'rl_vel_ruota', message0: '%1', args0: [{ type: 'field_dropdown', name: 'V', options: [['ferma (0)', '0'], ...SPEED_OPTIONS] }],
    output: 'Number', colour: COLORS.movimento, tooltip: 'Velocità di una ruota (su 255): 0 la tiene ferma.' },

  // Sensori
  { type: 'rl_distanza', message0: 'distanza (cm)', output: 'Number', colour: COLORS.sensori,
    tooltip: 'Quanti centimetri ci sono davanti al sensore a ultrasuoni.' },
  { type: 'rl_linea', message0: 'sensore linea %1', args0: [{ type: 'field_dropdown', name: 'S',
      options: [['sinistra', '0'], ['centro', '1'], ['destra', '2']] }], output: 'Number', colour: COLORS.sensori,
    tooltip: 'Valore del sensore di linea, da 0 a 1023: basso sul chiaro, alto sul nero.' },
  { type: 'rl_su_linea', message0: 'sensore %1 vede il nero?', args0: [{ type: 'field_dropdown', name: 'S',
      options: [['centro', '1'], ['sinistra', '0'], ['destra', '2']] }], output: 'Boolean', colour: COLORS.sensori,
    tooltip: 'Vero se il valore è tra 250 e 850, come nel firmware ELEGOO.' },
  { type: 'rl_sollevata', message0: 'macchinina sollevata?', output: 'Boolean', colour: COLORS.sensori },
  { type: 'rl_tempo', message0: 'secondi dall’avvio', output: 'Number', colour: COLORS.sensori },

  // Messaggi
  { type: 'rl_scrivi', message0: 'scrivi %1', args0: [{ type: 'input_value', name: 'T' }],
    previousStatement: null, nextStatement: null, colour: COLORS.messaggi, tooltip: 'Scrive nei Messaggi sotto i blocchi.' },
];

let defined = false;
export function defineBlocks() {
  if (defined) return;
  defined = true;
  Blockly.defineBlocksWithJsonArray(DEFS);
  defineGenerators();
}

export const THEME_NAME = 'roboluki';
export function makeTheme() {
  return Blockly.Theme.defineTheme(THEME_NAME, {
    base: Blockly.Themes.Classic,
    blockStyles: {
      logic_blocks: { colourPrimary: COLORS.logica },
      loop_blocks: { colourPrimary: COLORS.controllo },
      math_blocks: { colourPrimary: COLORS.numeri },
      text_blocks: { colourPrimary: COLORS.messaggi },
      variable_blocks: { colourPrimary: COLORS.variabili },
      procedure_blocks: { colourPrimary: COLORS.funzioni },
    },
    componentStyles: { workspaceBackgroundColour: '#F7F9FC', toolboxBackgroundColour: '#FFFFFF',
      toolboxForegroundColour: '#1B2230', flyoutBackgroundColour: '#E9EDF3', flyoutOpacity: 1 },
    fontStyle: { family: '"Segoe UI", system-ui, sans-serif', weight: '600', size: 12 },
    startHats: true,
  });
}

const b = (type, inputs) => ({ kind: 'block', type, ...(inputs ? { inputs } : {}) });

export const TOOLBOX = {
  kind: 'categoryToolbox',
  contents: [
    { kind: 'category', name: 'Movimento', colour: COLORS.movimento, contents: [
      b('rl_vai_per', { S: shadowNum(1), V: shadowVel() }),
      b('rl_vai', { V: shadowVel() }),
      b('rl_gira', { G: shadowNum(90) }),
      b('rl_ruota', { V: shadowVel() }),
      b('rl_ruote', { L: shadowVelRuota('80'), R: shadowVelRuota('180') }),
      b('rl_ferma'),
    ] },
    { kind: 'category', name: 'Testa (servo)', colour: COLORS.testa, contents: [
      b('rl_testa'), b('rl_testa_gradi', { G: shadowNum(90) }),
    ] },
    { kind: 'category', name: 'Luci', colour: COLORS.luci, contents: [
      b('rl_luce'), b('rl_luce_rgb', { R: shadowNum(255), G: shadowNum(100), B: shadowNum(0) }), b('rl_luce_spegni'),
    ] },
    { kind: 'category', name: 'Sensori', colour: COLORS.sensori, contents: [
      b('rl_distanza'), b('rl_linea'), b('rl_su_linea'), b('rl_sollevata'), b('rl_tempo'),
    ] },
    { kind: 'category', name: 'Controllo', colour: COLORS.controllo, contents: [
      b('rl_avvio'),
      b('rl_aspetta', { S: shadowNum(1) }),
      b('rl_aspetta_finche'),
      b('controls_repeat_ext', { TIMES: shadowNum(4) }),
      b('rl_per_sempre'),
      b('controls_whileUntil'),
      b('controls_if'),
      { kind: 'block', type: 'controls_if', extraState: { hasElse: true } },
      b('controls_flow_statements'),
      b('rl_ferma_programma'),
    ] },
    { kind: 'category', name: 'Logica', colour: COLORS.logica, contents: [
      b('logic_compare', { A: shadowNum(0), B: shadowNum(20) }),
      b('logic_operation'), b('logic_negate'), b('logic_boolean'),
    ] },
    { kind: 'category', name: 'Numeri', colour: COLORS.numeri, contents: [
      b('math_number'),
      b('math_arithmetic', { A: shadowNum(1), B: shadowNum(1) }),
      b('math_random_int', { FROM: shadowNum(1), TO: shadowNum(10) }),
      b('math_round', { NUM: shadowNum(3.1) }),
      b('math_single', { NUM: shadowNum(9) }),
      b('math_constrain', { VALUE: shadowNum(50), LOW: shadowNum(0), HIGH: shadowNum(255) }),
    ] },
    { kind: 'category', name: 'Variabili', colour: COLORS.variabili, custom: 'VARIABLE' },
    { kind: 'category', name: 'Funzioni', colour: COLORS.funzioni, custom: 'PROCEDURE' },
    { kind: 'category', name: 'Messaggi', colour: COLORS.messaggi, contents: [
      b('rl_scrivi', { T: { shadow: { type: 'text', fields: { TEXT: 'ciao!' } } } }),
      b('text'),
      b('text_join'),
    ] },
  ],
};

/** Programma di partenza: solo il blocco «quando premo Avvia». */
export const START_WORKSPACE = {
  blocks: { languageVersion: 0, blocks: [{ type: 'rl_avvio', x: 40, y: 40 }] },
};

// ---------------------------------------------------------------------------
// Generatore JavaScript: ogni comando è `await robot.x(...)`, così il programma
// può aspettare la macchinina (vera o simulata) senza bloccare la pagina.

function defineGenerators() {
  const G = javascript.javascriptGenerator;
  const O = javascript.Order;
  const val = (block, name, def = '0') => G.valueToCode(block, name, O.NONE) || def;
  const f = G.forBlock;

  f.rl_avvio = () => '';
  f.rl_aspetta = (bl) => `await robot.sleep((${val(bl, 'S')}) * 1000);\n`;
  f.rl_aspetta_finche = (bl) => `while (!(${val(bl, 'C', 'false')})) {\n  await __tick();\n}\n`;
  f.rl_per_sempre = (bl) => {
    let body = G.statementToCode(bl, 'DO');
    body = G.addLoopTrap(body, bl);
    return `while (true) {\n${body}}\n`;
  };
  f.rl_ferma_programma = () => 'await __fine();\n';
  f.rl_vai = (bl) => `await robot.move('${bl.getFieldValue('DIR')}', ${val(bl, 'V', '120')});\n`;
  f.rl_vai_per = (bl) =>
    `await robot.move('${bl.getFieldValue('DIR')}', ${val(bl, 'V', '120')});\n` +
    `await robot.sleep((${val(bl, 'S', '1')}) * 1000);\nawait robot.stop();\n`;
  f.rl_gira = (bl) => `await robot.turn('${bl.getFieldValue('DIR')}', ${val(bl, 'G', '90')});\n`;
  f.rl_ruota = (bl) => `await robot.move('${bl.getFieldValue('DIR')}', ${val(bl, 'V', '120')});\n`;
  f.rl_ruote = (bl) => `await robot.wheels(${val(bl, 'L')}, ${val(bl, 'R')});\n`;
  f.rl_ferma = () => 'await robot.stop();\n';
  f.rl_testa = (bl) => `await robot.head(${bl.getFieldValue('POS')});\n`;
  f.rl_testa_gradi = (bl) => `await robot.head(${val(bl, 'G', '90')});\n`;
  f.rl_luce = (bl) => `await robot.light('${bl.getFieldValue('COL')}');\n`;
  f.rl_luce_rgb = (bl) => `await robot.lightRgb(${val(bl, 'R')}, ${val(bl, 'G')}, ${val(bl, 'B')});\n`;
  f.rl_luce_spegni = () => 'await robot.lightOff();\n';
  f.rl_distanza = () => ['(await robot.distance())', O.ATOMIC];
  f.rl_linea = (bl) => [`(await robot.line(${bl.getFieldValue('S')}))`, O.ATOMIC];
  f.rl_su_linea = (bl) => [`(await robot.onLine(${bl.getFieldValue('S')}))`, O.ATOMIC];
  f.rl_sollevata = () => ['(await robot.lifted())', O.ATOMIC];
  f.rl_tempo = () => ['robot.time()', O.FUNCTION_CALL];
  f.rl_vel = f.rl_vel_ruota = (bl) => [bl.getFieldValue('V'), O.ATOMIC];
  f.rl_scrivi = (bl) => `await robot.print(${val(bl, 'T', "''")});\n`;

  // Le funzioni dell'utente diventano async: si chiamano con await.
  const callNo = f.procedures_callnoreturn;
  f.procedures_callnoreturn = function (bl, gen) { return 'await ' + callNo.call(this, bl, gen); };
  const callRet = f.procedures_callreturn;
  f.procedures_callreturn = function (bl, gen) {
    const [code] = callRet.call(this, bl, gen);
    return [`(await ${code})`, O.ATOMIC];
  };

  G.STATEMENT_PREFIX = 'await __hl(%1);\n';
  G.INFINITE_LOOP_TRAP = 'await __tick();\n';
  G.addReservedWords('robot,__hl,__tick,__fine');
}

/**
 * Traduce in JavaScript solo i blocchi agganciati a «quando premo Avvia» (più le funzioni).
 * Restituisce { code } oppure { error } con un messaggio comprensibile per chi programma.
 */
export function compile(workspace) {
  const G = javascript.javascriptGenerator;
  const hats = workspace.getTopBlocks(true).filter(bl => bl.type === 'rl_avvio' && bl.isEnabled());
  if (hats.length === 0) return { error: 'Manca il blocco «quando premo ▶ Avvia»: lo trovi in Controllo.' };
  if (hats.length > 1) return { error: 'C’è più di un blocco «quando premo ▶ Avvia»: tienine uno solo.' };
  if (!hats[0].getNextBlock()) return { error: 'Aggancia dei blocchi sotto «quando premo ▶ Avvia».' };

  G.init(workspace);
  const procs = new Set();   // solo le funzioni dell'utente diventano async (non gli aiuti di Blockly come mathRandomInt)
  for (const bl of workspace.getTopBlocks(true)) {
    if (bl.type.startsWith('procedures_def') && bl.isEnabled()) {
      procs.add(G.getProcedureName(bl.getFieldValue('NAME')));
      G.blockToCode(bl);
    }
  }
  let code = G.blockToCode(hats[0]);
  code = G.finish(code);
  code = code.replace(/^function (\w+)\(/gm, (m, name) => procs.has(name) ? `async function ${name}(` : m);
  return { code };
}

/** Tipi di blocco usati nel programma (agganciati all'avvio o nelle funzioni). */
export function usedBlockTypes(workspace) {
  const types = new Set();
  for (const top of workspace.getTopBlocks(false)) {
    if (top.type !== 'rl_avvio' && !top.type.startsWith('procedures_def')) continue;
    for (const bl of top.getDescendants(false)) types.add(bl.type);
  }
  return types;
}

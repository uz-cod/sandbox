// Generatore "Codice Arduino": mostra il programma di blocchi come lo si scriverebbe in C++
// nell'Arduino IDE. Serve a far vedere il collegamento tra blocchi e codice vero: non viene
// eseguito (le funzioni come avanti() o distanzaCm() sono quelle di una libreria immaginaria).
/* global Blockly */

const O = { ATOMIC: 0, UNARY: 2, MULT: 5, ADD: 6, REL: 8, EQ: 9, AND: 13, OR: 14, NONE: 99 };
let gen = null;

function build() {
  const g = new Blockly.CodeGenerator('Arduino');
  g.INDENT = '  ';
  g.addReservedWords('setup,loop,if,else,while,for,return,int,float,bool,void,true,false,break,continue');
  g.init = function (ws) {
    this.definitions_ = Object.create(null);
    if (!this.nameDB_) this.nameDB_ = new Blockly.Names(this.RESERVED_WORDS_);
    else this.nameDB_.reset();
    this.nameDB_.setVariableMap(ws.getVariableMap());
    this.nameDB_.populateVariables(ws);
    this.nameDB_.populateProcedures(ws);
    const vars = Blockly.Variables.allUsedVarModels(ws).map(v => 'float ' + this.nameDB_.getName(v.getId(), Blockly.Names.NameType.VARIABLE) + ' = 0;');
    if (vars.length) this.definitions_.vars = vars.join('\n');
  };
  g.finish = function (code) {
    const defs = Object.values(this.definitions_);
    this.nameDB_.reset();
    return defs.join('\n\n') + (defs.length ? '\n\n' : '') + code;
  };
  g.scrubNakedValue = (line) => line + ';\n';
  g.scrub_ = function (block, code, thisOnly) {
    const next = block.nextConnection && block.nextConnection.targetBlock();
    return code + (thisOnly ? '' : this.blockToCode(next));
  };

  const v = (bl, name, def = '0') => g.valueToCode(bl, name, O.NONE) || def;
  const st = (bl, name) => g.statementToCode(bl, name);
  const f = g.forBlock;

  f.rl_avvio = () => '';
  f.rl_aspetta = (bl) => `delay(${v(bl, 'S')} * 1000);\n`;
  f.rl_aspetta_finche = (bl) => `while (!(${v(bl, 'C', 'false')})) { }\n`;
  f.rl_per_sempre = (bl) => `while (true) {\n${st(bl, 'DO')}}\n`;
  f.rl_ferma_programma = () => 'fermaTutto();  // e il programma finisce qui\nwhile (true) { }\n';
  const dirFn = { avanti: 'avanti', indietro: 'indietro', sinistra: 'ruotaSinistra', destra: 'ruotaDestra' };
  f.rl_vai = (bl) => `${dirFn[bl.getFieldValue('DIR')]}(${v(bl, 'V', '120')});   // PWM su D5 e D6\n`;
  f.rl_vai_per = (bl) => `${dirFn[bl.getFieldValue('DIR')]}(${v(bl, 'V', '120')});\ndelay(${v(bl, 'S', '1')} * 1000);\nfermaMotori();\n`;
  f.rl_gira = (bl) => `gira${bl.getFieldValue('DIR') === 'sinistra' ? 'Sinistra' : 'Destra'}(${v(bl, 'G', '90')});   // gradi\n`;
  f.rl_ruota = (bl) => `${dirFn[bl.getFieldValue('DIR')]}(${v(bl, 'V', '120')});\n`;
  f.rl_ruote = (bl) => `motori(${v(bl, 'L')}, ${v(bl, 'R')});   // sinistra, destra\n`;
  f.rl_ferma = () => 'fermaMotori();\n';
  f.rl_testa = (bl) => `testa.write(${bl.getFieldValue('POS')});   // servo sul pin 10\n`;
  f.rl_testa_gradi = (bl) => `testa.write(${v(bl, 'G', '90')});   // servo sul pin 10\n`;
  const rgb = { rosso: '255, 0, 0', verde: '0, 255, 0', blu: '0, 0, 255', giallo: '255, 200, 0', arancione: '255, 100, 0',
    viola: '160, 0, 255', azzurro: '0, 200, 255', bianco: '255, 255, 255' };
  f.rl_luce = (bl) => `luce(${rgb[bl.getFieldValue('COL')]});   // LED WS2812 sul pin 4\n`;
  f.rl_luce_rgb = (bl) => `luce(${v(bl, 'R')}, ${v(bl, 'G')}, ${v(bl, 'B')});\n`;
  f.rl_luce_spegni = () => 'luce(0, 0, 0);\n';
  f.rl_distanza = () => ['distanzaCm()', O.ATOMIC];
  f.rl_linea = (bl) => [`analogRead(A${bl.getFieldValue('S')})`, O.ATOMIC];
  f.rl_su_linea = (bl) => [`(analogRead(A${bl.getFieldValue('S')}) >= 250 && analogRead(A${bl.getFieldValue('S')}) <= 850)`, O.ATOMIC];
  f.rl_sollevata = () => ['sollevata()', O.ATOMIC];
  f.rl_tempo = () => ['(millis() / 1000.0)', O.ATOMIC];
  f.rl_vel = f.rl_vel_ruota = (bl) => [bl.getFieldValue('V'), O.ATOMIC];
  f.rl_scrivi = (bl) => `Serial.println(${v(bl, 'T', '""')});\n`;

  f.controls_repeat_ext = (bl) => {
    const i = g.nameDB_.getDistinctName('i', Blockly.Names.NameType.VARIABLE);
    return `for (int ${i} = 0; ${i} < ${v(bl, 'TIMES')}; ${i}++) {\n${st(bl, 'DO')}}\n`;
  };
  f.controls_whileUntil = (bl) => {
    const until = bl.getFieldValue('MODE') === 'UNTIL';
    const c = v(bl, 'BOOL', 'false');
    return `while (${until ? '!(' + c + ')' : c}) {\n${st(bl, 'DO')}}\n`;
  };
  f.controls_flow_statements = (bl) => bl.getFieldValue('FLOW') === 'BREAK' ? 'break;\n' : 'continue;\n';
  f.controls_if = (bl) => {
    let n = 0, code = '';
    do {
      code += (n ? ' else if (' : 'if (') + v(bl, 'IF' + n, 'false') + ') {\n' + st(bl, 'DO' + n) + '}';
      n++;
    } while (bl.getInput('IF' + n));
    if (bl.getInput('ELSE')) code += ' else {\n' + st(bl, 'ELSE') + '}';
    return code + '\n';
  };
  const cmp = { EQ: '==', NEQ: '!=', LT: '<', LTE: '<=', GT: '>', GTE: '>=' };
  f.logic_compare = (bl) => [`${v(bl, 'A')} ${cmp[bl.getFieldValue('OP')]} ${v(bl, 'B')}`, O.REL];
  f.logic_operation = (bl) => {
    const and = bl.getFieldValue('OP') === 'AND';
    return [`${v(bl, 'A', 'false')} ${and ? '&&' : '||'} ${v(bl, 'B', 'false')}`, and ? O.AND : O.OR];
  };
  f.logic_negate = (bl) => [`!(${v(bl, 'BOOL', 'false')})`, O.UNARY];
  f.logic_boolean = (bl) => [bl.getFieldValue('BOOL') === 'TRUE' ? 'true' : 'false', O.ATOMIC];
  f.math_number = (bl) => [String(bl.getFieldValue('NUM')), O.ATOMIC];
  const ar = { ADD: ['+', O.ADD], MINUS: ['-', O.ADD], MULTIPLY: ['*', O.MULT], DIVIDE: ['/', O.MULT], POWER: [null, O.NONE] };
  f.math_arithmetic = (bl) => {
    const [op, ord] = ar[bl.getFieldValue('OP')];
    if (!op) return [`pow(${v(bl, 'A')}, ${v(bl, 'B')})`, O.ATOMIC];
    return [`(${v(bl, 'A')} ${op} ${v(bl, 'B')})`, ord];
  };
  f.math_random_int = (bl) => [`random(${v(bl, 'FROM')}, ${v(bl, 'TO')} + 1)`, O.ATOMIC];
  f.math_round = (bl) => {
    const fn = { ROUND: 'round', ROUNDUP: 'ceil', ROUNDDOWN: 'floor' }[bl.getFieldValue('OP')];
    return [`${fn}(${v(bl, 'NUM')})`, O.ATOMIC];
  };
  f.math_single = (bl) => {
    const op = bl.getFieldValue('OP'), x = v(bl, 'NUM');
    const m = { ROOT: `sqrt(${x})`, ABS: `abs(${x})`, NEG: `-(${x})`, LN: `log(${x})`, LOG10: `log10(${x})`, EXP: `exp(${x})`, POW10: `pow(10, ${x})` };
    return [m[op] ?? x, O.ATOMIC];
  };
  f.math_constrain = (bl) => [`constrain(${v(bl, 'VALUE')}, ${v(bl, 'LOW')}, ${v(bl, 'HIGH')})`, O.ATOMIC];
  f.text = (bl) => [JSON.stringify(bl.getFieldValue('TEXT')), O.ATOMIC];
  f.text_join = (bl) => {
    const parts = [];
    for (let i = 0; i < bl.itemCount_; i++) parts.push('String(' + v(bl, 'ADD' + i, '""') + ')');
    return [parts.length ? parts.join(' + ') : '""', O.ADD];
  };
  const varName = (bl) => g.nameDB_.getName(bl.getFieldValue('VAR'), Blockly.Names.NameType.VARIABLE);
  f.variables_get = (bl) => [varName(bl), O.ATOMIC];
  f.variables_set = (bl) => `${varName(bl)} = ${v(bl, 'VALUE')};\n`;
  f.math_change = (bl) => `${varName(bl)} = ${varName(bl)} + ${v(bl, 'DELTA')};\n`;
  const procName = (bl) => g.nameDB_.getName(bl.getFieldValue('NAME'), Blockly.Names.NameType.PROCEDURE);
  const defProc = (bl, ret) => {
    const args = (bl.getVars?.() ?? []).map(a => 'float ' + g.nameDB_.getName(a, Blockly.Names.NameType.VARIABLE));
    const retVal = ret ? v(bl, 'RETURN') : '';
    const code = `${ret ? 'float' : 'void'} ${procName(bl)}(${args.join(', ')}) {\n${st(bl, 'STACK')}${ret ? '  return ' + retVal + ';\n' : ''}}`;
    g.definitions_['%' + procName(bl)] = code;
    return null;
  };
  f.procedures_defnoreturn = (bl) => defProc(bl, false);
  f.procedures_defreturn = (bl) => defProc(bl, true);
  const args = (bl) => (bl.getVars?.() ?? []).map((_, i) => v(bl, 'ARG' + i, '0')).join(', ');
  f.procedures_callnoreturn = (bl) => `${procName(bl)}(${args(bl)});\n`;
  f.procedures_callreturn = (bl) => [`${procName(bl)}(${args(bl)})`, O.ATOMIC];
  f.procedures_ifreturn = (bl) => `if (${v(bl, 'CONDITION', 'false')}) {\n  return${bl.hasReturnValue_ ? ' ' + v(bl, 'VALUE') : ''};\n}\n`;
  return g;
}

/** Codice Arduino del programma (solo i blocchi sotto «quando premo Avvia» e le funzioni). */
export function toArduino(workspace) {
  gen ??= build();
  const hat = workspace.getTopBlocks(true).find(b => b.type === 'rl_avvio');
  gen.init(workspace);
  for (const bl of workspace.getTopBlocks(true)) if (bl.type.startsWith('procedures_def')) gen.blockToCode(bl);
  let body = hat ? gen.blockToCode(hat) : '';
  const defs = gen.finish('');
  body = (body || '// (nessun blocco sotto «quando premo Avvia»)\n').replace(/\n$/, '').replace(/^/gm, '  ') + '\n';
  return '// Il tuo programma, scritto come nell\'Arduino IDE\n' +
    '#include <Servo.h>\nServo testa;\n\n' + defs +
    'void setup() {\n  preparaMacchinina();   // motori, sensori, LED e servo\n' + body + '}\n\nvoid loop() {\n  // vuoto: il programma è tutto in setup()\n}\n';
}

/** Colora il codice per il pannello (parole chiave, numeri, commenti). */
export function highlightCpp(code) {
  const esc = code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc.split('\n').map(line => {
    const i = line.indexOf('//');
    const head = i >= 0 ? line.slice(0, i) : line, tail = i >= 0 ? line.slice(i) : '';
    const h = head
      .replace(/\b(void|if|else|while|for|return|int|float|bool|true|false|break|continue|include)\b/g, '<span class="kw">$1</span>')
      .replace(/(?<![\w"])(\d+(\.\d+)?)\b/g, '<span class="num">$1</span>');
    return h + (tail ? `<span class="cm">${tail}</span>` : '');
  }).join('\n');
}

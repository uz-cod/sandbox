// Esempi pronti da aprire nella modalità Libera: programmi completi e commentati
// per vedere come si costruisce un flusso con i blocchi. Ogni esempio si apre come
// nuovo progetto, quindi si può modificare senza rovinare l'originale.

// ---- piccoli aiuti per scrivere i blocchi in forma compatta -------------------
const num = (v) => ({ shadow: { type: 'math_number', fields: { NUM: v } } });
const vel = (v) => ({ shadow: { type: 'rl_vel', fields: { V: String(v) } } });
const txt = (t) => ({ shadow: { type: 'text', fields: { TEXT: t } } });
const blk = (block) => ({ block });
// Spiegazione su un blocco: si apre cliccando il «?» (aperte tutte insieme coprirebbero i blocchi).
const note = (text, w = 260, h = 90) => ({ comment: { text, pinned: false, width: w, height: h } });

/** Collega i blocchi uno sotto l'altro (next → next → …). */
function seq(...blocks) {
  for (let i = blocks.length - 2; i >= 0; i--) blocks[i].next = { block: blocks[i + 1] };
  return blocks[0];
}

const B = {
  avvio: (extra = {}) => ({ type: 'rl_avvio', x: 30, y: 30, ...extra }),
  perSempre: (body, extra = {}) => ({ type: 'rl_per_sempre', inputs: { DO: blk(body) }, ...extra }),
  ripeti: (n, body) => ({ type: 'controls_repeat_ext', inputs: { TIMES: num(n), DO: blk(body) } }),
  seAltrimenti: (cond, yes, no, extra = {}) => ({ type: 'controls_if', extraState: { hasElse: true },
    inputs: { IF0: blk(cond), DO0: blk(yes), ELSE: blk(no) }, ...extra }),
  minore: (a, b) => ({ type: 'logic_compare', fields: { OP: 'LT' }, inputs: { A: blk(a), B: num(b) } }),
  uguale: (a, b) => ({ type: 'logic_compare', fields: { OP: 'EQ' }, inputs: { A: blk(a), B: num(b) } }),
  caso: (da, a) => ({ type: 'math_random_int', inputs: { FROM: num(da), TO: num(a) } }),
  distanza: () => ({ type: 'rl_distanza' }),
  vai: (dir, v, extra = {}) => ({ type: 'rl_vai', fields: { DIR: dir }, inputs: { V: vel(v) }, ...extra }),
  vaiPer: (dir, s, v) => ({ type: 'rl_vai_per', fields: { DIR: dir }, inputs: { S: num(s), V: vel(v) } }),
  gira: (dir, gradi) => ({ type: 'rl_gira', fields: { DIR: dir }, inputs: { G: blk(gradi) } }),
  ruota: (dir, v) => ({ type: 'rl_ruota', fields: { DIR: dir }, inputs: { V: vel(v) } }),
  ferma: (extra = {}) => ({ type: 'rl_ferma', ...extra }),
  luce: (col, extra = {}) => ({ type: 'rl_luce', fields: { COL: col }, ...extra }),
  testa: (pos) => ({ type: 'rl_testa', fields: { POS: pos } }),
  testaGradi: (g) => ({ type: 'rl_testa_gradi', inputs: { G: blk(g) } }),
  aspetta: (s) => ({ type: 'rl_aspetta', inputs: { S: num(s) } }),
  scrivi: (t, extra = {}) => ({ type: 'rl_scrivi', inputs: { T: typeof t === 'string' ? txt(t) : blk(t) }, ...extra }),
  unisci: (...parts) => ({ type: 'text_join', extraState: { itemCount: parts.length },
    inputs: Object.fromEntries(parts.map((p, i) => [`ADD${i}`, typeof p === 'string' ? txt(p) : blk(p)])) }),
  imposta: (id, value) => ({ type: 'variables_set', fields: { VAR: { id } }, inputs: { VALUE: blk(value) } }),
  leggi: (id) => ({ type: 'variables_get', fields: { VAR: { id } } }),
};

/** Programma + un foglietto con la spiegazione generale, a destra del programma. */
const workspace = (top, intro, { variables = [], x = 640, w = 330, h = 190 } = {}) => ({
  blocks: { languageVersion: 0, blocks: [top] },
  ...(variables.length ? { variables } : {}),
  workspaceComments: [{ text: intro, x, y: 20, width: w, height: h }],
});
const COME = '\n\nI blocchi con il «?» hanno una spiegazione: cliccalo per leggerla.';

// ---- 1. Esploratore -----------------------------------------------------------
function esploratore() {
  const angolo = { name: 'angolo', id: 'var-angolo' };
  const ostacolo = seq(
    B.ferma({ icons: note('C’è qualcosa davanti: prima di tutto si ferma.', 220, 60) }),
    B.luce('rosso'),
    B.vaiPer('indietro', 0.5, 120),
    { ...B.imposta(angolo.id, B.caso(60, 150)), icons: note('Sceglie un angolo a caso e se lo ricorda nella variabile «angolo».', 240, 60) },
    B.seAltrimenti(B.uguale(B.caso(1, 2), 1),
      B.gira('sinistra', B.leggi(angolo.id)),
      B.gira('destra', B.leggi(angolo.id)),
      { icons: note('Testa o croce: un numero a caso tra 1 e 2.\n1 → gira a sinistra, 2 → a destra.', 250, 70) }),
    B.scrivi(B.unisci('Ho girato di ', B.leggi(angolo.id), ' gradi')),
  );
  const programma = seq(
    B.luce('verde'),
    B.perSempre(
      B.seAltrimenti(B.minore(B.distanza(), 25), ostacolo, seq(B.luce('verde'), B.vai('avanti', 120)),
        { icons: note('Ogni volta guarda la distanza:\n• meno di 25 cm → ostacolo!\n• altrimenti → strada libera, avanti.', 260, 80) }),
      { icons: note('«per sempre» ripete il controllo senza fermarsi: è così che la macchinina «decide» di continuo.', 260, 80) }),
  );
  const top = B.avvio({ next: { block: programma } });
  return workspace(top, 'ESPLORATORE\nVa avanti finché trova un ostacolo a meno di 25 cm. Allora si ferma, fa un passo indietro e gira di un angolo a caso (tra 60° e 150°), a destra o a sinistra «a testa o croce».\n\nProva a cambiare 25, oppure 60 e 150: cosa succede?' + COME,
    { variables: [angolo], x: 700, h: 280 });
}

// ---- 2. Radar luminoso --------------------------------------------------------
function radar() {
  const top = B.avvio({
    next: { block: seq(
      { ...B.ruota('sinistra', 80), icons: note('Ruota piano su se stessa e non si ferma: così il sensore «spazza» tutta la stanza, come un radar.', 250, 70) },
      B.perSempre(seq(
      { type: 'controls_if', extraState: { elseIfCount: 1, hasElse: true },
        inputs: {
          IF0: blk(B.minore(B.distanza(), 20)), DO0: blk(B.luce('rosso')),
          IF1: blk(B.minore(B.distanza(), 50)), DO1: blk(B.luce('giallo')),
          ELSE: blk(B.luce('verde')),
        },
        icons: note('«se… altrimenti se… altrimenti»: le domande si fanno in ordine, vince la prima vera.', 250, 70) },
      B.scrivi(B.unisci('distanza: ', B.distanza(), ' cm')),
      B.aspetta(0.3),
    ))) },
  });
  return workspace(top, 'RADAR LUMINOSO\nGira piano su se stessa e intanto misura la distanza con gli ultrasuoni:\nvicino (meno di 20 cm) = rosso, medio (meno di 50) = giallo, lontano = verde.\n\nSulla macchinina vera prova ad avvicinare la mano!' + COME,
    { x: 560, h: 250 });
}

// ---- 3. Testa curiosa ---------------------------------------------------------
function testaCuriosa() {
  const g = { name: 'gradi', id: 'var-gradi' };
  const top = B.avvio({
    next: { block: seq(
      { ...B.ripeti(6, seq(
        { ...B.imposta(g.id, B.caso(30, 150)), icons: note('Un numero a caso tra 30 e 150, messo nella variabile «gradi».', 230, 60) },
        B.testaGradi(B.leggi(g.id)),
        B.seAltrimenti(B.minore(B.leggi(g.id), 90), B.luce('azzurro'), B.luce('viola'),
          { icons: note('Meno di 90° = la testa guarda a destra.', 200, 50) }),
        B.scrivi(B.unisci('guardo a ', B.leggi(g.id), '°')),
        B.aspetta(0.6),
      )), icons: note('«ripeti 6 volte» esegue i blocchi che contiene 6 volte, poi va avanti.', 230, 60) },
      B.testa('90'),
      { type: 'rl_luce_spegni' },
    ) },
  });
  return workspace(top, 'TESTA CURIOSA\nPer 6 volte sceglie un angolo a caso e gira la testa (il servo) lì. Se guarda a destra la luce è azzurra, a sinistra viola. Alla fine torna dritta e spegne la luce.\n\nProva a cambiare 6, o i numeri 30 e 150.' + COME,
    { variables: [g], x: 560, h: 250 });
}

export const ESEMPI = [
  { id: 'esploratore', nome: 'Esploratore', scena: 'ostacoli', icona: '🧭',
    descr: 'Va avanti e, quando trova un ostacolo, gira a caso a destra o a sinistra. Usa: per sempre, se/altrimenti, numeri a caso, variabili.',
    workspace: esploratore },
  { id: 'radar', nome: 'Radar luminoso', scena: 'ostacoli', icona: '📡',
    descr: 'Ruota piano su se stessa e cambia colore secondo la distanza. Usa: sensore a ultrasuoni, «se… altrimenti se…».',
    workspace: radar },
  { id: 'testa', nome: 'Testa curiosa', scena: 'stanza', icona: '👀',
    descr: 'Muove la testa in direzioni a caso e accende luci diverse. Usa: ripeti, variabili, numeri a caso.',
    workspace: testaCuriosa },
];

// Le missioni di RoboLuki. Ogni missione ha uno o più "percorsi" (ambienti del simulatore)
// e una funzione `check` che guarda cosa è successo in ognuno e dice se è superata.
// Per cambiare testi, suggerimenti o tempi basta modificare questo file.

import { makeScene, SPEED_CM_PER_UNIT } from './sim.js';

const BODY_FRONT = 12; // dal centro della macchinina al muso (cm)

function oval(cx, cy, rx, ry, n = 72) {
  const pts = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]); }
  return pts;
}

/** Muro davanti alla macchinina: `gap` cm tra il muso e il muro. */
function wallScene(gap) {
  const x = 40 + BODY_FRONT + gap;
  return makeScene({ w: Math.max(260, x + 40), h: 200, start: { x: 40, y: 100, deg: 0 },
    boxes: [{ x, y: 20, w: 14, h: 160 }] });
}

const noCrash = (r) => r.world.collisions === 0;
const allOk = (results, f) => results.every(f);
const fmt = (n) => Math.round(n);

/** Durata (ms) di ciascun colore della luce. */
function ledSegments(world, endT) {
  const log = world.ledLog, seg = [];
  for (let i = 0; i < log.length; i++) {
    const end = i + 1 < log.length ? log[i + 1].t : endT;
    if (end > log[i].t) seg.push({ name: log[i].name, ms: end - log[i].t });
  }
  return seg;
}

export const SKILLS = {
  sequenza: 'Sequenza di comandi', attuatori: 'Attuatori: luci e servo', ciclo: 'Ciclo «ripeti»',
  soglia: 'Sensore + soglia', variabili: 'Variabili', analogico: 'Sensori analogici',
  retroazione: 'Controllo in retroazione', decisioni: 'Decisioni con più sensori', funzioni: 'Funzioni',
};

export const MISSIONS = [
  {
    id: 'm01', title: 'Arriva al traguardo', concept: 'Sequenza di comandi', skill: 'sequenza', scheda: 'motori',
    text: 'Porta la macchinina dentro il riquadro verde e fermala lì. A velocità 120 fa circa 30 cm al secondo.',
    goals: ['Finisci dentro il riquadro verde', 'Non toccare i muri'],
    limitS: 20,
    scenarios: () => [makeScene({ w: 300, h: 200, start: { x: 40, y: 100, deg: 0 },
      zones: [{ x: 190, y: 70, w: 60, h: 60, label: 'traguardo' }] })],
    check(results) {
      const r = results[0], z = r.world.scene.zones[0];
      return {
        items: [
          { ok: r.world.inZone(z), text: 'Sei finito dentro il riquadro verde' },
          { ok: noCrash(r), text: 'Non hai toccato i muri' },
        ],
        notes: [r.world.inZone(z) ? 'Dentro il traguardo.' : `Fermo a ${fmt(Math.abs(r.world.x - (z.x + z.w / 2)))} cm dal centro del traguardo.`],
      };
    },
    hints: ['Usa «vai avanti per … secondi». Il centro del traguardo è a circa 180 cm dalla partenza.',
      '180 cm diviso 30 cm al secondo fa 6 secondi.'],
  },
  {
    id: 'm02', title: 'Il semaforo', concept: 'Luci RGB e attese', skill: 'attuatori', scheda: 'led',
    text: 'Trasforma la macchinina in un semaforo: verde, poi giallo, poi rosso. Ogni colore deve restare acceso almeno 1 secondo.',
    goals: ['Verde per almeno 1 secondo', 'Poi giallo per almeno 1 secondo', 'Poi rosso per almeno 1 secondo'],
    limitS: 20,
    scenarios: () => [makeScene({ w: 200, h: 140, start: { x: 100, y: 70, deg: 0 } })],
    check(results) {
      const r = results[0];
      const seg = ledSegments(r.world, r.world.t).filter(s => s.ms >= 950).map(s => s.name);
      const iG = seg.indexOf('verde'), iY = seg.indexOf('giallo', iG + 1), iR = seg.indexOf('rosso', iY + 1);
      return {
        items: [
          { ok: iG >= 0, text: 'Verde acceso per almeno 1 secondo' },
          { ok: iG >= 0 && iY > iG, text: 'Poi giallo per almeno 1 secondo' },
          { ok: iY > iG && iR > iY, text: 'Poi rosso per almeno 1 secondo' },
        ],
        notes: ['Colori visti: ' + (ledSegments(r.world, r.world.t).map(s => `${s.name} ${(s.ms / 1000).toFixed(1)} s`).join(', ') || 'nessuno')],
      };
    },
    hints: ['Dopo ogni blocco «luce» metti un blocco «aspetta 1 secondi».'],
  },
  {
    id: 'm03', title: 'Il quadrato', concept: 'Ciclo «ripeti»', skill: 'ciclo', scheda: 'motori',
    text: 'Disegna un quadrato con la macchinina e torna al punto di partenza. Usa il blocco «ripeti»: un lato e una curva, 4 volte.',
    goals: ['Usa il blocco «ripeti … volte»', 'Torna vicino alla partenza (meno di 15 cm)', 'Percorri almeno 1 metro in tutto'],
    limitS: 40,
    requires: ['controls_repeat_ext'],
    scenarios: () => [makeScene({ w: 340, h: 340, start: { x: 85, y: 170, deg: 0 } })],   // a metà altezza: c'è posto per i quadrati a destra e a sinistra
    check(results, used) {
      const r = results[0], w = r.world, s = w.scene.start;
      const back = Math.hypot(w.x - s.x, w.y - s.y);
      return {
        items: [
          { ok: used.has('controls_repeat_ext'), text: 'Hai usato «ripeti … volte»' },
          { ok: back < 15 && w.traveled > 100, text: 'Sei tornato alla partenza' },
          { ok: w.traveled >= 100, text: 'Hai percorso almeno 1 metro' },
          { ok: noCrash(r), text: 'Non hai toccato i muri' },
        ],
        notes: [`Percorsi ${fmt(w.traveled)} cm, arrivato a ${fmt(back)} cm dalla partenza.`],
      };
    },
    hints: ['Dentro «ripeti 4 volte»: «vai avanti per 1 secondi» e «gira a destra di 90 gradi» (o a sinistra: va bene uguale).', 'Il quadrato ha 4 angoli da 90°: 4 × 90° = 360°, un giro completo. Così torni a guardare da dove sei partito.'],
  },
  {
    id: 'm04', title: 'Guardati intorno', concept: 'Servo e angoli', skill: 'attuatori', scheda: 'servo',
    text: 'La testa della macchinina è un servo. Guarda a sinistra, poi a destra, poi torna a guardare avanti.',
    goals: ['Guarda a sinistra (almeno 140°)', 'Poi a destra (al massimo 40°)', 'Alla fine guarda avanti (90°)'],
    limitS: 20,
    scenarios: () => [makeScene({ w: 200, h: 140, start: { x: 100, y: 70, deg: 0 } })],
    check(results) {
      const log = results[0].world.servoLog;
      const iL = log.findIndex(e => e.angle >= 140);
      const iR = iL >= 0 ? log.findIndex((e, i) => i > iL && e.angle <= 40) : -1;
      const last = log[log.length - 1].angle;
      return {
        items: [
          { ok: iL >= 0, text: 'Hai guardato a sinistra' },
          { ok: iR > iL, text: 'Poi hai guardato a destra' },
          { ok: iR > iL && last >= 80 && last <= 100, text: 'Alla fine guardi avanti' },
        ],
        notes: ['Angoli della testa: ' + log.map(e => e.angle + '°').join(' → ')],
      };
    },
    hints: ['Il servo ha bisogno di un attimo per girare: metti «aspetta 1 secondi» tra un movimento e l’altro.'],
  },
  {
    id: 'm05', title: 'Non sbattere!', concept: 'Sensore a ultrasuoni + condizione', skill: 'soglia', scheda: 'ultrasuoni',
    text: 'Vai avanti verso il muro e fermati prima di toccarlo. Attenzione: in ogni percorso il muro è a una distanza diversa, quindi devi usare il sensore!',
    goals: ['Fermati a meno di 15 cm dal muro', 'Non toccare mai il muro', 'Funziona in tutti e 3 i percorsi'],
    limitS: 20,
    requires: ['rl_distanza'],
    scenarios: () => [wallScene(120), wallScene(60), wallScene(35)],
    check(results, used) {
      const gaps = results.map(r => r.world.frontGap());
      return {
        items: [
          { ok: used.has('rl_distanza'), text: 'Hai usato il blocco «distanza (cm)»' },
          { ok: allOk(results, noCrash), text: 'Non hai mai toccato il muro' },
          { ok: gaps.every(g => g <= 15), text: 'Ti sei fermato a meno di 15 cm in tutti i percorsi' },
        ],
        perRun: results.map((r, i) => r.world.collisions ? 'Ha toccato il muro.' : `Fermo a ${fmt(gaps[i])} cm dal muro.`),
        runOk: results.map((r, i) => noCrash(r) && gaps[i] <= 15),
      };
    },
    hints: ['Prova «ripeti finché distanza (cm) < 15» con dentro «vai avanti a velocità 120».',
      'Più vai veloce, più spazio serve per frenare: se tocchi il muro prova una velocità più bassa o una soglia più alta.'],
  },
  {
    id: 'm06', title: 'Frenata dolce', concept: 'Variabili', skill: 'variabili', scheda: 'ultrasuoni',
    text: 'Vai veloce quando il muro è lontano e rallenta mentre ti avvicini. Usa una variabile «velocità» calcolata dalla distanza, poi fermati a meno di 12 cm.',
    goals: ['Usa una variabile', 'Lontano dal muro vai ad almeno 150', 'Vicino al muro (meno di 25 cm) vai al massimo a 90', 'Fermati a meno di 12 cm senza toccare'],
    limitS: 25,
    requires: ['variables_set', 'rl_distanza'],
    scenarios: () => [wallScene(150), wallScene(100)],
    check(results, used) {
      const fast = results.every(r => r.world.samples.some(s => s.front > 60 && s.v >= 150));
      const slow = results.every(r => r.world.samples.filter(s => s.front < 25 && s.v > 0).every(s => s.v <= 90));
      const gaps = results.map(r => r.world.frontGap());
      return {
        items: [
          { ok: used.has('variables_set'), text: 'Hai usato una variabile' },
          { ok: fast, text: 'Lontano dal muro sei andato veloce (almeno 150)' },
          { ok: slow, text: 'Vicino al muro sei andato piano (massimo 90)' },
          { ok: allOk(results, noCrash) && gaps.every(g => g <= 12), text: 'Ti sei fermato a meno di 12 cm senza toccare' },
        ],
        perRun: results.map((r, i) => r.world.collisions ? 'Ha toccato il muro.' : `Fermo a ${fmt(gaps[i])} cm dal muro.`),
        runOk: results.map((r, i) => noCrash(r) && gaps[i] <= 12),
      };
    },
    hints: ['Dentro un ciclo: «imposta velocità a distanza × 2», poi «vai avanti a velocità (velocità)».',
      'Usa «vincola … tra 0 e 255» in Numeri per non superare il massimo, e fermati quando la distanza è sotto 10.'],
  },
  {
    id: 'm07', title: 'Che colore vedo?', concept: 'Sensore di linea, valori 0–1023', skill: 'analogico', scheda: 'linea',
    text: 'Leggi il sensore di linea centrale: se sotto c’è il nero accendi la luce rossa, se c’è il chiaro accendi la verde. Sul nero il sensore dà numeri alti, sul chiaro numeri bassi: guardali nel Grafico!',
    goals: ['Usa il sensore di linea', 'Luce rossa sul nero', 'Luce verde sul chiaro'],
    limitS: 10,
    requires: ['rl_linea|rl_su_linea'],
    scenarios: () => [
      makeScene({ w: 200, h: 140, start: { x: 90, y: 70, deg: 0 }, patches: [{ x: 90, y: 30, w: 50, h: 80 }] }),
      makeScene({ w: 200, h: 140, start: { x: 90, y: 70, deg: 0 } }),
    ],
    check(results, used) {
      const want = ['rosso', 'verde'];
      const got = results.map(r => r.world.led?.name ?? 'spenta');
      return {
        items: [
          { ok: used.has('rl_linea') || used.has('rl_su_linea'), text: 'Hai usato il sensore di linea' },
          { ok: got[0] === 'rosso', text: 'Sul nero la luce è rossa' },
          { ok: got[1] === 'verde', text: 'Sul chiaro la luce è verde' },
        ],
        perRun: ['Sul nero: luce ' + got[0] + '.', 'Sul chiaro: luce ' + got[1] + '.'],
        runOk: got.map((g, i) => g === want[i]),
      };
    },
    hints: ['Usa «se … allora … altrimenti» con «sensore linea centro > 500».'],
  },
  {
    id: 'm08', title: 'Segui la linea', concept: 'Controllo in retroazione', skill: 'retroazione', scheda: 'linea',
    text: 'Segui il nastro nero per almeno tre quarti di giro della pista. Il programma deve guardare i sensori di continuo e correggere la direzione: questa è la retroazione!',
    goals: ['Percorri almeno 3/4 della pista', 'Non uscire dalla linea per più di 3 secondi in tutto', 'Entro 60 secondi'],
    limitS: 60,
    scenarios: () => [makeScene({ w: 320, h: 220, start: { x: 160, y: 40, deg: 0 },
      lines: [{ pts: oval(160, 110, 120, 70), closed: true, width: 2.4 }] })],
    check(results) {
      const w = results[0].world, frac = Math.abs(w.trackProgress) / w.trackLen;
      return {
        items: [
          { ok: frac >= 0.75, text: 'Hai percorso almeno 3/4 della pista' },
          { ok: w.offLineMs <= 3000, text: 'Non sei uscito dalla linea per più di 3 secondi' },
          { ok: noCrash(results[0]), text: 'Non hai toccato i muri' },
        ],
        notes: [`Percorso ${Math.round(frac * 100)}% della pista, fuori linea per ${(w.offLineMs / 1000).toFixed(1)} s.`],
      };
    },
    hints: ['Per sempre: se il sensore centro vede il nero vai avanti piano; altrimenti, se lo vede il sinistro curva a sinistra, se lo vede il destro curva a destra.',
      'Per curvare senza fermarti usa «ruote: sinistra … destra …» con velocità diverse.'],
  },
  {
    id: 'm09', title: 'Evita gli ostacoli', concept: 'Decisioni con più sensori', skill: 'decisioni', scheda: 'ultrasuoni',
    text: 'Gira per la stanza per 30 secondi senza mai urtare niente, percorrendo almeno 3 metri. Quando trovi un ostacolo, guarda a destra e a sinistra e scegli la strada libera.',
    goals: ['Nessun urto in 30 secondi', 'Percorri almeno 3 metri', 'Usa il sensore di distanza'],
    limitS: 30,
    requires: ['rl_distanza'],
    scenarios: () => [makeScene({ w: 320, h: 220, start: { x: 40, y: 110, deg: 0 },
      boxes: [{ x: 130, y: 40, w: 30, h: 50 }, { x: 210, y: 130, w: 50, h: 30 }, { x: 120, y: 160, w: 25, h: 25 }] })],
    check(results, used) {
      const w = results[0].world;
      return {
        items: [
          { ok: used.has('rl_distanza'), text: 'Hai usato il sensore di distanza' },
          { ok: noCrash(results[0]), text: 'Nessun urto' },
          { ok: w.traveled >= 300, text: 'Hai percorso almeno 3 metri' },
        ],
        notes: [`Percorsi ${fmt(w.traveled)} cm, urti: ${w.collisions}.`],
      };
    },
    hints: ['Per sempre: se distanza < 25 allora ferma, gira di 90 gradi; altrimenti vai avanti.',
      'Per scegliere da che parte girare: gira la testa a sinistra, misura, gira a destra, misura, e confronta i due numeri.'],
  },
  {
    id: 'm10', title: 'Il labirinto', concept: 'Progetto completo con funzioni', skill: 'funzioni', scheda: 'funzioni',
    text: 'Trova l’uscita del labirinto senza urtare. Crea almeno una funzione tua (per esempio «scegli la strada») per tenere ordinato il programma.',
    goals: ['Arriva nel riquadro dell’uscita', 'Nessun urto', 'Usa almeno una funzione'],
    limitS: 120,
    requires: ['procedures_defnoreturn|procedures_defreturn'],
    scenarios: () => [makeScene({ w: 320, h: 240, start: { x: 35, y: 35, deg: 0 },
      boxes: [{ x: 0, y: 75, w: 230, h: 12 }, { x: 90, y: 160, w: 230, h: 12 }],
      zones: [{ x: 250, y: 190, w: 60, h: 45, label: 'uscita' }] })],
    check(results, used) {
      const r = results[0], z = r.world.scene.zones[0];
      return {
        items: [
          { ok: r.world.zonesVisited.has(0), text: 'Hai raggiunto l’uscita' },
          { ok: noCrash(r), text: 'Nessun urto' },
          { ok: used.has('procedures_defnoreturn') || used.has('procedures_defreturn'), text: 'Hai creato una funzione' },
        ],
        notes: [`Urti: ${r.world.collisions}, percorsi ${fmt(r.world.traveled)} cm.`],
      };
    },
    hints: ['Il labirinto ha corridoi a zig-zag: vai avanti finché c’è un muro, poi guarda da che parte è libero.'],
  },
];

export const missionById = (id) => MISSIONS.find(m => m.id === id);

/** Velocità indicativa in cm/s per i testi (velocità 0–255). */
export const cmPerSecond = (v) => Math.round(v * SPEED_CM_PER_UNIT);

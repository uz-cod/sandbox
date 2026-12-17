// Spettacolo: una dimostrazione «scenografica» di cosa sa fare la macchinina vera.
// Usa la stessa API dei blocchi (RealRobot): ogni numero è un piccolo programma, come quelli che scrivi tu.

const RAINBOW = [[255, 0, 0], [255, 100, 0], [255, 200, 0], [0, 255, 0], [0, 200, 255], [0, 0, 255], [160, 0, 255]];

/** I numeri dello spettacolo, nell'ordine. `say` compare grande sullo schermo, `how` spiega quali blocchi servirebbero. */
export const ACTS = [
  { id: 'sveglia', title: 'Il risveglio', say: 'Buongiorno! Mi sto svegliando…',
    how: 'luce a colori + gira la testa + aspetta', run: wakeUp },
  { id: 'trottola', title: 'La trottola', say: 'Guarda come giro!',
    how: 'ruota verso + cambia colore dentro un «ripeti»', run: spin },
  { id: 'nonono', title: 'No, no, no!', say: 'Non mi piacciono i broccoli!',
    how: 'gira la testa a destra e a sinistra, veloce', run: shakeHead },
  { id: 'esploro', title: 'L’esploratore', say: 'Vado a esplorare… attento agli ostacoli!',
    how: 'distanza (cm) + se… altrimenti + gira', run: explore },
  { id: 'danza', title: 'La danza', say: 'Musica! Si balla!',
    how: 'avanti, indietro, scodinzola e luci da discoteca', run: dance },
  { id: 'inchino', title: 'L’inchino', say: 'Grazie, grazie! Sei stato un pubblico fantastico.',
    how: 'testa dritta + luce verde che lampeggia', run: bow },
];

const rgb = (robot, c) => robot.lightRgb(c[0], c[1], c[2]);

async function wakeUp(robot, signal) {
  for (let i = 0; i < 3; i++) {                         // tre «sbadigli» di luce bianca
    await robot.lightRgb(80 * (i + 1), 80 * (i + 1), 60 * (i + 1));
    await robot.sleep(250, signal);
    await robot.lightOff();
    await robot.sleep(200, signal);
  }
  await robot.lightRgb(255, 200, 0);
  for (const a of [150, 30, 120, 60, 90]) {             // si guarda intorno
    await robot.head(a);
    await robot.sleep(350, signal);
  }
}

async function spin(robot, signal) {
  await robot.move('destra', 200);
  for (let i = 0; i < RAINBOW.length * 2; i++) {        // gira mentre i colori cambiano
    await rgb(robot, RAINBOW[i % RAINBOW.length]);
    await robot.sleep(180, signal);
  }
  await robot.stop();
  await robot.sleep(300, signal);
  await robot.move('sinistra', 200);                    // e al contrario, per non avere le vertigini
  await robot.sleep(900, signal);
  await robot.stop();
}

async function shakeHead(robot, signal) {
  await robot.lightRgb(255, 0, 0);
  for (let i = 0; i < 4; i++) {
    await robot.head(40); await robot.sleep(160, signal);
    await robot.head(140); await robot.sleep(160, signal);
  }
  await robot.head(90);
  await robot.lightRgb(255, 100, 0);
  await robot.sleep(400, signal);
}

async function explore(robot, signal, { onInfo } = {}) {
  const end = performance.now() + 14000;
  await robot.head(90);
  while (performance.now() < end) {
    const d = await robot.distance();
    onInfo?.(`Davanti a me: ${d > 0 ? d + ' cm' : 'nessun ostacolo'}`);
    if (d > 0 && d < 25) {
      await robot.stop();
      await robot.lightRgb(255, 0, 0);
      onInfo?.(`Ostacolo a ${d} cm! Guardo a destra e a sinistra…`);
      await robot.head(30); await robot.sleep(350, signal);
      const right = await robot.distance();
      await robot.head(150); await robot.sleep(450, signal);
      const left = await robot.distance();
      await robot.head(90);
      const dir = (left || 999) > (right || 999) ? 'sinistra' : 'destra';
      onInfo?.(`A destra ${right} cm, a sinistra ${left} cm: vado a ${dir}!`);
      await robot.turn(dir, 90, signal);
    } else {
      await robot.lightRgb(0, 200, 255);
      await robot.move('avanti', 120);
      await robot.sleep(150, signal);
    }
  }
  await robot.stop();
}

async function dance(robot, signal) {
  for (let round = 0; round < 2; round++) {
    await rgb(robot, RAINBOW[round * 3]);
    await robot.move('avanti', 160); await robot.sleep(350, signal);      // passo avanti
    await robot.move('indietro', 160); await robot.sleep(350, signal);    // passo indietro
    await robot.stop();
    for (let i = 0; i < 4; i++) {                                         // scodinzola
      await rgb(robot, RAINBOW[(i + round) % RAINBOW.length]);
      await robot.move(i % 2 ? 'sinistra' : 'destra', 220);
      await robot.sleep(170, signal);
    }
    await robot.stop();
    for (const a of [60, 120, 60, 120]) {                                 // testa a tempo
      await robot.head(a); await robot.sleep(200, signal);
    }
  }
  await robot.move('destra', 255);                                        // gran finale: piroetta
  for (let i = 0; i < 6; i++) { await rgb(robot, RAINBOW[i]); await robot.sleep(150, signal); }
  await robot.stop();
}

async function bow(robot, signal) {
  await robot.head(90);
  for (let i = 0; i < 3; i++) {
    await robot.lightRgb(0, 255, 0); await robot.sleep(300, signal);
    await robot.lightOff(); await robot.sleep(200, signal);
  }
  await robot.head(60); await robot.sleep(300, signal);    // un piccolo cenno
  await robot.head(90);
  await robot.lightRgb(0, 120, 0);
}

/**
 * Esegue lo spettacolo. Ritorna quando è finito o fermato (lancia StopSignal se `signal` viene abortito).
 * @param {import('./real.js').RealRobot} robot
 * @param {AbortSignal} signal
 * @param {{ onAct?: (index: number) => void, onInfo?: (text: string) => void }} cb
 */
export async function runDemo(realRobot, signal, { onAct, onInfo } = {}) {
  const guard = () => { if (signal.aborted) throw new DOMException('Fermato', 'AbortError'); };
  // Dopo «Ferma» nessun comando deve più partire: ogni chiamata controlla prima il segnale.
  const robot = new Proxy(realRobot, {
    get(target, key) {
      const v = target[key];
      return typeof v === 'function' ? (...args) => { guard(); return v.apply(target, args); } : v;
    },
  });
  await robot.reset();                        // stato di partenza: motori fermi, luce spenta, testa dritta
  for (let i = 0; i < ACTS.length; i++) {
    guard();
    onAct?.(i);
    onInfo?.('');
    await robot.head(90);                     // ogni numero parte con la testa dritta
    await ACTS[i].run(robot, signal, { onInfo });
    guard();
    await robot.sleep(500, signal);
  }
  await robot.stop();
  await robot.head(90);
}

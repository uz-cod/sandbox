// Laboratorio «Come funziona la macchinina»: i pezzi (schede con prove interattive) e il viaggio di un comando.
// Dati tecnici dal firmware originale (docs/firmware-originale) e dalle schede tecniche dei componenti.

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const comma = (n, d = 1) => n.toFixed(d).replace('.', ',');

export const PARTS = [
  { id: 'uno', n: 1, short: 'Arduino UNO', name: 'Arduino UNO', nick: 'IL CERVELLO', model: 'microcontrollore ATmega328P', color: '#1A5DAD', dark: '#14477F', tint: '#E6EEFB', x: 36, y: 47,
    stats: [['16 MHz', '16 milioni di «tic» al secondo'], ['32 KB', 'memoria per il programma'], ['2 KB', 'RAM: circa 2000 lettere']],
    cosa: 'Esegue il programma che sta dentro la macchinina: legge i sensori, decide e comanda motori, servo e luce. Tutti gli altri pezzi sono collegati a lui.',
    come: 'Ogni pin è come un interruttore elettrico: 5 volt vuol dire 1, 0 volt vuol dire 0. I pin digitali (D0–D13) accendono e spengono cose; i pin analogici (A0–A5) misurano una tensione da 0 a 5 V e la trasformano in un numero da 0 a 1023.',
    sapevi: 'Arduino è nato in Italia, a Ivrea, nel 2005. Il nome viene da un bar della città, a sua volta chiamato come Re Arduino, re d’Italia intorno all’anno 1000.',
    pins: 'D0–D13 · A0–A5', blocco: 'Tutti! Ogni blocco finisce qui.' },
  { id: 'mot', n: 2, short: 'Motori', name: 'Motori e driver', nick: 'I MUSCOLI', model: '4 motori con riduttore · driver DRV8835', color: '#2F5FC4', dark: '#1F4FA8', tint: '#E6EEFB', x: 8, y: 25,
    stats: [['4', 'motori, due per lato'], ['0–255', 'livelli di velocità'], ['~1000', 'accensioni al secondo (PWM)']],
    cosa: 'Fanno girare le ruote. I due motori di sinistra vanno insieme, e così quelli di destra: per curvare la macchinina fa girare un lato più veloce dell’altro, come un carro armato.',
    come: 'Un pin di Arduino dà pochissima corrente, i motori ne vogliono tanta: il driver è un amplificatore. Dentro ha un «ponte H», quattro interruttori elettronici che possono invertire la corrente per andare in retromarcia. La velocità si regola con il PWM: il motore viene acceso e spento velocissimo, e più tempo resta acceso più va forte.',
    sapevi: 'Un motore elettrico funziona anche al contrario: se fai girare una ruota con la mano, il motore produce un po’ di corrente. È un generatore, come la dinamo della bicicletta.',
    pins: 'D5 · D6 (velocità) · D7 · D8 (direzione)', blocco: '«vai avanti», «gira», «ruote»' },
  { id: 'ultra', n: 3, short: 'Ultrasuoni', name: 'Sensore a ultrasuoni', nick: 'LE ORECCHIE DA PIPISTRELLO', model: 'HC-SR04', color: '#12806F', dark: '#0E5F53', tint: '#E8F5F2', x: 50, y: 17,
    stats: [['40 kHz', 'un suono che non puoi sentire'], ['58 µs', 'di eco per ogni centimetro'], ['2–400', 'centimetri di portata']],
    cosa: 'Misura quanto è lontano l’ostacolo davanti. Quelli che sembrano due occhi sono un altoparlante e un microfono.',
    come: 'Arduino manda un impulso sul pin Trig e il sensore lancia 8 «fischi» a 40.000 vibrazioni al secondo. Il suono va, sbatte sull’ostacolo e torna: il pin Echo resta acceso per tutto il tempo del viaggio. Il suono corre a 343 metri al secondo, quindi dal tempo si calcola la distanza.',
    sapevi: 'Pipistrelli e delfini fanno la stessa cosa: si chiama ecolocalizzazione. Le cose morbide, come tende e peluche, assorbono il suono e per il sensore quasi spariscono.',
    pins: 'D13 (Trig) · D12 (Echo)', blocco: '«distanza (cm)»' },
  { id: 'servo', n: 4, short: 'Servo', name: 'Servomotore', nick: 'IL COLLO', model: 'micro servo SG90', color: '#6A48C9', dark: '#5236A3', tint: '#F0EBFC', x: 40, y: 25,
    stats: [['0–180°', 'quanto può girare'], ['50', 'ordini al secondo'], ['0,5–2,5 ms', 'durata dell’ordine']],
    cosa: 'Gira la testa con il sensore a ultrasuoni, così la macchinina può guardare a destra e a sinistra senza muoversi.',
    come: 'Dentro c’è un motorino, degli ingranaggi e un sensore che misura dove si trova l’albero. Arduino manda un impulso ogni 20 millesimi di secondo: più è lungo, più l’angolo è grande. Il circuito interno confronta dove è con dove deve andare e corregge da solo.',
    sapevi: 'Il servo ripete di continuo tre passi: misura dove si trova, lo confronta con dove deve andare e si muove per ridurre la differenza. Questo giro si chiama controllo in retroazione (in inglese feedback) ed è la base dell’automazione: lo usano il termostato di casa e il pilota automatico degli aerei. Lo fai anche tu quando prendi un bicchiere: gli occhi vedono quanto manca e la mano rallenta e si aggiusta finché lo afferra. Nella missione «Segui la linea» sarai tu a programmarne uno!',
    pins: 'D10 (destra-sinistra)', blocco: '«gira la testa»' },
  { id: 'linea', n: 5, short: 'Sensori linea', name: 'Sensori di linea', nick: 'GLI OCCHI PER TERRA', model: '3 × ITR20001 a infrarossi', color: '#0E6B5C', dark: '#0E5F53', tint: '#E8F5F2', x: 50, y: 5,
    stats: [['3', 'sensori: sinistra, centro, destra'], ['0–1023', 'il numero che leggi'], ['IR', 'luce infrarossa, invisibile']],
    cosa: 'Guardano il pavimento sotto il muso: servono per seguire una linea nera e per capire se la macchinina è stata sollevata.',
    come: 'Ogni sensore ha un LED infrarosso che illumina il pavimento e un fototransistor che misura quanta luce torna indietro. Il bianco la rimbalza, il nero la assorbe. Arduino legge una tensione su A0–A2: più luce torna, più il numero è basso.',
    sapevi: 'La luce infrarossa non la vedi, ma molte fotocamere dei telefoni sì: inquadra i sensori con la fotocamera frontale e vedrai i LED accesi.',
    pins: 'A2 · A1 · A0 (S · C · D)', blocco: '«sensore linea», «sulla linea?», «sollevata?»' },
  { id: 'gyro', n: 6, short: 'Giroscopio', name: 'Giroscopio e accelerometro', nick: 'IL SENSO DELL’EQUILIBRIO', model: 'MPU6050', color: '#4C7A2E', dark: '#3A5E22', tint: '#EDF5E6', x: 24, y: 54,
    stats: [['6', 'assi: 3 di spinta e 3 di rotazione'], ['2', 'fili per parlare (I²C)'], ['16 bit', 'ogni misura: 65.536 gradini']],
    cosa: 'Sente quando la macchinina gira e quanto viene spinta. Il firmware lo usa per andare dritto.',
    come: 'Dentro al chip ci sono strutture di silicio microscopiche, più sottili di un capello, che si piegano quando la macchinina accelera o ruota. Il chip misura quanto si piegano e manda i numeri ad Arduino su due fili, uno per i dati e uno per il ritmo.',
    sapevi: 'Lo stesso tipo di sensore c’è nel telefono (per girare lo schermo), nei controller dei videogiochi e nei droni, che senza cadrebbero subito.',
    pins: 'A4 (SDA) · A5 (SCL)', blocco: 'Per ora lo usa il firmware da solo, dentro «vai avanti».' },
  { id: 'led', n: 7, short: 'Luce RGB', name: 'LED RGB', nick: 'LA VOCE COLORATA', model: 'LED intelligente WS2812', color: '#8F5E00', dark: '#7A5200', tint: '#FFF6E3', x: 78, y: 62.5,
    stats: [['3', 'LED in uno: rosso, verde, blu'], ['16,7 mln', 'colori possibili'], ['800.000', 'bit al secondo su un filo']],
    cosa: 'Fa luce del colore che vuoi: per segnalare cosa sta facendo il programma o solo per divertimento.',
    come: 'In un chip di 5 millimetri ci sono tre LED minuscoli e un piccolo circuito. Arduino manda tre numeri da 0 a 255, uno per colore, su un unico filo: il circuito li ricorda e regola ogni LED. Mescolando le tre luci si ottiene ogni colore.',
    sapevi: 'Lo schermo che stai guardando fa la stessa cosa: ogni puntino è fatto di rosso, verde e blu. Avvicina una lente d’ingrandimento allo schermo e li vedrai.',
    pins: 'D4', blocco: '«accendi la luce», «luce RGB»' },
  { id: 'batt', n: 8, short: 'Batteria', name: 'Batteria', nick: 'L’ENERGIA', model: '2 celle al litio in serie', color: '#2E7A3C', dark: '#1C5E31', tint: '#E5F4EA', x: 50, y: 82,
    stats: [['7,4 V', 'due celle da 3,7 V in fila'], ['7,0 V', 'sotto: batteria scarica'], ['5 V', 'quello che serve ad Arduino']],
    cosa: 'Dà energia a tutto: motori, Arduino, ESP32, sensori. Un regolatore abbassa la tensione a 5 V per l’elettronica.',
    come: 'Due celle da 3,7 V messe una dopo l’altra (in serie) sommano le tensioni. Arduino controlla la batteria sul pin A3, ma quel pin regge al massimo 5 V: per questo prima passa da un partitore, due resistenze che ne lasciano arrivare solo un pezzetto.',
    sapevi: 'Il firmware misura la batteria ogni 10 millesimi di secondo e dice che è scarica solo se resta sotto 7 V per 500 misure di fila: così una frenata brusca non fa scattare l’allarme.',
    pins: 'A3', blocco: 'Nessun blocco: la controlla il firmware.' },
  { id: 'esp', n: 9, short: 'ESP32 e camera', name: 'ESP32 e camera', nick: 'L’ANTENNA E L’OCCHIO', model: 'ESP32 · camera OV2640', color: '#B5560C', dark: '#8A4B00', tint: '#FFF1DC', x: 73.3, y: 21,
    stats: [['240 MHz', 'due cervelli, 15 volte Arduino'], ['2,4 GHz', 'onde radio del Wi-Fi'], ['2 Mpx', 'la camera']],
    cosa: 'Crea la rete Wi-Fi della macchinina, riceve i messaggi dal PC e li passa ad Arduino. Manda anche il video della camera.',
    come: 'L’ESP32 fa da router: la macchinina ha l’indirizzo 192.168.4.1. I messaggi arrivano alla «porta» 100 e vengono ricopiati lettera per lettera sul filo seriale verso Arduino. Il video è una fila di foto JPEG, una dopo l’altra, sulla porta 81.',
    sapevi: 'Il Wi-Fi usa onde che oscillano 2,4 miliardi di volte al secondo, la stessa frequenza del forno a microonde (ma con un’energia migliaia di volte più piccola).',
    pins: 'D0 (RX) · D1 (TX)', blocco: 'La scheda «Camera» accanto al simulatore.' },
];

const PIN_MAP = [
  ['D0 D1', 'ESP32 (seriale)', 'esp'], ['D2', 'pulsante', 'uno'], ['D4', 'LED RGB', 'led'], ['D5 D6', 'velocità motori', 'mot'],
  ['D7 D8', 'direzione motori', 'mot'], ['D10', 'servo', 'servo'], ['D12 D13', 'ultrasuoni', 'ultra'],
  ['A0 A1 A2', 'sensori di linea', 'linea'], ['A3', 'batteria', 'batt'], ['A4 A5', 'giroscopio', 'gyro'],
];

const FLOORS = [
  { id: 'bianco', label: 'Pavimento bianco', val: 60, color: '#FFFFFF', y: 84, width: 3, note: 'Il bianco rimbalza quasi tutta la luce: valore basso. Per RoboLuki: «fuori dalla linea».' },
  { id: 'nero', label: 'Linea nera', val: 720, color: '#1B2230', y: 84, width: 1.5, note: 'Il nero assorbe la luce: torna poco e il valore sale. Tra 250 e 850 per RoboLuki sei «sulla linea».' },
  { id: 'aria', label: 'Niente (sollevata)', val: 1010, color: '#FFFFFF', y: 200, width: 1, note: 'Non torna niente: valore sopra 950 su tutti e tre i sensori. Per RoboLuki: «sollevata».' },
];

/** Collegamento tra le schede delle missioni e i pezzi del laboratorio. */
export const SCHEDA_TO_PART = { motori: 'mot', led: 'led', servo: 'servo', ultrasuoni: 'ultra', linea: 'linea' };

const STEPS = [
  { name: 'Il tuo blocco', where: 'nel programma', color: '#2F5FC4', env: 'blocco', icon: 'M4 6h7v4H4zM4 14h7v4H4zM15 6h5M15 10h5M15 14h5M15 18h5', ms: 0,
    title: 'Tu scrivi un blocco', msgLabel: 'IL BLOCCO', msg: 'vai avanti a velocità 150',
    text: 'Tutto parte da qui: un blocco «vai avanti». Per te è chiarissimo, ma la macchinina non capisce le parole. Bisogna tradurlo in un messaggio corto e preciso, sempre scritto nello stesso modo: un protocollo.',
    fun: 'Un protocollo è un accordo su come parlarsi, come le regole di una lettera: indirizzo, saluto, testo, firma. Se uno dei due le cambia, l’altro non capisce più.' },
  { name: 'RoboLuki sul PC', where: 'traduce', color: '#1B2230', env: 'JSON', icon: 'M3 5h18v11H3zM8 20h8M12 16v4', ms: 1,
    title: 'RoboLuki traduce in JSON', msgLabel: 'IL MESSAGGIO', msg: '{"H":"7","N":3,"D1":3,"D2":150}',
    text: 'Il blocco diventa un messaggio in formato JSON, un modo di scrivere i dati che usano tantissimi programmi. N è il numero del comando (3 = muoviti), D1 la direzione (3 = avanti), D2 la velocità. Le parentesi graffe dicono dove il messaggio comincia e finisce.',
    fun: 'H è come il numerino della salumeria: ogni messaggio ha il suo. Quando arriva la risposta con lo stesso numero, RoboLuki sa che quel comando è stato eseguito.' },
  { name: 'Il Wi-Fi', where: 'onde radio 2,4 GHz', color: '#6A48C9', env: 'radio', icon: 'M2 9a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16a5 5 0 0 1 6 0M12 19.5h.01', ms: 3,
    title: 'Il messaggio vola nell’aria', msgLabel: 'INDIRIZZO E PORTA', msg: '192.168.4.1 : 100',
    text: 'Il PC è collegato alla rete Wi-Fi della macchinina. Il messaggio viaggia come onda radio verso l’indirizzo 192.168.4.1, alla porta 100. L’indirizzo è come la via e il numero civico, la porta è come il numero dell’interno: dice a quale programma consegnarlo.',
    fun: 'Il messaggio viaggia su una connessione TCP: se un pezzo si perde per strada, viene rimandato in automatico. Così nessun comando arriva a metà.' },
  { name: 'ESP32', where: 'il postino', color: '#B5560C', env: 'ESP32', icon: 'M7 7h10v10H7zM9 2v5M15 2v5M9 17v5M15 17v5M2 9h5M2 15h5M17 9h5M17 15h5', ms: 5,
    title: 'L’ESP32 riceve e consegna', msgLabel: 'COSA FA CON IL MESSAGGIO', msg: 'riceve → ricopia uguale sul filo verso Arduino',
    text: 'L’ESP32 non legge il comando: lo ricopia lettera per lettera sul filo seriale che lo collega ad Arduino. È un postino che consegna la lettera senza aprirla. Intanto si occupa anche del Wi-Fi e della camera.',
    fun: 'L’ESP32 è 15 volte più veloce di Arduino e ha due «cervelli» (core). Eppure qui fa il lavoro più semplice: il bello è che ognuno fa quello che sa fare meglio.' },
  { name: 'Il filo seriale', where: '9600 baud', color: '#12806F', env: 'bit', icon: 'M2 12h3l2-6 3 12 3-12 3 12 2-6h4', ms: 38, bits: true,
    title: 'Un bit alla volta sul filo', msgLabel: 'QUANTO CI METTE', msg: '31 lettere × 10 bit = 310 bit ÷ 9600 al secondo ≈ 32 ms',
    text: 'Tra ESP32 e Arduino ci sono due fili: uno per parlare (TX) e uno per ascoltare (RX). Ogni lettera viene mandata come una fila di 0 e 1: tensione bassa e tensione alta, un gradino ogni 104 milionesimi di secondo. Tutti e due devono andare allo stesso ritmo, 9600 al secondo, altrimenti leggono lettere sbagliate.',
    fun: 'Ogni lettera è un numero: { vale 123, la A vale 65. Si chiama codice ASCII ed è del 1963: lo usano ancora tutti i computer del mondo.' },
  { name: 'Arduino UNO', where: 'il cervello', color: '#1A5DAD', env: 'N:3', icon: 'M5 5h14v14H5zM9 9h6v6H9z', ms: 39, decode: true,
    title: 'Arduino legge e decide', msgLabel: 'COSA CAPISCE ARDUINO', msg: 'N=3 · D1=3 · D2=150  →  avanti a 150',
    text: 'Arduino raccoglie le lettere finché arriva la graffa chiusa }. Poi legge il numero N e sceglie cosa fare. Per «avanti» mette i pin D7 e D8 a 1 (direzione) e accende il PWM sui pin D5 e D6 con il valore 150.',
    fun: 'Mentre va avanti Arduino legge anche il giroscopio: se la macchinina devia, corregge le due ruote. Il tuo blocco non lo sa, ma c’è un pilota automatico al lavoro.' },
  { name: 'Motori e risposta', where: 'si parte!', color: '#24813F', env: '{7_ok}', icon: 'M5 12l5 5 9-10', ms: 50,
    title: 'Le ruote girano e torna la ricevuta', msgLabel: 'LA RISPOSTA DI ARDUINO', msg: '{7_ok}',
    text: 'Il driver dà corrente ai motori e le ruote girano. Arduino risponde con una ricevuta che contiene lo stesso numero H: «7 fatto». La risposta fa tutto il viaggio al contrario. Quando RoboLuki la riceve, passa al blocco successivo del tuo programma.',
    fun: 'Andata e ritorno ci vogliono circa 50 millesimi di secondo: molto meno di un battito di ciglia, che ne dura circa 300.' },
];

const BULB = '<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#8A4B00" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none"><path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/></svg>';
const CHECK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#24813F" stroke-width="3" stroke-linecap="round" role="img" aria-label="scoperto"><path d="M5 12l5 5 9-10"/></svg>';
const T = 'font-family="Segoe UI, sans-serif"';

function carSvg() {
  const tread = (x, y) => [0, 1, 2, 3, 4].map(i => `M${x + 6} ${y + 20 + i * 20}h50`).join('');
  return `<svg viewBox="0 0 600 480" aria-hidden="true">
<g fill="#2B2F38"><rect x="18" y="64" width="62" height="118" rx="12"/><rect x="520" y="64" width="62" height="118" rx="12"/><rect x="18" y="300" width="62" height="118" rx="12"/><rect x="520" y="300" width="62" height="118" rx="12"/></g>
<path d="${tread(18, 64)}${tread(520, 64)}${tread(18, 300)}${tread(520, 300)}" stroke="#4A505C" stroke-width="4"/>
<rect x="84" y="40" width="432" height="408" rx="34" fill="#3A4252"/>
<rect x="96" y="52" width="408" height="384" rx="26" fill="none" stroke="#4E5869" stroke-width="2" stroke-dasharray="6 6"/>
<rect x="228" y="4" width="144" height="40" rx="8" fill="#0E6B5C"/><g fill="#B9F0E4"><circle cx="262" cy="24" r="8"/><circle cx="300" cy="24" r="8"/><circle cx="338" cy="24" r="8"/></g>
<rect x="250" y="104" width="100" height="30" rx="6" fill="#6A48C9"/><circle cx="300" cy="119" r="7" fill="#D9CCFA"/>
<rect x="212" y="58" width="176" height="44" rx="8" fill="#1F6FB5"/><g fill="#C9D2E0" stroke="#8A95A8" stroke-width="3"><circle cx="252" cy="80" r="17"/><circle cx="348" cy="80" r="17"/></g>
<rect x="404" y="70" width="72" height="62" rx="8" fill="#B5560C"/><circle cx="440" cy="101" r="15" fill="#1B2230" stroke="#FFD9B5" stroke-width="3"/><circle cx="440" cy="101" r="5" fill="#5A7BBF"/>
<rect x="186" y="186" width="228" height="156" rx="10" fill="#1A5DAD"/>
<rect x="196" y="194" width="208" height="8" rx="2" fill="#0F2B52"/><rect x="196" y="326" width="208" height="8" rx="2" fill="#0F2B52"/>
<rect x="262" y="246" width="96" height="30" rx="3" fill="#121821"/><text x="310" y="266" font-size="11" fill="#C9D2E0" text-anchor="middle" ${T}>ATmega328P</text>
<text x="300" y="304" font-size="15" fill="#FFFFFF" text-anchor="middle" font-weight="700" ${T}>UNO</text>
<rect x="364" y="210" width="34" height="26" rx="3" fill="#121821"/>
<rect x="116" y="240" width="52" height="40" rx="6" fill="#4C7A2E"/><rect x="132" y="250" width="20" height="20" rx="2" fill="#121821"/>
<circle cx="466" cy="300" r="20" fill="#FFFFFF" stroke="#C9D2E0" stroke-width="3"/><circle class="lab-car-led" cx="466" cy="300" r="12" fill="#FF8C00"/>
<rect x="190" y="362" width="220" height="64" rx="10" fill="#2E7A3C"/><rect x="202" y="372" width="94" height="44" rx="20" fill="#5FB36D"/><rect x="304" y="372" width="94" height="44" rx="20" fill="#5FB36D"/>
<text x="249" y="399" font-size="13" fill="#0B3014" text-anchor="middle" font-weight="700" ${T}>3,7 V</text><text x="351" y="399" font-size="13" fill="#0B3014" text-anchor="middle" font-weight="700" ${T}>3,7 V</text>
</svg>`;
}

/**
 * Crea il laboratorio dentro `root`.
 * @param {HTMLElement} root
 * @param {{ visited: () => string[], onVisit: (id: string) => void }} opts
 */
export function createLab(root, { visited, onVisit }) {
  const st = { tab: 'pezzi', sel: 'uno', step: 0, speed: 150, dist: 40, ang: 90, floor: 'nero', r: 255, g: 140, b: 0 };
  const q = (s) => root.querySelector(s);
  const qa = (s) => [...root.querySelectorAll(s)];

  root.innerHTML = `
  <div class="lab-tabs seg light" role="tablist" aria-label="Sezioni del laboratorio">
    <button type="button" role="tab" data-labtab="pezzi">I pezzi</button>
    <button type="button" role="tab" data-labtab="viaggio">Il viaggio di un comando</button>
  </div>
  <div class="lab-pane" data-pane="pezzi">
    <section class="lab-left">
      <div class="card lab-car-card">
        <div class="row between baseline"><h1 class="lab-h">Tocca un pezzo per scoprire cosa fa</h1><span class="small muted">vista dall'alto · davanti in su · non in scala</span></div>
        <div class="lab-car">${carSvg()}${PARTS.map(p => `<button type="button" class="lab-hot" data-part="${p.id}" aria-label="${esc(p.name)}" style="left:${p.x}%;top:${p.y}%;--c:${p.color}">${p.n}</button>`).join('')}</div>
        <div class="row between"><span class="small muted">Pezzi scoperti</span><span class="lab-progress"><span class="bar"><span id="lab-bar"></span></span><b id="lab-count"></b></span></div>
      </div>
      <div class="card lab-chips-card">
        <span class="lab-label">TUTTI I PEZZI</span>
        <div class="lab-chips">${PARTS.map(p => `<button type="button" class="lab-chip" data-part="${p.id}" style="--c:${p.color};--t:${p.tint}"><span class="num">${p.n}</span>${esc(p.short)}<span class="seen"></span></button>`).join('')}</div>
      </div>
    </section>
    <article class="card lab-detail" aria-live="polite"></article>
  </div>
  <div class="lab-pane" data-pane="viaggio" hidden></div>`;

  qa('[data-labtab]').forEach(b => b.onclick = () => show(b.dataset.labtab));
  qa('[data-part]').forEach(b => b.onclick = () => select(b.dataset.part));

  function select(id) {
    st.sel = id;
    onVisit(id);
    renderPezzi();
  }

  function renderPezzi() {
    const seen = new Set(visited());
    qa('.lab-hot').forEach(b => { const on = b.dataset.part === st.sel; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
    qa('.lab-chip').forEach(b => {
      const on = b.dataset.part === st.sel;
      b.classList.toggle('on', on); b.setAttribute('aria-pressed', on);
      b.querySelector('.seen').innerHTML = seen.has(b.dataset.part) ? CHECK : '';
    });
    q('#lab-count').textContent = `${seen.size} di ${PARTS.length}`;
    q('#lab-bar').style.width = `${(seen.size / PARTS.length) * 100}%`;

    const i = PARTS.findIndex(p => p.id === st.sel), p = PARTS[i];
    const prev = PARTS[(i + PARTS.length - 1) % PARTS.length], next = PARTS[(i + 1) % PARTS.length];
    const d = q('.lab-detail');
    d.style.setProperty('--c', p.color); d.style.setProperty('--d', p.dark); d.style.setProperty('--t', p.tint);
    d.innerHTML = `
      <div class="lab-head"><span class="lab-big-num">${p.n}</span><div><span class="lab-nick">${esc(p.nick)}</span><h2>${esc(p.name)}</h2><span class="small muted">${esc(p.model)}</span></div></div>
      <div class="lab-stats">${p.stats.map(([v, t]) => `<div><b>${esc(v)}</b><span>${esc(t)}</span></div>`).join('')}</div>
      <div><h3>Cosa fa</h3><p>${esc(p.cosa)}</p></div>
      <div><h3>Come funziona</h3><p>${esc(p.come)}</p></div>
      <section class="lab-try" aria-label="Prova qui"><span class="lab-try-title"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 2 3h10a2 2 0 0 0 2-3l-5-9V3"/></svg>Prova qui</span>${tryHtml(p.id)}</section>
      <div class="lab-fun">${BULB}<div><b>Lo sapevi?</b><span>${esc(p.sapevi)}</span></div></div>
      <div class="lab-facts">
        <div><span class="lab-label">PIN DI ARDUINO</span><span class="mono">${esc(p.pins)}</span></div>
        <div><span class="lab-label">NEI TUOI PROGRAMMI</span><span>${esc(p.blocco)}</span></div>
        <div class="wide"><span class="lab-label">MESSAGGIO CHE PARTE DAL PC</span><span class="lab-frame" id="lab-frame"></span></div>
      </div>
      <div class="row between lab-nav"><button type="button" class="btn line" data-go="${prev.id}">‹ ${esc(prev.short)}</button><button type="button" class="btn dark" data-go="${next.id}">${esc(next.short)} ›</button></div>`;
    d.querySelectorAll('[data-go]').forEach(b => b.onclick = () => { select(b.dataset.go); d.scrollIntoView({ block: 'start', behavior: 'smooth' }); });
    bindTry(p.id, d);
  }

  function tryHtml(id) {
    switch (id) {
      case 'uno': return `<span class="small">Chi è collegato a quale pin di Arduino? Tocca un pin per andare al suo pezzo.</span>
        <div class="lab-pins">${PIN_MAP.map(([pins, what, pid]) => `<button type="button" data-go="${pid}"><span class="mono" style="background:${PARTS.find(x => x.id === pid).color}">${pins}</span>${what}</button>`).join('')}</div>`;
      case 'mot': return `<label for="lab-sl" class="small" id="lab-out"></label><input id="lab-sl" type="range" min="0" max="255" step="5" value="${st.speed}">
        <svg viewBox="0 0 400 90" class="lab-svg" role="img" aria-label="Segnale PWM: onda quadra"><path d="M10 20H390M10 70H390" stroke="#E3E8EF"/><text x="14" y="16" font-size="10" fill="#5A6578" ${T}>acceso</text><text x="14" y="86" font-size="10" fill="#5A6578" ${T}>spento</text><path id="lab-path" fill="none" stroke="#2F5FC4" stroke-width="3" stroke-linejoin="round"/></svg>
        <span class="small muted">Ogni gradino dura circa 1 millesimo di secondo: il motore è troppo lento per accorgersene e «sente» solo la media.</span>
        <span class="small" id="lab-warn"></span>`;
      case 'ultra': return `<label for="lab-sl" class="small" id="lab-out"></label><input id="lab-sl" type="range" min="5" max="200" step="5" value="${st.dist}">
        <svg viewBox="0 0 400 90" class="lab-svg" role="img" aria-label="Onde sonore che vanno verso il muro e tornano"><rect x="10" y="30" width="34" height="30" rx="4" fill="#1F6FB5"/><circle cx="20" cy="45" r="6" fill="#C9D2E0"/><circle cx="34" cy="45" r="6" fill="#C9D2E0"/><path id="lab-path" fill="none" stroke="#12806F" stroke-width="2.5" stroke-linecap="round"/><rect id="lab-wall" y="8" width="12" height="74" fill="#8A95A8"/></svg>
        <span class="small muted">Il suono fa la strada due volte (andata e ritorno): per questo ogni centimetro costa 58 µs e non 29.</span>`;
      case 'servo': return `<label for="lab-sl" class="small" id="lab-out"></label><input id="lab-sl" type="range" min="0" max="180" step="10" value="${st.ang}">
        <svg viewBox="0 0 400 110" class="lab-svg tall" role="img" aria-label="La testa ruota all'angolo scelto"><path d="M30 90a70 70 0 0 1 140 0" fill="none" stroke="#E3E8EF" stroke-width="10"/><g id="lab-head"><rect x="96" y="30" width="8" height="60" rx="3" fill="#6A48C9"/><rect x="76" y="18" width="48" height="18" rx="4" fill="#1F6FB5"/></g><circle cx="100" cy="90" r="10" fill="#6A48C9"/><path id="lab-path" fill="none" stroke="#6A48C9" stroke-width="3" stroke-linejoin="round"/><text x="210" y="104" font-size="10" fill="#5A6578" ${T}>0 ms</text><text x="366" y="104" font-size="10" fill="#5A6578" ${T}>20 ms</text></svg>
        <span class="small muted">150° guarda a sinistra, 90° dritto, 30° a destra: proprio come il blocco «gira la testa».</span>`;
      case 'linea': return `<span class="small">Su cosa passa il sensore centrale?</span>
        <div class="row">${FLOORS.map(f => `<button type="button" class="btn line lab-floor" data-floor="${f.id}">${f.label}</button>`).join('')}</div>
        <svg viewBox="0 0 400 110" class="lab-svg tall" role="img" aria-label="Luce infrarossa che rimbalza sul pavimento"><rect x="60" y="10" width="110" height="26" rx="5" fill="#0E6B5C"/><circle cx="92" cy="23" r="6" fill="#E0533D"/><circle cx="138" cy="23" r="6" fill="#1B2230"/><text x="80" y="50" font-size="10" fill="#5A6578" ${T}>LED IR</text><text x="122" y="50" font-size="10" fill="#5A6578" ${T}>ricevitore</text><rect id="lab-floor" x="20" width="190" height="18" stroke="#C9D2E0"/><path id="lab-path" fill="none" stroke="#E0533D" stroke-dasharray="6 4"/><text x="240" y="40" font-size="13" fill="#3D4757" ${T}>valore letto</text><text id="lab-val" x="240" y="72" font-size="30" font-weight="700" fill="#0E6B5C" ${T}></text><rect x="240" y="84" width="140" height="8" rx="4" fill="#E3E8EF"/><rect id="lab-vbar" x="240" y="84" height="8" rx="4" fill="#12806F"/></svg>
        <span class="small muted" id="lab-out"></span>`;
      case 'gyro': return `<svg viewBox="0 0 400 130" class="lab-svg taller" role="img" aria-label="Gli assi: avanti, lato e imbardata"><rect x="150" y="45" width="100" height="56" rx="10" fill="#3A4252"/><rect x="186" y="62" width="28" height="22" rx="3" fill="#4C7A2E"/><path d="M200 40V10M195 16l5-6 5 6" stroke="#E0533D" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M255 73H300M294 68l6 5-6 5" stroke="#2F5FC4" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M150 108a60 18 0 0 0 100 0" stroke="#24813F" stroke-width="3" fill="none" stroke-linecap="round"/><path d="M244 104l7 4-7 5" stroke="#24813F" stroke-width="3" fill="none" stroke-linecap="round"/><text x="210" y="22" font-size="12" fill="#B0301E" ${T}>avanti</text><text x="306" y="77" font-size="12" fill="#1F4FA8" ${T}>lato</text><text x="20" y="124" font-size="12" fill="#1C5E31" ${T}>imbardata (yaw): girare a destra o a sinistra</text></svg>
        <span class="small muted">Quando gli chiedi «vai avanti», il firmware legge l'imbardata: se la macchinina devia, rallenta una ruota e accelera l'altra. È un piccolo pilota automatico.</span>`;
      case 'led': return `<div class="row lab-led-row"><span class="lab-led" id="lab-led" role="img" aria-label="Colore risultante"></span><div class="lab-rgb">
        ${[['r', 'Rosso', '#B0301E'], ['g', 'Verde', '#1C5E31'], ['b', 'Blu', '#1F4FA8']].map(([k, l, c]) => `<label for="lab-${k}" style="color:${c}">${l} <span id="lab-${k}-v">${st[k]}</span></label><input id="lab-${k}" data-rgb="${k}" type="range" min="0" max="255" step="5" value="${st[k]}">`).join('')}
        </div></div><span class="small muted">Guarda anche il LED sul disegno della macchinina: cambia colore insieme a te.</span>`;
      case 'batt': return `<svg viewBox="0 0 400 120" class="lab-svg tall" role="img" aria-label="Partitore di tensione: due resistenze riducono la tensione della batteria per Arduino"><rect x="14" y="40" width="60" height="40" rx="6" fill="#2E7A3C"/><text x="44" y="65" font-size="13" fill="#FFFFFF" text-anchor="middle" font-weight="700" ${T}>7,4 V</text><path d="M74 60H140" stroke="#1B2230" stroke-width="2.5"/><path d="M140 60l6-10 10 20 10-20 10 20 10-20 6 10" stroke="#B5560C" stroke-width="2.5" fill="none" stroke-linejoin="round"/><path d="M192 60H226" stroke="#1B2230" stroke-width="2.5"/><path d="M226 60v8l-10 6 20 8-20 8 20 8-10 6v8" stroke="#B5560C" stroke-width="2.5" fill="none" stroke-linejoin="round"/><path d="M212 114h28" stroke="#1B2230" stroke-width="2.5"/><path d="M226 60H300" stroke="#1B2230" stroke-width="2.5"/><circle cx="226" cy="60" r="4" fill="#1B2230"/><rect x="300" y="44" width="86" height="32" rx="6" fill="#1A5DAD"/><text x="343" y="65" font-size="12" fill="#FFFFFF" text-anchor="middle" font-weight="700" ${T}>A3 &lt; 5 V</text><text x="146" y="34" font-size="11" fill="#5A6578" ${T}>resistenza 1</text><text x="244" y="100" font-size="11" fill="#5A6578" ${T}>resistenza 2</text></svg>
        <span class="small muted">Due resistenze in fila «dividono» la tensione: Arduino misura un pezzetto e con una moltiplicazione ricava quella vera.</span>`;
      case 'esp': return `<span class="small">L'ESP32 è il postino: riceve i messaggi via radio dal PC e li consegna ad Arduino su due fili.</span>
        <button type="button" class="btn" style="background:#B5560C;color:#fff;align-self:flex-start" id="lab-to-trip">Segui il viaggio di un comando ›</button>`;
      default: return '';
    }
  }

  function bindTry(id, d) {
    const frame = (s) => { d.querySelector('#lab-frame').textContent = s; };
    const out = (html) => { const o = d.querySelector('#lab-out'); if (o) o.innerHTML = html; };
    const path = (s) => d.querySelector('#lab-path')?.setAttribute('d', s);
    const sl = d.querySelector('#lab-sl');
    const update = {
      uno() { frame('{"H":"1","N":100}  → {ok}'); },
      mot() {
        const duty = st.speed / 255; let s = '';
        for (let k = 0; k < 9; k++) {
          const x = 10 + k * 42, on = Math.round(42 * duty), m = k ? 'L' : 'M';
          s += duty <= 0 ? `${m}${x} 70 L${x + 42} 70 ` : duty >= 1 ? `${m}${x} 20 L${x + 42} 20 `
            : `${m}${x} 70 L${x} 20 L${x + on} 20 L${x + on} 70 L${x + 42} 70 `;
        }
        path(s);
        out(`Velocità: <b>${st.speed}</b> su 255 · motore acceso il <b>${Math.round(duty * 100)}%</b> del tempo · tensione media circa <b>${comma(7.4 * duty)} V</b>`);
        d.querySelector('#lab-warn').innerHTML = st.speed > 0 && st.speed < 70
          ? '<b>Attenzione:</b> sotto circa 70 il motore ronza ma non parte. Il ronzio è il PWM che fa vibrare il motore mille volte al secondo, ma la spinta non basta a vincere l’attrito degli ingranaggi. Per questo nei blocchi la velocità più bassa è «piano (80)», e se calcoli una velocità più bassa RoboLuki la alza alla minima.'
          : '';
        frame(`{"H":"2","N":4,"D1":${st.speed},"D2":${st.speed}}  → {2_ok}`);
      },
      ultra() {
        const wallX = 60 + Math.round((st.dist / 200) * 316); let s = '';
        for (let x = 56; x < wallX - 6; x += 22) s += `M${x} 30 q8 15 0 30 `;
        path(s || 'M0 0');
        d.querySelector('#lab-wall').setAttribute('x', wallX);
        out(`Muro a <b>${st.dist} cm</b> · l'eco torna dopo <b>${st.dist * 58} µs</b> (${comma(st.dist * 58 / 1000)} millesimi di secondo)`);
        frame(`{"H":"3","N":21,"D1":2}  → {3_${st.dist}}`);
      },
      servo() {
        const pulse = 0.5 + (st.ang / 180) * 2, pw = Math.round((pulse / 20) * 160);
        d.querySelector('#lab-head').setAttribute('transform', `rotate(${90 - st.ang} 100 90)`);
        path(`M210 90 L210 40 L${210 + pw} 40 L${210 + pw} 90 L370 90`);
        out(`Angolo: <b>${st.ang}°</b> · impulso di <b>${comma(pulse)} ms</b> ogni 20 ms`);
        frame(`{"H":"4","N":5,"D1":1,"D2":${st.ang}}  → {4_ok}`);
      },
      linea() {
        const f = FLOORS.find(x => x.id === st.floor);
        d.querySelectorAll('.lab-floor').forEach(b => { const on = b.dataset.floor === f.id; b.classList.toggle('on', on); b.setAttribute('aria-pressed', on); });
        const fl = d.querySelector('#lab-floor'); fl.setAttribute('y', f.y); fl.setAttribute('fill', f.color);
        path(f.id === 'aria' ? 'M92 30 L92 104' : 'M92 30 L115 84 L138 30');
        d.querySelector('#lab-path').setAttribute('stroke-width', f.width);
        d.querySelector('#lab-val').textContent = f.val;
        d.querySelector('#lab-vbar').setAttribute('width', Math.round((f.val / 1023) * 140));
        out(esc(f.note));
        frame(`{"H":"5","N":22,"D1":1}  → {5_${f.val}}`);
      },
      gyro() { frame('nessuno: lo legge Arduino da solo'); },
      led() {
        const hex = '#' + [st.r, st.g, st.b].map(n => n.toString(16).padStart(2, '0')).join('');
        const led = d.querySelector('#lab-led'); led.style.background = hex; led.style.boxShadow = `0 0 0 1px #C9D2E0, 0 0 24px ${hex}`;
        for (const k of ['r', 'g', 'b']) d.querySelector(`#lab-${k}-v`).textContent = st[k];
        q('.lab-car-led').setAttribute('fill', hex);
        frame(`{"H":"7","N":8,"D1":0,"D2":${st.r},"D3":${st.g},"D4":${st.b}}  → {7_ok}`);
      },
      batt() { frame('nessuno: la controlla Arduino da solo'); },
      esp() { frame('{Heartbeat}  ↔  {Heartbeat}'); },
    }[id];
    const key = { mot: 'speed', ultra: 'dist', servo: 'ang' }[id];
    if (sl && key) sl.oninput = () => { st[key] = Number(sl.value); update(); };
    d.querySelectorAll('[data-rgb]').forEach(s => s.oninput = () => { st[s.dataset.rgb] = Number(s.value); update(); });
    d.querySelectorAll('.lab-floor').forEach(b => b.onclick = () => { st.floor = b.dataset.floor; update(); });
    d.querySelectorAll('.lab-pins [data-go]').forEach(b => b.onclick = () => select(b.dataset.go));
    const trip = d.querySelector('#lab-to-trip'); if (trip) trip.onclick = () => show('viaggio');
    update();
  }

  // ---------------------------------------------------------------- Il viaggio di un comando

  function renderViaggio() {
    const pane = q('[data-pane="viaggio"]');
    const i = st.step, s = STEPS[i], pos = 100 / STEPS.length, envLeft = pos * i + pos / 2;
    const bits = [0, 1, 1, 0, 1, 1, 1, 1, 0, 1];
    pane.innerHTML = `
      <div class="lab-intro"><h1 class="lab-h big">Il viaggio di un comando</h1>
        <p>Premi «Avvia» e la macchinina parte in un attimo. In quell’attimo il tuo blocco fa un lungo viaggio: diventa un messaggio, vola nell’aria, corre su un filo e arriva ai motori. Seguilo passo per passo.</p></div>
      <section class="card lab-stations" aria-label="Le tappe del viaggio">
        <div class="lab-track"><div class="lab-track-bg"></div><div class="lab-track-fg" style="width:${i ? envLeft - 6 : 0}%;background:${s.color}"></div>
          <span class="lab-env" style="left:${envLeft}%;background:${s.color}">${esc(s.env)}</span></div>
        <div class="lab-st-grid">${STEPS.map((x, k) => `<button type="button" data-step="${k}" class="${k === i ? 'on' : ''}" aria-pressed="${k === i}" style="--c:${x.color}">
          <span class="ico" style="opacity:${k <= i ? 1 : 0.35}"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${x.icon}"/></svg></span>
          <span class="lab-label">TAPPA ${k + 1}</span><b>${esc(x.name)}</b><span class="small muted">${esc(x.where)}</span></button>`).join('')}</div>
      </section>
      <div class="lab-trip-row">
        <article class="card lab-step" aria-live="polite" style="border-top:8px solid ${s.color}">
          <div class="row baseline"><span class="lab-label">TAPPA ${i + 1} DI ${STEPS.length}</span><h2>${esc(s.title)}</h2></div>
          <p class="lab-p">${esc(s.text)}</p>
          <div class="col"><span class="lab-label">${esc(s.msgLabel)}</span><div class="lab-msg">${esc(s.msg)}</div></div>
          ${s.bits ? `<div class="col"><span class="small">La prima lettera, <b class="mono">{</b>, sul filo diventa 10 «gradini» di tensione: uno di partenza, 8 di dati (il numero 123 in binario, dal bit più piccolo) e uno di arrivo.</span>
            <div class="lab-bits">${bits.map((v, k) => `<div><div class="cell"><div style="height:${v ? 56 : 14}px;margin-top:${v ? 0 : 42}px;background:${k === 0 || k === 9 ? '#8A95A8' : '#12806F'}"></div></div><b class="mono">${v}</b><span>${k === 0 ? 'start' : k === 9 ? 'stop' : 'b' + (k - 1)}</span></div>`).join('')}</div></div>` : ''}
          ${s.decode ? `<div class="lab-decode">${[['N : 3', 'muoviti'], ['D1 : 3', 'direzione avanti'], ['D2 : 150', 'velocità (su 255)'], ['H : "7"', 'numero della ricevuta']].map(([k, v]) => `<div><b class="mono">${k}</b><span>${v}</span></div>`).join('')}</div>` : ''}
          <div class="lab-fun">${BULB}<span>${esc(s.fun)}</span></div>
          <div class="row between lab-nav"><button type="button" class="btn line" id="lab-prev" ${i === 0 ? 'disabled' : ''}>‹ Tappa precedente</button>
            <button type="button" class="btn dark" id="lab-next">${i === STEPS.length - 1 ? 'Ricomincia il viaggio ↺' : 'Tappa successiva ›'}</button></div>
        </article>
        <aside class="lab-aside">
          <div class="card"><span class="lab-label">CRONOMETRO DEL VIAGGIO</span><span class="lab-clock">≈ ${s.ms} <small>ms</small></span>
            <span class="small muted">Millesimi di secondo passati da quando hai premuto «Avvia». Il tratto più lento è il filo seriale: 9600 bit al secondo, cioè circa 960 lettere al secondo.</span></div>
          <div class="card"><div class="row"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#C62F2F" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12h4l2-5 4 10 2-5h6"/></svg><h3>Il battito del cuore</h3></div>
            <p class="lab-p sm">Ogni secondo la macchinina manda <code>{Heartbeat}</code> e RoboLuki lo rimanda indietro. Se il PC si spegne o va fuori portata, il battito si ferma e la macchinina spegne i motori da sola. È una regola di sicurezza che usano anche i robot nelle fabbriche.</p></div>
          <div class="card"><h3>Perché aspettare la risposta?</h3>
            <p class="lab-p sm">RoboLuki manda un comando alla volta e aspetta la ricevuta con lo stesso numero «H». Se mandasse tutto insieme, Arduino (che ha poca memoria) perderebbe dei pezzi. Se la ricevuta non arriva entro 1,5 secondi, RoboLuki ti avvisa.</p></div>
        </aside>
      </div>`;
    pane.querySelectorAll('[data-step]').forEach(b => b.onclick = () => { st.step = Number(b.dataset.step); renderViaggio(); });
    pane.querySelector('#lab-prev').onclick = () => { st.step = Math.max(0, st.step - 1); renderViaggio(); };
    pane.querySelector('#lab-next').onclick = () => { st.step = (st.step + 1) % STEPS.length; renderViaggio(); };
  }

  function show(tab = st.tab, partId = null) {
    st.tab = tab;
    qa('[data-labtab]').forEach(b => { const on = b.dataset.labtab === tab; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
    qa('.lab-pane').forEach(p => p.hidden = p.dataset.pane !== tab);
    if (tab === 'pezzi') { if (partId) st.sel = partId; onVisit(st.sel); renderPezzi(); } else renderViaggio();
  }

  return { show };
}

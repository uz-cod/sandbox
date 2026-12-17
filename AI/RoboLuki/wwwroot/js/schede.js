// Schede «Come funziona»: un disegno e poche righe sul componente usato nella missione.

export const SCHEDE = {
  motori: {
    title: 'Come funzionano i motori',
    svg: `<svg viewBox="0 0 220 160" role="img" aria-label="Due motori collegati al driver"><rect x="80" y="55" width="60" height="50" rx="6" fill="#1B2230"/><text x="110" y="84" fill="#FFB547" font-size="11" text-anchor="middle" font-family="Segoe UI">DRV8835</text><rect x="10" y="60" width="40" height="40" rx="20" fill="#4A5568"/><rect x="170" y="60" width="40" height="40" rx="20" fill="#4A5568"/><path d="M50 80h30M140 80h30" stroke="#2F5FC4" stroke-width="4"/><text x="110" y="130" font-size="11" text-anchor="middle" fill="#3D4757" font-family="Segoe UI">PWM D5 · D6</text></svg>`,
    html: `<p>Ogni ruota ha un <b>motore elettrico</b>. L'Arduino non può dare abbastanza corrente ai motori, quindi comanda un <b>driver</b> (il chip DRV8835) che fa da "interruttore potente".</p>
<p>La <b>velocità</b> (da 0 a 255) si regola col <b>PWM</b>: il driver accende e spegne il motore migliaia di volte al secondo. Più a lungo resta acceso in ogni ciclo, più il motore gira veloce.</p>
<p>Per <b>girare sul posto</b> una ruota va avanti e l'altra indietro. Per <b>curvare</b> basta far girare una ruota più veloce dell'altra.</p>`,
  },
  led: {
    title: 'Come funziona il LED colorato',
    svg: `<svg viewBox="0 0 220 160" role="img" aria-label="Un LED con tre colori"><circle cx="80" cy="70" r="30" fill="#FF3B3B" opacity=".7"/><circle cx="120" cy="70" r="30" fill="#3BCF5B" opacity=".7"/><circle cx="100" cy="100" r="30" fill="#3B6BFF" opacity=".7"/><text x="110" y="150" font-size="11" text-anchor="middle" fill="#3D4757" font-family="Segoe UI">pin D4</text></svg>`,
    html: `<p>Il LED della macchinina (un WS2812) contiene in realtà <b>tre piccoli LED</b>: rosso, verde e blu.</p>
<p>Accendendoli con forze diverse (ognuno da 0 a 255) si ottengono tutti i colori: rosso + verde = giallo, tutti e tre al massimo = bianco.</p>
<p>È lo stesso trucco dello schermo che stai guardando: ogni puntino è fatto di rosso, verde e blu.</p>`,
  },
  servo: {
    title: 'Come funziona il servo',
    svg: `<svg viewBox="0 0 220 160" role="img" aria-label="Un servo con gli angoli"><rect x="80" y="90" width="60" height="40" rx="5" fill="#6A48C9"/><path d="M110 90 L110 30" stroke="#1B2230" stroke-width="6" stroke-linecap="round"/><path d="M110 90 L60 55" stroke="#C3CAD5" stroke-width="3" stroke-dasharray="4 3"/><path d="M110 90 L160 55" stroke="#C3CAD5" stroke-width="3" stroke-dasharray="4 3"/><text x="45" y="50" font-size="11" fill="#3D4757" font-family="Segoe UI">150°</text><text x="160" y="50" font-size="11" fill="#3D4757" font-family="Segoe UI">30°</text><text x="100" y="22" font-size="11" fill="#3D4757" font-family="Segoe UI">90°</text></svg>`,
    html: `<p>Il <b>servo</b> è un motore speciale che non gira all'infinito: si mette a un <b>angolo preciso</b>, da 0 a 180 gradi, e ci resta.</p>
<p>Dentro ha un motore, degli ingranaggi e un sensore che misura l'angolo. Un piccolo circuito confronta l'angolo voluto con quello misurato e corregge: è un <b>controllo in retroazione</b>!</p>
<p>Sulla macchinina il servo (pin 10) porta il sensore a ultrasuoni: 90° = avanti, 150° = sinistra, 30° = destra.</p>`,
  },
  ultrasuoni: {
    title: 'Come funziona il sensore a ultrasuoni',
    svg: `<svg viewBox="0 0 220 160" role="img" aria-label="Il suono va verso il muro e torna indietro"><rect x="10" y="60" width="40" height="40" rx="6" fill="#12806F"/><circle cx="22" cy="80" r="7" fill="#E8F5F2"/><circle cx="38" cy="80" r="7" fill="#E8F5F2"/><rect x="185" y="20" width="14" height="120" fill="#8A6F4E"/><path d="M60 70 q60 -20 120 0" stroke="#12806F" stroke-width="2" fill="none" stroke-dasharray="5 4"/><path d="M180 90 q-60 20 -120 0" stroke="#B5560C" stroke-width="2" fill="none" stroke-dasharray="5 4"/><text x="110" y="150" font-size="11" text-anchor="middle" fill="#3D4757" font-family="Segoe UI">Trig D13 · Echo D12</text></svg>`,
    html: `<p>Il sensore ha due "occhi": uno è un <b>altoparlante</b> e l'altro un <b>microfono</b>. Manda un suono acutissimo (ultrasuono, non lo senti) e ascolta l'eco che torna dal muro.</p>
<p>Il suono viaggia a circa <b>343 metri al secondo</b>. L'Arduino misura quanto tempo passa tra andata e ritorno e calcola: <b>distanza = tempo × velocità del suono ÷ 2</b> (diviso 2 perché il suono fa andata e ritorno).</p>
<p>Funziona male con oggetti morbidi (il suono non rimbalza) o molto inclinati (l'eco va da un'altra parte).</p>`,
  },
  linea: {
    title: 'Come funziona il sensore di linea',
    svg: `<svg viewBox="0 0 220 160" role="img" aria-label="Luce infrarossa che rimbalza sul pavimento"><rect x="40" y="20" width="140" height="30" rx="5" fill="#1B2230"/><circle cx="80" cy="50" r="6" fill="#FF6B6B"/><circle cx="140" cy="50" r="6" fill="#C9D2E0"/><rect x="20" y="120" width="90" height="14" fill="#F3F0E8" stroke="#C3CAD5"/><rect x="110" y="120" width="90" height="14" fill="#1B2230"/><path d="M80 56 L70 118 M150 118 L140 56" stroke="#E0533D" stroke-width="2" stroke-dasharray="4 3"/><text x="110" y="153" font-size="11" text-anchor="middle" fill="#3D4757" font-family="Segoe UI">A0 · A1 · A2</text></svg>`,
    html: `<p>Sotto la macchinina ci sono tre sensori. Ognuno ha un <b>LED infrarosso</b> che illumina il pavimento e un <b>fototransistor</b> che misura quanta luce torna indietro.</p>
<p>Il chiaro riflette tanta luce, il nero ne assorbe quasi tutta. L'Arduino legge una tensione con un <b>ingresso analogico</b> e la trasforma in un numero da <b>0 a 1023</b>: sul chiaro numeri bassi, sul nero numeri alti.</p>
<p>Per decidere "nero o chiaro" serve una <b>soglia</b>: per esempio "nero se il valore è più di 500". Guarda i numeri nel Grafico per sceglierla bene.</p>`,
  },
  funzioni: {
    title: 'A cosa servono le funzioni',
    svg: `<svg viewBox="0 0 220 160" role="img" aria-label="Un blocco funzione usato più volte"><rect x="20" y="20" width="110" height="34" rx="6" fill="#7A3E9D"/><text x="75" y="42" fill="#fff" font-size="12" text-anchor="middle" font-family="Segoe UI">scegli la strada</text><rect x="100" y="80" width="100" height="22" rx="5" fill="#7A3E9D" opacity=".75"/><rect x="100" y="110" width="100" height="22" rx="5" fill="#7A3E9D" opacity=".75"/><path d="M75 54 V91 H100 M75 91 V121 H100" stroke="#7A3E9D" stroke-width="2" fill="none"/></svg>`,
    html: `<p>Una <b>funzione</b> è un gruppo di blocchi a cui dai un nome. Poi la usi come se fosse un blocco nuovo, tutte le volte che vuoi.</p>
<p>Gli ingegneri le usano per spezzare un problema grande in pezzi piccoli e per non riscrivere le stesse cose: «guarda a destra e a sinistra», «scegli la strada», «fai un lato del quadrato».</p>`,
  },
};

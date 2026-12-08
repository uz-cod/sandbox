# Calcio Pixel

Calcio dall'alto in stile anni '90 (visuale larga, omini di pochi pixel, controllo a un pulsante,
**aftertouch** sul tiro) scritto in **C# / .NET 10**, che gira nel browser via **Blazor WebAssembly**.
Squadre, grafica e nomi sono originali (ROSSI contro AZZURRI, squadre di fantasia).

**Gioca online:** https://uz-cod.github.io/sandbox/calcio-pixel/ (GitHub Pages)

```
dotnet run --project CalcioPixel.Web      # poi apri l'URL che stampa (di solito http://localhost:5000)
dotnet test                               # 56 test: fisica, regole, falli, controlli, opzioni, partite CPU vs CPU
dotnet publish CalcioPixel.Web -c Release -o out   # sito statico in out/wwwroot
```

Serve l'SDK .NET 10. Su Ubuntu 24.04 basta `sudo apt install dotnet-sdk-10.0`; il pacchetto del
runtime WebAssembly viene scaricato da NuGet al primo restore, non serve il workload `wasm-tools`
(niente AOT). L'output di `publish` è un sito statico: va bene qualsiasi hosting (GitHub Pages,
Netlify, un bucket). `index.html` usa `<base href="./">`, quindi funziona anche sotto una sottocartella.

## Deploy

**Regola di lavoro:** si fa commit in locale e si pusha solo quando Davide scrive "pusha". Ogni
"pusha" porta i commit sia sul ramo di lavoro sia su `main` (fast-forward), così il workflow qui
sotto pubblica subito la nuova versione online.

`.github/workflows/pages.yml` pubblica a ogni push su `main` che tocca `AI/CalcioPixel/**`,
`AI/lecco-3d/dist/**`, `.github/pages/**` o il workflow stesso. GitHub Pages ha un solo sito per
repository e ogni deploy lo sostituisce per intero, quindi il workflow assembla sempre tutto:

| Percorso | Contenuto |
|---|---|
| `/sandbox/` | redirect a `/sandbox/lecco-3d/` (`.github/pages/index.html`), mantiene `?query` e `#hash` |
| `/sandbox/lecco-3d/` | Lecco 3D (`AI/lecco-3d/dist`) |
| `/sandbox/calcio-pixel/` | questo gioco |

**Versione.** In basso a destra nel menu c'è `V1.0.<revisione>  <data di build>`: la revisione è il
numero di commit che toccano `AI/CalcioPixel` (contando anche quelli di prima dello spostamento, in
`Games/CalcioPixel`), +1 se ci sono modifiche non committate. La calcola un target MSBuild nel
csproj del progetto Web (`git rev-list --count`), che genera `BuildInfo.g.cs` in `obj/`; per questo il
workflow fa il checkout con tutta la history (`fetch-depth: 0`). Se online vedi lo stesso numero di
`git log --oneline -- AI/CalcioPixel Games/CalcioPixel | wc -l`, stai giocando l'ultima versione.

Prima del publish esegue i test: se falliscono, non pubblica nulla. Le copie precompresse `.br`/`.gz`
vengono tolte, perché Pages comprime da sé.

## Comandi

| | Tastiera | Gamepad |
|---|---|---|
| Muovi (8 direzioni) | frecce o WASD | levetta o croce |
| Fuoco | Spazio, Shift sinistro, Invio, Shift destro, 0 del tastierino | qualsiasi tasto frontale |
| Pausa / Menu | P / Esc | Start / Select |

A due giocatori: G1 usa WASD + Spazio (o Shift sinistro), G2 usa le frecce + Invio (o Shift destro,
0 del tastierino), oppure due gamepad. A un giocatore valgono tutti.

**Prova tasti.** Molte tastiere (soprattutto dei portatili) non riescono a leggere certe combinazioni
di tre tasti, per esempio Giù + Sinistra + Spazio: il tasto di tiro semplicemente non arriva al
browser, e sembra che il passaggio "non vada". In pausa (P) c'è una riga che mostra in tempo reale
le direzioni e il FUOCO che il gioco riceve: se tenendo direzione + fuoco FUOCO non si accende, è la
tastiera. Basta usare un altro tasto di tiro (su un'altra zona della tastiera) o un gamepad.

* **Con la palla**: tocco breve (meno di 0,2 s) = passaggio al compagno nella direzione della leva,
  portiere compreso (il retropassaggio quando arretri); se nessuno è entro ~53° dalla leva cerca
  entro ~75°, altrimenti calcia nello spazio. Tieni premuto = tiro, più a lungo tieni più è forte e
  alto (a 0,65 s parte da solo alla massima potenza).
* **Aftertouch**: per mezzo secondo dopo ogni calcio la leva modifica il pallone. Di lato dà effetto
  (il tiro a giro), all'indietro lo alza (pallonetto), in avanti lo tiene basso. L'effetto è forte:
  su un tiro da 25 m un tocco di leva di lato (~0,15 s) lo piega di 6-7 m, la leva tenuta per tutta
  la finestra di 9-12 m, abbastanza da mirare fuori dal palo e farlo rientrare. Lo spin massimo è
  1,2 rad/s di rotazione della traiettoria e si smorza lentamente, quindi la curva continua per
  tutto il volo.
* **Palla al piede**: resta incollata alla scarpa. Quando cambi direzione gira attorno ai piedi
  (in un'inversione a U ci mette 7-8 tick, circa 0,13 s) e mentre corri saltella di qualche
  centimetro a ogni tocco.
* **Controllo "calamitato"**: un pallone che passa vicino viene stoppato senza doverci girare
  intorno. Raggio di controllo: 1,4 m per il destinatario del passaggio, 1,3 m per il giocatore che
  controlli, 1,0 m per i compagni di chi ha passato, 0,8 m per gli avversari (0,7 m per tutti se il
  pallone arriva a più di 20 m/s rispetto al giocatore). Il pallone viene poi richiamato ai piedi in
  circa un decimo di secondo.
* **Ricezione assistita**: dopo un passaggio il controllo passa al ricevitore. Finché la leva resta
  com'era al momento del passaggio (o la lasci), il ricevitore va da solo incontro al pallone sulla
  sua traiettoria; appena la sposti altrove lo guidi tu. Prima si fermava di colpo, o correva via
  nella stessa direzione del pallone, e il passaggio laterale andava quasi sempre perso.
* **Senza palla**: se il pallone ti arriva addosso (anche alto), fuoco = tiro al volo o colpo di
  testa nella direzione della leva; entro 6 m dal pallone fuoco = scivolata; più lontano fuoco =
  **cambio giocatore**, prendi il compagno più vicino al pallone.
* **Scivolata e falli**: se prendi l'uomo prima del pallone (il pallone non è a portata della
  scarpa) è fallo; se prendi il pallone ma entri da dietro, l'arbitro fischia una volta su tre.
  Un fallo da dietro rischia molto di più il cartellino (giallo 45%, rosso diretto 7%) di uno
  laterale o frontale (giallo 15%). Al secondo giallo scatta il rosso e la squadra resta in
  inferiorità (mai sotto i sette giocatori).
* **Punizione**: si batte dal punto del fallo. Entro 32 m dalla porta c'è la barriera a 9,15 m
  (3 uomini, 4 entro 22 m). Tocco = passaggio; tenendo premuto entro 35 m tiri direttamente,
  alto per scavalcare la barriera, e con l'aftertouch lo pieghi attorno o lo abbassi.
* **Rigore**: fallo nella propria area. La leva sceglie il lato (dritta = centrale, sinistra o
  destra = verso quel palo). Tocco = piatto rasoterra, tenuto = tiro forte. Il portiere sceglie al
  momento del tiro: tuffo a sinistra, tuffo a destra o fermo al centro.
* **Chi controlli** (freccia sopra la testa e anello ai piedi, gialli per G1, azzurri per G2):
  1. chi ha la palla, chi batte un calcio piazzato o chi riceve il tuo passaggio, subito;
  2. altrimenti il giocatore di movimento più vicino a dove sta andando il pallone (punto di caduta
     se è in aria, punto in cui rallenta se rotola), ma solo se è più vicino di almeno 2,5 m rispetto
     a quello attuale e non prima di mezzo secondo dall'ultimo cambio, e mai durante una scivolata;
  3. oppure quando lo chiedi tu con fuoco lontano dal pallone.
* I portieri sono guidati dalla CPU. Il portiere prevede la traiettoria **senza** l'effetto: i tiri
  a giro sono il modo migliore per batterlo.

## Da smartphone (touch)

Comandi pensati per il telefono in orizzontale (`wwwroot/js/touch.js`), attivi al primo tocco:

* **Pollice sinistro, joystick mobile**: compare dove appoggi il dito, ovunque nella metà sinistra
  dello schermo; 8 direzioni a settori di 45° (le diagonali sono facili quanto gli assi). Se trascini
  il dito oltre il bordo, la base lo segue.
* **Pollice destro, gesti** (metà destra):
  * **tocco** = come un tocco breve del fuoco: passaggio verso il joystick, scivolata, cambio giocatore;
  * **swipe** = tiro nella direzione **esatta** dello swipe (non solo le 8 della leva). La potenza è
    la migliore tra velocità (piena a 1,8 lati corti dello schermo al secondo: un colpo deciso) e
    lunghezza (piena a mezzo lato corto: uno swipe lungo anche se lento). La scia passa dal giallo
    al rosso con la potenza;
  * **swipe curvo** = tiro a giro: il pallone parte verso l'esterno della curva e lo spin lo fa
    rientrare, come il dito. Effetto pieno quando la curva si allontana dalla corda del 18% della
    sua lunghezza; sotto il 4% è ignorata (il pollice che ruota disegna sempre un arco leggero);
  * **senza palla** lo swipe è un "fuoco" nella sua direzione: scivolata, tiro al volo o colpo di testa;
  * sui calci piazzati vale lo stesso (rigore: lo swipe sceglie il punto, anche fuori).
* **Menu**: si toccano le voci (sulla durata, metà sinistra = meno, destra = più). In partita c'è il
  pulsante pausa in alto a destra, in pausa RIPRENDI e MENU.
* Al primo tocco chiede lo schermo intero e blocca l'orizzontale dove il browser lo permette
  (Android); in verticale mostra "RUOTA IL TELEFONO". Vibrazione breve al tiro (Android).

**PC o smartphone, in automatico.** Su un PC la visuale è 384×288 (4:3, 48 m di campo in altezza)
con scala intera, pixel nitidi, e si gioca da tastiera o gamepad. Su un telefono (schermo touch col lato
corto sotto i 600 px) in orizzontale, durante la partita la visuale prende la forma dello schermo:
492 px di larghezza, cioè tutta la larghezza del campo più un metro di tribuna per lato (non si
scorre di lato, solo avanti e indietro), e l'altezza in proporzione (circa 34-37 m), così gli omini
vengono circa il 40% più grandi. Il menu resta 4:3 ma riempie lo schermo; il radar va in alto a
destra (sotto il pollice destro non si vedrebbe) e il pulsante pausa in alto al centro. La telecamera
in C# riceve la dimensione della visuale con `GameHost.SetView`.

Lato C#: i tocchi diventano il bit Fire per qualche frame; lo swipe passa da `GameHost.TouchSwipe`
→ `Match.QueueSwipe(direzione, potenza, effetto)` e viene usato al tick successivo (o scartato dopo
0,25 s se il giocatore è a terra). Con `?debug` nell'URL la pagina espone l'ultimo frame
(`globalThis.__calcio`) per i test automatici nel browser.

## Modalità e opzioni

Il menu ha cinque voci: **ALLENAMENTO**, **1 GIOCATORE CONTRO CPU**, **2 GIOCATORI**, **DURATA** e
**OPZIONI** (frecce + fuoco, oppure tocco; nelle opzioni sinistra/destra cambia il valore, ESC torna
indietro). Le opzioni valgono per le partite e per l'allenamento.

* **Allenamento**: tu contro dieci birilli e un portiere vero, senza cronometro. I birilli sono fissi:
  uno slalom al centro, due "difensori" al limite dell'area, due sulle fasce e uno sul primo palo
  per i cross. La palla rimbalza sui birilli, e se ci entri in dribbling la perdi. Le rimesse sono
  sempre tue: un tiro fuori torna come punizione da 25 m, e il portiere ti ridà sempre il pallone.
  In basso scorrono i consigli (diversi per tastiera e touch).
* **Meteo** (casuale di default, scelto a inizio partita):
  * *pioggia*: la palla scivola (attrito 2,6 invece di 4 m/s²) e rimbalza bassa; il portiere trattiene
    meno tiri e il pallone bagnato gli sfugge davanti, buono per la ribattuta;
  * *neve*: campo bianco con linee blu, palla arancione, tutti più lenti del 10%, palla che si ferma prima;
  * *fango*: chiazze in area e a centrocampo, la palla si pianta (attrito 7,5) e quasi non rimbalza;
  * *vento*: 4-7 m/s a raffiche, sposta i palloni alti (più sono alti più deviano, fino a 3-4 m su
    un lancio lungo) e lascia stare quelli rasoterra; la freccia in alto a sinistra dice da dove soffia.
  I passaggi della CPU tengono conto dell'attrito del campo.
* **Campo lunghissimo**: 525 m, cinque volte un campo vero, come nei cartoni. Tutto il resto è
  identico a una partita normale: stesse strisce del prato, stesse aree, stesso radar (in scala,
  scorre con la telecamera), stesso schieramento al calcio d'inizio. Le squadre restano un blocco
  di 105 m che si sposta con il pallone: cambia solo quanta strada c'è da fare per arrivare in porta.
* **Buche nel campo**: ogni 10-18 s si apre una buca nera (prima lampeggia due secondi con un "!",
  poi resta aperta 14 s e si richiude). Il pallone le evita per magia, girandoci attorno; il
  giocatore che controlli, se ci passa sopra, ci cade dentro (spunta solo la testa con le braccia che
  si agitano) ed è **gol per gli avversari**. I giocatori della CPU le aggirano.
* **Palla di fuoco**: ogni 20-35 s il pallone fuma per un secondo e mezzo (avviso grigio in alto)
  e poi prende fuoco per 6 s (fiamme, scia di fumo, avviso rosso "NON TOCCARLA"). Chi lo tocca
  mentre brucia (controllo, colpo di testa, parata, o ce l'ha ancora tra i piedi quando si accende)
  non lo controlla: il pallone gli schizza via e lui viene **ammonito** (seconda gialla = rosso).
  La CPU, quando fuma, se ne libera subito e, quando brucia, gli sta alla larga, portiere compreso.

Sempre attivi nelle partite (non in allenamento):

* **Specialità dei giocatori**: ogni squadra ha un *BOMBER* (tiri +12%), un'*ALA VELOCE* (+10% di
  velocità) e un *MACELLAIO* (scivola tre volte più spesso, vince più contrasti, viene ammonito più
  facilmente); a volte il portiere è una *SAPONETTA* (trattiene meno tiri e se li lascia scappare).
  Quando uno di loro prende palla gli compare sopra la testa un cartellino colorato con numero e
  specialità (al massimo una volta ogni 25 s per giocatore).
* **Barella**: dopo un fallo cattivo (da dietro e sanzionato con un cartellino, circa una volta a
  partita) chi lo subisce resta a terra con le stelline intorno alla testa. Entrano due scimmie con
  una barella dalla linea laterale più vicina, lo caricano e lo portano fuori: la sua squadra gioca
  con un uomo in meno (mai sotto i sette).
* **Arresto**: a ogni espulsione entra un poliziotto che si avvicina al giocatore, lo ammanetta
  ("CLICK!") e lo porta via tenendolo per il braccio, con il cartello "ARRESTATO!".
  La punizione (e il cronometro) aspetta finché il giocatore non è sulla barella o in manette;
  l'uscita dal campo avviene a gioco ripreso. Durante la scena la telecamera va a guardarla e gli
  altri giocatori stanno a 7 m di distanza.

Con `?debug` nell'URL la console del browser ha `__calcio.debug('hole' | 'fire' | 'foul' | 'red')`
per far comparire subito una buca davanti al tuo giocatore, la palla di fuoco, un fallo con barella
o un'espulsione con arresto.

## Architettura

```
CalcioPixel.Core    logica di gioco pura (nessuna dipendenza dal browser), deterministica dato il seed
CalcioPixel.Web     host Blazor WASM: un componente con il <canvas> e GameHost ([JSExport]/[JSImport])
  wwwroot/js/game.js  renderer, input, audio: il lato JavaScript, volutamente sottile
CalcioPixel.Tests   xUnit sul Core
```

**Il confine C# ↔ JS.** JavaScript tiene il ciclo `requestAnimationFrame` e a ogni frame chiama
`GameHost.Frame(dt, p1, p2)` (`[JSExport]`), passando i tasti come bitmask. C# avanza la simulazione e
riempie un unico `double[]` (layout in `RenderLayout.cs`: telecamera, punteggio, palla, meteo, buche,
fuoco, fino a 32 sprite × 8 valori tra giocatori, birilli e attori delle scenette), che consegna con **una sola** chiamata `[JSImport] Render(Span<double>)` marshalata come
`JSType.MemoryView`: è una vista sulla memoria WASM, niente copie per sprite né serializzazione. JS ne
fa uno `slice()` e disegna. Così le chiamate di interop per frame sono due, qualunque sia il numero di
oggetti in campo.

**Timestep fisso.** `Game.Update` accumula il tempo reale e fa avanzare `Match` a 60 Hz esatti
(`Match.Dt`), quindi la fisica è la stessa a 60, 120 o 144 Hz. Una pressione più corta di un tick
viene trattenuta finché almeno un tick l'ha vista (altrimenti sui monitor a 120 Hz si perderebbero i
tocchi brevi).

**Pallone.** Posizione 2D sul piano più quota `Z`; gravità, rimbalzo con coefficiente di restituzione,
attrito volvente costante a terra, resistenza dell'aria. L'effetto (`Spin`, rad/s) ruota il vettore
velocità a ogni passo (`v += Perp(v) · spin · dt`): un Magnus semplificato che dà la curva a banana.
In volo il pallone è integrato in 4 sottopassi per tick, così a 30 m/s non "salta" i pali (raggio 6 cm).

**Regole.** Gol (palla oltre la linea tra i pali e sotto la traversa), pali e traversa, rimesse
laterali, calci d'angolo, rinvii dal fondo, calcio d'inizio, due tempi con cambio di campo, cartelloni
a bordo campo, falli in scivolata con punizioni (barriera), rigori, gialli e rossi. Niente
fuorigioco, come nei giochi arcade dell'epoca.

**Ritmo.** Volutamente nervoso: accelerazione del giocatore controllato 140 m/s² (si gira e scatta
quasi all'istante), CPU 55 m/s², corsa 8 m/s, tiri fino a 36 m/s, passaggi più tesi, telecamera
più reattiva, calci piazzati battuti subito.

**IA.** Modulo 4-4-2: ogni giocatore ha una posizione "di casa" in coordinate relative alla squadra
(X in [-1, 1], profondità 0-1) che si sposta col pallone e col possesso; i difensori restano tra palla
e porta. Uno o due "inseguitori" per squadra vanno sul pallone (sul punto di atterraggio se è in aria,
o sul punto di intercetto se rotola). Chi ha palla valuta a intervalli: tiro (probabilità crescente
con la vicinanza), passaggio (punteggio = avanzamento + spazio del ricevente + linea di passaggio
libera) o dribbling verso la porta schivando gli avversari davanti. Passaggi rasoterra con velocità
calcolata perché arrivino a circa 8 m/s (`v0² = v1² + 2ad`), palloni alti quando la linea è chiusa.
Il portiere si mette sulla bisettrice palla-porta, si tuffa sulla traiettoria prevista e para con una
probabilità che cala con la velocità del tiro (una sola estrazione per calcio, via `Ball.KickId`).

**Bilanciamento.** I test `Cpu_versus_cpu_plays_a_whole_match` giocano partite intere senza nessuno ai
comandi. Su 20 partite da 2×4 minuti (con le specialità) la CPU fa in media circa 6 gol (5-6 con neve,
fango e vento, 7-8 con la pioggia), 5 falli, 2 gialli, 0,4 rossi e 0,7 barelle a partita. Sul campo
lunghissimo i gol scendono a meno di 2: c'è tanta strada da fare. Le buche non toccano le partite CPU contro CPU (ci
cade solo il giocatore che controlli), la palla di fuoco quasi nessuna ammonizione alla CPU, che la evita. Su 40 rigori ne segna tra la metà e il 90% (test).

**Grafica.** Omini disegnati a mano nel codice (`drawStanding`/`drawLying`), con luce da in alto a
sinistra: ombra proiettata in diagonale verso il basso a destra (quella del pallone si allontana
quando sale), lato destro di maglia, pantaloncini e braccio in ombra. Il pallone è volutamente
fuori scala (4×4 pixel smussati, 5×5 quando è alto, contro omini di 11 pixel), perché si legga.

## Download

Release con trimming e `InvariantGlobalization`: circa 2,0 MB compressi Brotli (6,3 MB non compressi),
quasi tutti runtime .NET. La logica di gioco (`CalcioPixel.Core.wasm`) pesa poche decine di KB.

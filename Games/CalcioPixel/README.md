# Calcio Pixel

Calcio dall'alto in stile anni '90 (visuale larga, omini di pochi pixel, controllo a un pulsante,
**aftertouch** sul tiro) scritto in **C# / .NET 10**, che gira nel browser via **Blazor WebAssembly**.
Squadre, grafica e nomi sono originali (ROSSI contro AZZURRI, squadre di fantasia).

**Gioca online:** https://uz-cod.github.io/sandbox/calcio-pixel/ (GitHub Pages)

```
dotnet run --project CalcioPixel.Web      # poi apri l'URL che stampa (di solito http://localhost:5000)
dotnet test                               # 25 test: fisica, regole, controlli, partite intere CPU vs CPU
dotnet publish CalcioPixel.Web -c Release -o out   # sito statico in out/wwwroot
```

Serve l'SDK .NET 10. Su Ubuntu 24.04 basta `sudo apt install dotnet-sdk-10.0`; il pacchetto del
runtime WebAssembly viene scaricato da NuGet al primo restore, non serve il workload `wasm-tools`
(niente AOT). L'output di `publish` è un sito statico: va bene qualsiasi hosting (GitHub Pages,
Netlify, un bucket). `index.html` usa `<base href="./">`, quindi funziona anche sotto una sottocartella.

## Deploy

`.github/workflows/pages.yml` pubblica a ogni push su `main` che tocca `Games/CalcioPixel/**`,
`AI/lecco-3d/dist/**`, `.github/pages/**` o il workflow stesso. GitHub Pages ha un solo sito per
repository e ogni deploy lo sostituisce per intero, quindi il workflow assembla sempre tutto:

| Percorso | Contenuto |
|---|---|
| `/sandbox/` | redirect a `/sandbox/lecco-3d/` (`.github/pages/index.html`), mantiene `?query` e `#hash` |
| `/sandbox/lecco-3d/` | Lecco 3D (`AI/lecco-3d/dist`) |
| `/sandbox/calcio-pixel/` | questo gioco |

Prima del publish esegue i test: se falliscono, non pubblica nulla. Le copie precompresse `.br`/`.gz`
vengono tolte, perché Pages comprime da sé.

## Comandi

| | Tastiera | Gamepad |
|---|---|---|
| Muovi (8 direzioni) | frecce o WASD | levetta o croce |
| Fuoco | Spazio o Invio | qualsiasi tasto frontale |
| Pausa / Menu | P / Esc | Start / Select |

A due giocatori: G1 usa WASD + Spazio, G2 usa le frecce + Invio (oppure due gamepad).

* **Con la palla**: tocco breve (meno di 0,2 s) = passaggio al compagno nella direzione della leva,
  portiere compreso (il retropassaggio quando arretri); se nessuno è entro ~53° dalla leva cerca
  entro ~75°, altrimenti calcia nello spazio. Tieni premuto = tiro, più a lungo tieni più è forte e
  alto (a 0,65 s parte da solo alla massima potenza).
* **Aftertouch**: per mezzo secondo dopo ogni calcio la leva modifica il pallone. Di lato dà effetto
  (il tiro a giro), all'indietro lo alza (pallonetto), in avanti lo tiene basso.
* **Senza palla**: se il pallone ti arriva addosso (anche alto), fuoco = tiro al volo o colpo di
  testa nella direzione della leva; entro 6 m dal pallone fuoco = scivolata; più lontano fuoco =
  **cambio giocatore**, prendi il compagno più vicino al pallone.
* **Chi controlli** (freccia sopra la testa e anello ai piedi, gialli per G1, azzurri per G2):
  1. chi ha la palla, chi batte un calcio piazzato o chi riceve il tuo passaggio, subito;
  2. altrimenti il giocatore di movimento più vicino a dove sta andando il pallone (punto di caduta
     se è in aria, punto in cui rallenta se rotola), ma solo se è più vicino di almeno 2,5 m rispetto
     a quello attuale e non prima di mezzo secondo dall'ultimo cambio, e mai durante una scivolata;
  3. oppure quando lo chiedi tu con fuoco lontano dal pallone.
* I portieri sono guidati dalla CPU. Il portiere prevede la traiettoria **senza** l'effetto: i tiri
  a giro sono il modo migliore per batterlo.

## Architettura

```
CalcioPixel.Core    logica di gioco pura (nessuna dipendenza dal browser), deterministica dato il seed
CalcioPixel.Web     host Blazor WASM: un componente con il <canvas> e GameHost ([JSExport]/[JSImport])
  wwwroot/js/game.js  renderer, input, audio: il lato JavaScript, volutamente sottile
CalcioPixel.Tests   xUnit sul Core
```

**Il confine C# ↔ JS.** JavaScript tiene il ciclo `requestAnimationFrame` e a ogni frame chiama
`GameHost.Frame(dt, p1, p2)` (`[JSExport]`), passando i tasti come bitmask. C# avanza la simulazione e
riempie un unico `double[]` (layout in `RenderLayout.cs`: telecamera, punteggio, palla, 22 giocatori
× 8 valori), che consegna con **una sola** chiamata `[JSImport] Render(Span<double>)` marshalata come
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
a bordo campo. Niente fuorigioco né falli, come nei giochi arcade dell'epoca.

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
comandi. Su 12 partite da 4 minuti la CPU fa in media circa 2 gol, 8 tiri, il 72% di passaggi riusciti
e il 47% di possesso effettivo del pallone nel gioco aperto.

## Download

Release con trimming e `InvariantGlobalization`: circa 2,0 MB compressi Brotli (6,3 MB non compressi),
quasi tutti runtime .NET. La logica di gioco (`CalcioPixel.Core.wasm`) pesa poche decine di KB.

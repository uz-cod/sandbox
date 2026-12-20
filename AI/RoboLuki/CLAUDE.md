# RoboLuki — editor a blocchi per ELEGOO Smart Robot Car V4.0

App per far programmare a un ragazzo la macchinina ELEGOO Smart Robot Car V4.0 (con camera)
con blocchi in stile Scratch, come primo passo verso elettronica e automazione.
Interfaccia, commenti e documenti in **italiano**. Il nome dell'utente NON è nel codice:
si chiede al primo avvio e sta nei dati locali (`profilo.json`). Il repo è pubblico: niente
dati personali nei file.

## Struttura

- `RoboLuki.csproj` — ASP.NET Core minimal, **net10.0**, `WinExe` (nessuna console su Windows).
  - `Program.cs` — avvio, istanza unica (porta 5080 occupata → riapre solo la finestra), API, Velopack.
  - `Robot/` — `RobotProtocol` (frame `{...}`, risposte `{H_valore}`/`{ok}`) e `RobotConnection`
    (TCP verso l'ESP32, coda comandi uno alla volta a ≥60 ms, timeout 1,5 s, heartbeat, riconnessione).
  - `Web/CameraHub.cs` — unico spettatore della camera: l'ESP32 serve **un video alla volta** (una seconda richiesta
    si collega ma non riceve mai risposta, e Edge non sempre chiude uno stream MJPEG tolto dalla pagina). Il server tiene
    una sola connessione (aperta col primo spettatore, chiusa 4 s dopo l'ultimo), estrae i JPEG (FFD8…FFD9) e li rimanda
    a ogni schermata su `/camera/stream` con un suo boundary. Prova `Robot:CameraUrls` (default `:81/stream`, `/stream`),
    poi le foto singole di `Robot:CameraCaptureUrl` (default `/capture`). Ogni richiesta ha **`Connection: close`**: l'ESP32
    ha ~10 socket lwIP in tutto e le connessioni keep-alive parcheggiate da .NET li esaurivano (la camera chiudeva subito
    ogni richiesta: «An error occurred while sending the request»). `/api/camera/status` (stato, fps,
    errore, primi byte) → scritta sopra il video; `/api/camera/test` → «Prova la camera» nelle Impostazioni.
  - `Web/BrowserHub.cs` — WebSocket `/ws`: comandi dalla pagina, stato collegamento; quando l'ultima
    finestra si chiude manda N:100 e (se `ExitWhenBrowserClosed`) chiude l'app dopo 8 s.
  - `Storage/DataStore.cs` — dati in `%LocalAppData%\RoboLuki-dati\dati` (profilo, missioni, `progetti/*.json`,
    cestino). `ROBOLUKI_DATA` sostituisce la cartella base (test).
  - `Storage/DataMigration.cs` — la base `%LocalAppData%\RoboLuki-dati` (dati, log, profilo Edge) sta FUORI da
    `%LocalAppData%\RoboLuki`, che è la cartella di Velopack e viene cancellata alla disinstallazione. Al primo avvio
    copia `RoboLuki\dati` (versioni ≤ 0.1.7) se nella nuova cartella non ci sono ancora; la vecchia resta come copia.
  - `Updates/UpdateService.cs` — Velopack + GitHub Releases, canale `roboluki`. Controlla 5 s dopo l'avvio, ogni 30 min
    e con «Controlla adesso» (Impostazioni, `POST /api/update/check`), anche con un aggiornamento già pronto (se ne esce uno più
    nuovo scarica quello). Un solo installatore, registrato su `ApplicationStopping` con l'ultima versione scaricata.
    Senza Internet (Wi-Fi della macchinina) lo stato è `offline`.
  - `Desktop/` — apertura di Edge `--app` con profilo dedicato; log su file (`%LocalAppData%\RoboLuki-dati\log`).
- `wwwroot/` — frontend statico, **nessuna risorsa esterna** (deve funzionare sul Wi-Fi della macchinina, senza Internet).
  - `js/blocks.js` blocchi + toolbox + tema + generatore JS async (`await robot.x()`), `compile()`.
  - `js/runtime.js` esecuzione con stop (AbortController), evidenziazione blocco, `runFast` per le verifiche.
  - `js/sim.js` simulatore 2D (cm, tempo simulato a passi di 10 ms, ogni comando costa 30 ms).
  - `js/real.js` `Bridge` (WebSocket) e `RealRobot` (mappa i blocchi sui comandi N del firmware).
  - `js/missions.js` 10 missioni: scenari + `check()`; `js/schede.js` schede brevi aperte dalle missioni.
  - `js/laboratorio.js` sezione «Come funziona la macchinina»: 9 pezzi con prove interattive e «Il viaggio
    di un comando» (protocollo in 7 tappe). Pezzi visti in `missioni.json` → `scoperti`.
  - `js/demo.js` «Spettacolo»: 6 numeri (risveglio, trottola, no-no, esploratore, danza, inchino) sulla
    macchinina vera con la camera in diretta; reset all'inizio, testa dritta a ogni numero, dopo «Ferma» nessun comando.
  - `js/esempi.js` 3 esempi commentati (Esploratore, Radar luminoso, Testa curiosa) aperti come nuovi progetti dal
    bottone «Esempi…» (Home → Libera e «I miei progetti»). Spiegazione generale in un commento del workspace, note sui blocchi col «?».
  - `js/telecomando.js` «Telecomando»: pad premi-e-tieni (e frecce/WASD, Q/E testa, spazio ferma), velocità, testa, luci,
    frenata automatica sotto 15 cm (N:21 letto ogni 350 ms), camera. Si ferma se la finestra perde il fuoco; all'uscita reset.
  - `js/arduino.js` vista «Codice Arduino» (solo da leggere); `js/plot.js` grafico sensori; `js/app.js` UI.
  - `lib/blockly/` Blockly 11.2.2 (compressed + msg/it).
- `tools/FakeRobot` — finto ESP32 su `127.0.0.1:1100` (usato da `appsettings.Development.json`) e finta camera MJPEG
  su `127.0.0.1:81/stream` (due fotogrammi alternati, formato ELEGOO `Len: N`, un cliente alla volta come l'ESP32).
- `tests/RoboLuki.Tests` — xUnit sul protocollo e sulla validazione degli id.
- Release: `.github/workflows/roboluki-release.yml` alla radice del repo, a ogni push che tocca `AI/RoboLuki`.

## Sviluppo

```bash
dotnet run --project tools/FakeRobot &                          # macchinina finta
ASPNETCORE_ENVIRONMENT=Development dotnet run                   # http://localhost:5080
dotnet test tests/RoboLuki.Tests
```
In Development non apre il browser e non si chiude con la finestra. Per vedere le schermate
usare Playwright (Chromium preinstallato); `window.__roboluki` espone stato e funzioni per i test.

## Rilascio

Per ora (fase iniziale) **ogni push** su `main` o `claude/roboluki-fase1` che modifica `AI/RoboLuki`
(esclusi i `.md`) crea una release: niente tag a mano. Versione = major.minor di `<Version>` nel csproj +
numero progressivo del workflow (0.1.1, 0.1.2, …); per passare a 0.2.x basta cambiare il csproj.
Si può rilanciare a mano da Actions (`workflow_dispatch`). Più avanti si potrà tornare ai tag.
L'Action (windows-latest) testa, pubblica win-x64 self-contained, crea il pacchetto con `vpk`
(delta dalla release precedente) e la GitHub Release con `RoboLuki-roboluki-Setup.exe`.
Le app installate la trovano al controllo successivo (all'avvio e ogni 30 min, solo con Internet).

## Trasporto (verificato con il robot finto, da confermare sulla macchinina vera)

- TCP 192.168.4.1:100. L'ESP32 inoltra i byte alla seriale dell'UNO (9600 baud).
- Heartbeat: l'ESP32 invia `{Heartbeat}` ~ogni secondo; va rispedito, altrimenti chiude e ferma i motori.
- Comandi JSON; **`H` deve essere una stringa**. Risposte `{H_ok}`, `{H_true}`, `{H_false}`, `{H_<numero>}`, `{ok}`.
- Camera: `http://192.168.4.1:81/stream` (verificato sulla macchinina vera con la 0.1.7: video ok tramite CameraHub), `/capture` foto singola; `/stream` e `:81/` danno 404. Lo stream
  **non è MJPEG standard**: ogni parte è `Len: N\r\n` + JPEG, senza boundary → il browser non lo mostra direttamente. Interruttore S1 su **Cam** per il Wi-Fi.
  Accetta un solo spettatore: l'app ELEGOO sul telefono va chiusa. Nella pagina `attachCamera`/`detachCamera` (app.js):
  uscendo da una schermata si svuota `src` prima di togliere l'immagine.

## Comandi del firmware (da `docs/firmware-originale/ApplicationFunctionSet_xxx0.cpp`)

| N | Parametri | Effetto | Risposta |
|---|---|---|---|
| 1 | D1 motore (0 tutti, 1, 2), D2 vel, D3 dir (1 av, 2 ind, 0 stop) | Singolo motore; l'altro si ferma | `_ok` |
| 2 | D1 dir (1 sx, 2 dx, 3 av, 4 ind), D2 vel, T ms | Moto a tempo; `_ok` alla fine | `_ok` |
| 3 | D1 dir (1 ruota sx, 2 ruota dx, 3 av, 4 ind), D2 vel | Moto continuo (av/ind con giroscopio) | `_ok` |
| 4 | D1 vel motore A, D2 vel motore B | Solo avanti; 0,0 = stop (usato per «ferma i motori») | `_ok` |
| 5 | D1 servo (1 pan pin10, 2 tilt pin11), D2 angolo (passi di 10°) | Servo | `_ok` |
| 7 | D1 led, D2-D4 RGB, T ms | Luce a tempo | `_ok` alla fine |
| 8 | D1 led (0 tutti), D2-D4 RGB | Luce fissa | `_ok` |
| 21 | D1=1 ostacolo? / D1=2 distanza cm | Ultrasuoni | `_true/_false` o `_<cm>` |
| 22 | D1 0=S, 1=C, 2=D | Sensore linea grezzo 0-1023 | `_<valore>` |
| 23 | — | Sollevata? | `_true/_false` |
| 100 | — | Stop tutto (anche LED) + standby | `{ok}` |
| 101 | D1 1 linea, 2 ostacoli, 3 inseguimento | Modalità automatiche | `{ok}` |
| 102 | D1 1-9 | Joystick a 250 fisso | nessuna |
| 110 | — | Stop, modalità programmazione | `_ok` |

Note:
- N:104 è nel PDF ma non nel firmware. Linea se 250 ≤ v ≤ 850; > 950 su tutti = sollevata.
- **N:5, N:7, N:8 cambiano `Functional_Mode`** e interrompono il moto: `RealRobot` rimanda l'ultimo comando
  di moto. N:21, N:22, N:23 non cambiano modalità.
- «gira di N gradi» sulla macchinina vera è a tempo: N:3 a `taratura.turnSpeed` per `gradi × taratura.msPerDeg`
  (default 3: con 6, il valore fino alla 0.1.10, la macchinina vera faceva 180° invece di 90°; i profili rimasti a 6/150
  passano a 3 all'avvio). Taratura guidata nelle Impostazioni: «Prova 360°/90°», poi «quanto ha girato davvero?» →
  ms/grado corretti in proporzione. Nel simulatore invece la curva è esatta (come col giroscopio): `SimWorld.setTurnTarget`
  ferma la rotazione all'angolo giusto anche a metà di un passo da 10 ms (prima ogni 90° diventava 92-93° e il quadrato
  della missione 3 non si chiudeva). A programma finito i motori si fermano sempre.
- A ogni «Avvia» sulla macchinina vera: N:100 (tutto fermo, luce spenta) + N:5 testa a 90°, poi il programma.
- Velocità: nei blocchi è un menu (piano 80, normale 120, veloce 180, massima 255; ruote anche 0) con i cm/s del
  simulatore nell'etichetta («normale ≈ 30 cm/s (120)»; `SPEED_CM_PER_UNIT` = 0,25 in blocks.js) come valore
  «ombra», sostituibile con numeri/variabili. Sulla macchinina vera i valori tra 1 e `taratura.minSpeed`
  (default 70) diventano `minSpeed`: sotto i motori ronzano senza partire (il firmware in N:3 azzera
  i motori ogni 10 ms per leggere il giroscopio, a bassa velocità gli impulsi non bastano).
- Motore A = destro secondo il driver: N:4 manda D1 = destra, D2 = sinistra; opzione «scambia sinistra/destra».
- Pin: DRV8835 (PWMA D5, PWMB D6, AIN1 D8, BIN1 D7), ultrasuoni Trig D13/Echo D12, linea A0-A2, LED D4,
  servo D10/D11, pulsante D2.

## Modalità

- **Missioni**: sequenza di 10, si sblocca la successiva superando la verifica (simulatore veloce su
  tutti gli scenari + `check`). Suggerimenti dopo 1 e 2 tentativi falliti.
- **Libera**: progetti con salvataggio automatico, esporta/importa `.roboluki` (JSON), «Esempi…».
- **Spettacolo**: dalla Home, solo con la macchinina vera collegata.
- **Telecomando**: dalla Home, guida manuale con camera, solo con la macchinina vera.
- **Laboratorio** «Come funziona la macchinina»: dalla Home o dalle schede delle missioni.
- **Impostazioni** (ingranaggio in alto a destra, senza PIN): nome, taratura, prova camera, sblocco/azzeramento
  missioni, versione e aggiornamenti.

## Note sul generatore

- `compile()` rende `async` solo le funzioni dell'utente (`procedures_def*`): gli aiuti di Blockly (es. `mathRandomInt`)
  devono restare sincroni, altrimenti «numero a caso» restituisce una Promise.

## Idee aperte

- Un'istanza può restare viva dopo la chiusura della finestra (visto il 18/12): allora gli aggiornamenti non partono.

- Firmware UNO esteso con «gira di N gradi» col giroscopio e retromarcia con curva.

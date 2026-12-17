# Robot Blocchi — editor a blocchi per ELEGOO Smart Robot Car V4.0

Progetto di Davide (sviluppatore C#/.NET) per far programmare a Luca (terza media)
la macchinina ELEGOO Smart Robot Car V4.0 con camera, con un editor a blocchi in stile
Scratch, più completo dell'app EleRobot. Lingua dell'interfaccia e dei commenti: italiano.

Stato: **solo scheletro**. Esistono `RobotBlocchi.csproj`, `appsettings.json`, Blockly 11.2.2
copiato in `wwwroot/lib/blockly/` (blockly_compressed, blocks_compressed,
javascript_compressed, msg/it.js, media/). Nessun file .cs/.js/.html applicativo ancora scritto.

Mockup approvato come direzione: https://claude.ai/artifact/XMqEpyBaba35yVyUJxHaXc
(sorgenti in `docs/mockup/`: `Main.dc.html` = schermata principale, `Blocchi.dc.html` = catalogo blocchi).
Le etichette "NUOVO" del catalogo sono stime NON verificate contro l'app EleRobot.

## Architettura decisa

- Il browser non può aprire socket TCP → app **ASP.NET Core minimal (net8.0)** sul PC che:
  - serve l'editor statico da `wwwroot/` su `http://localhost:5080` e apre il browser;
  - espone un WebSocket `/ws` verso il browser;
  - tiene una connessione **TCP verso 192.168.4.1:100** (hotspot ESP32 della macchinina).
- Tutto deve funzionare **offline**: il PC è collegato al Wi-Fi `ELEGOO-xxxx`, senza Internet.
  Niente CDN, font locali o di sistema.
- Frontend: Blockly con toolbox italiano, generatore JS async, runtime con Avvia/Ferma,
  evidenziazione del blocco in esecuzione, pannello sensori, console "Messaggi",
  salvataggio/caricamento (localStorage + export file), esempi, **simulatore 2D** con la
  stessa API del robot reale (per provare senza macchinina).
- Stream camera: `<img src="http://192.168.4.1:81/stream">` (MJPEG) — da verificare.
- Idea futura: estensione del firmware UNO con comando custom "gira di N gradi" col giroscopio.

## Trasporto (da verificare al primo collegamento reale)

- TCP 192.168.4.1:100. L'ESP32 inoltra i byte tra socket e seriale dell'UNO (9600 baud).
- Heartbeat: l'ESP32 invia `{Heartbeat}` ~ogni secondo; il client lo deve rispedire,
  altrimenti chiude e ferma i motori. (Fonte: community, non nel PDF.)
- Frame: l'UNO legge fino a `}`. Comandi = JSON. **`H` deve essere una stringa** (`doc["H"]` letto come `char*`).
- Risposte: `{<H>_ok}`, `{<H>_true}`, `{<H>_false}`, `{<H>_<numero>}`, oppure `{ok}` senza id.
- L'UNO processa un frame per giro di loop: distanziare gli invii (~60 ms), timeout risposta ~1.5 s.
- L'interruttore S1 sulla shield deve stare su **Cam** per usare il Wi-Fi (su Upload per caricare sketch).

## Comandi del firmware (ricavati da `docs/firmware-originale/ApplicationFunctionSet_xxx0.cpp`)

| N | Parametri | Effetto | Risposta |
|---|---|---|---|
| 1 | D1 motore (0 tutti, 1, 2), D2 vel 0-255, D3 dir (1 avanti, 2 indietro, 0 stop) | Singolo motore; **l'altro viene fermato** (direction_void) | `_ok` |
| 2 | D1 dir (1 sx, 2 dx, 3 avanti, 4 indietro), D2 vel, T ms | Movimento a tempo; risponde `_ok` **alla fine** | `_ok` a fine |
| 3 | D1 dir (1 gira sx sul posto, 2 gira dx, 3 avanti, 4 indietro), D2 vel | Movimento continuo; avanti/indietro con correzione giroscopio (Kp) | `_ok` |
| 4 | D1 vel motore A, D2 vel motore B | Solo in avanti, velocità separate; 0,0 = stop | `_ok` |
| 5 | D1 servo (1 = pan pin10, 2 = tilt pin11), D2 angolo 0-180 (risoluzione 10°) | Servo | `_ok` |
| 7 | D1 led (0 tutti), D2 R, D3 G, D4 B, T ms | Luce a tempo (1 solo LED WS2812) | `_ok` a fine |
| 8 | D1, D2-D4 RGB | Luce fissa | `_ok` |
| 21 | D1=1 ostacolo <20 cm? / D1=2 distanza cm | Ultrasuoni | `_true/_false` o `_<cm>` |
| 22 | D1 0=L, 1=M, 2=R | Valore grezzo sensore linea (0-1023) | `_<valore>` |
| 23 | — | Sollevata da terra? (`_true` = sollevata) | `_true/_false` |
| 100 | — | Stop tutto + standby | `{ok}` |
| 101 | D1 1 segui linea, 2 evita ostacoli, 3 inseguimento | Modalità automatiche | `{ok}` |
| 102 | D1 1-9 (avanti, indietro, sx, dx, 4 diagonali, 9 stop) | Joystick, velocità fissa 250 (troppo veloce) | nessuna |
| 105 | D1 1/2 | Luminosità LED +/- | `{ok}` |
| 106 | D1 1-5 | Servo a scatti (5 = centro) | `{ok}` |
| 110 | — | Stop tutto, modalità programmazione | `_ok` |

Note importanti:
- **N:104 (soglia linea) è nel PDF ma NON esiste nel firmware.** Soglie fisse: linea se 250 ≤ v ≤ 850; >950 su tutti e tre = sollevata.
- **N:5, N:7, N:8, N:22 cambiano `Functional_Mode`** e quindi interrompono il movimento in corso:
  il runtime deve ricordare l'ultimo comando di moto e **rimandarlo** dopo questi comandi.
  N:21 e N:23 non cambiano modalità.
- Non esiste un comando "gira di N gradi": implementarlo a tempo (spin N:3 a velocità di taratura
  per `gradi × ms_per_grado`), con pannello Taratura ("prova 360°") salvato in localStorage.
- Servo: 30° = destra, 90° = avanti, 150° = sinistra (dal codice evita-ostacoli).
- Motore A = destro, B = sinistro secondo i commenti del driver; il PDF dice il contrario per N:1/N:4
  → prevedere impostazione "scambia sinistra/destra".
- Driver motori: DRV8835 (PWMA D5, PWMB D6, AIN1 D8, BIN1 D7). Ultrasuoni Trig D13/Echo D12.
  Sensori linea A0-A2. LED D4. Servo D10/D11. Pulsante modalità D2.

## Blocchi previsti (vedi mockup Blocchi.dc.html)

Movimento, Testa, Sensori, Luci, Modalità automatiche, Controllo (aspetta, aspetta finché,
ripeti, per sempre, ripeti finché, se/altrimenti, ferma programma) + Logica, Numeri,
Variabili, Funzioni, Messaggi (blocchi standard Blockly).

## Consegna

- `LEGGIMI.md` in italiano per Luca: installare .NET 8 SDK (o pubblicare self-contained win-x64),
  collegarsi al Wi-Fi ELEGOO, avviare, aprire il browser.
- Testare con un robot finto (`tools/fake-robot`, server TCP che imita risposte e heartbeat).

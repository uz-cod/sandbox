# RoboLuki — installazione e uso

## Installare (una volta sola)

1. Sul PC Windows apri la pagina delle release:
   <https://github.com/uz-cod/sandbox/releases> e cerca l'ultima **RoboLuki x.y.z**.
2. Scarica **`RoboLuki-roboluki-Setup.exe`** e aprilo.
3. Windows può mostrare «Windows ha protetto il PC» (il programma non è firmato):
   clicca **Ulteriori informazioni → Esegui comunque**. Succede solo la prima volta.
4. L'installazione è per il tuo utente (niente password di amministratore) e crea l'icona
   **RoboLuki** sul desktop e nel menu Start. Alla fine RoboLuki si apre da solo.
5. Al primo avvio RoboLuki chiede il nome.

## Usare

- Apri **RoboLuki** dall'icona: si apre una finestra (è Edge, senza barra degli indirizzi).
- Chiudendo la finestra si chiude anche RoboLuki.
- **Simulatore**: funziona sempre, anche senza macchinina.
- **Macchinina vera**:
  1. accendi la macchinina e controlla che l'interruttore sulla scheda sia su **Cam**;
  2. collega il PC al Wi-Fi **ELEGOO-xxxx** (non ha Internet: è normale);
  3. in alto deve comparire «Macchinina collegata»; scegli «Macchinina vera» e premi **Avvia**.
- **■ Ferma** ferma subito tutto.

## Aggiornamenti

Quando il PC è sulla rete di casa, RoboLuki controlla da solo se c'è una versione nuova e la
scarica. Compare una barra arancione: **chiudi e riapri RoboLuki** e sei aggiornato.
Sul Wi-Fi della macchinina non c'è Internet: l'aggiornamento arriverà la volta dopo.

## Dati

Progetti, missioni superate e impostazioni sono in `%LocalAppData%\RoboLuki\dati`
e restano anche dopo gli aggiornamenti. I progetti eliminati finiscono in `dati\cestino`.
Il log per capire eventuali problemi è in `%LocalAppData%\RoboLuki\log`.

## Disinstallare

Impostazioni di Windows → App → App installate → RoboLuki → Disinstalla.

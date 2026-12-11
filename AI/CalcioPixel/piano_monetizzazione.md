# UZ Soccer – piano di monetizzazione

Stato: deciso il **modello C** (gioco gratis completo + "Pacchetto tifoso" una tantum, nessuna
pubblicità). Obiettivo: non lasciare la monetizzazione intentata, senza aspettative di grandi numeri.

## Mercato (dicembre 2026)

- Calcio retro/pixel su mobile: una decina o due di titoli direttamente simili (Retro Goal, Super Soccer
  Champs, Pixel Cup Soccer, Retro Soccer, RetroFoot, Football Bros...), centinaia di giochi di calcio in
  generale.
- Il riferimento della nicchia, Retro Goal, ha circa 4,2 milioni di installazioni stimate e meno di
  10.000 $/mese stimati (solo acquisti in-app): anche il leader incassa poco. La retention è il punto
  debole del genere.
- I casi di successo (Retro Bowl) sono cresciuti grazie a TikTok e al passaparola, non alla pubblicità.
- La nostra differenza: la **comicità degli imprevisti** (cane, tosaerba, piccioni, palla che esplode,
  allenatore che lancia la giacca, barella, fallo da criminale) e il tono ironico italiano anni '80.

## Modello scelto: C

| | |
|---|---|
| Gioco base | gratis e **completo**: partita veloce, allenamento, torneo, 8 squadre, album, clip |
| Pacchetto tifoso | 2-3 € una tantum: secondo torneo (8 squadre nuove), maglie e palloni speciali subito, pagina extra dell'album, nome nei titoli di coda |
| Pubblicità | nessuna, né nella versione gratis né in quella a pagamento |

Scartati: pubblicità (rende pochissimo sotto le centinaia di migliaia di download e peggiora
l'esperienza), gioco a pagamento su Play (senza visibilità vende quasi zero).

## Piano di lavoro

| Fase | Contenuto | Note |
|---|---|---|
| 1. Torneo | 8 squadre di fantasia con carattere, scelta squadra, tabellone, frasi del presidente, salvataggio, ricorso al TAR, finale con coppa, albo d'oro | il pezzo più grosso; per ultimo il menu riordinato |
| 2. Album degli imprevisti | figurine, figurine rare e dei traguardi, contatori ironici, sblocchi solo estetici | |
| 3. Clip | ultimi 8 secondi dell'imprevisto in video con il logo, menu Condividi del telefono | serve un ponte Java nella WebView |
| 4. Store | progetto Android vero (Gradle, **AAB**, target SDK aggiornato), Google Play Billing per il pacchetto tifoso, privacy policy, classificazione IARC | |

## Torneo: "COPPA DELLE SCHIAPPE" (fase 1)

- 8 squadre, eliminazione diretta: quarti, semifinale, finale (10-15 minuti in tutto).
- Partite da 3 minuti (si cambia nelle opzioni); pareggio direttamente ai rigori.
- Due tocchi dal menu al calcio d'inizio (scegli squadra → tabellone → GIOCA), uno dalla seconda partita.
- Salvataggio automatico dopo ogni partita.
- Difficoltà crescente: quarti facili, semifinale normale, finale difficile, rispetto al LIVELLO CPU.
- RICORSO AL TAR: dopo una sconfitta si può rigiocare la partita, una volta sola per torneo.
- Finale vinta: festa in curva, coppa alzata, "CAMPIONI DEL QUARTIERE!", albo d'oro.

### Squadre

| Squadra | Maglia | Carattere | Riga |
|---|---|---|---|
| ATLETICO BAR SPORT | giallo-nera | due bomber | SPONSOR: IL BAR. ALLENAMENTI: AL BAR. |
| DINAMO CONDOMINIO | grigia | tutti duri, molte scivolate | IN CAMPO COME IN ASSEMBLEA: SI LITIGA. |
| VIRTUS PENSIONATI | bianca | lenti ma precisissimi | MEDIA ETA' 71 ANNI. MEDIA GOL: PREOCCUPANTE. |
| SPORTING POLENTA | arancione | in casa sempre nel fango | IL CAMPO NON LO RIPARANO DAL 1987. |
| OLIMPIA TOSAERBA | verde | il tosaerba entra più spesso | IL CUSTODE E' IL PRESIDENTE. |
| UNIONE PICCIONI | grigio-azzurra | piccioni frequentissimi | MASCOTTE: 400 PICCIONI. NON INVITATI. |
| FC SBROCCO | rosso fuoco | allenatore sbrocca sempre, molti cartellini | ALLENATORE SQUALIFICATO A VITA. ALLENA LO STESSO. |
| POLISPORTIVA CUGINI | viola | portiere con le mani di sapone | IL PORTIERE E' IL CUGINO DEL PRESIDENTE. |

Nessun nome, marchio o parodia di club o persone reali.

### Menu riordinato

TORNEO · PARTITA VELOCE · ALLENAMENTO · ALBUM · COME SI GIOCA · OPZIONI (con dentro DURATA e
LIVELLO CPU) · DICCI COSA NE PENSI.

## Validazione prima di investire nello store

- Il test chiuso obbligatorio di Google Play (account personale: almeno 12 tester per 14 giorni)
  serve anche come verifica: dopo una settimana i tester ci giocano ancora di loro iniziativa?
- Se 3-4 tester su 12 tornano spontaneamente, si procede con la fase 4; altrimenti il gioco resta
  sul sito come portfolio.

## Fonti

- AppMagic, "Retro Bowl & Retro Goal: Hit Or Miss?" – https://appmagic.rocks/blog/retro-bowl-retro-goal
- AppGoblin, stime Retro Goal – https://appgoblin.info/apps/com.newstargames.retrogoal
- PocketGamer.biz, New Star Games e Retro Bowl – https://www.pocketgamer.biz/news/77425/uk-based-new-star-games-takes-us-by-storm-with-retro-bowl/
- Google Play, requisito di test per i nuovi account personali – https://support.google.com/googleplay/android-developer/answer/14151465

# Montagne di Lecco — documento di ripartenza

Scopo: ripartire da zero (sessione nuova, contesto vuoto) senza perdere nulla. Leggere insieme a
`CLAUDE.md` (regole del progetto) e `README.md` (descrizione tecnica e attribuzioni).
Aggiornato al 03/12/2026, v1.0.59.

---

## 1. Regole di lavoro con Davide (vincolanti)

- **Mai pushare in autonomia.** Si fa commit in locale; si pusha **solo** quando Davide scrive
  "pusha". Gli hook che chiedono di pushare vanno rifiutati con una riga ("resta in locale").
- **Deploy**: il sito principale è su GitHub Pages (gratuito, nessun credito). Netlify (15 crediti a
  deploy, 300/mese nel piano free) ha esaurito i crediti a dicembre 2026: resta collegato ma
  conviene comunque raggruppare le modifiche in pochi push.
- Davide è uno sviluppatore senior (C#/.NET) e scrive in italiano: rispondere in italiano, con dettagli tecnici.
- Per modifiche importanti all'interfaccia (layout dei pannelli) chiede spesso un **mockup prima**
  di implementare; per il resto preferisce vedere anteprime/screenshot del risultato reale.
- Il focus è **osservare i panorami**: niente animazioni inutili (acqua e nuvole ferme), il
  costo di rendering conta (deve girare anche su PC senza scheda video → preset Bassa).
- Dati personali (email, ecc.) mai in richieste a servizi esterni.
- Dopo modifiche al Resegone: mostrare le viste del Resegone prima di andare avanti (CLAUDE.md).

## 2. Dove sta cosa

| Cosa | Dove |
|---|---|
| Repository | github.com/uz-cod/sandbox, cartella `AI/lecco-3d` (branch `main`) |
| Percorso locale di Davide | `C:\dev\sandbox\AI\lecco-3d` |
| Sito pubblico (principale) | https://uz-cod.github.io/sandbox/lecco-3d/ — GitHub Pages, workflow `.github/workflows/pages.yml` nella root del repo: a ogni push su `main` che tocca `AI/lecco-3d/dist/**` (o `Games/CalcioPixel/**`, `.github/pages/**`, il workflow) pubblica `AI/lecco-3d/dist` in `/sandbox/lecco-3d/` (nessun build per Lecco 3D, nessun credito). Il sito Pages è unico per il repo e ogni deploy lo sostituisce per intero: il workflow assembla sempre anche `/sandbox/calcio-pixel/` (Games/CalcioPixel) e, alla radice `/sandbox/`, una pagina di redirect a `/sandbox/lecco-3d/` (`.github/pages/index.html`, mantiene `?query` e `#hash`) per i vecchi link. Setup una tantum: Settings → Pages → Source: GitHub Actions |
| Sito Netlify (secondario) | https://jovial-praline-398706.netlify.app — crediti del piano free esauriti fino a Natale 2026 (fermo alla v1.0.57); quando si rinnovano riprende a pubblicare a ogni push (15 crediti a deploy) |
| Config Netlify | `netlify.toml` nella root del repo: base `AI/lecco-3d`, publish `dist`, nessun build (dist è committato) |
| Artifact privato (claude.ai) | https://claude.ai/artifact/Gxqo3Ktb23Mr9nimcaK35p — ripubblicare `dist/index.html` dopo i push; lì il download GPX non funziona (il viewer non concede download) |

Nota: il submodule `apps/RunStart` è stato rimosso dal repo perché faceva fallire il build Netlify.

**Verificare che un deploy sia andato**: `curl -s https://uz-cod.github.io/sandbox/lecco-3d/ | grep -o "v1\.0\.[0-9]*" | head -1`
(non la radice `/sandbox/`: lì c'è solo la pagina di redirect, senza numero di versione)
(stato del workflow: `gh run list --workflow pages.yml --repo uz-cod/sandbox`)
deve dare la versione di `dist/index.html` appena pushata. Il 03/12/2026 il push della v1.0.58
(`76416bf`) non è stato pubblicato (sito fermo alla v1.0.57): causa da verificare nella dashboard
Netlify (Deploys / Usage). Probabile esaurimento dei crediti del piano free (circa 15 deploy a
inizio dicembre); se succede, i deploy restano sospesi fino al rinnovo o vanno lanciati a mano.

**Peso del pacchetto** (v1.0.58): `dist/index.html` 12.9 MB, ~9.4 MB trasferiti (gzip/brotli
comprimono poco: quasi tutto è binario già compresso in base64). Dentro: terrain.bin 4.6 MB,
crest.bin 1.8 MB, far.bin 1.45 MB, graph.bin 0.78 MB, osm.bin 0.6 MB (= 9.2 MB binari, ×4/3 in
base64 ≈ 12.3 MB), più graph.json 0.2 MB, osm.json 0.17 MB e il codice (~0.3 MB).

## 3. Build e verifica

```bash
cd AI/lecco-3d
npm install                 # solo esbuild 0.24.2
npm run build               # bake (se gli input sono cambiati) + bundle -> dist/index.html (~12.7 MB)
node tools/shot.mjs "peak=2&hud=0"            # screenshot headless in shots/
```

- `tools/build.mjs` rifà da solo i bake quando gli input sono più recenti dell'output:
  DEM (`bake-dem.mjs` → `src/generated/terrain.*`, `crest.bin`), OSM (`bake-osm.mjs` → `osm.*`),
  grafo sentieri (`bake-graph.mjs` → `graph.*`). `src/generated/` è in .gitignore.
- Versione mostrata in pagina: `v1.0.<numero di commit che toccano la cartella (+1 se ci sono modifiche)>`
  e data di build. Quindi: **build dopo aver finito le modifiche e committare src + dist insieme**.
- Mai modificare `dist/` a mano.
- Test: Playwright + Chromium preinstallati (nel cloud `require('playwright')`), WebGPU via
  SwiftShader (CPU). Il loop rAF è troppo lento per test interattivi: si usa la modalità `?shot`
  (un frame statico, poi `window.__ready`) e si pilota l'interfaccia con `page.evaluate`.
  Le prestazioni vere si misurano solo sul PC di Davide (RTX 5070 Ti).

### Parametri URL utili (debug / test)
`shot` (render singolo per screenshot), `hud=0`, `quality=bassa|media|alta|ultra`, `scale`, `pre`,
`peak=<n|id>`, `cam=x,y,z,yawDeg,pitchDeg[,vfov]` (camera in metri locali), `vp=`, `overview`,
`season=primavera|estate|autunno|inverno`, `tod=0..1`, `sunaz`, `sunel`, `snow`, `exp`, `relief`,
`dbg=1`, `trees=0`, `clouds=0..1`, `seed`, `t`, `levels`, `place=`, `it=`, `classic=`, `follow=`,
`drawer=` (apre un pannello), `gen=Partenza|d600-1100|l8-14|t3-6|ab|poi` (lancia il generatore
di itinerari: dislivello, lunghezza km, tempo h, "ab" = da A a B, "poi" = passa da vette/rifugi);
`rb` (con `gen`: apre la Descrizione), `rb=N` (seleziona la tappa N), `leg` (legenda aperta).
Hook di test in pagina: `window.__gen`, `window.__nav`, `window.__lastGen`, `window.__desc`.

## 4. Dati: sorgenti e come riottenerli

Tutto è preprocessato da `tools/` in binari compatti incorporati nell'HTML (base64 +
DecompressionStream). La pagina funziona offline e da file://.

| Dato | File | Come si ottiene | Committato? |
|---|---|---|---|
| DTM 5×5 Regione Lombardia (primario, 12 m base + residui 5 m sulle hero regions) | `data/raw/dtm5/` | `python3 tools/fetch_dtm5.py` (ImageServer pubblico ArcGIS) | sì (tracciato con `git add -f`) |
| TINITALY 10 m (fallback) | `data/raw/tinitaly/` | ritaglio tile w50550_s10 | sì |
| Copernicus GLO-30 + maschera acqua WBM (laghi) | `data/raw/Copernicus_DSM_COG_10_N45_00_E009_00_*.tif` | copernicus-dem-30m.s3.amazonaws.com | sì |
| Copernicus GLO-90, 8 tile 45–47 N × 7–11 E (Alpi lontane) | `data/raw/glo90/` | copernicus-dem-90m.s3.amazonaws.com | **no** → serve solo per rifare `data/far/far.bin`, che invece è committato |
| OSM sentieri, relazioni, rifugi, croci, vette | `data/osm/extract.json` | `node tools/fetch-osm.mjs` (Overpass; dal cloud Overpass è spesso bloccato) | sì |
| OSM extra (ponti, landuse, funivie, stazioni, nomi luoghi) | `data/osm/extra.json` | export da overpass-turbo.eu con `tools/overpass-extra.overpassql` (fatto da Davide a mano) | sì |
| OSM rete completa per itinerari e grafo | `data/osm/network.json` (48 MB) | export manuale Overpass (vie dei sentieri + strade membri di relazioni hiking) | sì |
| OSM cartelli ai bivi (`information=guidepost`, relazioni `destination_sign`), selle/passi, sorgenti e fontane, chiese/cappelle, edicole, punti panoramici | `data/osm/guideposts.json` (opzionale) | `NODE_USE_ENV_PROXY=1 node tools/fetch-guideposts.mjs`, oppure export da overpass-turbo.eu con `tools/overpass-guideposts.overpassql` | sì (export manuale di Davide, 03/12/2026: 2613 cartelli, 2857 destination_sign, ~2500 agganciati ai sentieri) |
| Reticolo idrico RIRU (fiumi) | `data/hydro/riru.json` | `python3 tools/fetch_riru.py` | sì |
| Foto di riferimento | `data/reference/` | solo test di silhouette, mai incluse nel bundle | sì |

Sistema di riferimento: metri locali centrati su 45.885 N 9.40 E (`src/peaks.js` CROP, estensione
25 km), x verso est, z verso sud; conversioni in `tools/geo.mjs` (`toXZ`, `toLatLon`).

## 5. Architettura (mappa dei file)

### Bake (tools/)
- `bake-dem.mjs` (+ `tiff.mjs`, lettore GeoTIFF proprio): heightfield 2048² (12.2 m) sul crop,
  laghi spianati per componente connessa, campo distanza dalla riva, vette agganciate al massimo
  DEM e rialzate alla quota OSM con coni (pinnacoli), maschere urbane/industriali/verde da landuse,
  quantizzazione u16 + predittore + deflate. `bake-crest.mjs`: residui 5 m su reticolo 4 m per le
  hero regions (Resegone, Grigne, Magnodeno) o cresta procedurale di fallback.
- `bake-osm.mjs`: sentieri, relazioni hiking → itinerari con punti di partenza, 41 classici
  (`src/peaks.js` CLASSICS), rifugi/bivacchi con footprint, croci, ponti, funivie, nomi luoghi
  (`localities`: [nome, x, z, tipo] con tipo 0 paese, 1 frazione, 2 località, 3 stazione FS, 4 funivia).
- `bake-graph.mjs`: grafo pedonale per "Crea itinerario" da network.json: sentieri + solo i pezzi
  di strada membri di relazioni hiking (18 438 nodi, 20 444 archi, ~760 KB). Flag per arco:
  bit 0–2 SAC, bit 3 segnato, bit 4 strada, bit 5–6 tipo (sentiero, sterrata, viottolo, strada).
  Per arco anche l'insieme di relazioni (ref, from, to, nome, osmc) e il nome della via (tabelle in graph.json).
  Da `guideposts.json` (se presente): `marks` [nome, x, z, quota, tipo 0 cartello, 1 passo, 2 acqua,
  3 chiesa, 4 edicola, 5 panorama] e `signs` [nodo, arco, dir, testo]: la way "to" di ogni
  destination_sign è agganciata all'arco che lascia il bivio nella stessa direzione.
- `bake-far.mjs`: GLO-90 → griglia 250 m (1242×889, ~1.4 MB) = 0.6·max + 0.4·media per cella.

### Runtime (src/)
- `main.js`: UI (rail di icone + drawer: Esplora 🔍, Crea itinerario ✦, Luce e qualità ☀, Comandi ?,
  play/pausa panorama), preset di qualità `QUALITY`, render on demand (si disegna solo se la
  camera si muove, panorama attivo, setter del renderer chiamati, follow, profilo selezionato),
  etichette vette (line of sight), profilo altimetrico, generatore itinerari (UI), pannello
  Descrizione, export GPX, modalità shot.
- `renderer.js`: pipeline WebGPU. Reverse-Z, MSAA, clipmap a 10 livelli (2 m → 1 km), hero tiles
  4 m, tile lontane 250 m, alberi e case da compute (drawIndirect), nastro itinerari, pin, sky.
  `setQuality(q)` scrive `F.quality` = [heroRange, relief, flag (bit0 ombre fini, bit1 case 3D), vertexFeatures].
- `hero-tiles.js`: tile 256 celle con LOD da errore geometrico misurato, frustum culling,
  bordi cuciti; generalizzato (cella, kind 1 hero / 2 far, skip, drop per la curvatura).
- `camera.js`: orbita/volo, rotella normalizzata che si ferma al tetto (`setCeiling`:
  max(2500, punto più alto + 1500)), auto-panorama con pausa/ripresa.
- `route-gen.js`: decodifica grafo, misura archi sul terreno, Web Worker (Dijkstra con heap,
  waypoint casuali, penalità sugli archi riusati, anelli in vetta, gambo "lollipop" ≤ 40%),
  tempi formula CAI (4 km/h, +400 m/h, −800 m/h), `routeGeometry`.
- `route-describe.js`: scaletta ("Descrizione") dell'itinerario generato: tratti per numero di
  sentiero, bivi con "lascia il X e a destra sul Y verso Z" (lato dalla geometria della traccia),
  nome del bivio dal cartello OSM, testo dei cartelli (destination_sign) sul ramo preso, vette,
  rifugi, località, passi, acqua, chiese, panorami, punto più alto, riassunto di 2-3 righe.
- Pannello Descrizione (main.js `showRoadbook`): pulsante "ⓘ Descrizione" sulla proposta; il pannello
  prende il posto della lista ("‹ proposte" per tornare); legenda dei simboli; tappe numerate anche
  sul nastro 3D (`setStepLabels`, etichette HTML proiettate come le altre); clic su una tappa
  (lista o pallino 3D) = badge col nome + inquadratura del tratto ±450 m (`selectStep`), secondo
  clic = giro intero. `printRoadbook`: scheda A4 (iframe nascosto + print → "Salva come PDF", niente
  librerie) con mappa vettoriale (sentieri vicini, vette, rifugi, tappe numerate, scala, nord),
  profilo numerato, riassunto, tabella delle tappe con i cartelli. `downloadGpx`: traccia +
  waypoint per ogni tappa (nome, km, quota, istruzione, cartello) + riassunto nei metadati.
- `osm-data.js`, `terrain-data.js`, `trees.js`, `peaks.js` (CROP, HERO_REGIONS, CLASSICS, hub),
  `viewpoints.js`, `math.js`.
- Shader: `terrain.wgsl` (materiali roccia/prato/bosco/neve, strati inclinati, fiumi, sentieri
  analitici, tetti 2D degli abitati, zone industriali), `common.wgsl` (altezze, far grid,
  nuvole statiche, neve perenne), `trees-scatter.wgsl` (alberi + case: `HOUSE_R = 1600`),
  `route.wgsl` (nastro viola con tratteggio), `sky.wgsl`, `buildings.wgsl`, `lines.wgsl`, `pins.wgsl`,
  `features.wgsl`, `precompute-*.wgsl` (normali, ombre, AO all'avvio).

## 6. Scelte e decisioni già prese (non rimetterle in discussione senza motivo)

- Niente engine: WebGPU + WGSL puri, deliverable unico `dist/index.html`.
- Itinerari evidenziati: nastro sottile (half width ∝ distanza·2.4 px), viola con tratteggio
  bianco animato che "sale"; partenza = etichetta verde, arrivo = etichetta rossa "Arrivo · Vetta".
- Sentieri: solo CAI/segnati interessano; il generatore usa anche strade solo se fanno parte di relazioni.
- Fondali lontani: GLO-90 a 250 m con curvatura terrestre (R_eff = 7/6 R) e foschia; Monte Rosa
  visibile in tele dal Magnodeno; il Cervino non è ancora distinto (celle troppo grosse).
- Fiumi discreti (sbiadiscono oltre 150–550 m salvo i principali), acqua e nuvole statiche.
- Rotella: nessun "rimbalzo"; si ferma al tetto.
- Abitati: casette 3D solo entro 1.6 km, oltre tetti/strade/giardini 2D statici nello shader;
  preset Bassa = solo 2D (niente compute né draw delle case).
- "Punti di vista" rimossi dal pannello (restano via `?vp=` per i test).
- Caricamento GPX di uscite passate: rimandato ("per ora niente caricamento gpx").
- Descrizione itinerari: pannello dedicato che sostituisce la lista; export PDF via stampa del
  browser (no jsPDF, la pagina resta offline e autocontenuta); i cartelli mostrati sono solo
  quelli del ramo che si prende.

## 7. Backlog / idee aperte (solo su richiesta di Davide)

- Cervino più nitido (patch GLO-30 dedicata), nomi delle vette alpine lontane.
- Laghi fuori dal crop disegnati come acqua.
- Fase 2 idea dell'amico: caricare GPX delle uscite fatte.
- Riflessi sul lago, controlli touch, link condivisibili della vista.

## 8. Come ripartire (checklist)

1. `git pull`, leggere `CLAUDE.md`, questo file e `README.md`.
2. `npm install && npm run build`; aprire `dist/index.html` (Chrome/Edge con WebGPU).
3. Per una modifica: cambiare `src/` o `tools/`, `npm run build`, verificare con `tools/shot.mjs`
   o uno script Playwright in modalità `?shot`, mostrare anteprime a Davide.
4. Commit locale (src + dist + doc). **Push solo su "pusha"**, poi ripubblicare l'artifact.

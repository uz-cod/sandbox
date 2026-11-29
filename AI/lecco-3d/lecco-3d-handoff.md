# Lecco 3D — handoff completo per Claude Code

Obiettivo: una scena WebGPU in tempo reale, sullo stile di Abyssal Garden, con le **montagne vere intorno a Lecco**, costruite da dati di elevazione reali (Copernicus GLO-30) e arricchite con dettaglio procedurale. Camera libera e un file `index.html` autonomo.

Il lavoro gira in **Claude Code sul tuo PC**, così l'agente usa la RTX 5070 Ti per misurare la performance e renderizzare per il critico visivo.


> **Per Claude Code:** questo file riassume tutte le decisioni prese con Davide in una sessione di progettazione precedente. Leggilo per intero prima di iniziare. Le sezioni 3 (`CLAUDE.md`) e 4 (prompt) sono la specifica operativa; la sezione 0 spiega il perché delle scelte e descrive le foto di riferimento.

## 0. Riepilogo delle decisioni e note sulle foto

### Decisioni prese (e perché)
- **Geografia reale, non procedurale "ispirato":** terreno dal DEM Copernicus GLO-30, con patch a 5 m (DTM Regione Lombardia) sulle creste. Davide è di Lecco: le montagne devono essere quelle vere, al loro posto.
- **Il Resegone è il soggetto principale (sezione HERO del prompt):** è il simbolo di Lecco. Se non convince chi lo vede ogni giorno, il progetto non funziona. Il GLO-30 da solo appiattisce i denti, perché ogni torre è larga poche decine di metri.
- **Tutti i dati embeddati nel `dist/index.html` finale:** file unico, funziona offline e da `file://`. In sviluppo si usano gli stessi dati come `.bin` esterni. **Nessun limite alla dimensione del bundle**, la fedeltà vince. Le patch a 5 m vanno salvate come residuo rispetto al GLO-30.
- **Preset di qualità (Low→Ultra) più risoluzione dinamica:** deve girare anche su GPU integrate. I preset cambiano solo cosa si carica in GPU e cosa si renderizza, mai il download. Anche su Low il Resegone tiene i denti.
- **Nuvole facoltative, al massimo 1 ms di GPU su Ultra:** se sforano o fanno shimmer o ghosting, si consegna il cielo sereno. Davide preferisce un cielo sereno a nuvole costose.
- **Stagione di default:** tardo autunno con spolverata di neve. Un solo modello di neve con parametro di copertura che arriva fino all'inverno pieno.
- **Checkpoint umano:** dopo la prima passata di terreno e luce, fermarsi e mostrare a Davide il Resegone (viewpoint 7 e 8 più un passaggio ravvicinato) prima di vegetazione, paese e nuvole.

### Foto di riferimento (`data/reference/`)
| File | Punto di scatto | Cosa insegna |
|---|---|---|
| `resegone-da-galbiate.jpg` | Galbiate (SO), tele, mattina, luce piena | Silhouette della cresta a sega: una fila di denti distinti, più alta al centro-destra, poi una sella e una cima boscosa più bassa a destra. Neve fresca solo su cenge e filo di cresta, pareti verticali nude e scanalate. Versanti bassi bruni e violacei d'autunno. Banco di nuvole orografiche che copre in parte la cima. |
| `resegone-tramonto-da-lecco.jpg` (più nitida) e `-2.jpg` | Lecco, verso est, tramonto | Alpenglow: solo la parte alta accesa di arancione saturo, valle in ombra blu netta proiettata dai monti a ovest. **Stratificazione inclinata** (le bancate attraversano la parete in diagonale e scendono verso destra, NON orizzontali). Canaloni verticali profondi sullo sperone di sinistra. Punte delle torri arrotondate dall'erosione, non aguzze. Cielo terso. |
| `resegone-inverno.jpg` | Punto sconosciuto, da vicino e dal basso, probabilmente versante lecchese | Inverno pieno: i canaloni concavi si riempiono per primi (nastri bianchi tra le torri), nevai continui sui pendii dolci, torri scure per contrasto, faggi e betulle spogli in primo piano. **Posa da ricavare** confrontando lo skyline con il DEM. |

Davide aggiungerà altre foto (sono utili soprattutto quelle dalla Valsassina o da Morterone e dai Piani d'Erna). Ogni nuova foto diventa automaticamente un test di confronto silhouette e luce.

### Stato dei preparativi (da verificare all'avvio)
- [ ] Tile Copernicus N45 E009 (DEM, WBM, `eula_F.pdf`) in `data/raw/`
- [ ] DTM 5×5 Regione Lombardia (ed. 2015) per Resegone, Grigne e San Martino in `data/raw/dtm5/`. Se manca, procedere con il rinforzo procedurale della cresta e segnalarlo.
- [ ] Foto in `data/reference/`
- [ ] Node.js 18+, Python + rasterio, flag Chrome "WebGPU Developer Features"

All'avvio, Claude Code controlla cosa c'è davvero su disco, riporta i file mancanti e verifica CRS, risoluzione ed estensione di ogni raster prima di scrivere codice.

---

## 1. Scaricare i dati di elevazione

### Che dati sono
- **Copernicus DEM GLO-30**: risoluzione circa 30 m (1 arcosecondo), gratuito, ospitato su AWS Open Data. Non serve un account.
- La zona di Lecco (Barro, San Martino, Resegone, Grigne, Moregallo, Corni di Canzo) sta tutta nel tile **N45 E009**, che copre da 45° a 46° N e da 9° a 10° E.
- Il file è un GeoTIFF COG, 3600×3600 px, WGS84 (EPSG:4326), di circa 35–45 MB.
- **Attenzione:** è un DSM, cioè un modello di *superficie*: include alberi ed edifici. Sulle montagne va benissimo. Su città e lago serve qualche correzione, ed è il motivo per cui conviene scaricare anche la maschera dell'acqua (WBM).

### Download su Windows (PowerShell)

```powershell
# Cartella del progetto
mkdir C:\dev\sandbox\AI\lecco-3d\data\raw -Force
cd C:\dev\sandbox\AI\lecco-3d\data\raw

$base = "https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N45_00_E009_00_DEM"

# 1) Elevazione (obbligatorio)
curl.exe -L -o Copernicus_DSM_COG_10_N45_00_E009_00_DEM.tif "$base/Copernicus_DSM_COG_10_N45_00_E009_00_DEM.tif"

# 2) Maschera acqua: serve per il lago (consigliato)
curl.exe -L -o Copernicus_DSM_COG_10_N45_00_E009_00_WBM.tif "$base/AUXFILES/Copernicus_DSM_COG_10_N45_00_E009_00_WBM.tif"

# 3) Licenza: serve per scrivere l'attribuzione corretta
curl.exe -L -o eula_F.pdf "$base/INFO/eula_F.pdf"
```

> Usa `curl.exe` e non `curl`: in PowerShell `curl` è un alias di `Invoke-WebRequest`, che ha un comportamento diverso.

**In alternativa, con AWS CLI** (senza account):
```powershell
aws s3 ls --no-sign-request s3://copernicus-dem-30m/Copernicus_DSM_COG_10_N45_00_E009_00_DEM/ --recursive
aws s3 cp --no-sign-request s3://copernicus-dem-30m/Copernicus_DSM_COG_10_N45_00_E009_00_DEM/Copernicus_DSM_COG_10_N45_00_E009_00_DEM.tif .
```
Il comando `ls` serve anche per controllare: se la cartella `AUXFILES/` non c'è (succede per alcuni tile), si fa a meno della WBM e il lago si ricava dall'elevazione. Lo specchio d'acqua è piatto, intorno ai 198 m s.l.m.

### Verifica dei file

```powershell
Get-ChildItem C:\dev\sandbox\AI\lecco-3d\data\raw | Select-Object Name, @{n="MB";e={[math]::Round($_.Length/1MB,1)}}
```
Il DEM deve pesare circa 30–45 MB. Se pesa pochi KB, hai scaricato una pagina di errore XML: ricontrolla l'URL.

Verifica più completa (facoltativa: la può fare anche Claude Code al primo avvio):
```powershell
pip install rasterio
python -c "import rasterio as r; d=r.open(r'C:\dev\sandbox\AI\lecco-3d\data\raw\Copernicus_DSM_COG_10_N45_00_E009_00_DEM.tif'); a=d.read(1); print(d.width, d.height, d.crs, d.bounds, a.min(), a.max())"
```
Valori attesi: `3600 3600 EPSG:4326`, bounds circa (9, 45, 10, 46), quota massima sui 2500 m. Nel ritaglio di Lecco il punto più alto deve essere il Grignone, circa 2410 m.

### Dettaglio extra per le creste (consigliato per il Resegone)
A 30 m i denti del Resegone si appiattiscono: ogni torre è larga poche decine di metri, cioè 1–3 campioni del DEM, e la cresta a sega diventerebbe un dorso arrotondato. Per le creste conviene un dato più fine almeno *localmente*:
- **DTM 5 m della Regione Lombardia** (Geoportale Lombardia): il più fedele. Basta scaricare le tavole che coprono Resegone e Grigne e salvarle in `data\raw\dtm5\`.
- **TINITALY (INGV)**: DTM a 10 m di tutta Italia, modello del *terreno* (senza alberi). È un'alternativa se il Geoportale ti complica la vita.
Nel progetto il 5 m serve solo per le patch delle creste; il resto rimane GLO-30. Se non lo trovi, il prompt prevede comunque un rinforzo procedurale della cresta vincolato al DEM.

### Foto di riferimento
Salva le tue foto in `data\reference\`, per esempio `resegone-da-galbiate.jpg`, e annota da dove le hai scattate (località, e se possibile la direzione e lo zoom). Il critico visivo le userà per confrontare la silhouette delle montagne con il render fatto dallo stesso punto.

---

## 2. Preparare Claude Code

1. Installa Claude Code seguendo la documentazione ufficiale (docs.claude.com → Claude Code) e accedi con il tuo account.
2. Struttura della cartella:
   ```
   C:\dev\sandbox\AI\lecco-3d\
   ├─ data\raw\        ← i .tif scaricati (NON vanno nel bundle né in git)
   ├─ CLAUDE.md        ← contenuto nella sezione 3
   └─ (il resto lo crea Claude Code)
   ```
3. Requisiti consigliati: Node.js 18+, Python 3 con `rasterio` (oppure GDAL), Chrome stable aggiornato.
4. Per avere timestamp GPU non quantizzati, attiva in Chrome `chrome://flags` → **WebGPU Developer Features**. Senza questo flag le timestamp query sono arrotondate e il report di performance è meno preciso.
5. Apri un terminale nella cartella e lancia `claude`. Incolla il prompt della sezione 4.

---

## 3. `CLAUDE.md` (copialo nella root del progetto)

```markdown
# Lecco Mountains — project rules

- Real-time WebGPU scene of the real mountains around Lecco (Italy), free-flying camera.
- No engines (no Three.js/Babylon/etc.). Raw WebGPU + WGSL only.
- Source is modular (src/*.js, src/shaders/*.wgsl); the deliverable is a single self-contained
  dist/index.html produced by `npm run build`. Never hand-edit dist/.
- The ONLY external data is the Copernicus GLO-30 DEM (+ optional WBM water mask, + optional
  5 m DTM crest patches in data/raw/dtm5/). tools/ preprocesses them into binary files in
  build/data/ (terrain.bin, crests.bin). data/raw/ and data/reference/ are never bundled and
  are in .gitignore.
- Production (`npm run build`): ALL terrain data is embedded in dist/index.html (base64 in a
  <script type="application/octet-stream">, decoded once at startup with native
  DecompressionStream). The page must work offline and when opened from file://.
- Dev (`npm run dev`): local server, the same .bin files are fetched externally so iterations
  don't rebuild the base64. The loader has one code path with two sources (embedded vs fetch).
- Everything else (textures, vegetation, rocks, snow, water, sky, clouds) is procedural.
- Zero per-frame JS allocations: preallocate typed arrays and uniform buffers, no closures or
  temporary objects in the render loop.
- Include the Copernicus DEM attribution required by data/raw/eula_F.pdf in the page (small,
  unobtrusive credits line) and in README.md.
- Visual-critic subagents receive ONLY rendered images/video, never code or reasoning.
```

---

## 4. Prompt da incollare in Claude Code

```text
Build a real-time scene of the real mountains around Lecco (Lake Como, Italy) that runs in the
browser. It must look beautiful, be geographically faithful, and let me fly a free camera through it.

PRIORITIES (in this order when they conflict)
1. Visual quality
2. Geographic fidelity of the large-scale terrain (peaks, ridges, valleys, lake shape)
3. Stable frame pacing at the target spec
4. Bundle size (lowest priority, no hard cap)

CONSTRAINTS
- No Three.js/Babylon.js or other engines. WebGPU rendered, WGSL shaders.
- Terrain from REAL elevation data: Copernicus GLO-30 DEM tile in
  data/raw/Copernicus_DSM_COG_10_N45_00_E009_00_DEM.tif (WGS84, 3600x3600, 1 arcsec).
  Optional water mask: data/raw/Copernicus_DSM_COG_10_N45_00_E009_00_WBM.tif (if present).
- Write a preprocessing tool (tools/, Python+rasterio or Node) that:
  - crops roughly lat 45.78–46.00 N, lon 9.22–9.56 E (adjust so all the landmarks below fit,
    with margin for the far horizon);
  - reprojects to a local metric grid (equirectangular around ~45.88 N is fine, correct for
    cos(lat) in x);
  - fixes DSM artefacts: flattens the lake to a constant level using the WBM (or a flood fill
    at ~198 m), smooths urban/forest canopy bumps on the valley floor without softening ridges;
  - quantizes (16-bit, or 12-bit + delta/predictive coding) and compresses for embedding;
  - if 5 m DTM patches exist in data/raw/dtm5/, keeps them only in narrow strips along the main
    crests (Resegone, Grignetta, Grignone, Corna di Medale) and stores them as RESIDUALS against
    the upsampled GLO-30 (small values near zero, compress far better than absolute heights);
    the runtime blends patches in with a feathered mask so there is no visible seam.
  No hard bundle-size cap: fidelity wins. Still avoid waste, and report the final size broken
  down into code / GLO-30 heightfield / crest patches.
- Everything else procedural: no texture/model files.
- Production deliverable: single self-contained dist/index.html with all data embedded (base64 +
  native DecompressionStream, decoded once at startup), working offline and from file://.
  Dev mode: same data as external .bin files fetched from a local server for fast iteration.
- Zero per-frame JS allocations (no GC stutter). Preallocate all buffers.

LANDMARKS THAT MUST BE RECOGNISABLE (approximate coordinates — snap each to the true local
maximum in the DEM and print the snapped coords and elevations as a sanity check)
- Grignone / Grigna Settentrionale (~45.955 N, 9.387 E, ~2410 m)
- Grignetta / Grigna Meridionale with its limestone spires (~45.918 N, 9.387 E, ~2177 m)
- Resegone, saw-tooth ridge, Punta Cermenati (~45.859 N, 9.475 E, ~1875 m). THIS IS THE SIGNATURE
  SHAPE: seen from the south-west it is a row of distinct, sharp limestone teeth separated by deep
  notches, with vertical fluted towers and inclined bedding ledges, above a forested lower slope.
  A 30 m DEM cannot resolve the teeth: use the 5 m DTM patches in data/raw/dtm5/ if present;
  otherwise add a ridge-constrained procedural enhancement (detect the crest line in the DEM,
  add tooth/notch displacement and vertical strata only along it, never move the summit
  elevations by more than ~20 m). See data/reference/ for photos.
- Monte San Martino / Corna di Medale cliff above the city (~45.87 N, 9.40 E)
- Monte Coltignone, Monte Due Mani, Monte Moregallo, Corni di Canzo
- Monte Barro (~45.83 N, 9.37 E, ~922 m) at the lake outlet
- The Lecco branch of Lake Como, the Adda outflow, Lago di Garlate and Lago di Annone to the south

SCENE / LOOK
- Late-afternoon golden light (sun from the west/south-west), long shadows across the lake.
- Sunset / alpenglow (see data/reference/resegone-tramonto-da-lecco.jpg): with the sun just
  above the western ridges, ONLY the upper Resegone faces are lit, in saturated orange; the
  lower slopes and the whole valley sit in deep blue shadow cast by the mountains to the west
  (San Martino, Coltignone). The shadow line climbs the face as the sun sets. This requires
  long-range terrain self-shadowing: precomputed horizon-angle maps or a compute pass that
  re-traces heightfield shadows when the sun moves (no cascaded shadow map can cover 20 km
  cheaply). Grazing light must carve the towers and gullies with strong relief.
- Exposure/tonemapping: the lit rock vs shadowed valley contrast is huge. Use a filmic
  tonemapper that keeps saturated orange from clipping to yellow/white (AgX-style or ACES with
  hue preservation), auto-exposure with slow adaptation, and a cool blue sky-fill in shadows.
- Terrain shading driven by slope/altitude/aspect: pale grey limestone cliffs and scree (vertical fluting + bedding ledges),
  dense deciduous/conifer forest on the lower slopes (instanced procedural trees near the
  camera, shaded canopy far away), alpine meadows above the treeline, patchy snow on the
  Grigne north faces. Snow cover is slope-driven: a light dusting sticks to ledges and gentle
  slopes and leaves steep rock faces bare, so towers read as grey stripes with white bands.
- Season: late autumn by default — brown/rust deciduous slopes, yellow birches and poplars in
  the valley, fresh snow dusting above ~1400 m.
- Season control (key K or settings panel): autumn dusting ↔ full winter, driven by ONE snow
  model with a coverage parameter, not two separate looks. Snow accumulation =
  f(slope, concavity/curvature, altitude, aspect): concave gullies and couloirs fill first and
  read as white ribbons between the towers, gentle slopes and ledges become continuous
  snowfields, near-vertical faces stay bare and look darker by contrast; north-facing and
  shaded aspects hold more snow. Full winter (see data/reference/resegone-inverno.jpg):
  snow down to the forest, leafless beech/birch woods with grey-violet branch canopy, dark
  wet rock towers against bright snow.
- Lake: reflections of the mountains (SSR or planar), wind ripples, depth-tinted colour.
- Atmosphere (cheap, always on): physically based sky + aerial perspective via precomputed LUTs
  (transmittance, multi-scattering, sky-view, small aerial-perspective froxel volume — Hillaire
  style), plus analytic exponential height fog for the valley haze lying low over the lake.
- Clouds: OPTIONAL and strictly budgeted. A clear sky is an acceptable final result; expensive
  clouds are not. If implemented: a few cumulus + soft orographic banks clinging to the crests
  (as in resegone-da-galbiate.jpg, where a cloud bank hides part of the crest), lit from the sun side, raymarched ONLY with:
  quarter-resolution rendering + temporal reprojection/reconstruction, rays clipped to the cloud
  slab and to the terrain depth buffer (no hard cuts where a cloud meets a ridge), early exit at
  ~99% opacity, blue-noise jittered start, few light steps, density from 3D noise textures
  generated once at startup by a compute shader, cloud shadows via a low-res 2D shadow map
  updated at low frequency.
  BUDGET: ≤ 1.0 ms GPU (timestamp-measured, averaged over the fly-through) on Ultra at
  2560×1440. Low preset: no volumetrics (sky-painted 2D clouds at most). If after optimisation
  clouds still exceed the budget or cause shimmer/ghosting the critic flags above "minor",
  remove them and ship a clear sky.
- Hint of the town along the shore (procedural low-rise blocks, warm windows as dusk falls)
  and a few bell towers — subtle, no labels.
- Optional: time-of-day slider (T key cycles golden hour / blue hour / night with town lights).
- No visible world edge from the start view: fade the distant horizon into haze and add
  procedural far ranges (Valsassina, Orobie) beyond the DEM crop.

HERO SUBJECT: THE RESEGONE (the symbol of Lecco — it must be believable to people who see it
every day; treat it as the single most important object in the project)
- Data: always use the finest available data in a dedicated hero region around the whole
  Resegone massif (5 m DTM in data/raw/dtm5/; if anything finer is supplied later, use it there).
- Geometry: hero region gets its own tighter LOD error threshold so the teeth NEVER simplify
  away, including from 5–10 km (the usual viewing distance from Lecco, Galbiate, the lake).
  Silhouette-preserving LOD: keep crest vertices, bake a high-res normal map for the face so
  far views keep the fluting and gullies. On Low preset the hero region still keeps its teeth;
  savings come from elsewhere.
- Rock: dolomitic limestone — pale grey/ochre, massive towers split by vertical cracks and
  deep gullies, INCLINED bedding (strata visibly tilted across the face, not horizontal — measure the dip from the reference photos and keep it consistent across the massif), scree fans at the foot of the walls. Triplanar procedural
  material with layered strata aligned to the real bedding, plus macro colour variation (warm
  ochre patches, darker water streaks).
- Lighting tests: the hero must read correctly in all reference photos — flat midday light with
  snow on ledges (Galbiate), sunset alpenglow with the terrain-shadow line on the face (Lecco),
  and full winter seen from close below (resegone-inverno.jpg: snow-filled gullies, dark towers).
  For reference photos without a known viewpoint, solve camera position, heading and FOV by
  matching the skyline against the DEM, and report the solved pose.
- Anti-aliasing: thin spires against bright sky are the worst case for shimmer. Use TAA (or a
  temporal upscaler) with careful history clamping plus specular AA; the fly-through must include
  a slow pan along the crest at distance to test this.
- Quantitative silhouette check: for every reference photo of the Resegone, extract the skyline
  profile from photo and render (after FOV/heading alignment) and report (a) the number of
  distinct teeth in each, which must match, and (b) the mean vertical skyline error in pixels.
  Iterate until teeth counts match and the error is small; report the numbers.
- Human checkpoint: after the first terrain + lighting pass, STOP and show me the Resegone
  viewpoints (7 and 8, plus one close fly-by) before building vegetation, town or clouds. I am
  from Lecco and will judge whether it looks right.

QUALITY SCALING (must also run well on integrated GPUs and laptops)
- All data stays embedded and is the same for everyone; quality settings change only what is
  uploaded and rendered, never the download.
- Presets Low / Medium / High / Ultra, auto-selected at startup from GPUAdapterInfo +
  adapter limits + a ~2 s GPU micro-benchmark, overridable from a small settings panel (key O)
  and via ?quality= in the URL. Ultra = the RTX 5070 Ti target above.
- Each preset controls: render scale, terrain LOD screen-space error threshold and draw
  distance, finest height level used (Low/Medium skip the 5 m crest patches and upload only
  coarser mips of the heightfield), tree instance density/distance, shadow map resolution and
  cascades, cloud/haze raymarch steps, water reflections (SSR on High+, cheap sky/terrain
  probe below).
- Dynamic resolution on top of the preset: adjust render scale in small steps to hold the
  target frame rate (60 fps on Low–High, 180 on Ultra), with hysteresis so it doesn't oscillate.
- If the adapter is a software/fallback adapter (isFallbackAdapter) or WebGPU is missing, show
  a clear message instead of a black screen.
- Perf report: run the scripted fly-through on Ultra (gate above) and report Low/Medium too.
  Include a per-pass GPU breakdown (terrain, vegetation, water, atmosphere, clouds, post).

CONTROLS
WASD move, mouse look (pointer lock), Q/E down/up, Shift to accelerate (scale speed with
altitude above ground), numbers 1–8 jump to the fixed viewpoints below.

FIXED VIEWPOINTS (also used by the critic)
1. Lecco lakefront (Piazza Cermenati area), eye level, looking NE at the Resegone
2. Pescarenico / Ponte Azzone Visconti, looking north up the lake
3. Above Piani d'Erna on the Resegone, looking west over the lake and the city
4. Summit of the Grignetta, looking north at the Grignone
5. San Martino viewpoint above the city, looking south toward Barro and the Brianza lakes
6. Low over the water in mid-lake, looking south toward Lecco with both Grigne behind the camera
   and the Resegone on the left
7. Galbiate (~45.816 N, 9.376 E), ground level, looking north-east at the Resegone with a
   telephoto field of view (~15–20° horizontal): the full saw-tooth crest fills the frame.
   This pose must match data/reference/resegone-da-galbiate.jpg.
8. Lecco city, looking east at the Resegone west face at sunset (alpenglow, valley in shadow),
   moderate telephoto. Must match data/reference/resegone-tramonto-da-lecco.jpg in both
   silhouette AND lighting (where the terrain-shadow line falls on the face).

TARGET
- Windows 11 25H2, Chrome 157, RTX 5070 Ti, Ryzen 7800X3D, 180 Hz monitor.
- 2560×1440 at full resolution. GPU frame time ≤ 11 ms average, no frame > 16.7 ms during a
  scripted 60 s fly-through (lakefront → along the lake → up the Grignetta → over to the
  Resegone → back down to the city).
- Terrain LOD must not pop (geomorphing / CDLOD or clipmaps), no shimmering on far ridges.

VERIFICATION
- Geographic check: render the 8 viewpoints and, for each, describe which named peaks should be
  visible and where on screen. Compare with the actual render (a quick horizon-profile check
  against the DEM is welcome).
- Reference-photo check: for every photo in data/reference/, render the matching viewpoint,
  align the FOV and heading to the photo (solve them by matching the skyline profile), and
  give the critic photo + render side by side. Silhouette mismatches on the main crests
  (missing teeth, rounded notches, wrong relative heights) count as "major" defects.
- Visual critic: a separate subagent that sees ONLY your renders, never your code or reasoning.
  Give it the 8 viewpoints rendered at 2560×1440 in GPU-accelerated Chrome, plus a short
  recording of the fly-through to catch shimmer, aliasing, LOD popping and banding.
  It returns prioritized, concrete defects. Iterate until it reports nothing above "minor".
- Performance: GPU timestamp queries plus a frame-time log from the scripted fly-through
  (run with ?bench). Report average, 99th percentile and max.

DONE WHEN: all verification gates pass. Deliver dist/index.html, the bundle size (and the
heightfield's share of it), the perf report, the landmark sanity-check table and the critic's
final review.
```

---

## 5. Consigli pratici per la sessione

- **Foto del Resegone da più lati:** più angolazioni dai, più è difficile che la cresta "torni" solo da un punto di vista. Oltre a Lecco e Galbiate sarebbero utili una dalla Valsassina o da Morterone (versante nord e est) e una ravvicinata dai Piani d'Erna. Anche orari diversi aiutano: mezzogiorno piatto, luce radente, tramonto.

- **Prima iterazione:** chiedi solo terreno, luce, lago e camera, con gli 8 viewpoint. Il banco di prova più severo è il 7 (Galbiate): se lì i denti del Resegone non si contano uno per uno, la cresta non è ancora a posto. Controlla di persona che le montagne siano quelle giuste (la tua conoscenza della zona vale più di qualsiasi critico). Vegetazione, città e nuvole vengono dopo.
- **Errore tipico da intercettare subito:** asse est-ovest specchiato o scala in x sbagliata (il fattore cos(lat) dimenticato). Il Resegone deve stare a est del lago e le Grigne a nord.
- **Chrome per i test:** è meglio che Claude Code apra Chrome in modalità *headed* (Playwright `channel: "chrome"`). L'headless su Windows non sempre usa la GPU dedicata. Controlla in `chrome://gpu` che WebGPU risulti "Hardware accelerated".
- **Git:** fai inizializzare un repo e committare a ogni iterazione accettata dal critico, così puoi tornare indietro se una modifica peggiora l'immagine.
- **Licenza:** la riga di attribuzione Copernicus deve restare nella pagina finale, anche se la pubblichi su GitHub Pages.

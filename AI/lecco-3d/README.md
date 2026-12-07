# Montagne di Lecco — WebGPU

Real-time scene of the real mountains around Lecco (Italy), built on raw WebGPU + WGSL
(no engines) and shipped as a single self-contained `dist/index.html` (~2.2 MB).
External data: the Copernicus GLO-30 DEM and OpenStreetMap (trails, hiking routes, huts,
bivouacs, crosses, landuse, bridges, aerialways, place names); everything else is procedural.

## Run

Open `dist/index.html` in a browser with WebGPU (Chrome/Edge 113+, recent Safari/Firefox).
No server needed.

| Input | Action |
|---|---|
| Click | capture mouse (Esc releases) — or drag to look |
| W A S D | move · E/Space up · Q/C down |
| Shift / Alt | faster / slower · mouse wheel: speed multiplier |
| ← → ↑ ↓ | turn |
| 1–9 | jump to a summit (a slow 360° panorama starts; P toggles it, any input stops it) |
| select a summit | its marked itineraries light up (colour = CAI difficulty T/E/EE/EEA) with trailhead pins |
| panel: trailhead name · itinerary row | fly to the trailhead · select the itinerary: the camera frames it from start to end, it is drawn wider with a white casing, and an elevation profile opens (hover it to see the point on the map) |
| V | overview of the selected summit and all its trailheads |
| Località (◆) | trail hubs (Versasio cable-car station, Piani d'Erna): every marked route through the hub with its destination, summits on the way, +/− elevation and time; click one to frame it with its profile |
| / | search huts and bivouacs by name, Enter flies there |
| (on a trail) 2–12 km/h · +/− | walking pace |
| B | forests on/off |
| L | summit names on/off (visible summits only, line-of-sight tested, no overlaps) |
| Luce panel | season (spring / summer / autumn / winter: snow line, beech colours, bare trees, snow on crowns) and time of day from sunrise to sunset (solar position for Lecco, shadows recomputed) |
| N | clouds: clear → few → half (a new random sky every load; `clouds=0..1`, `seed=` in the URL) |
| (on a trail) Space · W/S · Shift · F | pause/resume · forward/back · run · leave the trail |
| H | hide the interface |

Speed scales with height above ground, so you can descend slopes precisely and still cross
the valley quickly from high up.

URL parameters (debug/tuning): `peak=<n|id>`, `cam=x,y,z,yawDeg,pitchDeg`, `sunaz`, `sunel`,
`snow` (snow line, m), `exp` (exposure), `relief` (micro-relief scale, 0 = off),
`dbg=1` (material weights: red rock, green forest, blue snow), `scale` (render scale),
`pre` (precompute texture size, default 2048), `follow=<itinerary>:<metres>[:down]` (walk an
itinerary of the selected summit), `overview`.

## Build

```bash
npm install
node tools/fetch-osm.mjs   # optional: refresh data/osm/extract.json from Overpass (--offline re-extracts)
npm run build        # bakes the DEM if needed, then bundles to dist/index.html
npm run bake         # DEM bake only (prints snapped summits and lake levels)
npm run shot -- "peak=2&hud=0"   # headless screenshots into shots/ (needs Playwright)
```

## OSM extra layer

`data/osm/extra.json` is exported from Overpass Turbo with `tools/overpass-extra.overpassql`
(bridges, residential / industrial / commercial landuse, parks / gardens / pitches, aerialways,
stations, place names). The DEM bake rasterises the landuse polygons into built-up, industrial and
green masks; the OSM bake turns bridges and aerialways into geometry and uses place and station
names to name itinerary destinations.

## Terrain data and the Resegone crest

- Base heightfield: Regione Lombardia DTM 5x5 sampled on a 2048² grid (12.2 m) over the 25 km
  crop (`python3 tools/fetch_dtm5.py` downloads it again from the public ArcGIS ImageServer).
  Fallbacks, in order: TINITALY 10 m (`data/raw/tinitaly/`), Copernicus GLO-30.
- Resegone: the 5 m DTM keeps the real teeth (Punta Cermenati 1873 m vs 1875, Torre di Valnegra
  1866 vs 1864, Pizzo Daina 1854 vs 1851). Its residual against the 12 m base is stored on a 4 m
  lattice over the hero region (`src/generated/crest.bin`) and drawn by the 4 m hero mesh.
- Without the 5 m DTM, `tools/bake-crest.mjs` builds a procedural crest instead (towers at the
  OSM summits, notches from GLO-30, couloirs, spires).

## Deploy

GitHub Pages (https://uz-cod.github.io/sandbox/lecco-3d/): `.github/workflows/pages.yml` in the
repository root publishes the committed `AI/lecco-3d/dist` under `/sandbox/lecco-3d/` on every push to
main that changes it. The Pages site is shared with Games/CalcioPixel (`/sandbox/calcio-pixel/`); the
site root `/sandbox/` is a redirect page to `/sandbox/lecco-3d/` that keeps `?query` and `#hash`.

Netlify is also linked to github.com/uz-cod/sandbox (branch main): every push that touches
AI/lecco-3d publishes the committed dist/ (netlify.toml in the repository root; no build step on
Netlify, run `npm run build` locally and commit dist/index.html).

## Crea itinerario (route generator)

- `tools/bake-graph.mjs` builds the walking network from `data/osm/network.json`: trails plus
  only the road pieces that belong to a hiking relation (18k nodes, 20k edges, ~740 KB), with
  per-edge difficulty (SAC), "marked" and "road" flags and simplified geometry.
- `src/route-gen.js` measures every edge on the terrain (length, ascent, descent) and runs the
  generator in a Web Worker: random waypoints at distances matched to the target length, joined
  by shortest paths that penalise edges already used (no out-and-back), routes outside the
  ranges dropped, a varied selection of the best ones returned (~0.1-0.5 s).
- Times use the CAI formula (4 km/h, +400 m/h, −800 m/h); GPX export from the proposal cards.
- "ⓘ Descrizione" opens a road book (`src/route-describe.js`): the graph carries, per edge, the
  hiking relations it belongs to (ref, from/to, waymark), the way name and kind, so the route is
  split into legs by trail number; summits, huts, places and cable-car stations within reach of
  the line become steps; each change of trail is a junction step ("lascia il 929 e a destra sul
  sentiero 925-1 verso I Grassi", turn side from the line's bearing); a one-paragraph summary
  lists the main legs. The GPX gets the summary and one waypoint per step.

## Distant mountains

`tools/bake-far.mjs` resamples 8 Copernicus GLO-90 tiles (45-47 N, 7-11 E, in data/raw/glo90/,
not committed) on a 250 m grid -> committed data/far/far.bin (~1.4 MB): Monte Rosa, the Pennine
and Lepontine Alps, Bernina, Disgrazia, the Orobie and Adamello around the 25 km scene. Drawn as
250 m tiles (same LOD / culling system as the hero regions) beyond the crop, with the earth
curvature (R_eff = 7/6 R), smooth normals from the grid and perennial snow above ~3000 m.

## How it works

- **Bake** (`tools/bake-dem.mjs`, own GeoTIFF reader in `tools/tiff.mjs`): 25 × 25 km around
  45.885 N 9.40 E reprojected to a local metric grid (1024², 24.4 m), Catmull-Rom resampling,
  lakes flattened per connected component from the WBM mask (Lecco 197 m, Annone, Pusiano,
  Garlate, Segrino), shore distance field, summits snapped to the highest DEM sample,
  uint16 quantisation (3.4 cm), planar predictor + byte planes + deflate → 1.15 MB.
- **OSM bake** (`tools/bake-osm.mjs`): trails above the valley floor (and every way of a marked
  route) simplified to 1 m and quantised to 0.44 m; hiking-route relations chained into continuous
  polylines, kept when they pass within 400 m of a start summit; real huts/bivouacs (`alpine_hut`,
  `wilderness_hut`, shelter huts) above 600 m with an oriented footprint from the OSM building
  outline; crosses above 600 m → ~410 KB.
- **Itineraries & trailheads**: for every marked route reaching a start summit, the far end is the
  trailhead (named from the relation's `from`/`to`, oriented by its first member way), with CAI
  difficulty (`cai_scale`, else derived from `sac_scale`), length, D+ (DEM every 25 m) and time
  (OSM `duration` in the ascent direction, else 4 km/h + 400 m/h). Pieces of longer routes cut by
  the download box are dropped. Itinerary segments carry their summit bit: the selected summit's
  ones are drawn ~3 px wide at any distance; trailheads are distance-scaled billboard pins.
- **Trails & buildings at runtime**: a 40 m CSR cell grid (storage buffers) lets the terrain
  vertex shader flatten building pads and smooth trail beds, and the fragment shader paint trails
  analytically (exact distance to segments, irregular worn edges, gravel up close, sub-pixel
  coverage far away). Huts/bivouacs/crosses are a procedural mesh (stone walls with windows and
  shutters, timber gables, slab or metal roofs, red metal bivouacs).
- **Forests**: every frame a compute pass scatters trees on a world-anchored jittered grid around
  the camera (4 m cells to 300 m → instanced low-poly beech/spruce meshes; 12 m cells to 2.7 km →
  procedural billboards), with the same zone rule as the terrain's forest material, trails/huts/
  lakes kept clear, frustum culling, and atomic counters feeding `drawIndirect`. Trees are planted
  partly into the surface because the DSM already contains the canopy. LOD cross-fades use
  alpha-to-coverage. `B` toggles them (or `trees=0`).
- **Summit pinnacles**: 30 m cells average narrow limestone towers with the cols between them
  (Resegone teeth lost 40–95 m, cols only ~20 m), so the bake raises every OSM peak with an
  elevation to its surveyed height with a steep (~51°) cone; cols are untouched (117 peaks).
- **Towns**: a built-up mask is baked from OSM town indicators (density of footways, steps,
  restaurants and hotels, ~400 m kernel, valley floors) and stored in the water texture; it drives
  instanced procedural houses (plaster walls, tile roofs, windows) within 4 km, from the same compute
  pass as the trees, and a roofscape tint beyond; procedural parks (lawns, trees) and industrial
  estates (flat-roof sheds) on the flattest, lowest ground. Individual buildings are not real ones.
- **Startup GPU passes**: normals/curvature, soft sun shadows (heightfield ray march) and
  horizon-based AO over the crop + 6 km margin.
- **Terrain**: 10 nested clipmap rings (128² cells, 2 m → 1 km spacing) with CDLOD-style
  geomorphing, no cracks or T-junctions; bicubic heights in the vertex shader plus procedural
  micro relief faded by distance.
- **Shading**: limestone strata, meadows, forest canopy, patchy late-spring snow chosen by
  altitude/slope/aspect/curvature; lakes with Fresnel, animated waves and sun glint; analytic
  sky, exponential height fog, ACES tonemapping, 4× MSAA, reverse-Z depth.
- The frame loop does no JS allocations of its own (preallocated uniforms, descriptors,
  matrices); only WebGPU's own per-frame objects (encoder, swap-chain view) are created.

## Known limits

- Beyond the 25 km crop the terrain is a placeholder (mirrored edge fading into low hills);
  a real horizon needs the neighbouring tiles (N46 E009, N45 E008, N46 E008).
- 30 m data: summit domes look smooth up close (except the Resegone crest patch); trees stand partly in the DSM canopy, so trails
  through forests run at canopy height; no lake reflections yet.
- Huts are generic (footprint, size and type from OSM); the Magnodeno ones will get a dedicated
  model from photos.
- Summit positions start from the OSM peak nodes and are snapped to the DEM maximum.

## Next steps

- Lake reflections of the mountains, OSM road network, shareable view links, GPX export,
  touch controls, wider horizon ring (tiles N46 E009, N45 E008, N46 E008).

## Data attribution

produced using Copernicus WorldDEM-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH
2014-2018 provided under COPERNICUS by the European Union and ESA; all rights reserved.

Terrain heights inside the scene: DTM 5x5 (ed. 2015) © Regione Lombardia, Geoportale della
Lombardia, open data under IODL 2.0 (data/raw/dtm5/, fetched with tools/fetch_dtm5.py from the
public ImageServer BaseMap/DTM5_RL_img).

Watercourses: Reticolo Idrografico Regionale Unificato (RIRU) © Regione Lombardia, IODL 2.0
(data/hydro/riru.json, fetched with tools/fetch_riru.py: the 7812 named reaches around Lecco,
drawn as water with gravel banks and white water on steep reaches).

Fallback (not used while the DTM 5x5 covers the crop): TINITALY 1.1 10 m DTM © Istituto Nazionale di Geofisica e
Vulcanologia (INGV), CC BY 4.0 — Tarquini S. et al., doi:10.13127/tinitaly/1.1
(data/raw/tinitaly/, cropped from tile w50550_s10). GLO-30 is used outside it and for the
Resegone crest notches.

Trails, hiking routes, huts and crosses: © OpenStreetMap contributors, available under the
Open Database License (ODbL) 1.0 — https://www.openstreetmap.org/copyright

The organisations in charge of the Copernicus programme by law or by delegation do not incur
any liability for any use of the Copernicus WorldDEM-30.

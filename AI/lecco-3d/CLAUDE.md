# Lecco Mountains — project rules

> Ripartenza con contesto vuoto: leggere prima `HANDOFF.md` (regole di lavoro, deploy, dati, architettura, decisioni, backlog).

## Goal and priorities
- Real-time WebGPU scene of the real mountains around Lecco (Italy), free-flying camera.
- Priorities when they conflict: 1) visual quality, 2) geographic fidelity of the large-scale
  terrain (peaks, ridges, valleys, lake shape), 3) stable frame pacing, 4) bundle size (no hard cap).
- HERO SUBJECT: the Resegone. It must be believable to people from Lecco: its saw-tooth crest
  (distinct teeth, deep notches, rounded tower tops, inclined bedding dipping to the south)
  must never simplify away, at any distance or quality setting.

## Code
- No engines (no Three.js/Babylon/etc.). Raw WebGPU + WGSL only.
- Source is modular (src/*.js, src/shaders/*.wgsl); the deliverable is a single self-contained
  dist/index.html produced by `npm run build`. Never hand-edit dist/.
- Zero per-frame JS allocations: preallocate typed arrays and uniform buffers, no closures or
  temporary objects in the render loop (UI/label updates run on timers, outside the loop).

## Data
- Elevation: Regione Lombardia DTM 5x5 (data/raw/dtm5/, tools/fetch_dtm5.py) is the primary source,
  sampled on a 12 m base grid; fallbacks TINITALY 10 m and Copernicus GLO-30 (+ WBM water mask,
  still used for the lakes) in data/raw/. Hero regions (src/peaks.js HERO_REGIONS: Resegone,
  Grigne, Magnodeno) keep the 5 m detail as RESIDUALS against the base on a 4 m lattice, drawn by
  4 m hero tiles (src/hero-tiles.js: 256 m tiles, per-tile LOD from the measured geometric error,
  frustum culling, stitched edges) and feathered to zero at the region borders. Without the 5 m DTM the
  Resegone falls back to a procedural crest constrained by OSM summit elevations.
- OpenStreetMap: trails, hiking routes, huts/bivouacs, crosses, peaks (tools/fetch-osm.mjs ->
  committed data/osm/extract.json) and landuse, bridges, aerialways, places (data/osm/extra.json,
  exported with tools/overpass-extra.overpassql).
- Reference photos in data/reference/ (with their viewpoint) are test material only: never bundled.
- tools/ preprocesses everything into compact binaries embedded in dist/index.html (base64,
  decoded once at startup with the native DecompressionStream); the page works offline and from
  file://. data/raw/ is never bundled and is in .gitignore (the current tiles are tracked).
- Everything else (textures, vegetation, rocks, snow, water, sky, clouds) is procedural.

## Attribution
- Include the Regione Lombardia (IODL 2.0), Copernicus DEM (data/raw/eula_F.pdf) and OpenStreetMap
  (ODbL) attributions in the page (small, unobtrusive credits line) and in README.md.
- The page shows a small version line: v1.0.<revision> (commits touching this folder) and the
  build date, injected by tools/build.mjs.

## Verification
- Visual-critic subagents receive ONLY rendered images/video, never code or reasoning.
- Reference photos are silhouette tests: render the matching viewpoint, align heading/FOV to the
  photo by matching the skyline against the DEM, and compare the number of teeth and the skyline
  error. Missing teeth, rounded notches or wrong relative heights on the main crests are major.
- Human checkpoint: after terrain/lighting changes to the Resegone, stop and show Davide the
  Resegone viewpoints before moving on.
- Performance targets (RTX 5070 Ti, 2560x1440, ≤ 11 ms GPU, no frame > 16.7 ms) can only be
  measured on Davide's PC; a cloud session uses software WebGPU and must say so.

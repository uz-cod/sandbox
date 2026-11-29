# Lecco Mountains — project rules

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
- Elevation: Regione Lombardia DTM 5x5 (data/raw/dtm5/, tools/fetch_dtm5.py) is the primary source;
  fallbacks TINITALY 10 m and Copernicus GLO-30 DEM tile N45 E009 (+ WBM water mask, still used for
  lakes) in data/raw/. Former plan for optional 5 m
  DTM crest patches (Regione Lombardia, or TINITALY 10 m) in data/raw/dtm5/. Crest patches —
  real or, until they exist, procedural and constrained by OSM summit/col elevations — are kept
  only in narrow strips along the main crests and stored as RESIDUALS against the upsampled
  GLO-30; the runtime blends them with a feathered mask (no seams).
- OpenStreetMap: trails, hiking routes, huts/bivouacs, crosses, peaks (tools/fetch-osm.mjs ->
  committed data/osm/extract.json) and landuse, bridges, aerialways, places (data/osm/extra.json,
  exported with tools/overpass-extra.overpassql).
- Reference photos in data/reference/ (with their viewpoint) are test material only: never bundled.
- tools/ preprocesses everything into compact binaries embedded in dist/index.html (base64,
  decoded once at startup with the native DecompressionStream); the page works offline and from
  file://. data/raw/ is never bundled and is in .gitignore (the current tiles are tracked).
- Everything else (textures, vegetation, rocks, snow, water, sky, clouds) is procedural.

## Attribution
- Include the Copernicus DEM attribution required by data/raw/eula_F.pdf and the OpenStreetMap
  attribution (ODbL) in the page (small, unobtrusive credits line) and in README.md.

## Verification
- Visual-critic subagents receive ONLY rendered images/video, never code or reasoning.
- Reference photos are silhouette tests: render the matching viewpoint, align heading/FOV to the
  photo by matching the skyline against the DEM, and compare the number of teeth and the skyline
  error. Missing teeth, rounded notches or wrong relative heights on the main crests are major.
- Human checkpoint: after terrain/lighting changes to the Resegone, stop and show Davide the
  Resegone viewpoints before moving on.
- Performance targets (RTX 5070 Ti, 2560x1440, ≤ 11 ms GPU, no frame > 16.7 ms) can only be
  measured on Davide's PC; a cloud session uses software WebGPU and must say so.

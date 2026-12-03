// Builds dist/index.html: bakes the DEM if needed, bundles src/ with esbuild
// (WGSL as text, heightfield as embedded binary) and inlines the bundle in the HTML.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { execSync } from 'node:child_process';
import { bake } from './bake-dem.mjs';
import { bakeOsm } from './bake-osm.mjs';
import { bakeGraph } from './bake-graph.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const gen = join(ROOT, 'src/generated/terrain.bin');
const bakeInputs = ['tools/bake-dem.mjs', 'tools/bake-crest.mjs', 'tools/tiff.mjs', 'src/peaks.js', 'data/osm/extract.json', 'data/osm/extra.json', 'data/raw/tinitaly/lecco_10m.json', 'data/raw/dtm5/lecco_5m.json'].map((p) => join(ROOT, p));

const stale = !existsSync(gen) || bakeInputs.some((p) => statSync(p).mtimeMs > statSync(gen).mtimeMs);
if (stale) { console.log('baking DEM…'); bake(); }
const osmGen = join(ROOT, 'src/generated/osm.bin');
const osmInputs = ['tools/bake-osm.mjs', 'tools/geo.mjs', 'data/osm/extract.json', 'data/osm/extra.json', 'data/hydro/riru.json', 'data/osm/network.json', 'src/peaks.js'].map((p) => join(ROOT, p));
if (!existsSync(osmGen) || osmInputs.some((p) => statSync(p).mtimeMs > statSync(osmGen).mtimeMs)) { console.log('baking OSM…'); bakeOsm(); }
const graphGen = join(ROOT, 'src/generated/graph.bin');
const graphInputs = ['tools/bake-graph.mjs', 'tools/geo.mjs', 'data/osm/network.json', 'data/osm/guideposts.json'].map((p) => join(ROOT, p));
if (!existsSync(graphGen) || graphInputs.some((p) => existsSync(p) && statSync(p).mtimeMs > statSync(graphGen).mtimeMs)) { console.log('baking graph…'); bakeGraph(); }

// version 1.0.<revision>: revision = commits touching this folder (+1 if the tree has changes,
// i.e. the commit that will ship this build); date = build date (Europe/Rome)
let revision = 0;
try {
  revision = Number(execSync('git rev-list --count HEAD -- .', { cwd: ROOT }).toString().trim());
  if (execSync('git status --porcelain -- . ":!dist"', { cwd: ROOT }).toString().trim()) revision++;
} catch { /* not a git checkout */ }
const buildDate = new Date().toLocaleDateString('it-IT', { timeZone: 'Europe/Rome', day: '2-digit', month: '2-digit', year: 'numeric' });
const VERSION = `1.0.${revision}`;

const result = await build({
  define: { __APP_VERSION__: JSON.stringify(VERSION), __APP_DATE__: JSON.stringify(buildDate) },
  entryPoints: [join(ROOT, 'src/main.js')],
  bundle: true,
  format: 'iife',
  minify: !process.argv.includes('--dev'),
  target: 'es2022',
  loader: { '.wgsl': 'text', '.bin': 'binary' },
  write: false,
  legalComments: 'none',
});
const js = result.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = readFileSync(join(ROOT, 'src/index.html'), 'utf8').replace('<!--APP-->', () => `<script>${js}</script>`);
mkdirSync(join(ROOT, 'dist'), { recursive: true });
writeFileSync(join(ROOT, 'dist/index.html'), html);
console.log(`dist/index.html ${(html.length / 1e6).toFixed(2)} MB, v${VERSION} (${buildDate})`);

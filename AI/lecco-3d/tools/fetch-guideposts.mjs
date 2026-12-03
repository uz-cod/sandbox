// Downloads data/osm/guideposts.json (signposts, destination signs, saddles, springs, chapels,
// viewpoints) with tools/overpass-guideposts.overpassql. Mirrors tried in order.
// Behind an HTTPS proxy run with NODE_USE_ENV_PROXY=1 (Node >= 22.21).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://overpass.kumi.systems/api/interpreter'];
const body = new URLSearchParams({ data: readFileSync(join(ROOT, 'tools/overpass-guideposts.overpassql'), 'utf8') });
for (const url of MIRRORS) {
  try {
    console.log(`Overpass: ${url}`);
    const res = await fetch(url, { method: 'POST', body, headers: { 'User-Agent': 'lecco-3d-bake/0.1' }, signal: AbortSignal.timeout(240000) });
    const text = await res.text();
    if (!res.ok || !text.includes('"elements"')) { console.log(`  HTTP ${res.status}, unexpected response`); continue; }
    writeFileSync(join(ROOT, 'data/osm/guideposts.json'), text);
    console.log(`  ok, ${JSON.parse(text).elements.length} elements`);
    process.exit(0);
  } catch (e) { console.log(`  ${e.message}`); }
}
console.log('all mirrors failed: export it from overpass-turbo.eu (see the .overpassql header)');
process.exit(1);

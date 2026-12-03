// Road book of a generated route ("Crea itinerario"): a short summary and a list of steps
// (start, junctions where the trail number changes, summits, huts, places, end) built from the
// walking graph (hiking-relation refs, way names and kinds per edge, tools/bake-graph.mjs) and
// the landmarks along the line. Runs once when a proposal is selected, outside the frame loop.

const KIND_LABEL = ['sentiero non numerato', 'sterrata', 'viottolo', 'strada'];
const PRI = { peak: 0, hut: 1, pass: 2, station: 3, sign: 4, church: 5, village: 6, place: 7, view: 8, water: 9, shrine: 10 };
const RANGE = { peak: 70, hut: 90, station: 110, village: 260, place: 120, sign: 45, pass: 80, water: 40, church: 60, shrine: 40, view: 50 };
export const MARK_KINDS = ['sign', 'pass', 'water', 'church', 'shrine', 'view'];

// waymark colours of an osmc:symbol "background:foreground:symbol" -> [outer, inner] CSS colours
const CSS = { red: '#d33', white: '#fff', yellow: '#f2c200', blue: '#2a62d6', green: '#2f9a45', orange: '#f08a1c', purple: '#8a3fc4', brown: '#8a5a2b', black: '#222' };
export function waymark(osmc) {
  if (!osmc) return null;
  const [bg, fg = '', sym = ''] = osmc.split(':');
  const base = (s) => CSS[(s || '').split('_')[0]] || null;
  const outer = base(fg) || base(bg), inner = base(sym);
  if (!outer) return null;
  return [outer, inner || outer];
}

function bearing(pts, i0, i1) {
  const a = pts[Math.max(0, i0)], b = pts[Math.min(pts.length - 1, i1)];
  return Math.atan2(b.x - a.x, -(b.z - a.z)) * 180 / Math.PI;
}
function idxAt(pts, s) {
  let lo = 0, hi = pts.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (pts[m].s < s) lo = m + 1; else hi = m; }
  return lo;
}
function turnWord(d) {
  const a = Math.abs(d);
  if (a < 28) return 'prosegui';
  const side = d > 0 ? 'destra' : 'sinistra';
  return a > 135 ? `tornante a ${side}` : `a ${side}`;
}

// G: graph (route-gen.js), r: generated route, pts: routeGeometry(r.segs), marks: landmarks
// [{ name, x, z, kind: 'peak' | 'hut' | 'station' | 'village' | 'place', ele? }]
export function describeRoute(G, r, pts, marks) {
  // ---- legs: runs of edges with the same trail number (or the same kind / street name)
  const segs = r.segs, n = segs.length;
  const refsOf = (e) => {
    const out = [];
    for (const ri of G.sets[G.rset[e]]) { const R = G.routes[ri]; const key = R[0] || R[3]; if (key && !out.includes(key)) out.push(key); }
    return out;
  };
  const keys = new Array(n), refLists = new Array(n), s0 = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) { const e = segs[i] >> 1; refLists[i] = refsOf(e); s0[i + 1] = s0[i] + G.len[e]; }
  let cur = null;
  for (let i = 0; i < n; i++) {
    const L = refLists[i];
    if (cur && L.includes(cur)) { keys[i] = cur; continue; }
    if (L.length) {
      let best = L[0], bestLen = -1;
      for (const k of L) { let j = i, len = 0; while (j < n && refLists[j].includes(k)) len += G.len[segs[j++] >> 1]; if (len > bestLen) { bestLen = len; best = k; } }
      cur = best; keys[i] = cur;
    } else {
      const e = segs[i] >> 1, kind = (G.flags[e] >> 5) & 3, nm = G.names[G.wname[e]];
      cur = null; keys[i] = `~${kind}${kind === 3 || kind === 2 ? `:${nm}` : ''}`;
    }
  }
  let legs = [];
  for (let i = 0; i < n; i++) {
    const last = legs[legs.length - 1];
    if (last && last.key === keys[i]) { last.i1 = i; continue; }
    legs.push({ key: keys[i], i0: i, i1: i });
  }
  // merge short blips (< 150 m) into their neighbours
  const lenOf = (l) => s0[l.i1 + 1] - s0[l.i0];
  for (let pass = 0; pass < 3; pass++) {
    const out = [];
    for (let k = 0; k < legs.length; k++) {
      const l = legs[k], prev = out[out.length - 1], next = legs[k + 1];
      if (prev && lenOf(l) < 150 && (next && next.key === prev.key)) { prev.i1 = next.i1; k++; continue; }
      if (prev && lenOf(l) < 150 && (l.key[0] === '~' || !next)) { prev.i1 = l.i1; continue; }
      if (prev && prev.key === l.key) { prev.i1 = l.i1; continue; }
      out.push(l);
    }
    legs = out;
  }
  if (legs.length > 1 && lenOf(legs[0]) < 150) { legs[1].i0 = legs[0].i0; legs.shift(); }
  for (const l of legs) {
    l.s0 = s0[l.i0]; l.s1 = s0[l.i1 + 1];
    if (l.key[0] === '~') {
      const kind = +l.key[1], nm = l.key.slice(3);
      l.label = nm && (kind === 3 || kind === 2) ? nm : KIND_LABEL[kind]; l.marked = false;
    } else {
      l.marked = true;
      let R = null;
      for (let i = l.i0; i <= l.i1 && !R; i++) R = G.sets[G.rset[segs[i] >> 1]].map((ri) => G.routes[ri]).find((q) => (q[0] || q[3]) === l.key);
      R = R || ['', '', '', l.key, ''];
      l.ref = R[0]; l.label = R[0] ? `sentiero ${R[0]}` : `percorso «${R[3]}»`; l.mark = waymark(R[4]);
      l.ends = R[1] && R[2] ? `${R[1]} – ${R[2]}` : (R[3] && R[0] ? R[3] : '');
    }
    let up = 0, dn = 0;
    for (let i = idxAt(pts, l.s0) + 1; i < pts.length && pts[i].s <= l.s1; i++) { const d = pts[i].h - pts[i - 1].h; if (d > 0) up += d; else dn -= d; }
    l.up = up; l.dn = dn;
  }

  // ---- destination signs (OSM destination_sign relations matched to graph edges)
  const signAt = (i) => {
    if (i < 0 || i >= n || !G.signs || !G.signs.size) return '';
    const e = segs[i] >> 1, node = (segs[i] & 1) === 0 ? G.ea[e] : G.eb[e];
    return G.signs.get(`${node}:${e}`) || '';
  };
  const degree = (i) => { const e = segs[i] >> 1, node = (segs[i] & 1) === 0 ? G.ea[e] : G.eb[e]; return G.adjS[node + 1] - G.adjS[node]; };

  // ---- landmarks along the line
  const found = [];
  for (const m of marks) {
    const R = RANGE[m.kind];
    let best = R, bi = -1;
    for (let i = 0; i < pts.length; i += 2) { const d = Math.hypot(pts[i].x - m.x, pts[i].z - m.z); if (d < best) { best = d; bi = i; } }
    if (bi >= 0) found.push({ ...m, s: pts[bi].s, h: pts[bi].h, d: best });
  }
  found.sort((a, b) => a.s - b.s);
  const lm = [];
  for (const f of found) {
    if (lm.some((q) => q.name === f.name)) continue;
    const near = lm.findIndex((q) => Math.abs(q.s - f.s) < 180);
    if (near >= 0) { if (PRI[f.kind] < PRI[lm[near].kind]) lm[near] = f; continue; }
    lm.push(f);
  }
  const L = pts[pts.length - 1].s;
  // the start / end places are already named
  const startName = r.startName, endName = r.loop ? r.startName : r.endName;
  const marksOn = lm.filter((q) => q.name && q.name !== startName && q.name !== endName && q.s > 150 && q.s < L - 150);
  // highest point, if no summit / hut is there
  let hi = 0;
  for (let i = 1; i < pts.length; i++) if (pts[i].h > pts[hi].h) hi = i;
  const hiNamed = marksOn.some((q) => Math.abs(q.s - pts[hi].s) < 250 && (q.kind === 'peak' || q.kind === 'hut'));
  const nameAt = (s, maxD = 220) => { let b = null; for (const q of lm) { const d = Math.abs(q.s - s); if (d < maxD && (!b || d < Math.abs(b.s - s))) b = q; } return b; };
  const target = (q) => !(q.kind === 'sign' && /^bivio\b/i.test(q.name)) && q.kind !== 'water' && q.kind !== 'shrine';
  const nextMark = (s) => marksOn.find((q) => q.s > s + 100 && target(q)) || { name: endName };
  // ---- steps
  const steps = [];
  const hAt = (s) => pts[idxAt(pts, s)].h;
  const first = legs[0];
  const nx0 = nextMark(0);
  steps.push({ s: 0, h: pts[0].h, kind: 'start', title: `Partenza · ${startName}`, sub: `${Math.round(pts[0].h)} m`,
    text: `${first.marked ? 'Imbocca il' : 'Prendi il'} <b>${first.label}</b>${nx0 ? ` verso ${nx0.name}` : ''}`, mark: first.mark, sign: signAt(0) });
  for (let k = 1; k < legs.length; k++) {
    const l = legs[k], s = l.s0, i = idxAt(pts, s);
    const turn = turnWord(((bearing(pts, i, i + 3) - bearing(pts, i - 3, i) + 540) % 360) - 180);
    const gp = lm.find((q) => q.kind === 'sign' && q.name && Math.abs(q.s - s) < 70);
    let at = gp || nameAt(s, 160);
    if (at && at.used && steps.some((st) => st.kind === 'junction' && st.title === at.name)) at = null;   // second junction at the same place
    const nx = marksOn.find((q) => q.s > s + 100 && target(q) && (!at || q.name !== at.name)) || { name: endName };
    const prevL = legs[k - 1];
    const leave = prevL.marked && l.marked ? `lascia il ${prevL.ref || prevL.label} e ` : '';
    const verb = turn === 'prosegui' ? 'prosegui sul' : `${turn} sul`;
    if (at) at.used = true;
    let instr = `${leave}${verb} <b>${l.label}</b>${nx ? ` verso ${nx.name}` : ''}`;
    instr = instr[0].toUpperCase() + instr.slice(1);
    steps.push({ s, h: hAt(s), kind: 'junction', title: at ? at.name : 'Bivio', sub: at ? `${Math.round(at.ele || at.h)} m` : `${Math.round(hAt(s))} m`,
      place: at ? at.kind : '', text: instr, mark: l.mark, sign: signAt(l.i0) });
  }
  // signposted junctions inside a leg (the route keeps its trail but other trails branch off)
  for (const l of legs) for (let i = l.i0 + 1; i <= l.i1; i++) {
    const sg = signAt(i);
    if (!sg || degree(i) < 3) continue;
    const s = s0[i];
    if (steps.some((st) => Math.abs(st.s - s) < 400)) continue;
    const gp = lm.find((q) => q.kind === 'sign' && q.name && Math.abs(q.s - s) < 70);
    if (gp) gp.used = true;
    steps.push({ s, h: hAt(s), kind: 'junction', title: gp ? gp.name : 'Bivio', sub: `${Math.round(gp?.ele || hAt(s))} m`, place: gp ? 'sign' : '',
      text: `Resta sul <b>${l.label}</b>`, mark: l.mark, sign: sg });
  }
  for (const q of marksOn) {
    if (q.used) continue;
    const ele = q.ele ? Math.round(q.ele) : Math.round(q.h);
    steps.push({ s: q.s, h: q.h, kind: q.kind, title: q.name, sub: `${ele} m`, text: '' });
  }
  if (!hiNamed && pts[hi].s > 200 && pts[hi].s < L - 200) steps.push({ s: pts[hi].s, h: pts[hi].h, kind: 'high', title: 'Punto più alto', sub: `${Math.round(pts[hi].h)} m`, text: '' });
  steps.push({ s: L, h: pts[pts.length - 1].h, kind: 'end', title: `Arrivo · ${endName}`, sub: `${Math.round(pts[pts.length - 1].h)} m`, text: '' });
  steps.sort((a, b) => a.s - b.s || (a.kind === 'end') - (b.kind === 'end'));

  // ---- summary: the main legs with their direction and the landmark they reach
  const main = legs.filter((l) => l.s1 - l.s0 > Math.max(500, 0.12 * L));
  const parts = [];
  const seenL = new Set();
  for (const l of main) {
    if (seenL.has(l.label) || parts.length >= 4) continue;
    seenL.add(l.label);
    const g = (l.up - l.dn) / Math.max(1, l.s1 - l.s0);
    const verb = g > 0.04 ? 'sale' : g < -0.04 ? 'scende' : 'prosegue';
    const reach = marksOn.filter((q) => q.s > l.s0 + 100 && q.s <= l.s1 + 100 && target(q)).pop();
    const ph = `${verb} ${l.ref ? 'col' : 'col'} <b>${l.ref || l.label}</b>${reach ? ` fino a ${reach.name}` : ''}`;
    if (parts.length && parts[parts.length - 1].startsWith(verb)) parts.push(ph.slice(verb.length + 1)); else parts.push(ph);
  }
  const top = marksOn.filter((q) => q.kind === 'peak').map((q) => q.name);
  let summary = `${r.loop ? 'Anello' : 'Traversata'} da ${startName}${r.loop ? '' : ` a ${endName}`}: ${parts.join(', poi ')}.`;
  if (top.length && !parts.some((p) => top.some((t) => p.includes(t)))) summary += ` Tocca ${top.slice(0, 2).join(' e ')}.`;
  const unmarked = legs.filter((l) => !l.marked).reduce((a, l) => a + l.s1 - l.s0, 0);
  if (unmarked > 300) summary += ` ${(unmarked / 1000).toFixed(1).replace('.', ',')} km fuori dai sentieri numerati.`;
  const refs = [...new Set(legs.filter((l) => l.ref).map((l) => l.ref))];
  return { summary, steps, legs, refs };
}

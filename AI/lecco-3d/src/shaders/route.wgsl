// Generated itinerary ("Crea itinerario"): a ribbon ~8 px wide draped on the terrain, dark casing,
// violet core with white dashes moving along the route. Drawn twice: where visible (depth test)
// and, faintly, where hidden behind ridges / trees.

struct RIn { @location(0) a: vec4f, @location(1) b: vec4f };   // xyz, distance along the route (m)
struct ROut { @builtin(position) pos: vec4f, @location(0) world: vec3f, @location(1) v: f32, @location(2) s: f32 };

@vertex
fn vsRoute(@builtin(vertex_index) vid: u32, r: RIn) -> ROut {
  var c = array<vec2f, 6>(vec2f(0.0, -1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0), vec2f(0.0, -1.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let k = c[vid];
  let d = r.b.xyz - r.a.xyz;
  let dn = d / max(length(d), 1e-3);
  var p = mix(r.a.xyz, r.b.xyz, k.x);
  let toCam = F.camPos.xyz - p;
  let dist = length(toCam);
  let hw = dist * 4.5 * F.screen.w * F.fog.w;                 // ~4.5 px half width at any distance
  let side = normalize(cross(d, toCam) + vec3f(0.0, 1e-5, 0.0));
  p += side * k.y * hw + dn * (k.x * 2.0 - 1.0) * hw * 0.8;    // overlap at the joints
  var o: ROut;
  o.pos = F.viewProj * vec4f(p - F.camPos.xyz, 1.0);
  o.world = p;
  o.v = k.y;
  o.s = mix(r.a.w, r.b.w, k.x);
  return o;
}

fn routeColor(i: ROut) -> vec3f {
  let pfx = distance(i.world, F.camPos.xyz) * F.fog.w * F.screen.w;
  let period = exp2(clamp(round(log2(pfx * 30.0)), 3.0, 11.0));
  let ph = fract((i.s - F.camPos.w * period * 1.5) / period);
  let dash = smoothstep(0.0, 0.08, ph) * (1.0 - smoothstep(0.42, 0.5, ph));
  let core = mix(vec3f(0.42, 0.33, 1.0), vec3f(1.0, 1.0, 1.0) * 1.6, dash);
  return select(core, vec3f(0.02, 0.015, 0.05), abs(i.v) > 0.62);
}

@fragment
fn fsRoute(i: ROut) -> @location(0) vec4f {
  return tonemap(routeColor(i) * 1.15, i.pos.xy);
}

@fragment
fn fsRouteHidden(i: ROut) -> @location(0) vec4f {
  let c = tonemap(routeColor(i), i.pos.xy);
  return vec4f(c.rgb, 0.32);
}

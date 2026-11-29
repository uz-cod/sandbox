// WebGPU setup, startup precompute passes and the per-frame render (allocation-free loop body).
import commonWGSL from './shaders/common.wgsl';
import terrainWGSL from './shaders/terrain.wgsl';
import skyWGSL from './shaders/sky.wgsl';
import normalsWGSL from './shaders/precompute-normals.wgsl';
import shadeWGSL from './shaders/precompute-shade.wgsl';
import buildingsWGSL from './shaders/buildings.wgsl';
import pinsWGSL from './shaders/pins.wgsl';
import linesWGSL from './shaders/lines.wgsl';
import featuresWGSL from './shaders/features.wgsl';
import treesScatterWGSL from './shaders/trees-scatter.wgsl';
import treesDrawWGSL from './shaders/trees-draw.wgsl';
import { buildTreeMeshes } from './trees.js';
import { meta } from './terrain-data.js';
import { HERO_REGIONS } from './peaks.js';
import { perspectiveReverseZ, viewFromYawPitch, multiply, invert } from './math.js';

const GRID = 128;                // cells per clipmap level side (must match terrain.wgsl)
const LEVELS = 10;
const BASE_SPACING = 2;          // metres, finest level
const MARGIN = 6000;             // precomputed region extends this far beyond the crop

const FOV_Y = (60 * Math.PI) / 180;
const NEAR = 0.5;
const TREE_NEAR_MAX = 30000, TREE_FAR_MAX = 200000, HOUSE_MAX = 120000, TREE_STRIDE = 32;   // must match trees-scatter.wgsl

// Frame uniform layout (floats), see struct Frame in common.wgsl
const U_VIEWPROJ = 0, U_INVVP = 16, U_CAM = 32, U_SUN = 36, U_SUNCOL = 40, U_TERR = 44, U_EXT = 48, U_SCREEN = 52, U_FOG = 56, U_MISC = 60, U_GRID = 64, U_CLOUDS = 68, U_SEL = 72, U_SEASON = 76, U_QUAL = 80;

export async function createRenderer(canvas, { heights, water, land, crest }, osm, opts) {
  if (!navigator.gpu) throw new Error('WebGPU non disponibile in questo browser.');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('Nessun adattatore WebGPU disponibile.');
  const device = await adapter.requestDevice();
  device.lost.then((info) => console.error('WebGPU device lost:', info.message));
  // Off-screen mode (headless screenshots): no swap chain at all, frames go to a texture.
  const ctx = opts.offscreen ? null : canvas.getContext('webgpu');
  const format = opts.offscreen ? 'rgba8unorm' : navigator.gpu.getPreferredCanvasFormat();
  ctx?.configure({ device, format, alphaMode: 'opaque' });

  const N = meta.samples;
  const SAMPLES = opts.msaa ?? 4;             // 1 or 4, fixed for the renderer's lifetime
  const EXT_SIZE = meta.extent + 2 * MARGIN;
  const extOrigin = [meta.origin[0] - MARGIN, meta.origin[1] - MARGIN];

  // ---------------------------------------------------------------- data textures
  // rows [0, N): base heights; then one block of rows per crest patch (columns [0, patch.w))
  const patches = crest ? meta.crest.patches : [];
  let rows = N;
  const patchRow = patches.map((pt) => { const r = rows; rows += pt.h; return r; });
  const heightTex = device.createTexture({ size: [N, rows], format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: heightTex }, heights, { bytesPerRow: N * 4 }, [N, N]);
  patches.forEach((pt, k) => {
    device.queue.writeTexture({ texture: heightTex, origin: [0, patchRow[k]] }, crest, { offset: pt.offset * 4, bytesPerRow: pt.w * 4 }, [pt.w, pt.h]);
  });
  const arr = (type, items) => `array<${type}, ${Math.max(1, items.length)}>(${items.length ? items.join(', ') : (type === 'vec4f' ? 'vec4f(0.0)' : type === 'u32' ? '0u' : '0')})`;
  const f1 = (v) => v.toFixed(1);
  const crestWGSL =
    `const A2C: bool = ${SAMPLES > 1};\n` +
    `const CREST_N: i32 = ${patches.length};\nconst CREST_SP: f32 = ${patches.length ? f1(patches[0].spacing) : '4.0'};\n` +
    `var<private> CREST_RECT: ${'array<vec4f, ' + Math.max(1, patches.length) + '>'} = ${arr('vec4f', patches.map((pt) => `vec4f(${f1(pt.origin[0])}, ${f1(pt.origin[1])}, ${pt.w}.0, ${pt.h}.0)`))};\n` +
    `var<private> CREST_ROW: array<i32, ${Math.max(1, patches.length)}> = ${arr('i32', patchRow.map(String))};\n` +
    `const HERO_N: i32 = ${HERO_REGIONS.length};\n` +
    `var<private> HERO_RECT: array<vec4f, ${HERO_REGIONS.length}> = ${arr('vec4f', HERO_REGIONS.map((r) => `vec4f(${f1(r.min[0])}, ${f1(r.min[1])}, ${f1(r.max[0])}, ${f1(r.max[1])})`))};\n` +
    `var<private> HERO_COLS: array<u32, ${HERO_REGIONS.length}> = ${arr('u32', HERO_REGIONS.map((r) => `${(r.max[0] - r.min[0]) / 4 + 1}u`))};\n`;
  const waterTex = device.createTexture({ size: [N, N], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: waterTex }, water, { bytesPerRow: N * 4 }, [N, N]);
  const landTex = device.createTexture({ size: [N, N], format: 'rg8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
  device.queue.writeTexture({ texture: landTex }, land, { bytesPerRow: N * 2 }, [N, N]);
  const PRE = opts.precomputeSize;
  const normalTex = device.createTexture({ size: [PRE, PRE], format: 'rgba16float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING });
  const shadeTex = device.createTexture({ size: [PRE, PRE], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.STORAGE_BINDING });
  const linSamp = device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' });

  // ---------------------------------------------------------------- uniforms
  const frame = new Float32Array(84);
  const frameBuf = device.createBuffer({ size: frame.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const levelData = new Float32Array(LEVELS * 8);
  const levelBuf = device.createBuffer({ size: levelData.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });

  const sunAz = (opts.sunAzimuth * Math.PI) / 180, sunEl = (opts.sunElevation * Math.PI) / 180;
  frame.set([Math.sin(sunAz) * Math.cos(sunEl), Math.sin(sunEl), -Math.cos(sunAz) * Math.cos(sunEl), 0], U_SUN);
  frame.set([1.0 * 3.3, 0.94 * 3.3, 0.84 * 3.3, 0], U_SUNCOL);
  frame.set([meta.origin[0], meta.origin[1], meta.spacing, N], U_TERR);
  frame.set([extOrigin[0], extOrigin[1], EXT_SIZE, 1 / EXT_SIZE], U_EXT);
  frame.set([5.5e-5, 1 / 1700, opts.exposure, 2 * Math.tan(FOV_Y / 2)], U_FOG);
  frame.set([opts.snowLine, opts.relief, opts.debug, 0], U_MISC);
  frame.set(osm.gridInfo, U_GRID);
  frame.set([opts.cloudSeed[0], opts.cloudSeed[1], opts.clouds, 0], U_CLOUDS);
  frame.set([0, 0, 1e9, 1e9], U_SEL);
  device.queue.writeBuffer(frameBuf, 0, frame);

  // ---------------------------------------------------------------- layouts
  const VF = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
  const ALL = VF | GPUShaderStage.COMPUTE;
  const baseEntries = [
    { binding: 0, visibility: ALL, buffer: { type: 'uniform' } },
    { binding: 1, visibility: ALL, texture: { sampleType: 'unfilterable-float' } },
  ];
  const terrainLayout = device.createBindGroupLayout({
    entries: [
      ...baseEntries,
      { binding: 2, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
      { binding: 3, visibility: VF, texture: { sampleType: 'float' } },
      { binding: 4, visibility: VF, texture: { sampleType: 'float' } },
      { binding: 5, visibility: VF, texture: { sampleType: 'float' } },
      { binding: 6, visibility: VF, sampler: { type: 'filtering' } },
      { binding: 7, visibility: VF, buffer: { type: 'read-only-storage' } },
      { binding: 8, visibility: VF, buffer: { type: 'read-only-storage' } },
      { binding: 9, visibility: VF, buffer: { type: 'read-only-storage' } },
      { binding: 12, visibility: VF, texture: { sampleType: 'float' } },
    ],
  });
  const buildLayout = device.createBindGroupLayout({
    entries: [
      ...baseEntries,
      { binding: 2, visibility: VF, texture: { sampleType: 'float' } },
      { binding: 3, visibility: VF, sampler: { type: 'filtering' } },
    ],
  });
  const skyLayout = device.createBindGroupLayout({ entries: [baseEntries[0]] });
  const storageLayout = (format) => device.createBindGroupLayout({
    entries: [...baseEntries, { binding: 2, visibility: GPUShaderStage.COMPUTE, storageTexture: { access: 'write-only', format } }],
  });
  const normalsLayout = storageLayout('rgba16float');
  const CS = GPUShaderStage.COMPUTE;
  const scatterLayout = device.createBindGroupLayout({
    entries: [
      ...baseEntries,
      { binding: 3, visibility: CS, texture: { sampleType: 'float' } },
      { binding: 5, visibility: CS, texture: { sampleType: 'float' } },
      { binding: 6, visibility: CS, sampler: { type: 'filtering' } },
      { binding: 7, visibility: CS, buffer: { type: 'read-only-storage' } },
      { binding: 8, visibility: CS, buffer: { type: 'read-only-storage' } },
      { binding: 9, visibility: CS, buffer: { type: 'read-only-storage' } },
      { binding: 10, visibility: CS, buffer: { type: 'storage' } },
      { binding: 11, visibility: CS, buffer: { type: 'storage' } },
      { binding: 12, visibility: CS, texture: { sampleType: 'float' } },
    ],
  });
  const shadeLayout = storageLayout('rgba8unorm');

  const module = async (label, code) => {
    const m = device.createShaderModule({ label, code: crestWGSL + commonWGSL + '\n' + code });
    const info = await m.getCompilationInfo();
    const errs = info.messages.filter((x) => x.type === 'error');
    if (errs.length) throw new Error(`${label}: ${errs.map((e) => `line ${e.lineNum}: ${e.message}`).join('\n')}`);
    return m;
  };
  const [terrainMod, skyMod, normalsMod, shadeMod, buildMod, pinMod, scatterMod, treeMod, lineMod] = await Promise.all([
    module('terrain', featuresWGSL + '\n' + terrainWGSL), module('sky', skyWGSL), module('normals', normalsWGSL), module('shade', shadeWGSL),
    module('buildings', buildingsWGSL), module('pins', pinsWGSL),
    module('trees-scatter', featuresWGSL + '\n' + treesScatterWGSL), module('trees-draw', treesDrawWGSL), module('lines', linesWGSL),
  ]);

  // ---------------------------------------------------------------- OSM buffers
  const storage = (data) => {
    const b = device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 4) * 4), usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(b, 0, data);
    return b;
  };
  const segBuf = storage(osm.segs), attrBuf = storage(osm.attr), gridBuf = storage(osm.grid);
  const meshBuf = device.createBuffer({ size: Math.max(40, osm.mesh.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(meshBuf, 0, osm.mesh);
  const meshVerts = osm.mesh.length / 10;
  const pinBuf = device.createBuffer({ size: Math.max(32, osm.pins.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(pinBuf, 0, osm.pins);
  const pinCount = osm.pins.length / 8;
  const lineBuf = device.createBuffer({ size: Math.max(32, osm.lineData.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(lineBuf, 0, osm.lineData);
  const lineCount = osm.lineData.length / 8;

  // ---------------------------------------------------------------- trees
  const treeMeshes = buildTreeMeshes();
  const vbuf = (data) => { const b = device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }); device.queue.writeBuffer(b, 0, data); return b; };
  const broadBuf = vbuf(treeMeshes.broadleaf), conBuf = vbuf(treeMeshes.conifer), houseBuf = vbuf(treeMeshes.house);
  const treesBuf = device.createBuffer({ size: (2 * TREE_NEAR_MAX + TREE_FAR_MAX + HOUSE_MAX) * TREE_STRIDE, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.VERTEX });
  const argsBuf = device.createBuffer({ size: 64, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT | GPUBufferUsage.COPY_DST });
  // drawIndirect args: [broadleaf mesh | conifer mesh | billboards]; instance counts filled by the scatter
  const argsInit = new Uint32Array([treeMeshes.broadleaf.length / 7, 0, 0, 0, treeMeshes.conifer.length / 7, 0, 0, 0, 6, 0, 0, 0, treeMeshes.house.length / 7, 0, 0, 0]);
  let treesOn = opts.trees !== false;

  // ---------------------------------------------------------------- precompute (startup)
  const runCompute = async (mod, entryPoint, layout, target) => {
    const pipe = await device.createComputePipelineAsync({ layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }), compute: { module: mod, entryPoint } });
    const bg = device.createBindGroup({ layout, entries: [
      { binding: 0, resource: { buffer: frameBuf } },
      { binding: 1, resource: heightTex.createView() },
      { binding: 2, resource: target.createView() },
    ] });
    const enc = device.createCommandEncoder();
    const pass = enc.beginComputePass();
    pass.setPipeline(pipe);
    pass.setBindGroup(0, bg);
    pass.dispatchWorkgroups(Math.ceil(PRE / 8), Math.ceil(PRE / 8));
    pass.end();
    device.queue.submit([enc.finish()]);
    await device.queue.onSubmittedWorkDone();
    return { pipe, bg };
  };
  const tPre = performance.now();
  opts.onProgress?.('Normali del terreno…');
  await runCompute(normalsMod, 'csNormals', normalsLayout, normalTex);
  opts.onProgress?.('Ombre e occlusione ambientale…');
  const shadeJob = await runCompute(shadeMod, 'csShade', shadeLayout, shadeTex);
  const precomputeMs = performance.now() - tPre;

  // ---------------------------------------------------------------- render pipelines
  const depthStencil = { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'greater' };
  const multisample = { count: SAMPLES };
  const scatterPL = device.createPipelineLayout({ bindGroupLayouts: [scatterLayout] });
  const [csNear, csFar, csHouses, csClamp] = await Promise.all(['csNear', 'csFar', 'csHouses', 'csClamp'].map((entryPoint) =>
    device.createComputePipelineAsync({ layout: scatterPL, compute: { module: scatterMod, entryPoint } })));
  const instAttrs = [{ shaderLocation: 3, offset: 0, format: 'float32x4' }, { shaderLocation: 4, offset: 16, format: 'float32x4' }];
  const a2c = { count: SAMPLES, alphaToCoverageEnabled: SAMPLES > 1 };
  const meshVB = [
    { arrayStride: 28, attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' },
      { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32' },
    ] },
    { arrayStride: TREE_STRIDE, stepMode: 'instance', attributes: instAttrs },
  ];
  const [terrainPipe, skyPipe, buildPipe, pinPipe, treeMeshPipe, treeBBPipe, housePipe, linePipe, heroPipe] = await Promise.all([
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [terrainLayout] }),
      vertex: { module: terrainMod, entryPoint: 'vsTerrain' },
      fragment: { module: terrainMod, entryPoint: 'fsTerrain', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil, multisample,
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [skyLayout] }),
      vertex: { module: skyMod, entryPoint: 'vsSky' },
      fragment: { module: skyMod, entryPoint: 'fsSky', targets: [{ format }] },
      primitive: { topology: 'triangle-list' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: false, depthCompare: 'greater-equal' },
      multisample,
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [buildLayout] }),
      vertex: { module: buildMod, entryPoint: 'vsBuild', buffers: [{ arrayStride: 40, attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x3' },
        { shaderLocation: 1, offset: 12, format: 'float32x3' },
        { shaderLocation: 2, offset: 24, format: 'float32x2' },
        { shaderLocation: 3, offset: 32, format: 'float32x2' },
      ] }] },
      fragment: { module: buildMod, entryPoint: 'fsBuild', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil, multisample,
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [skyLayout] }),
      vertex: { module: pinMod, entryPoint: 'vsPin', buffers: [{ arrayStride: 32, stepMode: 'instance', attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x4' },
        { shaderLocation: 1, offset: 16, format: 'float32x4' },
      ] }] },
      fragment: { module: pinMod, entryPoint: 'fsPin', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil, multisample: { count: SAMPLES, alphaToCoverageEnabled: false },
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [buildLayout] }),
      vertex: { module: treeMod, entryPoint: 'vsTreeMesh', buffers: [
        { arrayStride: 28, attributes: [
          { shaderLocation: 0, offset: 0, format: 'float32x3' },
          { shaderLocation: 1, offset: 12, format: 'float32x3' },
          { shaderLocation: 2, offset: 24, format: 'float32' },
        ] },
        { arrayStride: TREE_STRIDE, stepMode: 'instance', attributes: instAttrs },
      ] },
      fragment: { module: treeMod, entryPoint: 'fsTreeMesh', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil, multisample: a2c,
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [buildLayout] }),
      vertex: { module: treeMod, entryPoint: 'vsTreeBB', buffers: [{ arrayStride: TREE_STRIDE, stepMode: 'instance', attributes: instAttrs }] },
      fragment: { module: treeMod, entryPoint: 'fsTreeBB', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil, multisample: a2c,
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [buildLayout] }),
      vertex: { module: treeMod, entryPoint: 'vsHouse', buffers: meshVB },
      fragment: { module: treeMod, entryPoint: 'fsHouse', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil, multisample: a2c,
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [skyLayout] }),
      vertex: { module: lineMod, entryPoint: 'vsLine', buffers: [{ arrayStride: 32, stepMode: 'instance', attributes: [
        { shaderLocation: 0, offset: 0, format: 'float32x4' }, { shaderLocation: 1, offset: 16, format: 'float32x4' }] }] },
      fragment: { module: lineMod, entryPoint: 'fsLine', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil, multisample,
    }),
    device.createRenderPipelineAsync({
      layout: device.createPipelineLayout({ bindGroupLayouts: [terrainLayout] }),
      vertex: { module: terrainMod, entryPoint: 'vsHero' },
      fragment: { module: terrainMod, entryPoint: 'fsTerrain', targets: [{ format }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil, multisample,
    }),
  ]);
  const terrainBG = device.createBindGroup({ layout: terrainLayout, entries: [
    { binding: 0, resource: { buffer: frameBuf } },
    { binding: 1, resource: heightTex.createView() },
    { binding: 2, resource: { buffer: levelBuf } },
    { binding: 3, resource: normalTex.createView() },
    { binding: 4, resource: shadeTex.createView() },
    { binding: 5, resource: waterTex.createView() },
    { binding: 6, resource: linSamp },
    { binding: 7, resource: { buffer: segBuf } },
    { binding: 8, resource: { buffer: attrBuf } },
    { binding: 9, resource: { buffer: gridBuf } },
    { binding: 12, resource: landTex.createView() },
  ] });
  const buildBG = device.createBindGroup({ layout: buildLayout, entries: [
    { binding: 0, resource: { buffer: frameBuf } },
    { binding: 1, resource: heightTex.createView() },
    { binding: 2, resource: shadeTex.createView() },
    { binding: 3, resource: linSamp },
  ] });
  const scatterBG = device.createBindGroup({ layout: scatterLayout, entries: [
    { binding: 0, resource: { buffer: frameBuf } },
    { binding: 1, resource: heightTex.createView() },
    { binding: 3, resource: normalTex.createView() },
    { binding: 5, resource: waterTex.createView() },
    { binding: 6, resource: linSamp },
    { binding: 7, resource: { buffer: segBuf } },
    { binding: 8, resource: { buffer: attrBuf } },
    { binding: 9, resource: { buffer: gridBuf } },
    { binding: 10, resource: { buffer: treesBuf } },
    { binding: 11, resource: { buffer: argsBuf } },
    { binding: 12, resource: landTex.createView() },
  ] });
  const skyBG = device.createBindGroup({ layout: skyLayout, entries: [{ binding: 0, resource: { buffer: frameBuf } }] });

  // ---------------------------------------------------------------- clipmap index buffers
  // [full grid | ring with hole at (32|33, 32|33)] x4. Uniform diagonal so collapsed fine
  // cells reproduce the coarse triangulation exactly.
  const W = GRID + 1;
  const HOLE = GRID / 2;
  const fullCount = GRID * GRID * 6, ringCount = (GRID * GRID - HOLE * HOLE) * 6;
  const idx = new Uint16Array(fullCount + 4 * ringCount);
  let o = 0;
  const emit = (hx, hz) => {
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
      if (hx >= 0 && i >= hx && i < hx + HOLE && j >= hz && j < hz + HOLE) continue;
      const v = j * W + i;
      idx[o++] = v; idx[o++] = v + W; idx[o++] = v + W + 1;
      idx[o++] = v; idx[o++] = v + W + 1; idx[o++] = v + 1;
    }
  };
  emit(-1, -1);
  for (let v = 0; v < 4; v++) emit(32 + (v & 1), 32 + (v >> 1));
  const indexBuf = device.createBuffer({ size: idx.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(indexBuf, 0, idx);
  // hero meshes (src/peaks.js HERO_REGIONS): regular 4 m grids, one index range per region,
  // vertex ids local to the region (vsHero derives xz from vertex_index + instance_index)
  const heroRanges = [];
  let heroTotal = 0;
  for (const r of HERO_REGIONS) {
    const cols = (r.max[0] - r.min[0]) / 4 + 1, rws = (r.max[1] - r.min[1]) / 4 + 1;
    heroRanges.push({ first: heroTotal, count: (cols - 1) * (rws - 1) * 6, cols, rows: rws });
    heroTotal += (cols - 1) * (rws - 1) * 6;
  }
  const heroIdx = new Uint32Array(heroTotal);
  for (const hr of heroRanges) {
    let ho = hr.first;
    const C = hr.cols;
    for (let j = 0; j < hr.rows - 1; j++) for (let i = 0; i < C - 1; i++) {
      const v = j * C + i;
      heroIdx[ho++] = v; heroIdx[ho++] = v + C; heroIdx[ho++] = v + C + 1;
      heroIdx[ho++] = v; heroIdx[ho++] = v + C + 1; heroIdx[ho++] = v + 1;
    }
  }
  const heroIndexBuf = device.createBuffer({ size: heroIdx.byteLength, usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
  device.queue.writeBuffer(heroIndexBuf, 0, heroIdx);
  const levelFirst = new Uint32Array(LEVELS);
  const levelCount = new Uint32Array(LEVELS);

  // ---------------------------------------------------------------- render targets
  let msaaTex = null, depthTex = null, msaaView = null, depthView = null;
  const colorAttachment = { view: null, resolveTarget: null, clearValue: { r: 0, g: 0, b: 0, a: 1 }, loadOp: 'clear', storeOp: 'discard' };
  const depthAttachment = { view: null, depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'discard' };
  const passDesc = { colorAttachments: [colorAttachment], depthStencilAttachment: depthAttachment };

  function resize(w, h) {
    canvas.width = w; canvas.height = h;
    msaaTex?.destroy(); depthTex?.destroy();
    msaaTex = SAMPLES > 1 ? device.createTexture({ size: [w, h], format, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT }) : null;
    depthTex = device.createTexture({ size: [w, h], format: 'depth32float', sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    msaaView = msaaTex?.createView() ?? null; depthView = depthTex.createView();
    colorAttachment.view = SAMPLES > 1 ? msaaView : null;
    depthAttachment.view = depthView;
    frame[U_SCREEN] = w; frame[U_SCREEN + 1] = h; frame[U_SCREEN + 2] = 1 / w; frame[U_SCREEN + 3] = 1 / h;
  }

  // ---------------------------------------------------------------- per frame
  const cmdBufs = [null];
  const proj = new Float32Array(16), view = new Float32Array(16), vp = new Float32Array(16), ivp = new Float32Array(16);

  function updateLevels(cx, cz) {
    let prevCx = 0, prevCz = 0;
    for (let l = 0; l < LEVELS; l++) {
      const s = BASE_SPACING * (1 << l);
      const ccx = Math.floor(cx / (2 * s)) * 2 * s, ccz = Math.floor(cz / (2 * s)) * 2 * s;
      const b = l * 8;
      levelData[b] = ccx - (GRID / 2) * s;
      levelData[b + 1] = ccz - (GRID / 2) * s;
      levelData[b + 2] = s;
      const last = l === LEVELS - 1;
      levelData[b + 3] = last ? 1e9 : 45 * s;
      levelData[b + 4] = last ? 1e9 + 1 : 61.5 * s;
      if (l === 0) { levelFirst[l] = 0; levelCount[l] = fullCount; }
      else {
        const hx = Math.round((prevCx - ccx) / s), hz = Math.round((prevCz - ccz) / s);
        levelFirst[l] = fullCount + (hx + 2 * hz) * ringCount;
        levelCount[l] = ringCount;
      }
      prevCx = ccx; prevCz = ccz;
    }
  }

  function render(cam, time, target = null) {
    const w = canvas.width, h = canvas.height;
    const fov = cam.fov || FOV_Y;
    perspectiveReverseZ(proj, fov, w / h, NEAR);
    frame[U_FOG + 3] = 2 * Math.tan(fov / 2);
    viewFromYawPitch(view, cam.yaw, cam.pitch);
    multiply(vp, proj, view);
    invert(ivp, vp);
    frame.set(vp, U_VIEWPROJ);
    frame.set(ivp, U_INVVP);
    frame[U_CAM] = cam.x; frame[U_CAM + 1] = cam.y; frame[U_CAM + 2] = cam.z; frame[U_CAM + 3] = time;
    device.queue.writeBuffer(frameBuf, 0, frame);
    updateLevels(cam.x, cam.z);
    device.queue.writeBuffer(levelBuf, 0, levelData);

    const outView = target ?? ctx.getCurrentTexture().createView();
    if (SAMPLES > 1) colorAttachment.resolveTarget = outView;
    else { colorAttachment.view = outView; colorAttachment.resolveTarget = undefined; colorAttachment.storeOp = 'store'; }
    const enc = device.createCommandEncoder();
    if (treesOn) {
      device.queue.writeBuffer(argsBuf, 0, argsInit);
      const cp = enc.beginComputePass();
      cp.setBindGroup(0, scatterBG);
      cp.setPipeline(csNear); cp.dispatchWorkgroups(19, 19);   // 150 / 8
      cp.setPipeline(csFar); cp.dispatchWorkgroups(57, 57);    // 450 / 8
      cp.setPipeline(csHouses); cp.dispatchWorkgroups(72, 72); // 572 / 8
      cp.setPipeline(csClamp); cp.dispatchWorkgroups(1);
      cp.end();
    }
    const pass = enc.beginRenderPass(passDesc);
    pass.setPipeline(terrainPipe);
    pass.setBindGroup(0, terrainBG);
    pass.setIndexBuffer(indexBuf, 'uint16');
    const nl = opts.debugLevels ?? LEVELS;
    for (let l = 0; l < nl; l++) pass.drawIndexed(levelCount[l], 1, levelFirst[l], 0, l);
    pass.setPipeline(heroPipe);
    pass.setIndexBuffer(heroIndexBuf, 'uint32');
    for (let k = 0; k < heroRanges.length; k++) {
      // beyond ~16 km a 4 m mesh is sub-pixel even at telephoto zoom: the clipmap takes over
      // (the discard test in fsTerrain then keeps the clipmap's fragments: see heroFar below)
      const r = HERO_REGIONS[k];
      const dx = Math.max(r.min[0] - cam.x, 0, cam.x - r.max[0]), dz = Math.max(r.min[1] - cam.z, 0, cam.z - r.max[1]);
      if (dx * dx + dz * dz < frame[U_QUAL] * frame[U_QUAL]) pass.drawIndexed(heroRanges[k].count, 1, heroRanges[k].first, 0, k);
    }
    if (meshVerts > 0) {
      pass.setPipeline(buildPipe);
      pass.setBindGroup(0, buildBG);
      pass.setVertexBuffer(0, meshBuf);
      pass.draw(meshVerts);
    }
    if (treesOn) {
      pass.setPipeline(treeMeshPipe);
      pass.setBindGroup(0, buildBG);
      pass.setVertexBuffer(0, broadBuf);
      pass.setVertexBuffer(1, treesBuf, 0);
      pass.drawIndirect(argsBuf, 0);
      pass.setVertexBuffer(0, conBuf);
      pass.setVertexBuffer(1, treesBuf, TREE_NEAR_MAX * TREE_STRIDE);
      pass.drawIndirect(argsBuf, 16);
      pass.setPipeline(treeBBPipe);
      pass.setVertexBuffer(0, treesBuf, 2 * TREE_NEAR_MAX * TREE_STRIDE);
      pass.drawIndirect(argsBuf, 32);
      pass.setPipeline(housePipe);
      pass.setVertexBuffer(0, houseBuf);
      pass.setVertexBuffer(1, treesBuf, (2 * TREE_NEAR_MAX + TREE_FAR_MAX) * TREE_STRIDE);
      pass.drawIndirect(argsBuf, 48);
    }
    if (lineCount > 0) {
      pass.setPipeline(linePipe);
      pass.setBindGroup(0, skyBG);
      pass.setVertexBuffer(0, lineBuf);
      pass.draw(6, lineCount);
    }
    if (pinCount > 0 && frame[U_MISC + 3] > 0) {
      pass.setPipeline(pinPipe);
      pass.setBindGroup(0, skyBG);
      pass.setVertexBuffer(0, pinBuf);
      pass.draw(6, pinCount);
    }
    pass.setPipeline(skyPipe);
    pass.setBindGroup(0, skyBG);
    pass.draw(3);
    pass.end();
    cmdBufs[0] = enc.finish();
    device.queue.submit(cmdBufs);
  }

  // Off-screen frame read back to RGBA8 (headless screenshots: canvas capture of a
  // WebGPU swap chain is unreliable there). Not used in the interactive loop.
  async function capture(cam, time) {
    const w = canvas.width, h = canvas.height;
    const tex = device.createTexture({ size: [w, h], format, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    render(cam, time, tex.createView());
    const bpr = Math.ceil((w * 4) / 256) * 256;
    const buf = device.createBuffer({ size: bpr * h, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
    const enc = device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: tex }, { buffer: buf, bytesPerRow: bpr }, [w, h]);
    device.queue.submit([enc.finish()]);
    await buf.mapAsync(GPUMapMode.READ);
    const src = new Uint8Array(buf.getMappedRange());
    const out = new Uint8ClampedArray(w * h * 4);
    const bgra = format.startsWith('bgra');
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const s = y * bpr + x * 4, d = (y * w + x) * 4;
      out[d] = src[s + (bgra ? 2 : 0)]; out[d + 1] = src[s + 1]; out[d + 2] = src[s + (bgra ? 0 : 2)]; out[d + 3] = 255;
    }
    buf.unmap(); buf.destroy(); tex.destroy();
    return new ImageData(out, w, h);
  }

  // selected summit bit mask: highlights its itineraries and shows its trailhead pins
  function setSelection(mask) { frame[U_MISC + 3] = mask; }
  // start / end markers of the selected itinerary (the last two pin slots); null hides them
  const routePin = new Float32Array(16);
  function setRoutePins(a, b) {
    const own = (v) => (v ? frame[U_MISC + 3] : 0);
    routePin.set([a ? a.x : 0, a ? a.y : 0, a ? a.z : 0, own(a), 0.15, 0.85, 0.35, 2,
      b ? b.x : 0, b ? b.y : 0, b ? b.z : 0, own(b), 0.9, 0.15, 0.12, 3]);
    device.queue.writeBuffer(pinBuf, (pinCount - 2) * 32, routePin);
  }
  // Sun from azimuth (deg, clockwise from north) / elevation (deg): colour and exposure follow the
  // elevation, and the terrain shadow / AO pass is re-run (a few ms on a real GPU).
  function setSun(azDeg, elDeg) {
    const az = (azDeg * Math.PI) / 180, el = (Math.max(1.0, elDeg) * Math.PI) / 180;
    frame[U_SUN] = Math.sin(az) * Math.cos(el); frame[U_SUN + 1] = Math.sin(el); frame[U_SUN + 2] = -Math.cos(az) * Math.cos(el);
    const s = Math.sin(el), warm = 1 - Math.min(1, s / 0.45);          // 0 high sun .. 1 on the horizon
    // direct sun through the atmosphere: Kasten-Young air mass, per-channel optical depth
    // (Rayleigh + aerosol), relative to the zenith -> white-ish by day, orange-red near sunset
    const eld = Math.max(1.0, elDeg);
    const am = 1 / (s + 0.50572 * Math.pow(eld + 6.07995, -1.6364)) - 1;
    const I = 3.3 * Math.min(1, 0.55 + s * 1.2);
    frame[U_SUNCOL] = I * 1.0 * Math.exp(-0.045 * am);
    frame[U_SUNCOL + 1] = I * 0.97 * Math.exp(-0.10 * am);
    frame[U_SUNCOL + 2] = I * 0.92 * Math.exp(-0.22 * am);
    frame[U_FOG + 2] = opts.exposure * (1 + 0.15 * warm);
    device.queue.writeBuffer(frameBuf, 0, frame);
    const enc = device.createCommandEncoder();
    const cp = enc.beginComputePass();
    cp.setPipeline(shadeJob.pipe); cp.setBindGroup(0, shadeJob.bg);
    cp.dispatchWorkgroups(Math.ceil(PRE / 8), Math.ceil(PRE / 8));
    cp.end();
    device.queue.submit([enc.finish()]);
  }
  // season: (autumn foliage 0..1, winter bareness 0..1, meadow dryness 0..1, snow on trees 0..1) + snow line
  function setSeason(s) { frame.set([s.autumn, s.winter, s.dry, s.treeSnow], U_SEASON); frame[U_MISC] = s.snow; }
  function setTrees(on) { treesOn = on; }
  function setClouds(cov) { frame[U_CLOUDS + 2] = cov; }
  // quality: hero mesh range (m, 0 = off), relief octaves, per-pixel crest shadows, vertex feature range
  function setQuality(q) { frame.set([q.heroRange, q.relief, q.fineShadows ? 1 : 0, q.vertexFeatures], U_QUAL); }
  setQuality(opts.quality);
  function setItinerary(a, b, dir = 1) { frame[U_SEL] = a; frame[U_SEL + 1] = b; frame[U_CLOUDS + 3] = dir; }
  function setCursor(x, z) { frame[U_SEL + 2] = x; frame[U_SEL + 3] = z; }

  return { device, resize, render, capture, setQuality, setSelection, setRoutePins, setSun, setSeason, setTrees, setClouds, setItinerary, setCursor, viewProj: vp, precomputeMs, adapterInfo: adapter.info };
}

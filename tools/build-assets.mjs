// Offline asset pipeline. Reads the raw downloads in RAW and writes compact, quantised
// game assets to assets/. Run with: node tools/build-assets.mjs <raw-dir>
import fs from 'node:fs';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import { MeshoptSimplifier } from 'meshoptimizer';
import * as esbuild from 'esbuild';

const RAW = process.argv[2];
const OUT = new URL('../assets/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
await MeshoptSimplifier.ready;

/* ---------------------------------------------------------------- packing */
const chunks = []; let offset = 0; const manifest = {};
function put(arr) {
  const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  const pad = (4 - (b.length % 4)) % 4;
  const o = offset; chunks.push(b); if (pad) chunks.push(Buffer.alloc(pad));
  offset += b.length + pad; return o;
}
// geometry: {pos:Float32Array, nor, uv, col(u8 rgb), mat(u8 x4), idx}
function pack(name, g) {
  const n = g.pos.length / 3;
  const min = [1e9, 1e9, 1e9], max = [-1e9, -1e9, -1e9];
  for (let i = 0; i < g.pos.length; i++) { const k = i % 3; min[k] = Math.min(min[k], g.pos[i]); max[k] = Math.max(max[k], g.pos[i]); }
  const ctr = min.map((v, k) => (v + max[k]) / 2), half = Math.max(...min.map((v, k) => (max[k] - v) / 2)) || 1;
  const p = new Int16Array(n * 4), nn = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < 3; k++) { p[i * 4 + k] = Math.round((g.pos[i * 3 + k] - ctr[k]) / half * 32767); nn[i * 4 + k] = Math.round(Math.max(-1, Math.min(1, g.nor[i * 3 + k])) * 127); }
  }
  const e = { n, ctr, half, p: put(p), nn: put(nn), min, max };
  if (g.uv) {
    let m = 0; for (const v of g.uv) m = Math.max(m, Math.abs(v)); m = m || 1;
    const u = new Int16Array(n * 2); for (let i = 0; i < n * 2; i++) u[i] = Math.round(g.uv[i] / m * 32767);
    e.uv = put(u); e.uvs = m;
  }
  if (g.col) e.col = put(g.col);
  if (g.mat) e.mat = put(g.mat);
  const I = n > 65535 ? new Uint32Array(g.idx) : new Uint16Array(g.idx);
  e.idx = put(I); e.ic = I.length; e.i32 = n > 65535;
  manifest[name] = e;
  console.log(name.padEnd(26), 'tris', (I.length / 3) | 0, 'verts', n);
}
function merge(list) {
  const n = list.reduce((s, g) => s + g.pos.length / 3, 0), ni = list.reduce((s, g) => s + g.idx.length, 0);
  const o = { pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), uv: new Float32Array(n * 2), col: new Uint8Array(n * 4), mat: new Uint8Array(n * 4), idx: new Uint32Array(ni) };
  let v = 0, i = 0;
  for (const g of list) {
    o.pos.set(g.pos, v * 3); o.nor.set(g.nor, v * 3); if (g.uv) o.uv.set(g.uv, v * 2); if (g.col) o.col.set(g.col, v * 4); if (g.mat) o.mat.set(g.mat, v * 4);
    for (let k = 0; k < g.idx.length; k++) o.idx[i + k] = g.idx[k] + v;
    v += g.pos.length / 3; i += g.idx.length;
  }
  return o;
}
// drop unused vertices after simplification
function compact(g) {
  const map = new Int32Array(g.pos.length / 3).fill(-1); let c = 0;
  const idx = new Uint32Array(g.idx.length);
  for (let i = 0; i < g.idx.length; i++) { const v = g.idx[i]; if (map[v] < 0) map[v] = c++; idx[i] = map[v]; }
  const o = { idx };
  for (const [k, w, T] of [['pos', 3, Float32Array], ['nor', 3, Float32Array], ['uv', 2, Float32Array], ['col', 4, Uint8Array], ['mat', 4, Uint8Array]]) {
    if (!g[k]) continue; o[k] = new T(c * w);
    for (let v = 0; v < map.length; v++) if (map[v] >= 0) for (let j = 0; j < w; j++) o[k][map[v] * w + j] = g[k][v * w + j];
  }
  return o;
}
function simplify(g, ratio, err, flags = []) {
  if (ratio >= 1) return g;
  const target = Math.max(3, Math.floor(g.idx.length * ratio / 3) * 3);
  const attrs = new Float32Array(g.nor.length); attrs.set(g.nor);
  const [idx] = MeshoptSimplifier.simplifyWithAttributes(new Uint32Array(g.idx), g.pos, 3, attrs, 3, [0.4, 0.4, 0.4], null, target, err, flags);
  return compact({ ...g, idx });
}

/* ---------------------------------------------------------------- car */
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule() });
const car = await io.read(path.join(RAW, 'CarConcept.glb'));
const root = car.getRoot();
const aoImg = root.listMaterials().find(m => m.getOcclusionTexture()).getOcclusionTexture().getImage();
const ao = await sharp(Buffer.from(aoImg)).resize(1024, 1024).greyscale().raw().toBuffer({ resolveWithObject: true });
const sampleAO = (u, v) => { const x = Math.min(1023, Math.max(0, Math.floor((u - Math.floor(u)) * 1024))), y = Math.min(1023, Math.max(0, Math.floor((v - Math.floor(v)) * 1024))); return ao.data[(y * 1024 + x) * ao.info.channels]; };

// name -> [group, rgb linear, roughness, metalness]
const MATS = {
  'Mechanical': ['trim', [.045, .046, .05], .55, .6], 'Glass': ['glass', [1, 1, 1], 0, 0], '': ['trim', [.012, .012, .013], .42, .05],
  'Interior 1': ['trim', [.016, .016, .018], .72, 0], 'Floormat': ['trim', [.008, .008, .008], .95, 0], 'Hardware': ['trim', [.36, .37, .39], .34, 1],
  'Interior 3 Carmine': ['trim', [.20, .018, .014], .62, 0], 'Interior 2': ['trim', [.02, .02, .022], .85, 0], 'Dashboard': ['dash', [0, 0, 0], .3, 0],
  'License': ['plate', [.8, .8, .8], .5, 0], 'Paint 2 Carmine': ['paint2', [1, 1, 1], .3, 0], 'Paint 1 Carmine': ['paint1', [1, 1, 1], .3, 0],
  'Signallight': ['lights', [0, 0, 1], .2, 0], 'Brakelight': ['lights', [1, 0, 0], .2, 0], 'Headlight': ['lights', [0, 1, 0], .2, 0], 'Mirror': ['trim', [.9, .9, .92], .02, 1],
  'Brake': ['trim', [.62, .03, .015], .28, .2], 'Disc': ['trim', [.42, .42, .43], .32, 1], 'Tireside': ['tireside', [1, 1, 1], .85, 0], 'Tiretread': ['tread', [1, 1, 1], .9, 0],
  'Rim2': ['rim', [.62, .63, .66], .2, 1], 'Rim1': ['rim', [.016, .016, .018], .24, .7], 'Panel Sides': ['trim', [.018, .018, .02], .5, .3],
};
const mulP = (m, x, y, z) => [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
function normalMat(m) { // cofactor
  const [a, b, c, , d, e, f, , g, h, i] = m;
  return [e * i - f * h, f * g - d * i, d * h - e * g, c * h - b * i, a * i - c * g, b * g - a * h, b * f - c * e, c * d - a * f, a * e - b * d];
}
const parts = [];
function visit(node, tag) {
  const name = node.getName() || ''; let t = tag;
  const w = name.match(/^Wheel(Front|Rear)(L|R)$/); if (w) t = 'wheel' + w[1][0] + w[2];
  if (/BrakePad/.test(name)) t = t.replace('wheel', 'pad');
  if (/^InteriorSteering(Cylinder|Emblem|Wheel)/.test(name)) t = 'steer';
  const mesh = node.getMesh();
  if (mesh) {
    const M = node.getWorldMatrix(), N = normalMat(M);
    const det = M[0] * (M[5] * M[10] - M[6] * M[9]) - M[4] * (M[1] * M[10] - M[2] * M[9]) + M[8] * (M[1] * M[6] - M[2] * M[5]);
    for (const prim of mesh.listPrimitives()) {
      const mn = prim.getMaterial()?.getName() || ''; const def = MATS[mn]; if (!def) { console.warn('no mat', mn); continue; }
      const P = prim.getAttribute('POSITION'), Nn = prim.getAttribute('NORMAL'), U = prim.getAttribute('TEXCOORD_0'), U1 = prim.getAttribute('TEXCOORD_1');
      const n = P.getCount(), g = { pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), uv: new Float32Array(n * 2), col: new Uint8Array(n * 4), mat: new Uint8Array(n * 4) };
      const v = [0, 0, 0], u = [0, 0];
      for (let i = 0; i < n; i++) {
        P.getElement(i, v); g.pos.set(mulP(M, ...v), i * 3);
        Nn.getElement(i, v); let q = [N[0] * v[0] + N[3] * v[1] + N[6] * v[2], N[1] * v[0] + N[4] * v[1] + N[7] * v[2], N[2] * v[0] + N[5] * v[1] + N[8] * v[2]];
        const l = Math.hypot(...q) * Math.sign(det) || 1; g.nor.set(q.map(x => x / l), i * 3);
        if (U) { U.getElement(i, u); g.uv.set(u, i * 2); }
        let a = 255; if (U1) { U1.getElement(i, u); a = sampleAO(u[0], u[1]); }
        g.col.set(def[1].map(c => Math.round(Math.sqrt(c) * 255)), i * 4); g.col[i * 4 + 3] = 255; // sqrt-encoded
        g.mat.set([def[2] * 255, def[3] * 255, a, 0], i * 4);
      }
      const I = prim.getIndices(); g.idx = new Uint32Array(I ? I.getArray() : Array.from({ length: n }, (_, i) => i));
      if (det < 0) for (let i = 0; i < g.idx.length; i += 3) { const x = g.idx[i]; g.idx[i] = g.idx[i + 1]; g.idx[i + 1] = x; }
      parts.push({ name, tag: t, mat: mn, group: def[0], g });
    }
  }
  for (const c of node.listChildren()) visit(c, t);
}
for (const n of root.listScenes()[0].listChildren()) visit(n, 'body');
// bounds + orientation report
const bb = l => { const a = [1e9, 1e9, 1e9], b = [-1e9, -1e9, -1e9]; for (const p of l) for (let i = 0; i < p.g.pos.length; i++) { const k = i % 3; a[k] = Math.min(a[k], p.g.pos[i]); b[k] = Math.max(b[k], p.g.pos[i]); } return [a, b]; };
const fmt = b => b.map(v => v.map(x => +x.toFixed(3)));
console.log('car bounds', fmt(bb(parts)));
for (const t of ['wheelFL', 'wheelFR', 'wheelRL', 'wheelRR', 'steer']) console.log(t, fmt(bb(parts.filter(p => p.tag === t))));
console.log('headlights', fmt(bb(parts.filter(p => p.mat === 'Headlight'))), 'brake', fmt(bb(parts.filter(p => p.mat === 'Brakelight'))), 'plate', fmt(bb(parts.filter(p => p.group === 'plate'))));

const meta = { wheels: {} };
const wheelC = {};
for (const w of ['FL', 'FR', 'RL', 'RR']) { const [a, b] = bb(parts.filter(p => p.tag === 'wheel' + w && /Tire/.test(p.mat))); wheelC[w] = a.map((v, k) => (v + b[k]) / 2); meta.wheels[w] = { c: wheelC[w], r: (b[1] - a[1]) / 2, w: b[0] - a[0] }; }
{ const [a, b] = bb(parts.filter(p => p.tag === 'steer')); meta.steer = a.map((v, k) => (v + b[k]) / 2); }
{ // steering column axis from the rim plane: use smallest-variance direction of the wheel ring
  const ring = parts.filter(p => p.tag === 'steer' && /Wheel0[14]/.test(p.name)); let c = [0, 0, 0], n = 0; for (const p of ring) for (let i = 0; i < p.g.pos.length; i += 3) { for (let k = 0; k < 3; k++) c[k] += p.g.pos[i + k]; n++; } c = c.map(x => x / n); let yy = 0, zz = 0, yz = 0; for (const p of ring) for (let i = 0; i < p.g.pos.length; i += 3) { const y = p.g.pos[i + 1] - c[1], z = p.g.pos[i + 2] - c[2]; yy += y * y; zz += z * z; yz += y * z; } const th = 0.5 * Math.atan2(2 * yz, zz - yy); meta.steerTilt = th; meta.steer = c; console.log('steer centre', c, 'tilt', th); }
for (const t of ['Headlight', 'Brakelight']) { const [a, b] = bb(parts.filter(p => p.mat === t)); meta[t] = { a, b }; }
{ const [a, b] = bb(parts.filter(p => p.group === 'plate')); meta.plate = { a, b }; }
meta.bounds = bb(parts);

const shift = (g, c) => { const pos = new Float32Array(g.pos); for (let i = 0; i < pos.length; i++) pos[i] -= c[i % 3]; return { ...g, pos }; };
const LOD = [
  { r: p => /Wipers$/.test(p.name) ? .06 : /Rim$/.test(p.name) ? .62 : /BrakePad/.test(p.name) ? .35 : /^Interior/.test(p.name) ? .75 : 1, e: .004 },
  { r: p => /Wipers$/.test(p.name) ? .01 : /Rim$/.test(p.name) ? .14 : /BrakePad/.test(p.name) ? .05 : /^Interior/.test(p.name) ? .1 : /Tire/.test(p.mat) ? 1 : /^Paint|Glass/.test(p.mat) ? .3 : .16, e: .02 },
  { r: p => /Wipers|Handle|Pedal/.test(p.name) ? 0 : /Rim$/.test(p.name) ? .03 : /BrakePad/.test(p.name) ? .01 : /^Interior/.test(p.name) ? .02 : /Tire/.test(p.mat) ? .5 : /^Paint|Glass/.test(p.mat) ? .06 : .04, e: .08 },
];
LOD.forEach((L, li) => {
  const groups = {};
  for (const p of parts) {
    if (p.group === 'plate') continue;
    const r = L.r(p); if (!r) continue;
    let tag = p.tag; if (/^wheelF|^padF/.test(tag)) continue; // the fronts are modelled at full lock, so every corner uses the straight rears
    let g = p.g; if (/^wheel|^pad/.test(tag)) g = shift(g, wheelC[tag.slice(-2)]); if (tag === 'steer') g = shift(g, meta.steer);
    if (p.group === 'tireside') { // polar UVs so the game can letter its own sidewalls
      g = { ...g, uv: new Float32Array(g.uv) }; for (let i = 0; i < g.pos.length / 3; i++) { const y = g.pos[i * 3 + 1], z = g.pos[i * 3 + 2]; g.uv[i * 2] = y; g.uv[i * 2 + 1] = z; } }
    g = simplify(g, r, L.e, []);
    if (li === 2 && tag === 'steer') continue;
    (groups[`car${li}/${tag}/${p.group}`] ||= []).push(g);
  }
  for (const [k, l] of Object.entries(groups)) pack(k, merge(l));
});
manifest.carMeta = meta;

/* ---------------------------------------------------------------- trees */
const ez = path.join(process.cwd(), 'node_modules/@dgreenheck/ez-tree/src/lib');
await esbuild.build({ entryPoints: [ez + '/tree.js'], bundle: true, format: 'esm', outfile: '/tmp/eztree.mjs', platform: 'node', logLevel: 'error',
  plugins: [{ name: 'stub', setup(b) { b.onLoad({ filter: /lib\/textures\.js$/ }, () => ({ contents: 'export const getBarkTexture=()=>null;export const getLeafTexture=()=>null;' })); } }] });
const { Tree } = await import('/tmp/eztree.mjs');
const preset = n => JSON.parse(fs.readFileSync(`${ez}/presets/${n}.json`));
const deep = (a, b) => { for (const k in b) if (b[k] && typeof b[k] === 'object') deep(a[k], b[k]); else a[k] = b[k]; return a; };
const SPEC = {
  sakuraA: [deep(preset('oak_medium'), { seed: 1201, bark: { textureScale: { y: 4 } }, branch: { children: { 0: 7, 1: 5, 2: 3 }, angle: { 1: 62, 2: 48, 3: 40 }, length: { 0: 17, 1: 17, 2: 11, 3: 6 }, radius: { 0: 1.25, 1: .8, 2: .7, 3: .8 }, start: { 1: .5, 2: .2, 3: .1 }, gnarliness: { 0: .06, 1: .12, 2: .16, 3: .1 } }, leaves: { count: 9, size: 4.6, start: .05 } }), 7.6, 'broad'],
  sakuraB: [deep(preset('oak_medium'), { seed: 77, bark: { textureScale: { y: 4 } }, branch: { children: { 0: 6, 1: 5, 2: 3 }, angle: { 1: 70, 2: 52, 3: 40 }, length: { 0: 14, 1: 19, 2: 11, 3: 6 }, radius: { 0: 1.3, 1: .8, 2: .7, 3: .8 }, start: { 1: .45, 2: .2, 3: .1 }, gnarliness: { 0: .1, 1: .16, 2: .16, 3: .1 } }, leaves: { count: 9, size: 4.8, start: .05 } }), 6.6, 'broad'],
  oakA: [deep(preset('oak_medium'), { seed: 35729, branch: { children: { 0: 7, 1: 5, 2: 3 }, length: { 0: 26 } }, leaves: { count: 8, size: 4.4 } }), 12.5, 'broad'],
  oakB: [deep(preset('ash_medium'), { seed: 4242, leaves: { size: 5.0, count: 10 } }), 14.5, 'broad'],
  cedarA: [deep(preset('pine_medium'), { seed: 13977, branch: { children: { 0: 74 }, length: { 0: 56, 1: 15 }, start: { 1: .16 }, sections: { 0: 10, 1: 4 }, segments: { 0: 7, 1: 3 }, angle: { 1: 104 } }, leaves: { count: 13, size: 3.3, start: .05 } }), 19, 'conifer'],
  cedarB: [deep(preset('pine_medium'), { seed: 991, branch: { children: { 0: 62 }, length: { 0: 50, 1: 17 }, start: { 1: .24 }, sections: { 0: 10, 1: 4 }, segments: { 0: 7, 1: 3 }, angle: { 1: 110 } }, leaves: { count: 13, size: 3.4, start: .05 } }), 15.5, 'conifer'],
  bush: [deep(preset('bush_1'), { leaves: { count: 6, size: 3.2 } }), 1.7, 'broad'],
};
for (const [name, [o, height, kind]] of Object.entries(SPEC)) {
  const t = new Tree(); t.options.copy(o); t.generate();
  const B = t.branches, L = t.leaves;
  let top = 0; for (let i = 1; i < L.verts.length; i += 3) top = Math.max(top, L.verts[i]);
  const s = height / top;
  const V = L.verts.map(v => v * s), W = B.verts.map(v => v * s);
  let c = [0, 0, 0]; for (let i = 0; i < V.length; i++) c[i % 3] += V[i]; c = c.map(x => x / (V.length / 3));
  const vScale = o.bark.textureScale.y;
  const trunkUV = B.uvs.slice(); // make v continuous in metres
  for (let i = 0; i < trunkUV.length / 2; i++) { trunkUV[i * 2] *= 2; trunkUV[i * 2 + 1] = W[i * 3 + 1] * .35 + Math.hypot(W[i * 3], W[i * 3 + 2]) * .35; }
  const trunk = { pos: new Float32Array(W), nor: new Float32Array(B.normals), uv: new Float32Array(trunkUV), idx: new Uint32Array(B.indices) };
  const quads = V.length / 12;
  const leaf = (keep, grow) => {
    const pos = [], nor = [], uv = [], idx = [];
    for (let q = 0; q < quads; q++) {
      if (((q >> 1) * 2654435761 % 1000 + 1000) % 1000 / 1000 >= keep) continue;
      const base = pos.length / 3, m = [0, 0, 0];
      for (let k = 0; k < 12; k++) m[k % 3] += V[q * 12 + k] / 4;
      for (let k = 0; k < 4; k++) {
        const p = [0, 1, 2].map(j => m[j] + (V[q * 12 + k * 3 + j] - m[j]) * grow); pos.push(...p);
        // puffy crown normals: outward from the crown, softened with the up axis
        let n = kind === 'conifer' ? [p[0] * 1.2, .55 * Math.hypot(p[0], p[2]) + .25, p[2] * 1.2] : [p[0] - c[0], (p[1] - c[1] * .72) * 1.1, p[2] - c[2]];
        const l = Math.hypot(...n) || 1; nor.push(...n.map(x => x / l));
        uv.push(L.uvs[q * 8 + k * 2], 1 - L.uvs[q * 8 + k * 2 + 1]);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), idx: new Uint32Array(idx) };
  };
  const budget = kind === 'conifer' ? 2600 : name === 'bush' ? 180 : 2200; // leaf quads at LOD0
  const k0 = Math.min(1, budget / quads), k1 = k0 * .3;
  pack(`${name}/0/trunk`, simplify(trunk, name === 'bush' ? .12 : .7, name === 'bush' ? .2 : .02)); pack(`${name}/0/leaf`, leaf(k0, Math.min(1.5, Math.pow(1 / k0, .3))));
  pack(`${name}/1/trunk`, simplify(trunk, name === 'bush' ? .03 : .16, .3)); pack(`${name}/1/leaf`, leaf(k1, Math.min(2.4, Math.pow(1 / k0, .3) * 1.65)));
  manifest[name] = { height, kind };
}

/* ---------------------------------------------------------------- rocks */
for (const [i, f] of ['rock1', 'rock2', 'rock3'].entries()) {
  const d = await io.read(path.join(RAW, `dgreenheck-ez-tree-1.1.0/package/src/app/public/${f}.glb`));
  const node = d.getRoot().listNodes().find(n => n.getMesh()), M = node.getWorldMatrix(), N = normalMat(M), pr = node.getMesh().listPrimitives()[0];
  const P = pr.getAttribute('POSITION'), Nn = pr.getAttribute('NORMAL'), U = pr.getAttribute('TEXCOORD_0'), n = P.getCount();
  const g = { pos: new Float32Array(n * 3), nor: new Float32Array(n * 3), uv: new Float32Array(n * 2), idx: new Uint32Array(pr.getIndices().getArray()) }, v = [0, 0, 0], u = [0, 0];
  for (let k = 0; k < n; k++) { P.getElement(k, v); g.pos.set(mulP(M, ...v), k * 3); Nn.getElement(k, v); const q = [N[0] * v[0] + N[3] * v[1] + N[6] * v[2], N[1] * v[0] + N[4] * v[1] + N[7] * v[2], N[2] * v[0] + N[5] * v[1] + N[8] * v[2]], l = Math.hypot(...q); g.nor.set(q.map(x => x / l), k * 3); U.getElement(k, u); g.uv.set(u, k * 2); }
  pack(`rock${i}`, g);
  if (!i) { const m = pr.getMaterial(); fs.writeFileSync(OUT + 'rock_c.webp', await sharp(Buffer.from(m.getBaseColorTexture().getImage())).resize(512).webp({ quality: 82 }).toBuffer()); fs.writeFileSync(OUT + 'rock_n.webp', await sharp(Buffer.from(m.getNormalTexture().getImage())).resize(512).webp({ quality: 88 }).toBuffer()); }
}

/* ---------------------------------------------------------------- textures */
const pub = path.join(RAW, 'dgreenheck-ez-tree-1.1.0/package/src/app/public/'), lib = path.join(RAW, 'dgreenheck-ez-tree-1.1.0/package/src/lib/assets/');
const img = async (src, out, size, q = 84) => fs.writeFileSync(OUT + out, await sharp(src).resize(size, size).webp({ quality: q }).toBuffer());
await img(pub + 'grass.jpg', 'grass_c.webp', 1024); await img(pub + 'dirt_color.jpg', 'dirt_c.webp', 1024); await img(pub + 'dirt_normal.jpg', 'dirt_n.webp', 1024, 90);
await img(lib + 'bark/oak_color_1k.jpg', 'bark_oak_c.webp', 512); await img(lib + 'bark/oak_normal_1k.jpg', 'bark_oak_n.webp', 512, 88);
await img(lib + 'bark/pine_color_1k.jpg', 'bark_pine_c.webp', 512); await img(lib + 'bark/pine_normal_1k.jpg', 'bark_pine_n.webp', 512, 88);
// bleed colour under transparent texels so mipmaps have no dark halo
async function leafTex(src, out, size, crop) {
  let s = sharp(src).ensureAlpha(); if (crop) s = s.extract(crop);
  const { data, info } = await s.resize(size, size, { fit: 'fill' }).raw().toBuffer({ resolveWithObject: true }); const n = size * size;
  const pre = new Float32Array(n * 4); for (let i = 0; i < n; i++) { const a = data[i * 4 + 3] / 255; for (let k = 0; k < 3; k++) pre[i * 4 + k] = data[i * 4 + k] * a; pre[i * 4 + 3] = a; }
  let avg = [0, 0, 0, 0]; for (let i = 0; i < n * 4; i++) avg[i % 4] += pre[i];
  const bl = await sharp(Buffer.from(data.map((v, i) => i % 4 === 3 ? 255 : v * data[i - i % 4 + 3] / 255)), { raw: { width: size, height: size, channels: 4 } }).blur(14).raw().toBuffer();
  const ba = await sharp(Buffer.from(Uint8Array.from({ length: n }, (_, i) => data[i * 4 + 3])), { raw: { width: size, height: size, channels: 1 } }).blur(14).toColourspace('b-w').raw().toBuffer();
  for (let i = 0; i < n; i++) { const a = data[i * 4 + 3] / 255; for (let k = 0; k < 3; k++) { const f = ba[i] > 6 ? Math.min(255, bl[i * 4 + k] / (ba[i] / 255)) : avg[k] / avg[3]; data[i * 4 + k] = data[i * 4 + k] * a + f * (1 - a); } }
  fs.writeFileSync(OUT + out, await sharp(data, { raw: { width: size, height: size, channels: 4 } }).webp({ quality: 86, alphaQuality: 92 }).toBuffer());
  return info;
}
await leafTex(lib + 'leaves/oak_color.png', 'leaf_oak.webp', 512); await leafTex(lib + 'leaves/ash_color.png', 'leaf_ash.webp', 512); await leafTex(lib + 'leaves/pine_color.png', 'leaf_pine.webp', 512);

// cherry blossom sprig, drawn as SVG
let seed = 9; const R = (a = 1, b = 0) => { seed = (seed * 16807) % 2147483647; return b + (a - b) * (seed / 2147483647); };
let twig = '', flowers = [];
const branch = (x, y, a, len, w, d) => {
  let px = x, py = y; const seg = 5;
  for (let i = 0; i < seg; i++) { a += R(.22, -.22); const nx = px + Math.cos(a) * len / seg, ny = py - Math.sin(a) * len / seg; twig += `<path d="M${px} ${py}L${nx} ${ny}" stroke="#4a2f2a" stroke-width="${w * (1 - i / seg * .5)}" stroke-linecap="round"/>`; px = nx; py = ny;
    const c = d ? 6 : 4; for (let f = 0; f < c; f++) flowers.push([px + R(62, -62), py + R(62, -62), R(34, 22)]);
    if (d && i > 0) branch(px, py, a + (i % 2 ? 1 : -1) * R(1.2, .6), len * R(.62, .42), w * .6, d - 1); }
};
branch(512, 1010, Math.PI / 2, 760, 15, 2);
flowers = flowers.filter(f => f[0] > 40 && f[0] < 984 && f[1] > 40 && f[1] < 990);
const petal = (x, y, r, i) => {
  const rot = R(360), sq = R(1, .55), tilt = R(360), hue = R(1); const pal = hue < .25 ? ['#ffffff', '#f9d3df'] : hue < .7 ? ['#fff3f7', '#f3b4c9'] : ['#fde4ec', '#e892b0']; let s = `<g transform="translate(${x} ${y}) rotate(${tilt}) scale(1 ${sq}) rotate(${rot})">`;
  for (let k = 0; k < 5; k++) s += `<path transform="rotate(${k * 72})" d="M0 0C${-r * .55} ${-r * .35} ${-r * .5} ${-r} ${-r * .12} ${-r}L0 ${-r * .86}L${r * .12} ${-r}C${r * .5} ${-r} ${r * .55} ${-r * .35} 0 0Z" fill="${pal[0]}" stroke="${pal[1]}" stroke-width="${r * .07}"/>`;
  s += `<circle r="${r * .34}" fill="${pal[1]}" opacity=".75"/><circle r="${r * .15}" fill="#c4486f"/>`;
  for (let k = 0; k < 7; k++) { const a = k / 7 * 6.28; s += `<circle cx="${Math.cos(a) * r * .33}" cy="${Math.sin(a) * r * .33}" r="${r * .05}" fill="#e9b94a"/>`; } return s + '</g>';
};
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">${twig}<g opacity="1">${flowers.map((f, i) => `<circle cx="${f[0] + 4}" cy="${f[1] + 8}" r="${f[2] * .8}" fill="#d98aa6"/>`).join('')}</g>${flowers.map((f, i) => petal(...f, i)).join('')}</svg>`;
await leafTex(await sharp(Buffer.from(svg)).png().toBuffer(), 'leaf_sakura.webp', 512);

// tyre + dash textures from the car
const texOf = (m, f) => Buffer.from(root.listMaterials().find(x => x.getName() === m)[f]().getImage());
for (const f of ['tire_c.webp', 'tire_n.webp']) fs.rmSync(OUT + f, { force: true }); // the original sidewall art carries third-party logos
fs.writeFileSync(OUT + 'tread_n.webp', await sharp(texOf('Tiretread', 'getNormalTexture')).resize(512, 128, { fit: 'fill' }).webp({ quality: 88 }).toBuffer());
fs.writeFileSync(OUT + 'dash_e.webp', await sharp(texOf('Dashboard', 'getEmissiveTexture')).webp({ quality: 88 }).toBuffer());

fs.writeFileSync(OUT + 'models.bin', Buffer.concat(chunks)); fs.writeFileSync(OUT + 'models.json', JSON.stringify(manifest));
let tot = 0; for (const f of fs.readdirSync(OUT)) { const s = fs.statSync(OUT + f).size; tot += s; console.log(f, (s / 1024 | 0) + 'KB'); } console.log('total', (tot / 1048576).toFixed(2), 'MB');

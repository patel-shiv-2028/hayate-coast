// Loads the quantised model pack and images. In the standalone build everything is embedded.
import * as THREE from 'three';
const E = globalThis.__HAYATE_ASSETS__; // {name: dataURL} when embedded
const url = n => E ? E[n] : `assets/${n}`;
const b64 = s => { const b = atob(s.slice(s.indexOf(',') + 1)), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; };
async function buf(n, on) {
  if (E) return b64(E[n]); if (n === 'models.bin' && globalThis.__HAYATE_PARTS__) { const parts = globalThis.__HAYATE_PARTS__; const out = []; let done = 0; for (const p of parts) { const t = await (await fetch(p)).text(); out.push(new Uint8Array(b64(',' + t.trim()))); on?.(++done / parts.length); } const L = out.reduce((s, a) => s + a.length, 0), a = new Uint8Array(L); let o = 0; for (const b of out) { a.set(b, o); o += b.length; } return a.buffer; }
  const r = await fetch(url(n)); if (!r.ok) throw new Error(`Could not load ${n} (${r.status})`); return r.arrayBuffer();
}
const json = async n => E ? JSON.parse(new TextDecoder().decode(b64(E[n]))) : (await fetch(url(n))).json();
const TEX = ['grass_c', 'dirt_c', 'dirt_n', 'bark_oak_c', 'bark_oak_n', 'bark_pine_c', 'bark_pine_n', 'leaf_oak', 'leaf_ash', 'leaf_pine', 'leaf_sakura', 'rock_c', 'rock_n', 'tread_n', 'dash_e'];
export async function loadAssets(q, on) {
  const A = { tex: {} }; let done = 0; const tick = () => on(++done / (TEX.length + 2));
  const L = new THREE.TextureLoader(), tl = n => new Promise((ok, no) => L.load(url(n + '.webp'), t => { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = q.aniso; t.flipY = false; if (!/_n$/.test(n)) t.colorSpace = THREE.SRGBColorSpace; A.tex[n] = t; tick(); ok(); }, undefined, () => no(new Error('Could not load ' + n))));
  const [m, b] = await Promise.all([json('models.json').then(v => (tick(), v)), buf('models.bin').then(v => (tick(), v)), ...TEX.map(tl)]); A.meta = m; const cache = {};
  A.geo = name => { if (cache[name]) return cache[name]; const e = m[name]; if (!e) return null; const g = new THREE.BufferGeometry(); const P = new Int16Array(b, e.p, e.n * 4), f = new Float32Array(e.n * 3), k = e.half / 32767; for (let i = 0; i < e.n; i++) for (let j = 0; j < 3; j++) f[i * 3 + j] = P[i * 4 + j] * k + e.ctr[j]; g.setAttribute('position', new THREE.BufferAttribute(f, 3)); g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(new Int8Array(b, e.nn, e.n * 4), 4), 3, 0, true)); if (e.uv != null) { const u = new Int16Array(b, e.uv, e.n * 2), uv = new Float32Array(e.n * 2), s = e.uvs / 32767; for (let i = 0; i < u.length; i++) uv[i] = u[i] * s; g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); } if (e.col != null) g.setAttribute('aCol', new THREE.BufferAttribute(new Uint8Array(b, e.col, e.n * 4), 4, true)); if (e.mat != null) g.setAttribute('aMat', new THREE.BufferAttribute(new Uint8Array(b, e.mat, e.n * 4), 4, true)); g.setIndex(new THREE.BufferAttribute(e.i32 ? new Uint32Array(b, e.idx, e.ic) : new Uint16Array(b, e.idx, e.ic), 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return cache[name] = g; };
  // one modelled car: base64 text of a deflated file
  A.car = async key => { const n = `car-${key}.txt`; const t = E ? E[n] : await (async () => { const r = await fetch(url(n)); if (!r.ok) throw new Error(`Could not load ${n} (${r.status})`); return r.text(); })(); return new Uint8Array(b64(',' + t.trim())); };
  return A;
}

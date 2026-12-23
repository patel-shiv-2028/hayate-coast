// renders a top-down map of the generated world for eyeballing the layout
import { World, N, CELL, HALF, SIZE } from '../src/world.js';
import sharp from 'sharp';
const w = new World(); const t0 = Date.now(); let last=t0; await w.build(async (p, m) => {}); console.log('build ms', Date.now() - t0);
for (const r of w.roads) { let mx = 0, mk = 0, lo = 1e9, hi = -1e9; for (let i = 0; i < r.n; i++) { mx = Math.max(mx, Math.abs(r.grade[i])); mk = Math.max(mk, Math.abs(r.k[i])); lo = Math.min(lo, r.y[i]); hi = Math.max(hi, r.y[i]); } console.log(r.name, 'L', r.L | 0, 'grade', mx.toFixed(3), 'min radius', (1 / mk).toFixed(1), 'y', lo.toFixed(1), hi.toFixed(1)); }
let mh = -1e9; for (const h of w.H) mh = Math.max(mh, h); console.log('max h', mh, 'trees', w.trees.length, 'houses', w.houses.length, 'towers', w.towers.length, 'rails', w.rails.length, 'poles', w.poles.flat().length, 'lamps', w.lamps.length, 'signs', w.signs.length, 'rocks', w.rocks.length);
console.log('tunnel', w.roads[0].tunnelRange, 'bridge', w.roads[0].bridgeRange, w.junctions.map(j => [j.x | 0, j.z | 0, j.s | 0]));
const r0=w.roads[0]; for(const i of [r0.tunnelRange[0]-6,r0.tunnelRange[0]+4,(r0.tunnelRange[0]+r0.tunnelRange[1])>>1,r0.tunnelRange[1]-4,r0.tunnelRange[1]+6]) console.log('tunnel i',i,'road',r0.y[i].toFixed(1),'terrain',w.rawHeight(r0.x[i],r0.z[i]).toFixed(1));
const S = 1536, px = Buffer.alloc(S * S * 3), k = N / S;
for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const a = (i * k) | 0, b = (j * k) | 0, h = w.H[b * N + a], hx = w.H[b * N + Math.min(N - 1, a + 1)], hz = w.H[Math.min(N - 1, b + 1) * N + a]; const sh = .75 + Math.max(-.6, Math.min(.6, (h - hx + h - hz) * .12)); let c = h < 0 ? [30, 80, 130 + h * 2] : h < 2.4 ? [215, 200, 150] : [90 + h * .25, 130 + h * .1, 70 + h * .2]; for (let q = 0; q < 3; q++) px[(j * S + i) * 3 + q] = Math.max(0, Math.min(255, c[q] * sh)); }
const dot = (x, z, c, r = 0) => { const a = ((x + HALF) / SIZE * S) | 0, b = ((z + HALF) / SIZE * S) | 0; for (let j = -r; j <= r; j++) for (let i = -r; i <= r; i++) if (a + i >= 0 && a + i < S && b + j >= 0 && b + j < S) for (let q = 0; q < 3; q++) px[((b + j) * S + a + i) * 3 + q] = c[q]; };
for (const t of w.trees) dot(t.x, t.z, t.t[0] === 's' ? [250, 170, 200] : t.t[0] === 'c' ? [25, 70, 45] : [50, 105, 40]);
for (const r of w.roads) for (let i = 0; i < r.n; i++) dot(r.x[i], r.z[i], r.tunnel[i] ? [255, 120, 0] : r.bridge[i] ? [255, 0, 0] : [40, 40, 45], 1);
for (const b of w.houses) dot(b.x, b.z, [240, 240, 240], 1); for (const b of w.towers) dot(b.x, b.z, [255, 240, 0], 1);
for (const r of w.rails) for (const p of r.p) dot(p[0], p[2], [255, 255, 255]);
await sharp(px, { raw: { width: S, height: S, channels: 3 } }).png().toFile(process.argv[2]);

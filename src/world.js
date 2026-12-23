// World generation. Pure data, no rendering: terrain heightfield, road network, colliders,
// and placement lists for everything the renderer dresses the map with. Runs in node for tests.
import { Noise, rng, clamp, lerp, smooth } from './noise.js';

export const SIZE = 6144, N = 2048, CELL = SIZE / N, HALF = SIZE / 2;
export const SURF = { ASPHALT: 0, GRAVEL: 1, GRASS: 2, SAND: 3, ROCK: 4 };
const STEP = 2; // metres between road samples

// land polygon (x east, z south)
const COAST = [[-4200, -4200], [2500, -4200], [2350, -2600], [2380, -1950], [2110, -1400], [2130, -900], [2080, -560], [1900, -260], [2020, 60], [1900, 250], [1720, 390], [1360, 420], [1120, 590], [1200, 740], [1450, 800], [1590, 930], [1420, 1190], [1000, 1290], [600, 1270], [200, 1260], [-150, 1290], [-480, 1330], [-900, 1220], [-1250, 1165], [-1700, 1180], [-2250, 1330], [-3000, 1500], [-4200, 1650]];

const ROADS = [
  { name: 'Hayate Loop', hw: 6.2, closed: true, pts: [[-1650, 1010], [-1250, 1010], [-820, 1070], [-450, 1175], [-50, 1130], [300, 1060], [650, 1125], [1000, 1130], [1320, 1010], [1510, 800], [1640, 400], [1770, 60], [1700, -260], [1860, -620], [1890, -980], [1640, -1230], [1300, -1180], [1050, -1380], [760, -1200], [560, -1420], [330, -1230], [120, -1480], [-120, -1300], [-330, -1560], [-640, -1480], [-900, -1640], [-1300, -1500], [-1560, -1180], [-1400, -850], [-1700, -560], [-1950, -200], [-1760, 180], [-2000, 520], [-1930, 860]] },
  { name: 'Kazeyama Touge', hw: 4.7, from: [0, 172, 1088], to: [0, 226, -1356], pts: [[192, 930], [60, 730], [250, 545], [110, 330], [-90, 180], [60, -40], [-160, -240], [70, -410], [-140, -590], [90, -750], [-50, -950], [150, -1150]] },
  { name: 'Tanbo Road', hw: 5.2, from: [0, -1856, -6], to: [1, -93, 150], pts: [[-1560, -60], [-1160, 60], [-760, -80], [-420, 60]] },
];

function catmull(P, closed, step) {
  // centripetal catmull-rom, resampled to a constant arc step
  const n = P.length, raw = []; const at = i => closed ? P[(i + n) % n] : i < 0 ? [2 * P[0][0] - P[1][0], 2 * P[0][1] - P[1][1]] : i >= n ? [2 * P[n - 1][0] - P[n - 2][0], 2 * P[n - 1][1] - P[n - 2][1]] : P[i];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2), d = (a, b) => Math.sqrt(Math.hypot(a[0] - b[0], a[1] - b[1])) || 1e-3;
    const t0 = 0, t1 = t0 + d(p0, p1), t2 = t1 + d(p1, p2), t3 = t2 + d(p2, p3);
    for (let j = 0; j < 60; j++) {
      const t = lerp(t1, t2, j / 60), q = [0, 0];
      for (let k = 0; k < 2; k++) {
        const a1 = (t1 - t) / (t1 - t0) * p0[k] + (t - t0) / (t1 - t0) * p1[k], a2 = (t2 - t) / (t2 - t1) * p1[k] + (t - t1) / (t2 - t1) * p2[k], a3 = (t3 - t) / (t3 - t2) * p2[k] + (t - t2) / (t3 - t2) * p3[k];
        const b1 = (t2 - t) / (t2 - t0) * a1 + (t - t0) / (t2 - t0) * a2, b2 = (t3 - t) / (t3 - t1) * a2 + (t - t1) / (t3 - t1) * a3;
        q[k] = (t2 - t) / (t2 - t1) * b1 + (t - t1) / (t2 - t1) * b2;
      }
      raw.push(q);
    }
  }
  raw.push(closed ? raw[0].slice() : P[n - 1].slice());
  let L = 0; const acc = [0]; for (let i = 1; i < raw.length; i++) { L += Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]); acc.push(L); }
  const cnt = Math.round(L / step), ds = L / cnt, out = []; let k = 0;
  for (let i = 0; i < (closed ? cnt : cnt + 1); i++) { const s = Math.min(i * ds, L); while (k < acc.length - 2 && acc[k + 1] < s) k++; const f = (s - acc[k]) / (acc[k + 1] - acc[k] || 1); out.push([lerp(raw[k][0], raw[k + 1][0], f), lerp(raw[k][1], raw[k + 1][1], f)]); }
  return { pts: out, ds, L };
}
function blur(a, r, closed, passes = 2) {
  const n = a.length; let s = Float32Array.from(a);
  for (let p = 0; p < passes; p++) { const o = new Float32Array(n), pre = new Float64Array(n * 3 + 1); const g = i => closed ? s[(i % n + n) % n] : s[clamp(i, 0, n - 1)]; for (let i = 0; i < n * 3; i++) pre[i + 1] = pre[i] + g(i - n); for (let i = 0; i < n; i++) { const c = i + n; o[i] = (pre[c + r + 1] - pre[c - r]) / (2 * r + 1); } s = o; }
  return s;
}

export class Road {
  constructor(id, def, closed) { this.id = id; this.name = def.name; this.hw0 = def.hw; this.closed = !!closed; }
  init(P) {
    const { pts, ds, L } = catmull(P, this.closed, STEP); this.n = pts.length; this.ds = ds; this.L = L; const n = this.n;
    for (const k of ['x', 'y', 'z', 'tx', 'tz', 'k', 'bank', 'hw', 'flat', 'grade']) this[k] = new Float32Array(n);
    for (const k of ['tunnel', 'bridge', 'town', 'sakura', 'junction', 'fest']) this[k] = new Uint8Array(n);
    pts.forEach((p, i) => { this.x[i] = p[0]; this.z[i] = p[1]; this.hw[i] = this.hw0; });
    const c = i => this.closed ? (i + n) % n : clamp(i, 0, n - 1);
    for (let i = 0; i < n; i++) { const a = c(i - 1), b = c(i + 1), dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], l = Math.hypot(dx, dz); this.tx[i] = dx / l; this.tz[i] = dz / l; }
    const k = new Float32Array(n); for (let i = 0; i < n; i++) { const a = c(i - 2), b = c(i + 2); const cr = this.tx[a] * this.tz[b] - this.tz[a] * this.tx[b], dt = this.tx[a] * this.tx[b] + this.tz[a] * this.tz[b]; k[i] = Math.atan2(cr, dt) / (4 * ds); }
    this.k = blur(k, 4, this.closed, 2); // + = turning towards +right (x,z -> right hand side is (-tz, tx))
  }
  i(i) { return this.closed ? ((i % this.n) + this.n) % this.n : clamp(i, 0, this.n - 1); }
  // point at arc length s and lateral offset (right positive)
  at(s, lat = 0, o = {}) {
    let f = s / this.ds; if (this.closed) f = ((f % this.n) + this.n) % this.n; else f = clamp(f, 0, this.n - 1.001);
    const a = Math.floor(f), b = this.i(a + 1), t = f - a; const tx = lerp(this.tx[a], this.tx[b], t), tz = lerp(this.tz[a], this.tz[b], t), l = Math.hypot(tx, tz);
    o.tx = tx / l; o.tz = tz / l; o.x = lerp(this.x[a], this.x[b], t) - o.tz * lat; o.z = lerp(this.z[a], this.z[b], t) + o.tx * lat;
    o.y = lerp(this.y[a], this.y[b], t) + lat * lerp(this.bank[a], this.bank[b], t); o.i = a; o.k = lerp(this.k[a], this.k[b], t); o.hw = lerp(this.hw[a], this.hw[b], t); return o;
  }
}

export class World {
  constructor() { this.noise = new Noise(4711); this.noise2 = new Noise(90210); this.H = new Float32Array(N * N); this.roads = []; }

  /* ---- terrain shape ---- */
  buildCoast() {
    const G = 257, D = this.sdf = new Float32Array(G * G), S = this.sdfStep = 8192 / (G - 1); this.sdfN = G;
    const P = COAST, m = P.length;
    for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
      const x = i * S - 4096, z = j * S - 4096; let d = 1e9, inside = false;
      for (let a = 0, b = m - 1; a < m; b = a++) { const [ax, az] = P[a], [bx, bz] = P[b], ex = bx - ax, ez = bz - az, t = clamp(((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez), 0, 1), qx = x - ax - ex * t, qz = z - az - ez * t; d = Math.min(d, qx * qx + qz * qz); if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside; }
      D[j * G + i] = Math.sqrt(d) * (inside ? 1 : -1);
    }
  }
  coast(x, z) {
    const w = this.noise; const qx = x + w.fbm(x / 260, z / 260, 3) * 55, qz = z + w.fbm(x / 260 + 40, z / 260 + 9, 3) * 55;
    const G = this.sdfN, fx = clamp((qx + 4096) / this.sdfStep, 0, G - 1.001), fz = clamp((qz + 4096) / this.sdfStep, 0, G - 1.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, D = this.sdf, o = j * G + i;
    return lerp(lerp(D[o], D[o + 1], u), lerp(D[o + G], D[o + G + 1], u), v);
  }
  shape(x, z) {
    const n = this.noise, n2 = this.noise2, sd = this.coast(x, z);
    if (sd < -4) { return Math.max(-34, sd * .055 - .6 + n.fbm(x / 90, z / 90, 3) * 1.2 * Math.min(1, -sd / 60)); }
    const g = (cx, cz, r) => Math.exp(-((x - cx) ** 2 + (z - cz) ** 2) / (r * r));
    let m = .9 * g(-250, -2250, 860) + .5 * g(-1050, -2150, 640) + .5 * g(950, -2050, 760) + .24 * g(1650, -900, 420) + .30 * g(-150, -620, 600) + .2 * g(520, 60, 420) + .27 * g(1150, -400, 560) + .3 * g(-1560, -1050, 520) + .24 * g(-600, -1300, 620);
    m += .9 * smooth(-1900, -3000, z) + .55 * smooth(-2150, -3000, x) * smooth(1200, -300, z) + .14 * g(-1000, 500, 500);
    const rid = n.ridge(x / 980 + 3.1, z / 980 - 1.7, 6), roll = n2.fbm(x / 420, z / 420, 4);
    const tu = (x + 1090) * -.943 + (z + 1588) * .333, tv = (x + 1090) * .333 + (z + 1588) * .943; // spur the tunnel runs through
    const spur = 92 * Math.exp(-((tu / 150) ** 2) - (tv / 420) ** 2);
    let h = spur + 3.2 + 5 * (1 - Math.exp(-Math.max(0, sd) / 260)) + roll * 5 * smooth(40, 500, sd) + m * (150 + 330 * rid) + m * roll * 60;
    h = Math.max(h, 1.4);
    const cliff = smooth(1300, 1700, x) * smooth(420, 150, z) + smooth(.15, .4, n2.n(x / 300, z / 300)) * smooth(1500, 1000, z) * .0;
    const shore = lerp(smooth(6, 150, sd), smooth(0, 34, sd), clamp(cliff, 0, 1));
    const beach = Math.min(2.6, sd * .034 + .1);
    return lerp(beach, h + clamp(cliff, 0, 1) * 9, shore);
  }
  async buildHeights(tick) {
    const M = 1024, c = SIZE / M, A = new Float32Array((M + 3) * (M + 3)), W = M + 3;
    for (let j = 0; j < W; j++) { for (let i = 0; i < W; i++) A[j * W + i] = this.shape((i - 1) * c - HALF, (j - 1) * c - HALF); if (j % 96 === 0) await tick(j / W * .7); }
    this.erode(A, W, 170000);
    // Catmull-Rom upsample to N and add fine relief
    const cr = (a, b, c2, d, t) => b + .5 * t * (c2 - a + t * (2 * a - 5 * b + 4 * c2 - d + t * (3 * (b - c2) + d - a)));
    const H = this.H, n = this.noise2;
    for (let j = 0; j < N; j++) {
      const fz = j * M / N, jz = Math.floor(fz), tz = fz - jz, z = j * CELL - HALF;
      for (let i = 0; i < N; i++) {
        const fx = i * M / N, ix = Math.floor(fx), tx = fx - ix; const r = []; for (let k = 0; k < 4; k++) { const o = (jz + k) * W + ix; r[k] = cr(A[o], A[o + 1], A[o + 2], A[o + 3], tx); }
        let h = cr(r[0], r[1], r[2], r[3], tz); const x = i * CELL - HALF;
        if (h > 6) { const s = smooth(6, 90, h); h += (n.n(x / 34, z / 34) * 2.2 + n.n(x / 13, z / 13) * .8) * (.25 + s); }
        H[j * N + i] = h;
      }
      if (j % 128 === 0) await tick(.7 + j / N * .3);
    }
  }
  // droplet erosion: carves gullies and deposits fans so slopes read as weathered
  erode(A, W, drops) {
    const R = rng(77), HS = 1 / 6; // work in cell units vertically
    for (let i = 0; i < A.length; i++) A[i] *= HS;
    const add = (x, z, v) => { const i = x | 0, j = z | 0, u = x - i, w = z - j, o = j * W + i; A[o] += v * (1 - u) * (1 - w); A[o + 1] += v * u * (1 - w); A[o + W] += v * (1 - u) * w; A[o + W + 1] += v * u * w; };
    for (let d = 0; d < drops; d++) {
      let x = 2 + R() * (W - 5), z = 2 + R() * (W - 5); if (A[(z | 0) * W + (x | 0)] < 2.6) continue; let dx = 0, dz = 0, sp = 1, wa = 1, sed = 0;
      for (let t = 0; t < 42; t++) {
        const i = x | 0, j = z | 0, u = x - i, w = z - j, o = j * W + i, a = A[o], b = A[o + 1], c = A[o + W], e = A[o + W + 1];
        const gx = (b - a) * (1 - w) + (e - c) * w, gz = (c - a) * (1 - u) + (e - b) * u, h = a * (1 - u) * (1 - w) + b * u * (1 - w) + c * (1 - u) * w + e * u * w;
        dx = dx * .08 - gx * .92; dz = dz * .08 - gz * .92; const l = Math.hypot(dx, dz); if (l < 1e-5) break; dx /= l; dz /= l; const px = x, pz = z; x += dx; z += dz; if (x < 2 || z < 2 || x > W - 4 || z > W - 4) break;
        const i2 = x | 0, j2 = z | 0, u2 = x - i2, w2 = z - j2, o2 = j2 * W + i2, h2 = A[o2] * (1 - u2) * (1 - w2) + A[o2 + 1] * u2 * (1 - w2) + A[o2 + W] * (1 - u2) * w2 + A[o2 + W + 1] * u2 * w2, dh = h2 - h; if (h2 < .5) break;
        const cap = Math.max(-dh, .01) * sp * wa * 3.2; if (sed > cap || dh > 0) { const v = dh > 0 ? Math.min(dh, sed) : (sed - cap) * .3; sed -= v; add(px, pz, v); } else { const v = Math.min((cap - sed) * .26, -dh); sed += v; add(px, pz, -v); }
        sp = Math.sqrt(Math.max(0, sp * sp - dh * 4)); wa *= .975;
      }
    }
    // one light smoothing pass removes single-cell spikes left by the droplets
    const B = A.slice(); for (let j = 1; j < W - 1; j++) for (let i = 1; i < W - 1; i++) { const o = j * W + i; A[o] = (B[o] * .5 + (B[o - 1] + B[o + 1] + B[o - W] + B[o + W]) * .125) / HS; }
    for (let i = 0; i < W; i++) { A[i] /= HS; A[(W - 1) * W + i] /= HS; } for (let j = 1; j < W - 1; j++) { A[j * W] /= HS; A[j * W + W - 1] /= HS; }
  }
  rawHeight(x, z) { const fx = clamp((x + HALF) / CELL, 0, N - 1.001), fz = clamp((z + HALF) / CELL, 0, N - 1.001), i = fx | 0, j = fz | 0, u = fx - i, v = fz - j, o = j * N + i, H = this.H; return (u + v < 1) ? H[o] + (H[o + 1] - H[o]) * u + (H[o + N] - H[o]) * v : H[o + N + 1] + (H[o + N] - H[o + N + 1]) * (1 - u) + (H[o + 1] - H[o + N + 1]) * (1 - v); }

  /* ---- roads ---- */
  buildRoads() {
    for (let id = 0; id < ROADS.length; id++) {
      const d = ROADS[id], r = new Road(id, d, d.closed); let P = d.pts.slice(); let ja, jb;
      if (d.from) { ja = this.nearestOn(this.roads[d.from[0]], d.from[1], d.from[2]); const R = this.roads[d.from[0]]; P.unshift([R.x[ja], R.z[ja]]); }
      if (d.to) { jb = this.nearestOn(this.roads[d.to[0]], d.to[1], d.to[2]); const R = this.roads[d.to[0]]; P.push([R.x[jb], R.z[jb]]); }
      r.init(P); if (d.from) r.jFrom = { road: d.from[0], i: ja }; if (d.to) r.jTo = { road: d.to[0], i: jb }; this.roads.push(r); this.flagRoad(r); this.profile(r);
    }
    // widen the mouths of side roads and suppress markings around junctions
    for (const r of this.roads) for (const [J, end] of [[r.jFrom, 0], [r.jTo, 1]]) if (J) {
      const R = this.roads[J.road]; J.s = J.i * R.ds; J.x = R.x[J.i]; J.z = R.z[J.i]; (this.junctions ||= []).push({ x: J.x, z: J.z, road: r.id, onto: R.id, s: J.s, end });
      for (let q = -14; q <= 14; q++) R.junction[R.i(J.i + q)] = 1;
      for (let q = 0; q < 26; q++) { const i = end ? r.n - 1 - q : q, d = q * r.ds - R.hw0; r.junction[i] = 1; const f = 1 - clamp(d / 24, 0, 1); r.hw[i] = r.hw0 + 9 * f * f; }
      // lay the mouth of the side road into the plane of the road it joins
      for (let q = 0; q < 34; q++) { const i = end ? r.n - 1 - q : q; let b = J.i, bd = 1e9; for (let e = -40; e <= 40; e++) { const k = R.i(J.i + e), dd = (R.x[k] - r.x[i]) ** 2 + (R.z[k] - r.z[i]) ** 2; if (dd < bd) { bd = dd; b = k; } } const dx = r.x[i] - R.x[b], dz = r.z[i] - R.z[b], lat = dx * -R.tz[b] + dz * R.tx[b], al = dx * R.tx[b] + dz * R.tz[b], f = 1 - smooth(R.hw[b], R.hw[b] + 42, Math.abs(lat)); r.y[i] = lerp(r.y[i], R.y[b] + al * R.grade[b] + lat * R.bank[b], f); r.bank[i] = lerp(r.bank[i], R.grade[b] * (-r.tz[i] * R.tx[b] + r.tx[i] * R.tz[b]) + R.bank[b] * (r.tz[i] * R.tz[b] + r.tx[i] * R.tx[b]), f); }
      for (let i = 0; i < r.n; i++) r.grade[i] = (r.y[r.i(i + 1)] - r.y[r.i(i - 1)]) / ((r.i(i + 1) - r.i(i - 1)) * r.ds);
    }
    this.indexRoads();
  }
  nearestOn(r, x, z) { let b = 0, bd = 1e18; for (let i = 0; i < r.n; i++) { const d = (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2; if (d < bd) { bd = d; b = i; } } return b; }
  flagRoad(r) {
    const near = (i, x, z, R) => (r.x[i] - x) ** 2 + (r.z[i] - z) ** 2 < R * R;
    if (r.id === 0) {
      const a = this.nearestOn(r, 1492, 838), b = this.nearestOn(r, 1662, 352); for (let i = a; i <= b; i++) r.bridge[i] = 1; r.bridgeRange = [a, b];
      const c = this.nearestOn(r, -850, -1625), d = this.nearestOn(r, -1330, -1480); for (let i = c; i <= d; i++) r.tunnel[i] = 1; r.tunnelRange = [c, d];
    }
    for (let i = 0; i < r.n; i++) {
      const x = r.x[i], z = r.z[i];
      if (r.id === 0 && x > -260 && x < 980 && z > 900) r.town[i] = 1;
      if (r.id === 1 && z > 860) r.town[i] = 1;
      if (r.id === 0 && x < -950 && x > -1720 && z > 900) r.fest[i] = 1;
      if (r.fest[i] || r.town[i] && this.noise.n(x / 120, z / 120) > -.2 || near(i, 330, -1230, 260) || near(i, -1500, -1000, 260) || r.id === 2 && x < -900 || near(i, -1900, 500, 260)) r.sakura[i] = 1;
      if (r.fest[i]) r.hw[i] = 8; else if (r.town[i]) r.hw[i] = r.id === 0 ? 7 : 5;
      r.flat[i] = r.town[i] ? (r.id === 0 ? 46 : 22) : r.fest[i] ? 60 : 0;
    }
    r.hw = blur(r.hw, 20, r.closed, 2); r.flat = blur(r.flat, 14, r.closed, 2);
  }
  profile(r) {
    const n = r.n, raw = new Float32Array(n); for (let i = 0; i < n; i++) raw[i] = Math.max(3.1, this.rawHeight(r.x[i], r.z[i]));
    const span = (a, b, ya, yb, arch) => { for (let i = a; i <= b; i++) { const t = (i - a) / (b - a); raw[i] = lerp(ya, yb, t) + arch * 4 * t * (1 - t); } };
    if (r.bridgeRange) { const [a, b] = r.bridgeRange; for (let q = 1; q < 90; q++) { raw[a - q] = lerp(19, raw[a - q], q / 90); raw[b + q] = lerp(21, raw[b + q], q / 90); } span(a, b, 19, 21, 6); }
    if (r.tunnelRange) { const [a, b] = r.tunnelRange; span(a, b, raw[a], raw[b], 0); }
    let y = blur(raw, 40, r.closed, 3);
    if (r.jFrom) { const R = this.roads[r.jFrom.road], h = R.y[r.jFrom.i]; for (let i = 0; i < 90 && i < n; i++) y[i] = lerp(h, y[i], smooth(8, 90, i)); }
    if (r.jTo) { const R = this.roads[r.jTo.road], h = R.y[r.jTo.i]; for (let i = 0; i < 90 && i < n; i++) y[n - 1 - i] = lerp(h, y[n - 1 - i], smooth(8, 90, i)); }
    // Limit the grade. Mostly take the lower envelope (cuttings look better than embankments).
    const G = (r.id === 1 ? .12 : .095) * r.ds, pin = i => (!r.closed && (i < 9 || i > n - 10)), idx = i => r.i(i);
    const env = (src, sg) => { const e = Float32Array.from(src), L = r.closed ? n * 2 : n, f = (i, p) => { if (!pin(i)) e[i] = sg > 0 ? Math.min(e[i], e[p] + G) : Math.max(e[i], e[p] - G); }; for (let q = 1; q < L; q++) f(idx(q), idx(q - 1)); for (let q = L - 2; q >= 0; q--) f(idx(q), idx(q + 1)); return e; };
    for (let it = 0; it < 5; it++) { const lo = env(y, 1), hi = env(y, -1); for (let i = 0; i < n; i++) y[i] = lo[i] * .72 + hi[i] * .28; const s = blur(y, 14, r.closed, 1); for (let i = 0; i < n; i++) if (!pin(i)) y[i] = s[i]; }
    r.y.set(y);
    const bank = new Float32Array(n); for (let i = 0; i < n; i++) bank[i] = clamp(-r.k[i] * 3.4, -.075, .075) * (r.town[i] ? .4 : 1) * (r.closed ? 1 : smooth(4, 40, i) * smooth(4, 40, n - 1 - i)); r.bank = blur(bank, 14, r.closed, 2);
    for (let i = 0; i < n; i++) r.grade[i] = (r.y[idx(i + 1)] - r.y[idx(i - 1)]) / (2 * r.ds);
    if (r.tunnelRange) { let [a, b] = r.tunnelRange; const deep = i => this.rawHeight(r.x[i], r.z[i]) > r.y[i] + 12; while (a < b && !deep(a)) a++; while (b > a && !deep(b)) b--; r.tunnel.fill(0); for (let i = a; i <= b; i++) r.tunnel[i] = 1; r.tunnelRange = [a, b]; }
  }
  indexRoads() {
    const C = this.gc = 16, M = this.gm = SIZE / C, buckets = Array.from({ length: M * M }, () => null), R = 30;
    for (const r of this.roads) for (let i = 0; i < r.n; i++) {
      const a = Math.floor((r.x[i] - R + HALF) / C), b = Math.floor((r.x[i] + R + HALF) / C), c = Math.floor((r.z[i] - R + HALF) / C), d = Math.floor((r.z[i] + R + HALF) / C);
      for (let j = c; j <= d; j++) for (let k = a; k <= b; k++) if (j >= 0 && k >= 0 && j < M && k < M) (buckets[j * M + k] ||= []).push(r.id << 20 | i);
    }
    this.rgrid = buckets;
  }
  // Nearest road. Returns o with {road, i, s, lat, y, hw, d} or null beyond about 22 m.
  nearRoad(x, z, o) {
    const C = this.gc, k = Math.floor((x + HALF) / C), j = Math.floor((z + HALF) / C); if (k < 0 || j < 0 || k >= this.gm || j >= this.gm) return null; const b = this.rgrid[j * this.gm + k]; if (!b) return null;
    const B0 = this._bd ||= [0, 0, 0], B1 = this._bi ||= [0, 0, 0]; B0[0] = B0[1] = B0[2] = 1e9; for (let q = 0; q < b.length; q++) { const v = b[q], id = v >> 20, r = this.roads[id], i = v & 0xfffff, dx = r.x[i] - x, dz = r.z[i] - z, d = Math.sqrt(dx * dx + dz * dz) - r.hw[i]; if (d < B0[id]) { B0[id] = d; B1[id] = v; } }
    // where roads overlap the lower id (the through road) owns the surface
    let best = B1[0], bd = B0[0]; if (bd > .3) { if (B0[1] < bd) { bd = B0[1]; best = B1[1]; } if (bd > .3 && B0[2] < bd) { bd = B0[2]; best = B1[2]; } }
    const r = this.roads[best >> 20], i = best & 0xfffff; let t = (x - r.x[i]) * r.tx[i] + (z - r.z[i]) * r.tz[i]; if (!r.closed) t = clamp(t, i === 0 ? 0 : -9, i === r.n - 1 ? 0 : 9);
    const f = clamp(t / r.ds, -1, 1), a = r.i(f >= 0 ? i : i - 1), c = r.i(a + 1), u = f >= 0 ? f : 1 + f; const tx = lerp(r.tx[a], r.tx[c], u), tz = lerp(r.tz[a], r.tz[c], u);
    const px = lerp(r.x[a], r.x[c], u), pz = lerp(r.z[a], r.z[c], u); o.road = r; o.i = i; o.s = (a + u) * r.ds; o.lat = (x - px) * -tz + (z - pz) * tx; o.tx = tx; o.tz = tz; o.hw = lerp(r.hw[a], r.hw[c], u);
    o.d = Math.hypot(x - px, z - pz); o.bank = lerp(r.bank[a], r.bank[c], u); o.yc = lerp(r.y[a], r.y[c], u); o.y = o.yc + o.lat * o.bank; o.grade = lerp(r.grade[a], r.grade[c], u); return o;
  }

  async carve(tick) {
    const H = this.H, D = this.roadD = new Float32Array(N * N).fill(99), HY = new Float32Array(N * N), FL = new Float32Array(N * N), KIND = new Uint8Array(N * N), AL = new Float32Array(N * N);
    for (const r of this.roads) for (let i = 0; i < r.n; i++) {
      const kind = r.bridge[i] ? 1 : r.tunnel[i] ? 2 : 0, R = 78 + r.flat[i], cx = (r.x[i] + HALF) / CELL, cz = (r.z[i] + HALF) / CELL, q = Math.ceil(R / CELL); if (i & 1 && r.flat[i] < 1 && !kind) { /* every other sample is plenty for the far field */ }
      for (let j = Math.max(0, cz - q | 0); j <= Math.min(N - 1, cz + q); j++) for (let k = Math.max(0, cx - q | 0); k <= Math.min(N - 1, cx + q); k++) {
        const dx = k * CELL - HALF - r.x[i], dz = j * CELL - HALF - r.z[i], along = dx * r.tx[i] + dz * r.tz[i]; if (Math.abs(along) > 14) continue;
        const d = Math.sqrt(dx * dx + dz * dz) - r.hw[i], o = j * N + k; if (d < D[o]) { D[o] = d; const lat = dx * -r.tz[i] + dz * r.tx[i]; HY[o] = r.y[i] + clamp(lat, -r.hw[i] - 6, r.hw[i] + 6) * r.bank[i] + along * r.grade[i]; FL[o] = r.flat[i]; KIND[o] = kind; if (kind === 2) AL[o] = Math.max(0, Math.min(i - r.tunnelRange[0], r.tunnelRange[1] - i) * r.ds + Math.max(0, i < (r.tunnelRange[0] + r.tunnelRange[1]) / 2 ? along : -along) * 0); }
      }
      if (i % 1500 === 0) await tick(i / r.n);
    }
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const o = j * N + i, d = D[o]; if (d > 98) continue; const y = HY[o], h = H[o];
      if (KIND[o] === 1) { if (d < 12) H[o] = Math.min(h, y - 5); continue; }
      if (KIND[o] === 2) { // hillside above the bore rises gently from the top of each portal
        const al = AL[o], cap = y + Math.max(10.6 * (1 - smooth(5.5, 13, d)), (d - 5.5) * .8) + al * .62 + smooth(0, 30, al) * 4; const v = Math.min(h, cap); H[o] = al < 5 && d < 7 && v < y + 10.4 ? y + 10.4 : v; continue; }
      const f0 = 5.5 + FL[o], e = Math.max(0, d - f0), nz = 1 + this.noise.n(i * .11, j * .11) * .45; const base = y - (d < 3.4 ? .34 : lerp(.34, .12, smooth(3.4, 9, d)));
      const up = base + e * (.85 * nz) + e * e * .004, dn = base - e * (.55 * nz) - e * e * .002;
      let v = clamp(h, dn, up); if (FL[o] > 1) v = lerp(v, h, smooth(f0 + 30, f0 + 62, d)); H[o] = v < .9 && h > -1 && d < 30 ? Math.max(v, .9) : v;
    }
  }

  // what the ground looks like, separate from the distance field the placement uses
  zones() {
    const M = 1024, Z = this.zone = new Uint8Array(M * M), c = SIZE / M, put = (r, i, R, v) => { const a = Math.ceil(R / c), x = (r.x[i] + HALF) / c, z = (r.z[i] + HALF) / c; for (let j = Math.max(0, z - a | 0); j <= Math.min(M - 1, z + a); j++) for (let k = Math.max(0, x - a | 0); k <= Math.min(M - 1, x + a); k++) { const d = Math.hypot(k - x, j - z) * c + this.noise.n(k * .23, j * .23) * 5; const q = v * smooth(R, R - 9, d); if (q > Z[j * M + k]) Z[j * M + k] = q; } };
    for (const r of this.roads) for (let i = 0; i < r.n; i += 2) { if (r.town[i]) put(r, i, r.id === 0 ? 46 : 24, 255); else if (r.fest[i]) put(r, i, 38, 96); }
    const D = this.roadDV = this.roadD.slice(), r = this.roads[0], [a, b] = r.tunnelRange; for (let i = a; i <= b; i++) { const x = Math.round((r.x[i] + HALF) / CELL), z = Math.round((r.z[i] + HALF) / CELL); for (let j = z - 9; j <= z + 9; j++) for (let k = x - 9; k <= x + 9; k++) { const o = j * N + k; if (this.H[o] > r.y[i] + 7) D[o] = Math.max(D[o], 14); } }
  }

  /* ---- queries used by physics and cameras ---- */
  ground(x, z, o) { // height, surface and normal under a point
    const q = this._q ||= {}; const r = this.nearRoad(x, z, q); o.road = null; o.lat = 0;
    if (r) {
      const a = Math.abs(q.lat), inside = q.d < q.hw + 3.2; o.road = q.road; o.s = q.s; o.lat = q.lat; o.hw = q.hw; o.ri = q.i; o.d = q.d;
      if (inside) {
        const deck = q.road.bridge[q.i] || q.road.tunnel[q.i]; const edge = q.d - q.hw; if (edge <= .35 || deck) { const crown = -.018 * (a - 2) * (a > 2 ? 1 : 0); o.y = q.y + (deck ? 0 : crown * 0); o.surf = edge <= .15 || deck ? 0 : 1; this.roadNormal(q, o); return o; }
        const t = smooth(.35, 3.2, edge), hT = this.rawHeight(x, z); o.y = lerp(q.y, hT, t); this.terrainNormal(x, z, o); o.surf = edge < 1.3 ? 1 : this.surfaceAt(x, z, hT, o); return o;
      }
    }
    o.y = this.rawHeight(x, z); this.terrainNormal(x, z, o); o.surf = this.surfaceAt(x, z, o.y, o); return o;
  }
  roadNormal(q, o) { const rx = -q.tz, rz = q.tx; let nx = -q.grade * q.tx - q.bank * rx, nz = -q.grade * q.tz - q.bank * rz; const l = Math.hypot(nx, 1, nz); o.nx = nx / l; o.ny = 1 / l; o.nz = nz / l; }
  terrainNormal(x, z, o) { const e = 1.5, a = this.rawHeight(x - e, z), b = this.rawHeight(x + e, z), c = this.rawHeight(x, z - e), d = this.rawHeight(x, z + e), nx = (a - b) / (2 * e), nz = (c - d) / (2 * e), l = Math.hypot(nx, 1, nz); o.nx = nx / l; o.ny = 1 / l; o.nz = nz / l; }
  surfaceAt(x, z, y, o) { if (y < 2.4 && y > -9) return SURF.SAND; if (o.ny < .74) return SURF.ROCK; return SURF.GRASS; }

  /* ---- placement ---- */
  place() {
    const R = rng(20260), col = this.colliders = { grid: new Map(), C: 24 }; this.boxes = []; this.trees = []; this.houses = []; this.towers = []; this.rails = []; this.poles = []; this.lamps = []; this.cones = []; this.rocks = []; this.signs = [];
    const g = {}, addG = (x, z, r, it) => { const C = col.C; for (let j = Math.floor((z - r) / C); j <= Math.floor((z + r) / C); j++) for (let i = Math.floor((x - r) / C); i <= Math.floor((x + r) / C); i++) { const k = i * 4096 + j; let l = col.grid.get(k); if (!l) col.grid.set(k, l = []); l.push(it); } };
    const circle = (x, z, r, kind) => addG(x, z, r + 3, { t: 0, x, z, r, kind }); const box = (x, z, hx, hz, a, kind) => addG(x, z, Math.hypot(hx, hz) + 3, { t: 1, x, z, hx, hz, c: Math.cos(a), s: Math.sin(a), kind });
    const seg = (ax, az, bx, bz, kind, y) => addG((ax + bx) / 2, (az + bz) / 2, Math.hypot(ax - bx, az - bz) / 2 + 3, { t: 2, ax, az, bx, bz, kind, y });
    this.addCircle = circle; this.addBox = box;
    const occupied = []; const free = (x, z, r) => { for (const b of occupied) if ((b[0] - x) ** 2 + (b[1] - z) ** 2 < (b[2] + r) ** 2) return false; return true; };
    const nearJ = (x, z, r) => this.junctions.some(j => (j.x - x) ** 2 + (j.z - z) ** 2 < r * r);
    // festival ground and landmarks
    this.fest = { x: -1430, z: 1010 }; const wheelPos = this.wheel = { x: -1085, z: 960, r: 27 }; wheelPos.y = this.rawHeight(wheelPos.x, wheelPos.z); occupied.push([wheelPos.x, wheelPos.z, 24]); box(wheelPos.x, wheelPos.z, 9, 4, 0, 'solid');
    this.torii = { x: 330, z: 1345, a: 0 }; this.torii.y = Math.min(-1, this.rawHeight(330, 1345));
    this.shrine = { x: -2, z: -845 };
    // town: walk both sides of flagged road and drop buildings on lots
    const placeLots = (r, off, from, to, chance) => {
      for (const side of [-1, 1]) {
        let s = from + 6; while (s < to - 6) {
          const c = r.at(s, 0, {}); const i = c.i; if (!r.town[i]) { s += 8; continue; }
          const core = smooth(620, 200, Math.abs(c.x - 380)) * (r.id === 0 ? 1 : 0); const tall = R() < core * .62 && off < 40; const w = tall ? lerp(13, 21, R()) : lerp(9, 15, R()), dep = tall ? lerp(13, 19, R()) : lerp(9, 12, R());
          const m = r.at(s + w / 2, 0, {}), lat = side * (m.hw + (r.id === 0 ? 4.6 : 3.4) + off + dep / 2), p = r.at(s + w / 2, lat, {}); const y = this.rawHeight(p.x, p.z), gap = tall ? lerp(1.5, 4, R()) : lerp(1.2, 5, R());
          const dq = this.nearRoad(p.x, p.z, g); const clear = !dq || g.d > g.hw + Math.min(w, dep) / 2 + 2.6; const rot = Math.atan2(m.tx, m.tz) + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
          if (R() < chance && y > 1.7 && clear && !nearJ(p.x, p.z, 26) && free(p.x, p.z, Math.max(w, dep) * .5) && Math.abs(y - m.y) < 5) {
            occupied.push([p.x, p.z, Math.max(w, dep) * .55]); const b = { x: p.x, y, z: p.z, w, d: dep, a: rot, seed: R() };
            if (tall) { b.h = lerp(16, 46, R() ** 1.3) * lerp(.75, 1.15, core); b.sign = R() < .8; this.towers.push(b); } else { b.type = off < 4 && R() < .5 ? 'shop' : 'house'; b.h = R() < .6 ? 2 : 1; this.houses.push(b); }
            box(p.x, p.z, w / 2, dep / 2, -rot, 'solid');
          }
          s += w + gap;
        }
      }
    };
    const A = this.roads[0], B = this.roads[1], span = (r, f) => { let a = -1, b = 0; for (let i = 0; i < r.n; i++) if (r[f][i]) { if (a < 0) a = i; b = i; } return [a * r.ds, b * r.ds]; };
    const [ta, tb] = span(A, 'town'), [ba, bb] = span(B, 'town'); placeLots(A, 0, ta, tb, .96); placeLots(B, 0, ba + 20, bb, .85); placeLots(A, 22, ta, tb, .9);
    // rice-valley farmhouses
    const C2 = this.roads[2]; for (let s = 120; s < C2.L - 120; s += 95) { if (R() < .45) continue; const side = R() < .5 ? -1 : 1, p = C2.at(s, side * lerp(17, 26, R()), {}), y = this.rawHeight(p.x, p.z); this.terrainNormal(p.x, p.z, g); if (g.ny < .97 || !free(p.x, p.z, 9)) continue; const a = Math.atan2(p.tx, p.tz) + (side > 0 ? -1 : 1) * Math.PI / 2; const w = lerp(10, 14, R()), d = lerp(8, 10, R()); this.houses.push({ x: p.x, y, z: p.z, w, d, a, h: 1, type: 'house', seed: R() }); occupied.push([p.x, p.z, 10]); box(p.x, p.z, w / 2, d / 2, -a, 'solid'); }

    // guard rails and walls
    for (const r of this.roads) for (const side of [-1, 1]) {
      const need = new Uint8Array(r.n); for (let i = 0; i < r.n; i++) { if (r.tunnel[i] || r.bridge[i]) { need[i] = 2; continue; } if (r.town[i] || r.fest[i]) continue; const nx = -r.tz[i] * side, nz = r.tx[i] * side; let drop = 0; for (const e of [6, 12, 18]) drop = Math.max(drop, r.y[i] - this.rawHeight(r.x[i] + nx * (r.hw[i] + e), r.z[i] + nz * (r.hw[i] + e))); const sharp = Math.abs(r.k[i]) > .012 && Math.sign(-r.k[i]) === side; if (drop > 3.2 || (sharp && drop > .8)) need[i] = 1; }
      const cl = Uint8Array.from(need); for (let i = 0; i < r.n; i++) if (need[i]) for (let q = -7; q <= 7; q++) { const k = r.i(i + q); if (!cl[k] && !r.town[k] && !r.fest[k]) cl[k] = 1; }
      for (let i = 0; i < r.n; i++) { const x = r.x[i] - r.tz[i] * side * (r.hw[i] + .9), z = r.z[i] + r.tx[i] * side * (r.hw[i] + .9); for (const J of this.junctions) if ((J.x - x) ** 2 + (J.z - z) ** 2 < 27 ** 2 && !(r.tunnel[i] || r.bridge[i])) { const o = this.nearRoad(x, z, g); if (J.onto === r.id) { const S = this.roads[J.road], e = J.end ? S.n - 12 : 11, sd = Math.sign((S.x[e] - J.x) * -r.tz[i] + (S.z[e] - J.z) * r.tx[i]); if (sd === side) cl[i] = 0; } else cl[i] = 0; } }
      const st = 2; let run = null; const end = r.closed ? r.n + st : r.n;
      for (let i = 0; i < r.n; i++) { if (r.tunnel[i] || r.bridge[i] || !cl[i]) continue; const o = this.nearRoad(r.x[i] - r.tz[i] * side * (r.hw[i] + .9), r.z[i] + r.tx[i] * side * (r.hw[i] + .9), g); if (o && g.d < g.hw + .6) cl[i] = 0; }
      for (let i = 0; i < end; i += st) { const k = r.i(i), on = cl[k] && (i < r.n || r.closed); if (on) { const kind = r.tunnel[k] ? 'wall' : r.bridge[k] ? 'bridge' : 'rail', off = r.hw[k] + (kind === 'wall' ? 1.1 : .9); const p = [r.x[k] - r.tz[k] * side * off, r.y[k] + r.bank[k] * side * off, r.z[k] + r.tx[k] * side * off, k]; if (run && run.kind === kind) { const l = run.p[run.p.length - 1]; seg(l[0], l[2], p[0], p[2], kind, p[1]); run.p.push(p); } else { if (run) this.rails.push(run); const prev = run?.p[run.p.length - 1]; run = { kind, side, road: r.id, p: prev && kind !== 'rail' ? [prev, p] : [p] }; if (prev) seg(prev[0], prev[2], p[0], p[2], kind, p[1]); } } else if (run) { this.rails.push(run); run = null; } } if (run) this.rails.push(run);
    }
    // poles with wires in the country and town, lamps in town, festival and on the bridge
    for (const r of this.roads) {
      const side = r.id === 0 ? 1 : -1; let line = []; const flush = () => { if (line.length > 1) this.poles.push(line); line = []; };
      for (let s = 12; s < r.L - 6; s += 34) { const c = r.at(s, 0, {}), i = c.i; const skip = r.tunnel[i] || r.bridge[i] || r.fest[i] || (r.y[i] > 60 && r.id === 0) || nearJ(c.x, c.z, 24) || (r.id === 1 && r.y[i] > 90); if (skip) { flush(); continue; } const p = r.at(s, side * (c.hw + 2.3), {}); const y = this.rawHeight(p.x, p.z); if (Math.abs(y - c.y) > 3) { flush(); continue; } line.push({ x: p.x, y, z: p.z, a: Math.atan2(c.tx, c.tz) }); circle(p.x, p.z, .22, 'pole'); if (r.sakura) occupied.push([p.x, p.z, 2]); }
      flush();
      const LS = 32; for (let s = 16, q = 0; s < r.L; s += LS, q++) { const c = r.at(s, 0, {}), i = c.i; if (!(r.town[i] || r.fest[i] || r.bridge[i]) || nearJ(c.x, c.z, 15)) continue; const sd = q % 2 ? 1 : -1, p = r.at(s, sd * (c.hw + 1.25), {}); this.lamps.push({ x: p.x, y: r.bridge[i] ? c.y : this.rawHeight(p.x, p.z), z: p.z, a: Math.atan2(c.tz * -sd, c.tx * sd) + Math.PI, nx: c.tz * sd, nz: -c.tx * sd, road: r.id, s, side: sd, hw: c.hw }); if (!r.bridge[i]) circle(p.x, p.z, .16, 'pole'); }
    }
    // chevron signs on the outside of tight bends
    for (const r of this.roads) for (let i = 8; i < r.n - 8; i += 7) { if (Math.abs(r.k[i]) < .011 || r.town[i] || r.tunnel[i] || r.junction[i] || r.bridge[i]) continue; const side = Math.sign(-r.k[i]), p = r.at(i * r.ds, side * (r.hw[i] + 1.9), {}); this.signs.push({ x: p.x, y: Math.max(this.rawHeight(p.x, p.z), p.y - 1.2), z: p.z, a: Math.atan2(-p.tz * side, p.tx * side) + Math.PI, right: side < 0, tx: p.tx, tz: p.tz, side }); }

    // sakura avenues first, then forest
    const T = this.trees, tree = (type, x, z, sc, solid = true) => { const y = this.rawHeight(x, z); T.push({ t: type, x, y: y - .15, z, s: sc, r: R() * 6.283, h: R() }); if (solid) circle(x, z, .3 * sc, 'tree'); };
    for (const r of this.roads) for (const side of [-1, 1]) for (let s = 8; s < r.L; s += lerp(9, 13, R())) { const c = r.at(s, 0, {}), i = c.i; if (!r.sakura[i] || r.tunnel[i] || r.bridge[i] || nearJ(c.x, c.z, 20)) continue; const p = r.at(s, side * (c.hw + (r.town[i] ? 2.9 : lerp(4.4, 6.5, R()))), {}); if (!free(p.x, p.z, r.town[i] ? 1 : 2.5) || (r.town[i] && R() < .35)) continue; if (this.nearRoad(p.x, p.z, g) && g.d < g.hw + 2.2) continue; if (r.fest[i] && Math.abs(p.x - this.fest.x) < 34) continue; const y = this.rawHeight(p.x, p.z); if (Math.abs(y - c.y) > 5) continue; tree(R() < .5 ? 'sakuraA' : 'sakuraB', p.x, p.z, r.town[i] ? lerp(1.0, 1.25, R()) : lerp(1.35, 1.8, R())); occupied.push([p.x, p.z, 2.4]); }
    const nz = this.noise2, S = 10.5, K = Math.floor(SIZE / S);
    const dRoad = (x, z) => this.roadD[clamp(Math.round((z + HALF) / CELL), 0, N - 1) * N + clamp(Math.round((x + HALF) / CELL), 0, N - 1)];
    // coarse distance-to-road so far forests can thin out
    const far = this.farD = new Float32Array(128 * 128).fill(9999); for (let j = 0; j < 128; j++) for (let i = 0; i < 128; i++) { const x = i * 48 - HALF + 24, z = j * 48 - HALF + 24; for (const r of this.roads) for (let q = 0; q < r.n; q += 20) far[j * 128 + i] = Math.min(far[j * 128 + i], Math.hypot(r.x[q] - x, r.z[q] - z)); }
    for (let j = 0; j < K; j++) for (let i = 0; i < K; i++) {
      const fx = far[(j * S / 48 | 0) * 128 + (i * S / 48 | 0)], lod = fx > 520 ? 2 : 1; if (lod === 2 && ((i | j) & 1)) continue;
      const x = i * S - HALF + R() * S * .9 * lod, z = j * S - HALF + R() * S * .9 * lod; const d = dRoad(x, z); if (d < 4.2) continue; const y = this.rawHeight(x, z); if (y < 3.4) continue;
      const f = nz.fbm(x / 210, z / 210, 3) + .25 * nz.n(x / 45, z / 45), up = smooth(18, 110, y); let dens = smooth(-.12, .32, f + up * .55 - .06); if (d < 9) dens *= .55; if (y < 14) dens *= .55;
      if (x > -330 && x < 1040 && z > 900 && z < 1330) dens *= .1; if (x < -940 && x > -1760 && z > 850 && z < 1200) dens *= .12; if (Math.abs(x + 1100) < 800 && Math.abs(z - 30) < 170) dens *= .25;
      if (R() > dens) continue; this.terrainNormal(x, z, g); if (g.ny < .69 + R() * .08) continue; if (d < 40 && !free(x, z, 3)) continue;
      const con = smooth(30, 150, y + nz.n(x / 160 + 7, z / 160) * 70); const type = R() < con ? (R() < .55 ? 'cedarA' : 'cedarB') : R() < .09 ? 'sakuraA' : R() < .5 ? 'oakA' : 'oakB'; tree(type, x, z, lerp(.8, 1.35, R()) * (type[0] === 's' ? 1.3 : 1) * (lod === 2 ? 1.18 : 1), d < 60);
      if (d < 34 && R() < .5) tree('bush', x + 3 * R(), z + 3 * R() + 1, lerp(.7, 1.5, R()), false);
    }
    // loose rocks on slopes and along the shore
    for (let q = 0; q < 26000 && this.rocks.length < 2600; q++) { const x = (R() - .5) * SIZE * .82, z = (R() - .5) * SIZE * .82, d = dRoad(x, z); if (d < 5) continue; const y = this.rawHeight(x, z); if (y < -2.5) continue; this.terrainNormal(x, z, g); const shore = y < 1.6; if (!(g.ny < .84 || (shore && x > 1200) || R() < .02)) continue; const s = lerp(.5, 3.2, R() ** 2.6); this.rocks.push({ x, y: y - s * .12, z, s, r: R() * 6.28, t: R() * 3 | 0 }); if (s > .7 && d < 60) circle(x, z, s * .75, 'rock'); }
  }

  async build(tick = async () => { }) {
    await tick(0, 'Raising the mountains'); this.buildCoast(); await this.buildHeights(p => tick(p * .5, 'Raising the mountains'));
    await tick(.52, 'Laying the roads'); this.buildRoads(); await this.carve(p => tick(.55 + p * .15, 'Laying the roads'));
    await tick(.75, 'Planting the forest'); this.zones(); this.place(); await tick(1, 'Planting the forest'); return this;
  }
}

// A drivable route stitched from pieces of the road network. Corners at junctions are rounded.
export class Route {
  constructor(world, def) {
    this.def = def; this.closed = !!def.closed; let P = [];
    for (const [id, s0, s1] of def.legs) { const r = world.roads[id]; let a = s0, b = s1; const dir = def.dirs?.[P.legs | 0] ?? 1; let len = b - a; if (r.closed && len <= 0) len += r.L; if (!r.closed) len = b - a; const n = Math.max(2, Math.round(Math.abs(len) / 4)); for (let i = 0; i <= n; i++) { const c = r.at(a + len * i / n, 0, {}); P.push([c.x, c.z, c.hw]); } }
    // drop the overlap at joins, then relax sharp corners
    const Q = [P[0]]; for (let i = 1; i < P.length; i++) { const l = Q[Q.length - 1]; if (Math.hypot(P[i][0] - l[0], P[i][1] - l[1]) > 1.6) Q.push(P[i]); }
    if (this.closed && Math.hypot(Q[0][0] - Q[Q.length - 1][0], Q[0][1] - Q[Q.length - 1][1]) < 3) Q.pop();
    for (let it = 0; it < 14; it++) { const m = Q.length, o = Q.map(p => p.slice()); for (let i = 0; i < m; i++) { if (!this.closed && (i < 1 || i > m - 2)) continue; const a = o[(i - 1 + m) % m], b = o[i], c = o[(i + 1) % m]; const ux = b[0] - a[0], uz = b[1] - a[1], vx = c[0] - b[0], vz = c[1] - b[1], cs = (ux * vx + uz * vz) / (Math.hypot(ux, uz) * Math.hypot(vx, vz)); const w = clamp((.985 - cs) * 6, 0, .5); Q[i][0] = lerp(b[0], (a[0] + c[0]) / 2, w); Q[i][1] = lerp(b[1], (a[1] + c[1]) / 2, w); } }
    let L = 0; const acc = [0], M = Q.length, segs = this.closed ? M : M - 1; for (let i = 0; i < segs; i++) { const a = Q[i], b = Q[(i + 1) % M]; L += Math.hypot(a[0] - b[0], a[1] - b[1]); acc.push(L); }
    this.L = L; this.n = Math.round(L / 4) + (this.closed ? 0 : 1); this.ds = L / (this.closed ? this.n : this.n - 1); const n = this.n; this.x = new Float32Array(n); this.z = new Float32Array(n); this.y = new Float32Array(n); this.hw = new Float32Array(n); let k = 0; const g = {};
    for (let i = 0; i < n; i++) { const s = Math.min(i * this.ds, L - 1e-3); while (acc[k + 1] < s) k++; const f = (s - acc[k]) / (acc[k + 1] - acc[k]), a = Q[k % M], b = Q[(k + 1) % M]; this.x[i] = lerp(a[0], b[0], f); this.z[i] = lerp(a[1], b[1], f); this.hw[i] = Math.min(lerp(a[2], b[2], f), 8); this.y[i] = world.ground(this.x[i], this.z[i], g).y; }
    this.racingLine();
  }
  idx(i) { return this.closed ? ((i % this.n) + this.n) % this.n : clamp(i, 0, this.n - 1); }
  racingLine() {
    const n = this.n, lx = this.lx = Float32Array.from(this.x), lz = this.lz = Float32Array.from(this.z), off = new Float32Array(n), nx = new Float32Array(n), nz = new Float32Array(n), I = i => this.idx(i);
    this.tx = new Float32Array(n); this.tz = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = I(i - 1), b = I(i + 1), dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a], l = Math.hypot(dx, dz) || 1; nx[i] = -dz / l; nz[i] = dx / l; this.tx[i] = dx / l; this.tz[i] = dz / l; }
    // elastic band: relax towards the chord, clamp to the road
    for (let it = 0; it < 260; it++) for (let i = 0; i < n; i++) { if (!this.closed && (i === 0 || i === n - 1)) continue; const st = it < 120 ? 4 : it < 200 ? 2 : 1, a = I(i - st), b = I(i + st), mx = (lx[a] + lx[b]) / 2, mz = (lz[a] + lz[b]) / 2; const d = (mx - lx[i]) * nx[i] + (mz - lz[i]) * nz[i], lim = this.hw[i] - 2.0; off[i] = clamp(off[i] + d * .7, -lim, lim); lx[i] = this.x[i] + nx[i] * off[i]; lz[i] = this.z[i] + nz[i] * off[i]; }
    this.off = off; const k = new Float32Array(n); for (let i = 0; i < n; i++) { const a = I(i - 2), b = I(i + 2), ux = lx[i] - lx[a], uz = lz[i] - lz[a], vx = lx[b] - lx[i], vz = lz[b] - lz[i]; k[i] = Math.atan2(ux * vz - uz * vx, ux * vx + uz * vz) / Math.max(1, (Math.hypot(ux, uz) + Math.hypot(vx, vz)) / 2); } this.k = blur(k, 2, this.closed, 1);
  }
  // corner speed limits with a braking pass. grip in m/s^2
  speeds(grip, brake, vmax) {
    const n = this.n, v = new Float32Array(n); for (let i = 0; i < n; i++) v[i] = Math.min(vmax, Math.sqrt((grip * (1 + 0)) / Math.max(1e-4, Math.abs(this.k[i]))));
    for (let p = 0; p < 2; p++) for (let i = n - 1; i >= 0; i--) { const j = this.idx(i + 1); if (!this.closed && i === n - 1) continue; const g = 9.8 * (this.y[j] - this.y[i]) / this.ds; v[i] = Math.min(v[i], Math.sqrt(v[j] * v[j] + 2 * Math.max(3, brake + g) * this.ds)); } return v;
  }
  // progress of a point: local search around a hint
  locate(x, z, hint, o) {
    let b = -1, bd = 1e18; const R = hint < 0 ? this.n : 26; if (hint < 0) hint = 0; for (let q = hint < 0 ? 0 : -R; q <= R; q++) { const i = this.idx(hint + q), d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2; if (d < bd) { bd = d; b = i; } }
    const t = (x - this.x[b]) * this.tx[b] + (z - this.z[b]) * this.tz[b]; o.i = b; o.s = b * this.ds + clamp(t, -4, 4); o.lat = (x - this.x[b]) * -this.tz[b] + (z - this.z[b]) * this.tx[b]; o.d = Math.sqrt(bd); return o;
  }
}

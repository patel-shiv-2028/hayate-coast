// Small deterministic noise and maths toolkit shared by world generation and gameplay.
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
export const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
export const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };

export class Noise {
  constructor(seed = 1) {
    const r = rng(seed), p = new Uint8Array(256); for (let i = 0; i < 256; i++) p[i] = i;
    for (let i = 255; i > 0; i--) { const j = r() * (i + 1) | 0, t = p[i]; p[i] = p[j]; p[j] = t; }
    this.p = new Uint8Array(512); this.gx = new Float32Array(512); this.gz = new Float32Array(512);
    for (let i = 0; i < 512; i++) { this.p[i] = p[i & 255]; const a = this.p[i] / 256 * Math.PI * 2; this.gx[i] = Math.cos(a) * 1.5; this.gz[i] = Math.sin(a) * 1.5; }
  }
  // gradient noise, roughly -1..1
  n(x, z) {
    const X = Math.floor(x), Z = Math.floor(z), fx = x - X, fz = z - Z, xi = X & 255, zi = Z & 255, p = this.p, gx = this.gx, gz = this.gz;
    const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    const a = p[xi] + zi, b = p[xi + 1 & 255] + zi, c = a + 1, d = b + 1;
    const g = (i, dx, dz) => gx[p[i & 511] & 255] * dx + gz[p[i & 511] & 255] * dz;
    const n0 = g(a, fx, fz), n1 = g(b, fx - 1, fz), n2 = g(c, fx, fz - 1), n3 = g(d, fx - 1, fz - 1);
    const q = n0 + (n1 - n0) * u; return q + ((n2 + (n3 - n2) * u) - q) * v;
  }
  fbm(x, z, o = 4, l = 2.03, g = .5) { let s = 0, a = 1, t = 0; for (let i = 0; i < o; i++) { s += this.n(x, z) * a; t += a; a *= g; const q = x * .8 * l - z * .6 * l; z = x * .6 * l + z * .8 * l + 17.3; x = q; } return s / t; }
  ridge(x, z, o = 5, l = 2.07, g = .5) { let s = 0, a = 1, t = 0, w = 1; for (let i = 0; i < o; i++) { let n = 1 - Math.abs(this.n(x, z)) * 1.35; n = n < 0 ? 0 : n * n; s += n * a * w; t += a; w = Math.min(1, n * 1.6); a *= g; const q = x * .8 * l - z * .6 * l; z = x * .6 * l + z * .8 * l + 9.1; x = q; } return s / t; }
}

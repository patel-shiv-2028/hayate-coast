// Shared body recipe: a lower tub (bonnet, wings, doors, tail) and a glasshouse, blended together.
import { smax, smin, sst5 } from './lib.mjs';
const sq = (t, a) => t <= 0 ? 0 : t * t * t / (t + a); // soft-starting square
export function coupe(D) {
  const drop = D.drop ?? 1.2, ka = D.ka ?? .05, rise = D.lin ? (a, b, x) => { const t = (x - a) / (b - a); return smin(smax(t, 0, D.lin), 1, D.lin); } : sst5;
  const tub = (x, y, z) => {
    const yw = D.yw(z), u = y - yw, w = D.wid(z) - D.up(z) * sq(u, ka) - D.dn(z) * sq(-u, ka) + (D.side ? D.side(y, z) : 0); let s = x - w;
    const xf = D.xf(z), xi = D.xi(z), t = D.top(z), fe = D.fen(z), h = t + (fe - t) * rise(xi, xf, x) - drop * sq(x - xf, .06) + (D.hood ? D.hood(x, z) : 0); s = smax(s, y - h, D.kt(z)); s = smax(s, z - D.nose(y) - D.plan(x), D.kn ?? .06); s = smax(s, D.tail(y) + D.tplan(x) - z, D.kr ?? .05); s = smax(s, D.bot(z) - y, D.kb ?? .03); return D.facet ? D.facet(s, x, y, z) : s;
  };
  const cab = (x, y, z) => { const u = smax(y - D.yb, -.01, .03), w = D.gw(z) - D.tum(z) * u - D.tb * u * Math.abs(u), zz = z + D.sweep(z) * x * x, h = D.roof(zz) - D.crown * x * x; return smax(smax(smax(x - w, y - h, D.gk(z)), D.yb - (D.sink ?? .10) - y, .02), (D.cz ?? -9) - z, .05); };
  return (x, y, z) => { if (x < 0) x = -x; const a = tub(x, y, z), b = cab(x, y, z); let f = smin(a, b, typeof D.join === 'function' ? D.join(z) : D.join); return D.extra ? D.extra(f, x, y, z) : f; };
}

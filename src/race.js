// One event from grid to flag: rivals, countdown, laps, positions, splits and results.
import { clamp, lerp, damp, rng } from './noise.js';
import { Vehicle, CARS } from './vehicle.js';
import { Driver } from './ai.js';
import { clock, ord } from './hud.js';
const NAMES = ['Akari', 'Ren', 'Mizuki', 'Toma', 'Hina', 'Kaito', 'Yuna', 'Daichi', 'Sora', 'Nao'];
export const PAINTS = [0xb5121b, 0xf2f3f5, 0x0f1115, 0x1746a2, 0xf0a202, 0x1f6f4a, 0x7a1fa2, 0xe4572e, 0x5c6670, 0x0e7c86, 0xff8fab, 0x2b1d8f, 0xc9d400, 0x6b3e26, 0xa9bcd0, 0x3a0d12];
export const LEVELS = [{ n: 'Relaxed', skill: .35, pace: .86 }, { n: 'Normal', skill: .58, pace: .95 }, { n: 'Expert', skill: .82, pace: 1.0 }, { n: 'Unbeatable', skill: 1, pace: 1.05 }];

export class Track { // progress of the player along a route
  constructor(R) { this.R = R; this.hint = -1; this.lap = 0; this.last = 0; this.o = {}; }
  update(x, z) { const o = this.R.locate(x, z, this.hint, this.o); if (this.hint >= 0 && this.R.closed) { const d = o.s - this.last; if (d < -this.R.L / 2) this.lap++; else if (d > this.R.L / 2) this.lap--; } this.hint = o.i; this.last = o.s; return o; }
  progress() { return this.lap * this.R.L + this.last; }
}
// follows a car that somebody else drives, with the same questions a Driver can answer
class Ghost { constructor(R, s) { this.tr = new Track(R); this.tr.hint = R.idx(Math.round(s / R.ds)); this.tr.last = s; this.done = false; } get last() { return this.tr.last; } get hint() { return this.tr.hint; } progress() { return this.tr.progress(); } }
export class Race {
  constructor(g, ev, net = null) {
    if (net) ev = { ...ev, route: ev.route, kind: 'race', cars: net.g.length + net.b.length }; this.net = net; this.size = ev.cars; this.g = g; this.ev = ev; const R = this.R = ev.route, me = g.car, lv = LEVELS[g.store.set.difficulty], rnd = rng((Date.now() / 1000 | 0) & 0xffff); this.lv = lv; this.goal = R.closed ? R.L * (ev.laps + 1) : R.L - 260; this.start = R.closed ? R.L : 66; this.state = 'grid'; this.t = 0; this.ct = 0; this.lapT = 0; this.laps = []; this.score = 0; this.fin = null; this.track = new Track(R); this.path = g.art.route(R); this.wrong = 0; this.off = 0; this.pos = ev.cars; this.riv = [];
    if (net) this.meet(net, rnd); else {
    const n = ev.kind === 'race' ? ev.cars - 1 : 0, order = NAMES.map(v => [rnd(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]), kinds = CARS.filter(c => !c.drift && c.id !== me.spec.id).map(c => [rnd() + (c.body ? 0 : .35), c.id]).sort((a, b) => a[0] - b[0]).map(c => c[1]).slice(0, g.lite ? 3 : 99), ps = PAINTS.filter(p => p !== g.look().paint).map(v => [rnd(), v]).sort((a, b) => a[0] - b[0]).map(v => v[1]);
    for (let i = 0; i < n; i++) { // rivals are tuned to the player's power-to-weight and grip so any car can race
      const kind = kinds[i % kinds.length], base = CARS.find(c => c.id === kind), k = lerp(1.02, .94, i / Math.max(1, n - 1)), spec = { ...base, power: me.spec.power / me.spec.mass * base.mass * k, mu: lerp(base.mu, me.spec.mu, .75) }, car = new Vehicle(g.w, spec); this.place(car, i); const drv = new Driver(car, R, clamp(lv.skill + .12 - i * .03 + (rnd() - .5) * .06, .2, 1), rnd() * 10); drv.hint = this.R.idx(Math.round(this.slot(i) / this.R.ds)); drv.last = this.slot(i); const view = g.G.make(spec, { paint: ps[i % ps.length], accent: ps[(i + 5) % ps.length], livery: rnd() * 4 | 0, num: i % 4 }); this.riv.push({ car, drv, view, name: order[i], t: 0 }); }
    this.seat(me, n); } g.snapView(); this.v = R.speeds(me.spec.mu * 9.81 * .72, me.spec.mu * 9.81 * .64, 98); const b = g.store.save.best[ev.id]; this.best = net ? null : b || null; this.splits = []; for (const c of this.cars()) { c.input.brake = 1; c.input.throttle = 0; c.input.hand = 1; for (let i = 0; i < 30; i++) c.step(1 / 60, 3); }
  }
  seat(me, n) { this.place(me, n); this.track.hint = this.R.idx(Math.round(this.slot(n) / this.R.ds)); this.track.last = this.slot(n); }
  // a room race: computer rivals in front, people behind them in drawn order. Only the host drives the rivals.
  meet(net, rnd) {
    const g = this.g, O = g.online, me = g.car, R = this.R, nb = net.b.length; net.b.forEach((b, i) => { const base = CARS.find(c => c.id === b[1]) || CARS[0], look = { paint: b[2], accent: b[3], livery: b[4], num: b[5] }; if (O.isHost) { const spec = { ...base, power: me.spec.power / me.spec.mass * base.mass * lerp(1.02, .94, i / Math.max(1, nb - 1)), mu: lerp(base.mu, me.spec.mu, .75) }, car = new Vehicle(g.w, spec); this.place(car, i); const drv = new Driver(car, R, clamp(this.lv.skill + .12 - i * .03, .2, 1), rnd() * 10); drv.hint = R.idx(Math.round(this.slot(i) / R.ds)); drv.last = this.slot(i); this.riv.push({ car, drv, view: g.G.make(spec, look), name: b[0], t: 0, bot: true }); } else { const rem = O.ghost(b[0], base, look); this.place(rem.car, i); this.riv.push({ rem, car: rem.car, view: rem.view, drv: new Ghost(R, this.slot(i)), name: b[0], t: 0 }); } });
    net.g.forEach((id, i) => { const k = nb + i; if (id === O.link.me) { this.seat(me, k); return; } const c = O.cars.get(id); if (c) this.riv.push({ who: c, id, car: c.car, view: c.view, drv: new Ghost(R, this.slot(k)), name: c.name, t: 0 }); });
  }
  // seconds since the start, still counting after the player has finished
  now() { return this.net ? (this.g.online.hostNow() - this.net.at) / 1000 : this.t + (this.state === 'done' ? this.ct : 0); }
  botTimes(z) { if (z[0] !== this.net?.n) return; let i = 1; for (const r of this.riv) if (r.rem) { const t = z[i++]; if (typeof t === 'number' && t > 0 && t < 1e5) { r.drv.done = true; r.t = t; } } }
  botData(b) { const t = b[0]; let i = 1; for (const r of this.riv) if (r.rem && Array.isArray(b[i])) r.rem.push([t, ...b[i++]]); }
  playerLeft(id) { this.riv = this.riv.filter(r => r.id !== id); }
  hostLeft() { for (const r of this.riv) if (r.rem) r.rem.drop(); this.riv = this.riv.filter(r => !r.rem); }
  cars() { return [...this.riv.map(r => r.car), this.g.car]; }
  slot(i) { return this.R.closed ? this.R.L - 14 - i * 9 : 60 - i * 7; } // grid position along the route
  place(c, i) { const R = this.R, s = this.slot(i), k = R.idx(Math.round(s / R.ds)), l = this.ev.cars > 1 ? (i % 2 ? 1 : -1) * 2.1 : 0; c.reset(R.x[k] - R.tz[k] * l, R.z[k] + R.tx[k] * l, Math.atan2(R.tx[k], R.tz[k])); }
  finishPoint() { const R = this.R, i = R.idx(Math.round((R.closed ? 0 : this.goal) / R.ds)); return { x: R.x[i], z: R.z[i], y: R.y[i], tx: R.tx[i], tz: R.tz[i], hw: R.hw[i] }; }
  snap() { return { t: this.t, lapT: this.lapT, laps: [...this.laps], score: this.score, sp: this.splits.length, tr: [this.track.hint, this.track.lap, this.track.last], d: this.riv.map(r => [r.drv.hint, r.drv.lap, r.drv.last, r.drv.off, r.t, r.drv.done]) }; }
  restore(s) { this.t = s.t; this.lapT = s.lapT; this.laps = [...s.laps]; this.score = s.score; this.splits.length = s.sp; [this.track.hint, this.track.lap, this.track.last] = s.tr; s.d.forEach((d, i) => { const r = this.riv[i]; [r.drv.hint, r.drv.lap, r.drv.last, r.drv.off, r.t, r.drv.done] = d; r.drv.stuck = 0; r.drv.hold = false; }); }
  // drives rivals; called before physics
  think(dt) {
    const g = this.g, me = g.car, all = this.cars(); for (const r of this.riv) if (r.rem || r.who) { if (r.rem) r.rem.step(dt); if (this.state === 'run' || this.state === 'done') { r.drv.tr.update(r.car.pos[0], r.car.pos[2]); const over = r.drv.progress() >= this.goal; if (over && !r.over) r.over = this.now(); const f = r.who?.fin; if (!r.drv.done && (f ? f[0] === this.net.n : over && this.now() - r.over > 3)) { r.drv.done = true; r.t = f && f[0] === this.net.n ? f[1] : r.over; } } } if (this.state === 'grid' || this.state === 'count') { for (const r of this.riv) { r.car.input.throttle = 0; r.car.input.brake = 1; r.car.input.hand = 1; } return; }
    const mp = this.track.progress(); for (const r of this.riv) { if (r.rem || r.who) continue; const gap = r.drv.progress() - mp, k = this.lv.pace * (1 - clamp(gap / 2600, -.055, .07)); r.drv.update(dt, all, me, k); const left = this.R.L - r.drv.last; if (r.drv.done && !this.R.closed && left < 130) { r.drv.hold = true; r.car.input.throttle = 0; r.car.input.brake = 1; } if (!r.drv.done && r.drv.progress() >= this.goal) { r.drv.done = true; r.t = this.now(); if (this.net) g.online.botsDone(this); } }
  }
  update(dt) {
    const g = this.g, H = g.hud, me = g.car, R = this.R; if (this.net && (this.state === 'grid' || this.state === 'count')) { this.ct = Math.max(0, 2.85 - (this.net.at - g.online.hostNow()) / 1000); if (this.state === 'grid') { if (this.ct <= 0) return; this.state = 'count'; this.n = 4; g.rig.snap(me); } } else if (this.state === 'grid') { this.ct += dt; if (this.ct > 5.2 || (this.ct > .6 && g.input.nav.ok)) { this.state = 'count'; this.ct = 0; this.n = 4; g.rig.snap(me); } return; }
    if (this.state === 'count') { if (!this.net) this.ct += dt; const n = 3 - Math.floor(this.ct / .95); if (n !== this.n) { this.n = n; if (n > 0) { H.big(String(n), 'n', .85); g.snd.ui('count'); g.input.rumble(.3, .3, 0, 0, 120); } else { H.big('Go', 'g', .9); g.snd.ui('go'); g.input.rumble(.9, .6, .4, .4, 260); this.state = 'run'; for (const c of this.cars()) { c.input.brake = c.input.hand = 0; } this.t = 0; this.lapT = 0; } } return; }
    const o = this.track.update(me.pos[0], me.pos[2]), p = this.track.progress(); if (this.state === 'run') {
      const td = this.net ? Math.max(0, (g.online.hostNow() - this.net.at) / 1000 - this.t) : dt; this.t += td; this.lapT += td; const rt = me.R[2] * R.tx[o.i] + me.R[8] * R.tz[o.i]; this.wrong = me.speed > 4 && rt < -.4 && me.vz > 0 ? this.wrong + dt : 0; this.off = o.d > 34 ? this.off + dt : 0; H.msg(this.wrong > 1.2 ? 'Wrong way' : this.off > .8 ? 'Off the route' : ''); if (this.off > 4) { g.recover(); this.off = 0; }
      if (R.closed && this.track.lap > this.laps.length + 1) { const t = this.lapT; this.laps.push(t); this.lapT = 0; if (this.laps.length < this.ev.laps) { const b = Math.min(...this.laps.slice(0, -1), Infinity); H.toast(`Lap ${this.laps.length}  ${clock(t)}`, t < b && isFinite(b) ? 'Fastest lap' : this.laps.length === this.ev.laps - 1 ? 'Final lap' : '', '', 2.6); g.snd.ui('good'); } }
      const q = Math.floor((p - (R.closed ? R.L : this.start)) / 250); if (q > this.splits.length - 1 && q >= 0) { this.splits.push(this.t); const b = this.best?.splits?.[q]; if (this.ev.kind === 'time' && b && q > 0) { const d = this.t - b; H.toast((d < 0 ? '−' : '+') + Math.abs(d).toFixed(2), d < 0 ? 'Ahead of your best' : 'Behind your best', d < 0 ? 'good' : 'bad', 1.5); } }
      if (this.ev.kind === 'drift') { const b = Math.abs(me.beta); if (b > .18 && b < 1.7 && me.speed > 7 && me.grounded > 2 && o.d < R.hw[o.i] + 1) this.score += dt * me.speed * Math.min(b * 57.3, 65) * .5; }
      this.rank(p); if (p >= this.goal) this.flag();
    } else if (this.state === 'done') { this.ct += dt; this.rank(p); if (this.ct > 4.2 && !this.shown) { this.shown = true; g.showResults(this); } }
  }
  rank(p) { if (this.fin?.pos) { this.pos = this.fin.pos; return; } let k = 1; for (const r of this.riv) if (r.drv.done || r.drv.progress() > p) k++; if (this.state === 'run' && this.pos !== k) { if (k < this.pos && this.t > 6) this.g.skill('Pass', 300); this.pos = k; } }
  flag() {
    const g = this.g, ev = this.ev, S = g.store.save, old = S.best[ev.id]; this.state = 'done'; this.ct = 0; this.fin = { pos: this.pos, t: this.t, score: Math.round(this.score) }; const med = ev.kind === 'race' ? this.pos : ev.kind === 'time' ? (this.t < 64 ? 1 : this.t < 71 ? 2 : this.t < 82 ? 3 : 4) : (this.score > 11000 ? 1 : this.score > 6500 ? 2 : this.score > 3000 ? 3 : 4); this.fin.medal = med; const better = !old || (ev.kind === 'drift' ? this.score > old.score : this.t < old.t); this.fin.record = better && !!old; if (this.net) { this.fin.record = false; g.online.finished(this.t); } else S.best[ev.id] = better ? { t: this.t, score: Math.round(this.score), pos: Math.min(med, old?.pos ?? 9), splits: ev.kind === 'time' ? this.splits.slice(0, 90) : undefined } : { ...old, pos: Math.min(old.pos, med) }; this.fin.xp = Math.round(([2000, 1500, 1200][med - 1] ?? 700) * (1 + g.store.set.difficulty * .2)); g.addXP(this.fin.xp, true);
    g.hud.msg(''); g.hud.big(ev.kind === 'race' ? `${ord(this.pos)} place` : ev.kind === 'time' ? clock(this.t) : `${Math.round(this.score).toLocaleString('en')} pts`, 'f', 3.6); g.snd.ui(med < 4 ? 'win' : 'good'); if (med < 4) g.celebrate(this.finishPoint()); const d = this.auto = new Driver(g.car, this.R, .6, 1); d.hint = this.track.hint; d.lap = this.track.lap; d.last = this.track.last; d.done = true; g.rig.oa = g.car.yaw + 2.2; g.rig.oh = 1.3;
  }
  // the player's car drives itself after the flag
  coast(dt) { this.auto.update(dt, this.cars(), null, .8); if (!this.R.closed && this.R.L - this.auto.last < 130) { this.auto.hold = true; this.g.car.input.throttle = 0; this.g.car.input.brake = 1; } }
  // room races: real times as they come in, null while somebody is still driving
  roomTable() { return [{ name: this.g.online.name, car: this.g.car.spec.name, t: this.fin.t, me: true }, ...this.riv.map(r => ({ name: r.name, car: r.car.spec.name, t: r.drv.done ? r.t : null, p: r.drv.progress(), bot: !r.who }))].sort((a, b) => (a.t ?? 1e6 - (a.p || 0) / 1e3) - (b.t ?? 1e6 - (b.p || 0) / 1e3)); }
  table() { if (this.net) return this.roomTable(); const all = [{ name: 'You', car: this.g.car.spec.name, t: this.fin.t, me: true }], v = (this.goal - this.start) / this.fin.t; for (const r of this.riv) { const left = this.goal - r.drv.progress(); all.push({ name: r.name, car: r.car.spec.name, t: r.drv.done ? r.t : Math.max(this.fin.t + .4, this.t + 0 + left / v + (this.ct || 0)) }); } return all.sort((a, b) => a.t - b.t); }
  board() { const p = this.track.progress(), L = [{ n: 'You', p, me: true }, ...this.riv.map(r => ({ n: r.name, p: r.drv.progress(), c: r.car }))].sort((a, b) => b.p - a.p), v = Math.max(14, this.g.car.speed); return L.map((e, i) => ({ ...e, i: i + 1, gap: e.me ? '' : (e.p > p ? '−' : '+') + (Math.abs(e.p - p) / v).toFixed(1) })); }
  end() { for (const r of this.riv) if (!r.who) this.g.G.drop(r.view); this.riv = []; this.g.hud.msg(''); }
}

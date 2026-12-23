// AI driver: follows the racing line of a Route with a look-ahead steering law, brakes to a
// precomputed speed profile, moves off-line to pass, and recovers when stuck.
import { clamp, lerp, wrapPi } from './noise.js';

export class Driver {
  constructor(car, route, skill, seed) { this.car = car; this.route = route; this.skill = skill; this.seed = seed; this.o = {}; this.hint = -1; this.off = 0; this.want = 0; this.lap = 0; this.last = 0; this.dist = 0; this.stuck = 0; this.done = false; const g = car.spec.mu * 9.81; this.v = route.speeds(g * lerp(.50, .74, skill) * (car.spec.drift ? .92 : 1), g * lerp(.46, .66, skill), car.spec.cla > 2 ? 92 : 86); }
  progress() { return this.lap * this.route.L + this.last; }
  update(dt, cars, player, pace = 1) {
    const c = this.car, R = this.route, p = c.pos, o = R.locate(p[0], p[2], this.hint, this.o); if (this.hint >= 0 && R.closed) { const d = o.s - this.last; if (d < -R.L / 2) this.lap++; else if (d > R.L / 2) this.lap--; } this.hint = o.i; this.last = o.s;
    const v = Math.max(0, c.vz), la = 5 + v * .42, i1 = R.idx(o.i + Math.round(la / R.ds)), i2 = R.idx(o.i + Math.round((la * 1.9) / R.ds));
    // traffic: look ahead for slower cars and pick a side
    let slow = 99, want = 0; const fx = c.R[2], fz = c.R[8]; for (const q of cars) { if (q === c) continue; const dx = q.pos[0] - p[0], dz = q.pos[2] - p[2], f = dx * fx + dz * fz, l = dx * -fz + dz * fx; if (f > -3.5 && f < 8 + v * .75 && Math.abs(l) < 2.7) { const cl = v - (q.vel[0] * fx + q.vel[2] * fz); if (cl > -1.5 || f < 7) { const room = R.hw[o.i] - 1.6; const side = (o.lat + l > 0) ? -1 : 1; want = clamp(o.lat + l + side * 3.0, -room, room) - R.off[i1]; if (Math.abs(l) < 1.9 && f > 2 && f < 5 + cl * 1.1) slow = Math.min(slow, v - cl - .5); } } }
    this.want = want; this.off += clamp(want - this.off, -3.4 * dt, 3.4 * dt); const wob = Math.sin(performance.now() * .0004 + this.seed * 9) * (1 - this.skill) * .8;
    const lat = clamp(R.off[i1] + this.off + wob, -R.hw[i1] + 1.5, R.hw[i1] - 1.5), tx = R.x[i1] - R.tz[i1] * lat, tz = R.z[i1] + R.tx[i1] * lat, ang = wrapPi(Math.atan2(tx - p[0], tz - p[2]) - c.yaw); // + = target to the left
    const need = Math.atan(2 * c.wb * Math.sin(ang) / la), maxA = Math.min(c.spec.lock, Math.atan(c.wb * c.spec.mu * 9.81 * 1.05 / Math.max(16, v * v)) + .169); let st = -(need * 1.35) / maxA; st += clamp(c.w[1] * .02 * Math.min(v, 30), -.3, .3) * .6; c.input.steer = clamp(st, -1, 1);
    let tv = Math.min(this.v[R.idx(o.i + 1)], this.v[R.idx(o.i + 2 + Math.round(v * .1 / R.ds))]) * pace * (1 - .16 * c.wetness); if (Math.abs(ang) > .5) tv = Math.min(tv, 13); tv = Math.min(tv, Math.max(6, slow)); if (this.done) tv = Math.min(tv, 24); const e = tv - v; let thr = clamp(e * .5 + .25, 0, 1), brk = e < -1.2 ? clamp(-e * .22, 0, 1) : 0; const fsa = Math.max(Math.abs(c.wheels[0].sa), Math.abs(c.wheels[1].sa)); if (fsa > .15 && v > 12) { thr *= clamp(1 - (fsa - .15) * 9, 0, 1); if (fsa > .22) brk = Math.max(brk, .25); } const sl = Math.abs(c.beta); if (sl > .16) thr *= clamp(1 - (sl - .16) * 3, .15, 1); if (brk > 0) thr = 0; c.input.throttle = thr; c.input.brake = brk; c.input.hand = 0;
    // the finish of a point-to-point route has no road to continue on, so stop there
    if (this.done && !R.closed && R.L - this.last < 130) { c.input.throttle = 0; c.input.brake = v > 1.5 ? .8 : 0; c.input.hand = v > 1.5 ? 0 : 1; this.stuck = this.pt = 0; return o; }
    // recovery
    if (v < 2.2 && !this.hold) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt * 2); const upside = c.R[4] < .3; if (this.stuck > 1.6 && this.stuck < 3.2 && !upside) { c.input.throttle = 0; c.input.brake = 1; c.input.steer *= -1; } if (this.stuck > 4.2 || (upside && this.stuck > 1.2) || o.d > 45) { this.recover(cars); this.pt = 0; }
    // also give up on a spot when five seconds bring no real progress along the route
    this.pt = (this.pt || 0) + dt; if (this.hold || this.done || this.pt === dt) { this.pt = dt; this.ps = this.progress(); } else if (this.pt > 5) { if (this.progress() - this.ps < 30) this.recover(cars); this.pt = 0; }
    return o;
  }
  recover(cars) { const R = this.route; for (let k = 0; k < 12; k++) { const i = R.idx(this.hint - k * 2), x = R.x[i], z = R.z[i]; if (cars.every(q => q === this.car || Math.hypot(q.pos[0] - x, q.pos[2] - z) > 7)) { this.car.reset(x, z, Math.atan2(R.tx[i], R.tz[i]), 9); break; } } this.stuck = 0; this.off = 0; }
}

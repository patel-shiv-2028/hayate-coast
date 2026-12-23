// Vehicle dynamics: rigid body on four raycast suspension struts, combined-slip tyres with
// implicit wheel spin, engine/gearbox/differentials, aero, driver assists and impacts.
// No rendering dependencies. Local axes: +X left, +Y up, +Z forward.
import { clamp, lerp, smooth } from './noise.js';
import { BODIES } from './bodies.js';

export const G = 9.81;
export const CARS = [
  { id: 'gt', name: 'Hayate GT', tag: 'Grand tourer', cls: 'S1', drive: 'AWD', blurb: 'Balanced all-wheel drive. The easiest car to go fast in.', mass: 1390, power: 455, redline: 8200, split: .36, mu: 1.36, cda: .60, cla: 1.0, front: .45, ride: 0, lock: .62, gears: [3.35, 2.24, 1.66, 1.29, 1.04, .86, .72], final: 3.75, stiff: 1, wing: 0, paint: 0xb5121b, accent: 0x0b0c0f, livery: 0, stats: [8.2, 8.0, 8.4, 5.2] },
  { id: 'rs', name: 'Hayate RS-T', tag: 'Track weapon', cls: 'S2', drive: 'RWD', blurb: 'Stripped, winged, 720 hp to the rear axle. Rewards smooth hands.', mass: 1210, power: 535, redline: 9000, split: 0, mu: 1.5, cda: .68, cla: 2.7, front: .43, ride: -.025, lock: .58, gears: [3.0, 2.16, 1.66, 1.33, 1.1, .93, .8], final: 3.7, stiff: 1.35, wing: 2, paint: 0xf2f3f5, accent: 0xd3122a, livery: 1, num: 1, metal: .05, rim: [.05, .05, .055], stats: [9.2, 9.4, 8.8, 3.0] },
  { id: 'dr', name: 'Kaze Drift Spec', tag: 'Sideways machine', cls: 'A', drive: 'RWD', blurb: 'Big steering lock and a loose rear end. Built to hang the tail out.', mass: 1280, power: 415, redline: 8400, split: 0, drift: 1, mu: 1.2, cda: .60, cla: .7, front: .48, ride: -.03, lock: .95, gears: [3.4, 2.4, 1.82, 1.44, 1.18, .98], final: 3.9, stiff: 1.15, wing: 1, rear: .93, paint: 0x2b1d8f, accent: 0xe8e8ee, livery: 2, num: 2, rim: [.72, .70, .66], stats: [7.4, 6.6, 7.2, 4.4] },
  { id: 'ra', name: 'Yama Rally', tag: 'Goes anywhere', cls: 'A', drive: 'AWD', blurb: 'Lifted suspension and chunky tyres. Grass and gravel barely slow it.', mass: 1330, power: 390, redline: 7800, split: .45, mu: 1.24, cda: .72, cla: .6, front: .46, ride: .085, lock: .7, gears: [3.5, 2.42, 1.82, 1.42, 1.14, .92], final: 4.0, stiff: .72, wing: 1, off: 1.42, paint: 0x1f6f4a, accent: 0xf0c419, livery: 3, num: 3, rim: [.85, .85, .83], stats: [6.8, 7.0, 7.4, 9.6] },
  // modelled bodies, see tools/cars
  { id: 'rsr', body: 'rsr', voice: 'flat6', name: 'Zuffen RS Neun', tag: 'Rear-engined racer', cls: 'S2', drive: 'RWD', blurb: 'A 9,000 rpm flat six hung behind the back axle and a wing taller than the roof. Glued down in fast corners.', mass: 1450, power: 386, redline: 9000, split: 0, mu: 1.56, cda: .74, cla: 3.3, front: .41, ride: -.01, lock: .60, gears: [3.75, 2.38, 1.72, 1.34, 1.11, .96, .84], final: 4.19, stiff: 1.4, paint: 0x3f8f1c, accent: 0x111317, rim: [.42, .42, .44], metal: .12, stats: [8.0, 9.8, 8.4, 2.6] },
  { id: 'toro', body: 'toro', voice: 'v12a', name: 'Toro Relámpago', tag: 'V12 wedge', cls: 'S2', drive: 'AWD', blurb: 'Twelve cylinders behind your ears, four-wheel drive and a wing that never sits still.', mass: 1625, power: 566, redline: 8700, split: .36, mu: 1.48, cda: .70, cla: 2.3, front: .43, ride: -.01, lock: .60, gears: [3.91, 2.44, 1.81, 1.46, 1.19, .97, .82], final: 3.42, stiff: 1.3, paint: 0xd86a00, accent: 0x111317, rim: [.10, .10, .11], metal: .5, stats: [9.3, 8.8, 9.2, 3.2] },
  { id: 'cav', body: 'cav', voice: 'v12b', name: 'Cavallo Dodici', tag: 'Front-engined V12', cls: 'S2', drive: 'RWD', blurb: 'An 830 hp V12 under a bonnet that goes on for ever. Spins to 9,500 and wants to dance.', mass: 1560, power: 610, redline: 9500, split: 0, mu: 1.42, cda: .72, cla: 1.7, front: .48, ride: -.01, lock: .64, gears: [3.08, 2.19, 1.63, 1.29, 1.03, .84, .70], final: 4.7, stiff: 1.2, paint: 0xa80f0f, accent: 0x111317, rim: [.55, .55, .57], metal: .45, stats: [9.4, 8.2, 8.9, 3.6] },
  { id: 'klassik', body: 'klassik', voice: 'flat6', name: 'Zuffen Klassik Wide', tag: 'Air-cooled legend', cls: 'A', drive: 'RWD', blurb: 'Cut arches, deep dish wheels and a whale tail. Lift off in a corner and it bites.', mass: 1180, power: 345, redline: 7800, split: 0, mu: 1.30, cda: .72, cla: 1.0, front: .40, ride: -.02, lock: .72, gears: [3.18, 2.0, 1.48, 1.16, .94, .78], final: 3.9, stiff: 1.25, paint: 0xc9b48a, accent: 0x2a1a10, rim: [.62, .55, .38], metal: .05, stats: [6.9, 7.4, 7.6, 3.8] },
  { id: 'tormenta', body: 'tormenta', voice: 'v10', name: 'Toro Tormenta', tag: 'V10 track special', cls: 'S2', drive: 'RWD', blurb: 'Racing car with number plates. A screaming V10, a roof snorkel and more wing than sense.', mass: 1390, power: 477, redline: 8500, split: 0, mu: 1.54, cda: .74, cla: 2.9, front: .42, ride: -.01, lock: .60, gears: [3.13, 2.18, 1.65, 1.31, 1.09, .93, .80], final: 4.1, stiff: 1.4, paint: 0x2a86d8, accent: 0xff5a1f, rim: [.08, .08, .09], metal: .3, stats: [8.6, 9.6, 8.6, 2.8] },
  { id: 'quaranta', body: 'quaranta', voice: 'v8f', name: 'Cavallo Quaranta', tag: 'Twin-turbo icon', cls: 'S1', drive: 'RWD', blurb: 'No radio, no carpets, two big turbos. Nothing happens, then everything happens.', mass: 1180, power: 395, redline: 7750, split: 0, mu: 1.34, cda: .62, cla: 1.5, front: .42, ride: -.01, lock: .62, gears: [2.77, 1.98, 1.52, 1.19, .96], final: 3.25, stiff: 1.15, paint: 0xb80d0d, accent: 0x101114, rim: [.58, .58, .60], metal: .02, stats: [8.4, 7.8, 8.2, 3.4] },
  { id: 'raijin', body: 'raijin', voice: 'ev', name: 'Raijin E9', tag: 'Electric hypercar', cls: 'X', drive: 'AWD', blurb: 'Four motors, 1,900 hp and no gears to wait for. The scenery arrives without warning.', mass: 1980, power: 1150, redline: 16000, split: .42, mu: 1.50, cda: .66, cla: 1.9, front: .47, ride: -.01, lock: .60, gears: [2.7, 1.25], final: 5.2, stiff: 1.3, ev: 1, paint: 0xe9ebee, accent: 0x0c1418, rim: [.30, .31, .33], metal: .35, stats: [10, 8.8, 10, 3.0] },
  { id: 'kuroba', body: 'kuroba', voice: 'w16', name: 'Kuroba Sixteen', tag: 'Sixteen cylinders', cls: 'X', drive: 'AWD', blurb: 'Quad turbos, sixteen cylinders, leather everywhere. Built for one thing: the horizon.', mass: 1980, power: 1140, redline: 7100, split: .40, mu: 1.46, cda: .90, cla: 1.4, front: .44, ride: 0, lock: .60, gears: [3.6, 2.35, 1.72, 1.32, 1.05, .84, .68], final: 2.9, stiff: 1.15, paint: 0x1d3f78, accent: 0x14161a, rim: [.60, .60, .63], metal: .7, stats: [10, 7.6, 9.6, 3.2] },
  { id: 'tengu', body: 'tengu', voice: 'v12b', name: 'Tengu Zero', tag: 'Track only', cls: 'X', drive: 'RWD', blurb: 'Not road legal anywhere, ours included. Presses itself into the tarmac harder the faster it goes.', mass: 1050, power: 745, redline: 11000, split: 0, mu: 1.62, cda: .86, cla: 4.6, front: .44, ride: -.03, lock: .56, gears: [2.9, 2.12, 1.66, 1.35, 1.12, .95, .82], final: 4.7, stiff: 1.6, cg: .36, paint: 0xdfe2e6, accent: 0xc4141c, rim: [.06, .06, .065], metal: .15, stats: [9.6, 10, 9.5, 1.8] },
];
const SURF_MU = [1, .74, .6, .52, .72], SURF_DRAG = [0, .9, 1.7, 4.2, .8], SURF_ROUGH = [0, .012, .02, .012, .035];
const OLD = { zF: 1.486, zR: -1.314, rF: .384, rR: .384, xF: .985, xR: .985 }; // the four original cars share one body
// smooth tyre curve: linear rise, peak of 1 at rho=1, falling to a plateau when sliding
const shape = (r, tail) => r < 1 ? r * (1.5 - .5 * r * r) : tail + (1 - tail) / (1 + (r - 1) * (r - 1) * .9 + (r - 1) * .25);
const torqueShape = x => clamp(.42 + 1.55 * x - 1.02 * x * x, .2, 1.02); // x = rpm / redline

export class Vehicle {
  constructor(world, spec) {
    this.world = world; this.pos = [0, 0, 0]; this.vel = [0, 0, 0]; this.q = [0, 0, 0, 1]; this.w = [0, 0, 0]; this.R = new Float64Array(9);
    this.wheels = [0, 1, 2, 3].map(i => ({ x: 0, z: 0, r: .384, omega: 0, rot: 0, comp: .1, steer: 0, fz: 0, slip: 0, sr: 0, sa: 0, on: false, surf: 0, gy: 0, nx: 0, ny: 1, nz: 0, gx: 0, gz: 0, cx: 0, cy: 0, cz: 0, load: 0, vis: 0, wet: 0, road: null }));
    this.input = { steer: 0, throttle: 0, brake: 0, hand: 0, up: false, down: false };
    this.assist = { abs: true, tcs: 1, esc: .35, steer: .55, auto: true, line: true }; this.wetness = 0; this.setSpec(spec || CARS[0]); this.impacts = []; this.reset(0, 0, 0);
  }
  setSpec(s) {
    this.spec = s; const m = this.m = s.mass; this.invM = 1 / m; this.I = [m * 1.42, m * 1.62, m * .40]; const g = this.geo = BODIES[s.body] || OLD; this.wb = g.zF - g.zR; this.rad = [g.rF, g.rF, g.rR, g.rR]; this.cgY = s.cg ?? .43; this.cgZ = g.zR + this.wb * s.front; this.rest = .20; this.hp = this.rad.map(r => r + this.rest + .02); this.wheels.forEach((w, i) => { w.x = (i & 1 ? -1 : 1) * (i < 2 ? g.xF : g.xR); w.z = i < 2 ? g.zF : g.zR; w.r = this.rad[i]; w.hub = undefined; });
    const wf = 1.9 * s.stiff; this.kF = m * s.front * .5 * (wf * 6.283) ** 2 * 1.25; this.kR = m * (1 - s.front) * .5 * (wf * 1.04 * 6.283) ** 2 * 1.25; this.cF = 2 * .62 * Math.sqrt(this.kF * m * s.front * .5); this.cR = 2 * .62 * Math.sqrt(this.kR * m * (1 - s.front) * .5); this.arbF = this.kF * .42; this.arbR = this.kR * (s.drive === 'RWD' ? .2 : .34);
    // torque peak from power: P = T * w at ~88% of redline
    const wp = s.redline * .88 * Math.PI / 30; this.Tmax = s.power * 1000 / (wp * torqueShape(.88));
    this.statF = m * s.front * .5 * G; this.statR = m * (1 - s.front) * .5 * G; this.L0F = this.hp[0] + s.ride + this.statF / this.kF; this.L0R = this.hp[2] + s.ride + this.statR / this.kR;
  }
  reset(x, z, yaw, speed = 0) {
    const g = this.world.ground(x, z, this._g ||= {}); this.pos = [x + Math.sin(yaw) * this.cgZ, g.y + this.cgY + this.spec.ride, z + Math.cos(yaw) * this.cgZ]; this.vel = [Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed]; this.w = [0, 0, 0];
    // align with the ground normal
    const n = [g.nx, g.ny, g.nz], c = Math.sin(yaw), d = Math.cos(yaw), f = [c, -(n[0] * c + n[2] * d) / n[1], d], l = Math.hypot(...f); for (let i = 0; i < 3; i++) f[i] /= l; const lft = [n[1] * f[2] - n[2] * f[1], n[2] * f[0] - n[0] * f[2], n[0] * f[1] - n[1] * f[0]]; this.setBasis(lft, n, f);
    for (const w of this.wheels) { w.omega = speed / w.r; w.comp = .1; w.slip = 0; w.gtime = 0; } this.gear = 1; this.rpm = 1000; this.shift = 0; this.steer = 0; this.thr = 0; this.sinceQuery = 9; this.air = 0; this.boost = 0; this.stuck = 0; this.impacts.length = 0; this.upd(); this.telemetry();
  }
  setBasis(a, b, c) { // columns: left, up, forward
    const m00 = a[0], m10 = a[1], m20 = a[2], m01 = b[0], m11 = b[1], m21 = b[2], m02 = c[0], m12 = c[1], m22 = c[2], t = m00 + m11 + m22, q = this.q; let s;
    if (t > 0) { s = .5 / Math.sqrt(t + 1); q[3] = .25 / s; q[0] = (m21 - m12) * s; q[1] = (m02 - m20) * s; q[2] = (m10 - m01) * s; } else if (m00 > m11 && m00 > m22) { s = 2 * Math.sqrt(1 + m00 - m11 - m22); q[3] = (m21 - m12) / s; q[0] = .25 * s; q[1] = (m01 + m10) / s; q[2] = (m02 + m20) / s; } else if (m11 > m22) { s = 2 * Math.sqrt(1 + m11 - m00 - m22); q[3] = (m02 - m20) / s; q[0] = (m01 + m10) / s; q[1] = .25 * s; q[2] = (m12 + m21) / s; } else { s = 2 * Math.sqrt(1 + m22 - m00 - m11); q[3] = (m10 - m01) / s; q[0] = (m02 + m20) / s; q[1] = (m12 + m21) / s; q[2] = .25 * s; }
  }
  upd() { const [x, y, z, w] = this.q, R = this.R; R[0] = 1 - 2 * (y * y + z * z); R[3] = 2 * (x * y + z * w); R[6] = 2 * (x * z - y * w); R[1] = 2 * (x * y - z * w); R[4] = 1 - 2 * (x * x + z * z); R[7] = 2 * (y * z + x * w); R[2] = 2 * (x * z + y * w); R[5] = 2 * (y * z - x * w); R[8] = 1 - 2 * (x * x + y * y); }
  get yaw() { return Math.atan2(this.R[2], this.R[8]); }
  // ground-level origin of the visual model
  origin(o = []) { const R = this.R, y = -this.cgY, z = -this.cgZ; o[0] = this.pos[0] + R[1] * y + R[2] * z; o[1] = this.pos[1] + R[4] * y + R[5] * z; o[2] = this.pos[2] + R[7] * y + R[8] * z; return o; }
  telemetry() { const R = this.R, v = this.vel; this.vz = v[0] * R[2] + v[1] * R[5] + v[2] * R[8]; this.vx = v[0] * R[0] + v[1] * R[3] + v[2] * R[6]; this.speed = Math.hypot(v[0], v[1], v[2]); this.kmh = this.speed * 3.6; this.beta = this.speed > 3 ? Math.atan2(this.vx, Math.abs(this.vz)) : 0; }

  /* advance by dt (one rendered frame or less) using n fixed substeps */
  step(dt, n) { const h = dt / n; for (let i = 0; i < n; i++) { this.sub(h, i === 0 || (n > 4 && i % 3 === 0)); } this.upd(); this.telemetry(); }

  gearbox(h, fwdSpeed) {
    const s = this.spec, inp = this.input; if (this.shift > 0) this.shift -= h; this.cool = (this.cool || 0) - h; const max = s.gears.length;
    if (this.assist.auto) {
      if (this.gear > 0 && this.shift <= 0) {
        const grounded = this.wheels[2].on || this.wheels[3].on; const up = s.redline * lerp(.72, .965, clamp(inp.throttle * 1.2, 0, 1)); const slipping = Math.max(this.wheels[2].sr, this.wheels[3].sr) > .25 && this.gear < 3;
        if (this.rpm > up && this.gear < max && grounded && this.cool <= 0 && !(slipping && fwdSpeed < 12)) { this.gear++; this.shift = .11; this.cool = .35; this.event = 'up'; }
        else if (this.gear > 1 && this.cool <= 0) { const lower = fwdSpeed / this.rad[2] * s.gears[this.gear - 2] * s.final * 9.549; const want = s.redline * lerp(.42, .80, clamp(Math.max(inp.throttle, inp.brake) * 1.1, 0, 1)); if (lower < want) { this.gear--; this.shift = .09; this.cool = .22; this.event = 'down'; } }
      }
    } else {
      if (inp.up && this.gear < max && this.shift <= 0) { this.gear = this.gear < 1 ? 1 : this.gear + 1; this.shift = .1; this.event = 'up'; } if (inp.down && this.shift <= 0) { const t = this.gear - 1; if (t >= 1) { const r = fwdSpeed / this.rad[2] * s.gears[t - 1] * s.final * 9.549; if (r < s.redline * 1.04) { this.gear = t; this.shift = .08; this.event = 'down'; } } } inp.up = inp.down = false;
    }
  }

  sub(h, query) {
    this.upd(); const R = this.R, s = this.spec, inp = this.input, p = this.pos, v = this.vel, w = this.w, W = this.wheels; const lx = R[0], ly = R[3], lz = R[6], ux = R[1], uy = R[4], uz = R[7], fx = R[2], fy = R[5], fz = R[8];
    let Fx = 0, Fy = -G * this.m, Fz = 0, Tx = 0, Ty = 0, Tz = 0; const vz = v[0] * fx + v[1] * fy + v[2] * fz, vlat = v[0] * lx + v[1] * ly + v[2] * lz, sp = Math.hypot(v[0], v[1], v[2]);
    // reverse logic: hold brake at standstill to back up
    let thr = inp.throttle, brk = inp.brake; if (this.assist.auto || this.gear < 0) { if (this.gear > 0 && brk > .1 && vz < .8 && thr < .1) { this.gear = -1; } else if (this.gear < 0 && thr > .1 && vz > -1.2) { this.gear = 1; this.shift = 0; } else if (this.gear < 0 && thr > .1) { } } else if (brk > .3 && vz < .5 && thr < .1) this.gear = -1;
    if (this.gear < 0) { const t = thr; thr = brk; brk = t; } this.brakeOut = brk;
    // steering: speed-sensitive lock plus assisted countersteer
    const aPeak = .135, latG = s.mu * G * 1.05 * (1 - .22 * this.wetness), av = Math.max(4, Math.abs(vz)); let maxA = Math.min(s.lock, Math.atan(this.wb * latG / (av * av)) + aPeak * 1.25); const slideA = sp > 6 && vz > 2 ? Math.atan2(vlat, vz) : 0; let target = -inp.steer * maxA; const as = this.assist.steer; if (as > 0 && Math.abs(slideA) > .05) { target += clamp(slideA - Math.sign(slideA) * .05, -.6, .6) * as * (1 - .35 * Math.min(1, Math.abs(inp.steer))); } target = clamp(target, -s.lock, s.lock);
    const rate = lerp(7.5, 4.6, clamp(av / 60, 0, 1)); this.steer += clamp(target - this.steer, -rate * h, rate * h); const ack = this.steer * this.steer * .09 * Math.sign(this.steer); W[0].steer = this.steer + ack * (this.steer > 0 ? 1 : 0) * .6; W[1].steer = this.steer + ack * (this.steer < 0 ? 1 : 0) * .6;
    this.gearbox(h, Math.abs(vz));

    // contacts
    let grounded = 0; for (let i = 0; i < 4; i++) {
      const c = W[i], RAD = c.r, rg = this.hp[i], ax = c.x, ay = rg - this.cgY, az = c.z - this.cgZ; const rx = lx * ax + ux * ay + fx * az, ry = ly * ax + uy * ay + fy * az, rz = lz * ax + uz * ay + fz * az, hx = p[0] + rx, hy = p[1] + ry, hz = p[2] + rz;
      if (query) { const g = this.world.ground(hx - ux * .4, hz - uz * .4, this._g); c.gx = hx; c.gz = hz; c.gy = g.y; c.nx = g.nx; c.ny = g.ny; c.nz = g.nz; c.surf = g.surf; c.road = g.road; const ro = SURF_ROUGH[g.surf]; if (ro) c.gy += ro * (Math.sin(hx * 2.1 + hz * 1.3) + Math.sin(hx * -.9 + hz * 3.7)); }
      const dg = hy - (c.gy - ((hx - c.gx) * c.nx + (hz - c.gz) * c.nz) / c.ny), un = Math.max(.3, ux * c.nx + uy * c.ny + uz * c.nz), dist = dg * c.ny / un, L0 = i < 2 ? this.L0F : this.L0R; const comp = L0 - dist; c.on = comp > 0; c.comp = clamp(comp, -.06, .24); c.hub = c.on ? rg - (dist - RAD) : Math.max((c.hub ?? RAD) - h * 1.5, rg - L0 + RAD - .03);
      if (!c.on) { c.fz = 0; c.fn = 0; continue; } grounded++;
      c.rx = hx - ux * dist - p[0]; c.ry = hy - uy * dist - p[1]; c.rz = hz - uz * dist - p[2]; c.cx = p[0] + c.rx; c.cy = p[1] + c.ry; c.cz = p[2] + c.rz;
      c.vx = v[0] + w[1] * c.rz - w[2] * c.ry; c.vy = v[1] + w[2] * c.rx - w[0] * c.rz; c.vz = v[2] + w[0] * c.ry - w[1] * c.rx; const vn = c.vx * c.nx + c.vy * c.ny + c.vz * c.nz; const F = i < 2; const k = F ? this.kF : this.kR, d = F ? this.cF : this.cR; c.fn = k * comp + (vn < 0 ? -d * vn * .85 : -d * vn * 1.15); if (comp > .2) c.fn += (comp - .2) * k * 7;
    }
    this.grounded = grounded;
    for (let a = 0; a < 4; a += 2) { const L = W[a], Rr = W[a + 1], k = a ? this.arbR : this.arbF, f = k * ((L.on ? L.comp : 0) - (Rr.on ? Rr.comp : 0)); if (L.on) L.fn += f; if (Rr.on) Rr.fn -= f; }

    // engine
    const gr = (this.gear < 0 ? -3.2 : s.gears[this.gear - 1]) * s.final; const wd = s.split * (W[0].omega + W[1].omega) / 2 + (1 - s.split) * (W[2].omega + W[3].omega) / 2; const rw = Math.abs(wd * gr) * 9.549, idle = 950; let rpmT = Math.max(idle, rw); const launch = lerp(idle, s.redline * .56, thr); if (Math.abs(this.gear) === 1 && rw < launch) rpmT = Math.max(rpmT, launch); this.rpm += (rpmT - this.rpm) * Math.min(1, h * (this.shift > 0 ? 26 : 60)); const x = this.rpm / s.redline;
    let Te = 0; if (this.shift <= 0) { const cut = rw > s.redline ? 0 : 1; Te = thr * this.Tmax * torqueShape(x) * cut - (1 - thr) * this.Tmax * .13 * x * (rw > idle ? 1 : 0); this.limiter = rw > s.redline * .995 && thr > .5; } this.boost += ((thr * clamp(x * 1.6 - .25, 0, 1)) - this.boost) * Math.min(1, h * 3); this.load = thr;
    let Tw = Te * gr * .93; if (this.gear < 0) Tw *= .7;
    const mu0 = s.mu * (1 - .23 * this.wetness), engI = .13 * gr * gr;
    // brakes: bias forward, ABS holds slip near the peak
    const Bt0 = brk * this.m * G * 1.32, tail = .80;
    for (let i = 0; i < 4; i++) {
      const c = W[i], RAD = c.r, Bt = Bt0 * RAD, F = i < 2, o = W[i ^ 1]; const share = F ? s.split : 1 - s.split; let T = Tw * share * .5; if (share > 0) T -= clamp((c.omega - o.omega) * (F ? 60 : 130), -900, 900) * Math.min(1, Math.abs(Tw) / 400 + .15);
      let B = Bt * (F ? .33 : .17); let hb = 0; if (!F && inp.hand) { hb = 5200 * inp.hand; T *= 1 - inp.hand; }
      // traction control: cap drive torque near what the tyre can hold; loosen it once the car is deliberately sideways
      if (this.assist.tcs > 0 && share > 0 && this.gear > 0 && c.on && T > 0) { const slide = smooth(.12, .3, Math.abs(slideA)), k = this.assist.tcs > 1 ? 1.0 : lerp(1.05, s.drift ? 2.4 : 1.7, slide), u = clamp(Math.abs(c.sa) / .16, 0, 1); T = Math.min(T, (c.mu || 1) * c.fz * RAD * k * lerp(1, .72, u * (1 - slide)) + 60 + SURF_DRAG[c.surf] * 60); } const Ie = 1.5 + engI * share * .5;
      if (!c.on || c.fn <= 0) { c.fz = 0; c.sr = 0; c.sa = 0; c.slip *= .96; let nw = c.omega + T * h / Ie; const b = (B + hb) * h / Ie; nw = Math.abs(nw) < b ? 0 : nw - Math.sign(nw) * b; c.omega = clamp(nw, -120, 380); c.rot += c.omega * h; continue; }
      const N = Math.min(c.fn, this.m * G * 1.6); c.fz = N; const cs = Math.cos(c.steer), sn = Math.sin(c.steer); let dx = fx * cs + lx * sn, dy = fy * cs + ly * sn, dz = fz * cs + lz * sn; if (!F) { dx = fx; dy = fy; dz = fz; } const dn = dx * c.nx + dy * c.ny + dz * c.nz; dx -= dn * c.nx; dy -= dn * c.ny; dz -= dn * c.nz; const dl = 1 / Math.hypot(dx, dy, dz); dx *= dl; dy *= dl; dz *= dl; const ax = c.ny * dz - c.nz * dy, ay = c.nz * dx - c.nx * dz, az = c.nx * dy - c.ny * dx;
      const vl = c.vx * dx + c.vy * dy + c.vz * dz, vs = c.vx * ax + c.vy * ay + c.vz * az, off = c.surf > 0 ? (s.off || 1) : 1; let mu = mu0 * Math.min(1.04, SURF_MU[c.surf] * off); if (c.surf > 0) mu *= 1 - .1 * this.wetness; if (!F && s.rear) mu *= s.rear; mu *= 1 - .07 * (N / (F ? this.statF : this.statR) - 1); mu = Math.max(.25, mu);
      const k0 = c.surf > 0 ? .17 : .088, a0 = c.surf > 0 ? .21 : aPeak * (F ? 1 : 1.06), den = Math.max(Math.abs(vl), 3.2);
      // brake torque with ABS
      if (this.assist.abs && !hb && B > 0 && Math.abs(vl) > 3) { const sl = (c.omega * RAD - vl) / den * Math.sign(vl); if (sl < -.085) B *= clamp(1 + (sl + .085) * 14, .05, 1); }
      const sa = vs / den / a0; const f = om => { const sr = (om * RAD - vl) / den / k0, r = Math.hypot(sr, sa) + 1e-6; return mu * N * shape(r, tail) * sr / r; };
      const f0 = f(c.omega), e = .4, dF = Math.max(0, (f(c.omega + e) - f0) / e); let om = c.omega + (T - f0 * RAD) * h / (Ie + h * RAD * dF); const b = (B + hb) * h / (Ie + h * RAD * dF * .6); const brakeTo = 0; om = Math.abs(om - brakeTo) < b ? brakeTo : om - Math.sign(om) * b; c.omega = clamp(om, -150, 420); c.rot += c.omega * h;
      const sr = (c.omega * RAD - vl) / den / k0, r = Math.hypot(sr, sa) + 1e-6, fm = mu * N * shape(r, tail) / r; let FL = fm * sr, FS = -fm * sa; if (Math.abs(vl) < 1.2 && !thr) FL = clamp(-vl * this.m * 3, -mu * N, mu * N) * (brk || inp.hand || this.gear > 0 ? 1 : .2);
      c.sr = sr * k0; c.sa = sa * a0; c.slip = r; c.load = N; c.mu = mu; FL -= Math.sign(vl) * Math.min(Math.abs(vl) * 40, N * .012) + SURF_DRAG[c.surf] / off * vl * 16;
      const gx = c.nx * N + dx * FL + ax * FS, gy = c.ny * N + dy * FL + ay * FS, gz = c.nz * N + dz * FL + az * FS; Fx += gx; Fy += gy; Fz += gz; Tx += c.ry * gz - c.rz * gy; Ty += c.rz * gx - c.rx * gz; Tz += c.rx * gy - c.ry * gx;
    }
    // aero
    const q = .5 * 1.2 * sp * (1 - .32 * (this.draft || 0)); Fx -= q * s.cda * v[0]; Fy -= q * s.cda * v[1]; Fz -= q * s.cda * v[2]; const df = .5 * 1.2 * s.cla * vz * vz; if (grounded) { Fx -= ux * df; Fy -= uy * df; Fz -= uz * df; }
    // Stability assist: damp yaw that disagrees with the steering, and in a drift hold the angle inside a catchable window.
    const yr = w[0] * ux + w[1] * uy + w[2] * uz, course = Math.atan2(v[0], v[2]); let cr = course - (this.course ?? course); if (cr > Math.PI) cr -= 2 * Math.PI; if (cr < -Math.PI) cr += 2 * Math.PI; this.course = course; this.cRate = lerp(this.cRate || 0, clamp(cr / h, -3, 3), Math.min(1, h * 14));
    if (this.assist.esc > 0 && grounded > 2 && vz > 5) {
      const ab = Math.abs(slideA), drift = smooth(.13, .3, ab), want = clamp(vz * Math.tan(this.steer) / this.wb, -latG / vz, latG / vz), k = this.assist.esc / .35; let t = clamp((want - yr) * 1.15, -1.6, 1.6) * (1 - drift) * (inp.hand ? 0 : 1);
      const lim = (s.drift ? .82 : .58) * lerp(.75, 1, Math.min(1, Math.abs(inp.steer) + thr * .5)); if (ab > .16) { const over = Math.max(0, ab - lim); t += Math.sign(slideA) * over * 15 - (yr - this.cRate) * (over > 0 ? 3.4 : 1.25) * drift * (inp.hand ? .35 : 1); if (thr < .25 && !inp.hand) t += slideA * 2.4 * drift; }
      t *= this.I[1] * k; Tx += ux * t; Ty += uy * t; Tz += uz * t;
    }
    if (!grounded) { this.air += h; // gentle self-levelling in the air keeps jumps landable
      const t = this.m * 1.1, k = this.m * .5; Tx -= uz * t + w[0] * k; Tz += ux * t - w[2] * k; Ty -= w[1] * this.m * .25; } else if (grounded > 2) this.air = 0;
    // body scraping / roll-over contact
    if (uy < .82 || p[1] - this.cgY < W[0].gy + .3) for (let i = 0; i < 8; i++) { const bx = i & 1 ? .95 : -.95, by = i & 2 ? .72 : -.24, bz = (i & 4 ? 2.05 : -1.75), rx = lx * bx + ux * by + fx * bz, ry = ly * bx + uy * by + fy * bz, rz = lz * bx + uz * by + fz * bz, wx = p[0] + rx, wz = p[2] + rz; const c = W[(i & 4 ? 0 : 2) + (i & 1 ? 0 : 1)], gy = c.gy - ((wx - c.gx) * c.nx + (wz - c.gz) * c.nz) / c.ny, pen = gy - (p[1] + ry); if (pen <= 0) continue; const vx = v[0] + w[1] * rz - w[2] * ry, vy = v[1] + w[2] * rx - w[0] * rz, vzz = v[2] + w[0] * ry - w[1] * rx; const fn = clamp(pen * 95000 - vy * 5200, 0, 60000), vt = Math.hypot(vx, vzz) + .1, ff = Math.min(fn * .45, vt * 3000); const a = -vx / vt * ff, b = -vzz / vt * ff; Fx += a; Fy += fn; Fz += b; Tx += ry * b - rz * fn; Ty += rz * a - rx * b; Tz += rx * fn - ry * a; if (vt > 4 && fn > 4000) this.scrape = Math.min(1, vt / 20); }
    // integrate
    v[0] += Fx * this.invM * h; v[1] += Fy * this.invM * h; v[2] += Fz * this.invM * h; const I = this.I; let a = Tx * lx + Ty * ly + Tz * lz, b = Tx * ux + Ty * uy + Tz * uz, c = Tx * fx + Ty * fy + Tz * fz; a = a / I[0] * h; b = b / I[1] * h; c = c / I[2] * h; w[0] += lx * a + ux * b + fx * c; w[1] += ly * a + uy * b + fy * c; w[2] += lz * a + uz * b + fz * c; const wl = Math.hypot(...w); if (wl > 9) { w[0] *= 9 / wl; w[1] *= 9 / wl; w[2] *= 9 / wl; }
    p[0] += v[0] * h; p[1] += v[1] * h; p[2] += v[2] * h; const Q = this.q, qx = Q[0], qy = Q[1], qz = Q[2], qw = Q[3], hh = h * .5; Q[0] += hh * (w[0] * qw + w[1] * qz - w[2] * qy); Q[1] += hh * (w[1] * qw + w[2] * qx - w[0] * qz); Q[2] += hh * (w[2] * qw + w[0] * qy - w[1] * qx); Q[3] += hh * (-w[0] * qx - w[1] * qy - w[2] * qz); const ql = 1 / Math.hypot(...Q); for (let i = 0; i < 4; i++) Q[i] *= ql;
    if (sp < .35 && !thr && grounded > 2) { const k = Math.exp(-h * 8); v[0] *= k; v[2] *= k; w[1] *= k; }
  }

  // planar impulse at a contact; n points out of the obstacle. Returns closing speed.
  impulse(cx, cz, nx, nz, pen, other, rest = .12, fric = .28) {
    const p = this.pos, v = this.vel, w = this.w, rx = cx - p[0], rz = cz - p[2]; let vx = v[0] + w[1] * rz, vz = v[2] - w[1] * rx; let im = this.invM, iI = 1 / this.I[1], ox = 0, oz = 0, om = 0, oI = 0; if (other) { ox = cx - other.pos[0]; oz = cz - other.pos[2]; vx -= other.vel[0] + other.w[1] * oz; vz -= other.vel[2] - other.w[1] * ox; om = other.invM; oI = 1 / other.I[1]; }
    const share = other ? .5 : 1; p[0] += nx * pen * share; p[2] += nz * pen * share; if (other) { other.pos[0] -= nx * pen * .5; other.pos[2] -= nz * pen * .5; } const vn = vx * nx + vz * nz; if (vn >= 0) return 0; const rn = rz * nx - rx * nz, on = oz * nx - ox * nz, kn = im + om + rn * rn * iI + on * on * oI; const j = -(1 + rest) * vn / kn, tx = -nz, tz = nx, vt = vx * tx + vz * tz, rt = rz * tx - rx * tz, ot = oz * tx - ox * tz, kt = im + om + rt * rt * iI + ot * ot * oI, jt = clamp(-vt / kt, -fric * j, fric * j); const ix = nx * j + tx * jt, iz = nz * j + tz * jt;
    v[0] += ix * im; v[2] += iz * im; w[1] += (rz * ix - rx * iz) * iI; if (other) { other.vel[0] -= ix * om; other.vel[2] -= iz * om; other.w[1] -= (oz * ix - ox * iz) * oI; } this.impacts.push({ x: cx, y: p[1], z: cz, nx, nz, v: -vn, vt, other: !!other }); if (this.impacts.length > 8) this.impacts.shift(); return -vn;
  }
  collide() { // world obstacles as circles, oriented boxes and wall segments
    const col = this.world.colliders; if (!col) return; const R = this.R, p = this.pos, C = col.C, l = col.grid.get(Math.floor(p[0] / C) * 4096 + Math.floor(p[2] / C)); if (!l) return; const rad = .97, py = p[1];
    for (let k = -1; k <= 1; k++) { const off = k * 1.2 + .12; for (let q = 0; q < l.length; q++) { const o = l[q], cx = p[0] + R[2] * off, cz = p[2] + R[8] * off; let nx, nz, d;
      if (o.t === 0) { nx = cx - o.x; nz = cz - o.z; d = Math.hypot(nx, nz); if (d > rad + o.r || d < 1e-4) continue; nx /= d; nz /= d; this.impulse(cx - nx * rad, cz - nz * rad, nx, nz, rad + o.r - d, null, .1, .3); this.hit = o.kind; }
      else if (o.t === 1) { const dx = cx - o.x, dz = cz - o.z, a = dx * o.c + dz * o.s, b = -dx * o.s + dz * o.c; if (Math.abs(a) > o.hx + rad || Math.abs(b) > o.hz + rad) continue; let qa = clamp(a, -o.hx, o.hx), qb = clamp(b, -o.hz, o.hz), ea = a - qa, eb = b - qb; d = Math.hypot(ea, eb); if (d > rad) continue; if (d < 1e-4) { if (o.hx - Math.abs(a) < o.hz - Math.abs(b)) { ea = Math.sign(a) || 1; eb = 0; d = -(o.hx - Math.abs(a)); } else { ea = 0; eb = Math.sign(b) || 1; d = -(o.hz - Math.abs(b)); } } else { ea /= d; eb /= d; } nx = ea * o.c - eb * o.s; nz = ea * o.s + eb * o.c; this.impulse(cx - nx * rad, cz - nz * rad, nx, nz, rad - d, null, .1, .3); this.hit = o.kind; }
      else { if (Math.abs(py - o.y) > 3.4) continue; const ex = o.bx - o.ax, ez = o.bz - o.az, t = clamp(((cx - o.ax) * ex + (cz - o.az) * ez) / (ex * ex + ez * ez), 0, 1); nx = cx - o.ax - ex * t; nz = cz - o.az - ez * t; d = Math.hypot(nx, nz); if (d > rad || d < 1e-4) continue; nx /= d; nz /= d; this.impulse(cx - nx * rad, cz - nz * rad, nx, nz, rad - d, null, .08, .12); this.hit = o.kind; } } }
  }
  static pair(a, b) { const dx = a.pos[0] - b.pos[0], dz = a.pos[2] - b.pos[2]; if (dx * dx + dz * dz > 30 || Math.abs(a.pos[1] - b.pos[1]) > 1.6) return; const r = .95; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const ax = a.pos[0] + a.R[2] * i * 1.25, az = a.pos[2] + a.R[8] * i * 1.25, bx = b.pos[0] + b.R[2] * j * 1.25, bz = b.pos[2] + b.R[8] * j * 1.25; let nx = ax - bx, nz = az - bz; const d = Math.hypot(nx, nz); if (d > 2 * r || d < 1e-4) continue; nx /= d; nz /= d; const s = a.impulse(ax - nx * r, az - nz * r, nx, nz, 2 * r - d, b, .18, .2); if (s > 1) { a.hit = b.hit = 'car'; } } }
  // compact snapshots for rewind and ghosts
  save() { return [...this.pos, ...this.vel, ...this.q, ...this.w, this.steer, this.gear, this.rpm, ...this.wheels.map(c => c.omega)]; }
  apply(a) { this.pos = a.slice(0, 3); this.vel = a.slice(3, 6); this.q = a.slice(6, 10); this.w = a.slice(10, 13); this.steer = a[13]; this.gear = a[14]; this.rpm = a[15]; this.wheels.forEach((c, i) => c.omega = a[16 + i]); this.shift = 0; this.course = undefined; this.cRate = 0; this.air = 0; this.upd(); this.telemetry(); }
}

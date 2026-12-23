// Headless checks: performance figures for each car, then full AI races on every event.
import { World } from '../src/world.js';
import { Vehicle, CARS } from '../src/vehicle.js';
import { Driver } from '../src/ai.js';
import { buildEvents } from '../src/events.js';
const w = await new World().build(); const A = w.roads[0]; let fail = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const part = process.argv[2] || 'all'; // all | race | cars: the two halves can run side by side
const flat = { ground: (x, z, o) => Object.assign(o, { y: 0, nx: 0, ny: 1, nz: 0, surf: 0, road: null, lat: 0 }) };
if (part !== 'race') for (const s of CARS) {
  const c = new Vehicle(flat, s); c.reset(0, 0, 0); let t = 0, t100 = 0, t200 = 0; for (; t < 60; t += 1 / 60) { c.input.throttle = 1; c.step(1 / 60, 4); if (!t100 && c.kmh > 100) t100 = t; if (!t200 && c.kmh > 200) t200 = t; } const top = c.kmh; const z0 = c.pos[2];
  c.reset(0, 0, 0, 100 / 3.6); let d = 0; c.input.throttle = 0; c.input.brake = 1; for (let i = 0; i < 600 && c.kmh > 2; i++) c.step(1 / 60, 4); d = c.pos[2];
  c.reset(0, 0, 0, 30); c.input.brake = 0; let g = 0; for (let i = 0; i < 360; i++) { c.input.steer = .9; c.input.throttle = .55; c.step(1 / 60, 4); if (i > 120) g = Math.max(g, Math.abs(c.w[1] * c.speed) / 9.81); }
  ok(t100 > 1.8 && t100 < 5 && top > 240 && top < (s.cls === 'X' ? 470 : 420) && d < 48, `${s.name}: 0-100 ${t100.toFixed(2)}s, 0-200 ${t200.toFixed(2)}s, top ${top.toFixed(0)} km/h, 100-0 in ${d.toFixed(1)} m, ${g.toFixed(2)} g`);
}
{ // settle on a slope and stay put
  const c = new Vehicle(w, CARS[0]), p = A.at(200, 0, {}); c.reset(p.x, p.z, Math.atan2(p.tx, p.tz)); for (let i = 0; i < 300; i++) c.step(1 / 60, 4); const o = c.origin(); const g = w.ground(o[0], o[2], {}); ok(Math.abs(o[1] - g.y) < .06 && c.speed < .1, `rests on the road: origin ${(o[1] - g.y).toFixed(3)} m above, speed ${c.speed.toFixed(3)}`);
}
for (const [n, spd] of [[2, 24], [2, 38], [0, 28], [1, 30], [3, 26]]) { // handbrake entry, hold the slide on the throttle, then let it straighten
  const c = new Vehicle(flat, CARS[n]); c.reset(0, 0, 0, spd); let mb = 0, hold = 0; for (let i = 0; i < 360; i++) { c.input.steer = i < 45 ? 1 : i < 200 ? .3 : 0; c.input.hand = i > 8 && i < 40 ? 1 : 0; c.input.throttle = i > 40 && i < 200 ? .9 : .15; c.step(1 / 60, 4); mb = Math.max(mb, Math.abs(c.beta)); if (i > 60 && i < 200 && Math.abs(c.beta) > .2) hold += 1 / 60; } ok(mb > .3 && mb < 1.25 && Math.abs(c.beta) < .15 && (n !== 2 || hold > 1.2), `${CARS[n].name} drift from ${(spd * 3.6) | 0}: peak ${(mb * 57.3).toFixed(0)} deg, held ${hold.toFixed(1)}s, end ${(c.beta * 57.3).toFixed(0)} deg at ${c.kmh.toFixed(0)} km/h`);
}
globalThis.performance ||= { now: () => Date.now() };
const { events, traps } = buildEvents(w); console.log('traps', traps.map(t => t.name + ' ' + (t.x | 0) + ',' + (t.z | 0)).join(' | '));
if (part !== 'race') for (const s of CARS.slice(4)) { // every modelled car, driven alone on a dry circuit and a wet sprint
  const L = []; let bad = ''; for (const id of ['valley', 'harbour', 'touge']) { const e = events.find(e => e.id === id), R = e.route, c = new Vehicle(w, s), d = new Driver(c, R, .8, 1), s0 = R.closed ? R.L - 14 : 60, k = R.idx(Math.round(s0 / R.ds)); c.reset(R.x[k], R.z[k], Math.atan2(R.tx[k], R.tz[k])); c.wetness = e.wet; let t = 0, off = 0, rec = 0; const r0 = d.recover; d.recover = function (q) { rec++; r0.call(d, q); }; const goal = R.closed ? R.L * 2 : R.L - 260; for (; t < 400 && d.progress() < goal; t += 1 / 60) { const o = d.update(1 / 60, [c], null); if (o.d > R.hw[o.i] + 1.5) off += 1 / 60; c.step(1 / 60, 3); c.collide(); } L.push(`${id} ${t.toFixed(1)}s off ${off.toFixed(1)} rec ${rec}`); if (t >= 400 || rec > 2) bad = id; } ok(!bad, `${s.name}: ${L.join(' | ')}`);
}
if (part !== 'cars') for (const e of events) {
  const R = e.route, n = Math.max(2, Math.min(8, e.cars)), cars = [], drv = []; for (let i = 0; i < n; i++) { const c = new Vehicle(w, CARS[(i * 3 + (e.id === 'touge' ? 4 : 0)) % CARS.length]), s = R.closed ? R.L - 14 - i * 9 : 60 - i * 7, k = R.idx(Math.round(s / R.ds)), l = (i % 2 ? 1 : -1) * 2.1; c.reset(R.x[k] - R.tz[k] * l, R.z[k] + R.tx[k] * l, Math.atan2(R.tx[k], R.tz[k])); c.wetness = e.wet; cars.push(c); drv.push(new Driver(c, R, .55 + .4 * i / n, i)); }
  const fin = new Array(n).fill(0); let t = 0, rec = 0, offT = 0; const orig = Driver.prototype.recover; Driver.prototype.recover = function (c) { rec++; if (process.env.V) console.log('  recover', this.car.pos.map(x => x | 0).join(','), 't', t | 0); orig.call(this, c); }; const wall0 = Date.now(); const start = drv.map(() => 0);
  for (; t < 900 && fin.some(f => !f); t += 1 / 60) { for (let i = 0; i < n; i++) { const o = drv[i].update(1 / 60, cars, null); if (o.d > R.hw[o.i] + 1.5) offT += 1 / 60; const goal = R.closed ? R.L * (e.laps + (R.closed ? 1 : 0)) : R.L - 260; /* same finish line as race.js */ if (!fin[i] && drv[i].progress() >= goal) { fin[i] = t; drv[i].done = true; } } for (const c of cars) { c.step(1 / 60, 3); c.collide(); } for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) Vehicle.pair(cars[i], cars[j]); }
  Driver.prototype.recover = orig; ok(fin.every(f => f) && rec < n * 3, `${e.name}: ${(R.L / 1000).toFixed(2)} km x${e.laps}, best ${Math.min(...fin).toFixed(1)}s worst ${Math.max(...fin).toFixed(1)}s, recoveries ${rec}, off-road ${offT.toFixed(1)}s, sim ${((Date.now() - wall0) / (t * 60)).toFixed(2)} ms/frame`);
}
process.exit(fail ? 1 : 0);

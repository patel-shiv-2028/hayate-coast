// Race and challenge definitions, resolved against the generated road network.
import { Route } from './world.js';

export function buildEvents(w) {
  const [A, B, C] = w.roads, J = w.junctions, jB0 = J.find(j => j.road === 1 && j.end === 0).s, jB1 = J.find(j => j.road === 1 && j.end === 1).s, jC0 = J.find(j => j.road === 2 && j.end === 0).s, jC1 = J.find(j => j.road === 2 && j.end === 1).s;
  const at = (x, z, r = A) => w.nearestOn(r, x, z) * r.ds, fest = at(-1380, 1010); w.festS = fest;
  const L = A.L, defs = [
    { id: 'valley', name: 'Valley Circuit', kind: 'race', laps: 2, closed: true, time: 9.2, wet: 0, cars: 8, legs: [[0, fest, jB0], [1, 0, jC1], [2, C.L, 0], [0, jC0, fest]], blurb: 'Festival straight, harbour front, then the rice valley back to the flag.', mark: [-1380, 1010] },
    { id: 'loop', name: 'Hayate Grand Loop', kind: 'race', laps: 1, closed: true, time: 16.9, wet: 0, cars: 8, legs: [[0, fest, fest]], blurb: 'The full 12 km: town, bridge, headland, mountain pass and tunnel.', mark: [-1560, 1010] },
    { id: 'harbour', name: 'Neon Harbour Sprint', kind: 'race', laps: 1, closed: false, time: 20.6, wet: 1, cars: 8, legs: [[0, at(-820, 1070), at(1890, -980)]], blurb: 'Night, rain, and a wet road through the lit-up harbour.', mark: [-820, 1070] },
    { id: 'touge', name: 'Kazeyama Touge', kind: 'race', laps: 1, closed: false, time: 6.6, wet: 0, cars: 2, legs: [[1, 60, B.L - 60]], blurb: 'One rival, one narrow mountain road, sunrise.', mark: [180, 1000] },
    { id: 'pass', name: 'Summit Descent', kind: 'time', laps: 1, closed: false, time: 14.5, wet: 0, cars: 1, legs: [[0, jB1 + 40, at(-1700, -560)]], blurb: 'Time attack from the summit, through the tunnel and down the west side.', mark: [120, -1480] },
    { id: 'drift', name: 'Blossom Drift Zone', kind: 'drift', laps: 1, closed: false, time: 11, wet: 0, cars: 1, legs: [[0, at(1300, -1180), at(-330, -1560)]], blurb: 'Score as much angle as you can through the cherry-lined hairpins.', mark: [1300, -1180] },
  ];
  for (const d of defs) { Object.defineProperty(d, 'route', { configurable: true, get() { const r = new Route(w, d); Object.defineProperty(d, 'route', { value: r }); return r; } }); d.medals = null; }
  // speed cameras spread around the map
  const traps = [[A, -1000, 1045, 'Festival Mile'], [A, 1575, 610, 'Bay Bridge'], [A, 1890, -900, 'Headland Flat'], [A, -1780, -480, 'West Descent'], [C, -760, -80, 'Tanbo Straight'], [A, 700, 1125, 'Harbour Front']].map(([r, x, z, name], i) => { const s = at(x, z, r), p = r.at(s, 0, {}); return { id: 'trap' + i, name, x: p.x, y: p.y, z: p.z, tx: p.tx, tz: p.tz, hw: p.hw, stars: [160, 210, 260].map(v => v * (r === C ? .92 : 1)) }; });
  return { events: defs, traps };
}

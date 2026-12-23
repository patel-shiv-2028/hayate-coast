// Settings and progress, kept in this browser. Storage can be unavailable (private windows,
// sandboxed frames); the game then simply runs without remembering.
const KEY = 'hayate-coast-1';
export const DEFAULTS = {
  quality: 'auto', dynres: true, blur: .55, fov: 1, shake: 1, units: 'kmh',
  master: .8, sfx: .9, music: .5,
  rumble: 1, deadzone: .08, linear: 1.4, sens: 1, invert: false,
  gearbox: 'auto', abs: true, tcs: 1, esc: 1, steerHelp: 1, line: 'brake', rewind: true, difficulty: 1, clock: 1, weather: 'auto', name: '', tsteer: 'pad', tgas: false,
};
export class Store {
  constructor() {
    this.set = { ...DEFAULTS }; this.save = { car: 'gt', looks: {}, xp: 0, best: {}, traps: {}, daruma: [], chain: 0, km: 0, helped: false }; let o = null;
    try { o = JSON.parse(localStorage.getItem(KEY)); } catch { }
    if (o) { for (const k of Object.keys(DEFAULTS)) if (typeof o.set?.[k] === typeof DEFAULTS[k]) this.set[k] = o.set[k]; if (o.save && typeof o.save === 'object') for (const k of Object.keys(this.save)) if (typeof o.save[k] === typeof this.save[k]) this.save[k] = o.save[k]; }
  }
  write() { clearTimeout(this.t); this.t = setTimeout(() => this.flush(), 400); }
  flush() { try { localStorage.setItem(KEY, JSON.stringify({ set: this.set, save: this.save })); } catch { } }
  reset() { try { localStorage.removeItem(KEY); } catch { } }
  get level() { return Math.floor(Math.sqrt(this.save.xp / 350)) + 1; }
  levelPart() { const l = this.level, a = (l - 1) ** 2 * 350, b = l * l * 350; return (this.save.xp - a) / (b - a); }
}

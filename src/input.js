// Xbox controller through the Gamepad API (with rumble), plus keyboard. Everything is reduced to
// one state object; buttons expose edge-triggered presses.
import { clamp, damp } from './noise.js';
export const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, VIEW: 8, MENU: 9, LS: 10, RS: 11, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const KEYS = { ArrowUp: 'thr', KeyW: 'thr', ArrowDown: 'brk', KeyS: 'brk', ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', Space: 'hand' };
const KBTN = { KeyE: PAD.B, KeyQ: PAD.X, KeyR: PAD.Y, KeyC: PAD.RB, KeyB: PAD.LB, KeyM: PAD.VIEW, Escape: PAD.MENU, KeyP: PAD.UP };
const KDRIVE = { KeyX: PAD.DOWN, KeyL: PAD.LEFT, KeyN: PAD.RIGHT, KeyH: PAD.LS }; // only while driving
export class Input {
  constructor(opt) {
    this.opt = opt; this.keys = new Set(); this.btn = new Array(17).fill(false); this.edge = new Array(17).fill(false); this.kb = { steer: 0, thr: 0, brk: 0 }; this.steer = this.throttle = this.brake = this.hand = 0; this.look = [0, 0]; this.ls = [0, 0]; this.pad = null; this.device = 'keyboard'; this.name = ''; this.nav = { x: 0, y: 0, ok: false, back: false, l: false, r: false, x2: false, y2: false }; this.rep = 0; this.blocked = false; this.rq = []; this.kedge = new Set(); this.lastRumble = 0;
    try { const p = document.permissionsPolicy || document.featurePolicy; if (p && p.features?.().includes('gamepad') && !p.allowsFeature('gamepad')) this.blocked = true; } catch { }
    addEventListener('keydown', e => { if (e.target.closest?.('input,textarea,select')) return; if (!e.repeat) { this.keys.add(e.code); this.kedge.add(e.code); } else if (/^Arrow/.test(e.code)) this.kedge.add(e.code); this.device = 'keyboard'; if (/^(Arrow|Space|Tab)/.test(e.code)) e.preventDefault(); this.onAny?.(); }); addEventListener('keyup', e => this.keys.delete(e.code)); addEventListener('blur', () => this.keys.clear());
    addEventListener('gamepadconnected', e => { this.name = this.nice(e.gamepad.id); this.onPad?.(true, this.name); }); addEventListener('gamepaddisconnected', () => { this.pad = null; this.onPad?.(false, this.name); });
  }
  nice(id) { return /xbox|xinput|045e/i.test(id) ? 'Xbox controller' : /054c|dualsense|dualshock|wireless controller/i.test(id) ? 'PlayStation controller' : (id || 'Controller').replace(/\s*\(.*$/, '').slice(0, 32); }
  read() {
    let list; try { list = navigator.getGamepads?.() || []; } catch { this.blocked = true; list = []; } let best = null, bt = -1; for (const g of list) if (g && g.connected && g.buttons.length >= 6 && g.timestamp >= bt) { best = g; bt = g.timestamp; } return this.pad = best;
  }
  update(dt, menu) {
    const g = this.read(), o = this.opt, dz = (v, d) => { const a = Math.abs(v); return a < d ? 0 : Math.sign(v) * (a - d) / (1 - d); }; const now = new Array(17).fill(false); let ax = [0, 0, 0, 0], lt = 0, rt = 0;
    if (g) {
      const std = g.mapping === 'standard', a = g.axes, b = g.buttons; if (std) { for (let i = 0; i < 17; i++) now[i] = !!b[i]?.pressed; lt = b[6]?.value || 0; rt = b[7]?.value || 0; ax = [a[0] || 0, a[1] || 0, a[2] || 0, a[3] || 0]; } else { // raw layout used by some browsers on Linux and macOS
        const map = [0, 1, 2, 3, 4, 5, -1, -1, 6, 7, 9, 10]; map.forEach((m, i) => { if (m >= 0) now[i] = !!b[m]?.pressed; }); const tr = v => v === undefined || v === 0 && !this._tr ? 0 : (this._tr = 1, (v + 1) / 2); lt = tr(a[2]); rt = tr(a[5]); ax = [a[0] || 0, a[1] || 0, a[3] || 0, a[4] || 0]; if (a.length > 7) { now[14] = a[6] < -.5; now[15] = a[6] > .5; now[12] = a[7] < -.5; now[13] = a[7] > .5; } }
      const act = now.some(Boolean) || Math.abs(ax[0]) + Math.abs(ax[1]) + Math.abs(ax[2]) + Math.abs(ax[3]) > .5 || lt > .2 || rt > .2; if (act) { if (this.device !== 'pad') { this.device = 'pad'; this.name = this.nice(g.id); } this.onAny?.(); }
    }
    for (const [c, i] of Object.entries(KBTN)) if (this.keys.has(c)) now[i] = true; if (!menu) for (const [c, i] of Object.entries(KDRIVE)) if (this.keys.has(c)) now[i] = true; for (let i = 0; i < 17; i++) { this.edge[i] = now[i] && !this.btn[i]; this.btn[i] = now[i]; }
    // keyboard steering ramps so taps are gentle
    const kd = n => { for (const [c, k] of Object.entries(KEYS)) if (k === n && this.keys.has(c)) return 1; return 0; }; const K = this.kb, want = kd('r') - kd('l'); K.steer += clamp(want - K.steer, -dt * (want ? 3.2 : 5.5), dt * (want ? 3.2 : 5.5)); K.thr = damp(K.thr, kd('thr'), 11, dt); K.brk = damp(K.brk, kd('brk'), 11, dt);
    const s = dz(ax[0], o.deadzone ?? .08), e = o.linear ?? 1.4; const ps = Math.sign(s) * Math.abs(s) ** e; this.ls = [dz(ax[0], .2), dz(ax[1], .2)]; this.look = [dz(ax[2], .15), dz(ax[3], .15) * (o.invert ? -1 : 1)];
    if (this.device === 'pad') { this.steer = ps * (o.sens ?? 1); this.throttle = clamp((rt - .04) / .92, 0, 1); this.brake = clamp((lt - .04) / .92, 0, 1); this.hand = now[PAD.A] ? 1 : 0; } else { this.steer = K.steer; this.throttle = K.thr > .02 ? K.thr : 0; this.brake = K.brk > .02 ? K.brk : 0; this.hand = kd('hand'); } this.steer = clamp(this.steer, -1, 1);
    // menu navigation with auto-repeat
    const N = this.nav, kx = (this.kedge.has('ArrowRight') || this.kedge.has('KeyD') ? 1 : 0) - (this.kedge.has('ArrowLeft') || this.kedge.has('KeyA') ? 1 : 0), ky = (this.kedge.has('ArrowDown') || this.kedge.has('KeyS') ? 1 : 0) - (this.kedge.has('ArrowUp') || this.kedge.has('KeyW') ? 1 : 0); let px = (now[15] ? 1 : 0) - (now[14] ? 1 : 0), py = (now[13] ? 1 : 0) - (now[12] && !this.keys.has('KeyP') ? 1 : 0); if (!px && Math.abs(ax[0]) > .55 && Math.abs(ax[0]) > Math.abs(ax[1])) px = Math.sign(ax[0]); if (!py && Math.abs(ax[1]) > .55 && Math.abs(ax[1]) >= Math.abs(ax[0])) py = Math.sign(ax[1]); N.x = N.y = 0; if (px || py) { if (!this._h) { this._h = 1; this.rep = .38; N.x = px; N.y = py; } else if ((this.rep -= dt) < 0) { this.rep = .09; N.x = px; N.y = py; } } else this._h = 0; if (kx || ky) { N.x = kx; N.y = ky; }
    N.ok = this.edge[PAD.A] || this.kedge.has('Enter') || (menu && this.kedge.has('Space')); N.back = this.edge[PAD.B] && !this.keys.has('KeyE') || this.kedge.has('Escape') || this.kedge.has('Backspace'); N.l = this.edge[PAD.LB] || this.kedge.has('KeyQ') && menu; N.r = this.edge[PAD.RB] || this.kedge.has('KeyE') && menu; N.x2 = this.edge[PAD.X] && this.device === 'pad' || this.kedge.has('KeyF'); N.y2 = this.edge[PAD.Y] && this.device === 'pad' || this.kedge.has('KeyT'); this.start = this.kedge.has('KeyF') || (this.device === 'pad' && this.edge[PAD.X]); this.kedge.clear();
  }
  // strong/weak motors 0..1, left/right impulse triggers 0..1
  rumble(strong, weak, lt = 0, rt = 0, ms = 90) {
    if (!this.opt.rumble || this.device !== 'pad' || !this.pad) return; const t = performance.now(); if (t - this.lastRumble < 55) return; const v = this.pad.vibrationActuator; if (!v?.playEffect) return; const k = this.opt.rumble; strong = clamp(strong * k, 0, 1); weak = clamp(weak * k, 0, 1); lt = clamp(lt * k, 0, 1); rt = clamp(rt * k, 0, 1); if (strong + weak + lt + rt < .02) { if (this._on) { this._on = 0; v.reset?.().catch?.(() => { }); } return; } this.lastRumble = t; this._on = 1; const trig = v.effects?.includes('trigger-rumble'), p = { startDelay: 0, duration: ms, strongMagnitude: strong, weakMagnitude: weak }; try { v.playEffect(trig ? 'trigger-rumble' : 'dual-rumble', trig ? { ...p, leftTrigger: lt, rightTrigger: rt } : p)?.catch?.(() => { }); } catch { }
  }
}

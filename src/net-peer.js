// Direct connections for the downloaded game file. The host's browser is the hub: friends connect to
// it with the room code and it passes everyone's data on. A public PeerJS server only introduces them.
import { Peer } from 'peerjs';
import { Link, LinkError, MAX } from './net.js';
const PRE = 'hayate-coast-v2-';
export class PeerLink extends Link {
  open(code, host) {
    this.host = host; this.f = {}; this.dirty = {}; this.last = 0; this.conns = new Map(); const opt = globalThis.__HAYATE_PEER__ || {}; return new Promise((ok, no) => {
      const bad = c => { if (this.ready) return; this.close(); no(new LinkError(c)); }; const t = setTimeout(() => bad('failed'), 20000); const done = () => { this.ready = true; clearTimeout(t); this.beat = setInterval(() => this.check(), 1000); ok(); };
      const p = this.p = host ? new Peer(PRE + code, opt) : new Peer(opt); p.on('error', e => { if (e.type === 'unavailable-id') bad('taken'); else if (e.type === 'peer-unavailable') bad('nobody'); else if (!this.ready) bad(e.type === 'browser-incompatible' ? 'unsupported' : 'failed'); }); p.on('disconnected', () => { if (!this.closed && this.ready) setTimeout(() => { try { if (!this.closed && p.disconnected && !p.destroyed) p.reconnect(); } catch { } }, 3000); });
      if (host) { this.me = 'p0'; let n = 0; p.on('open', done); p.on('connection', c => { c.on('open', () => { if (this.conns.size >= MAX - 1) { c.send({ full: 1 }); setTimeout(() => c.close(), 600); return; } const id = 'p' + ++n, e = { c, id, at: performance.now() }; this.conns.set(id, e); const all = { p0: this.f }; for (const [k, v] of this.peers) all[k] = v; c.send({ you: id, a: all }); c.on('data', m => { e.at = performance.now(); if (m && typeof m.f === 'object') this.merge(id, m.f, true); }); const gone = () => { if (this.conns.delete(id)) { this.peers.delete(id); this.cast({ x: id }); this.onLeft(id); } }; e.gone = gone; c.on('close', gone); c.on('error', gone); }); }); }
      else p.on('open', () => { const c = this.up = p.connect(PRE + code, { reliable: false, serialization: 'json' }); this.at = performance.now(); c.on('data', m => { this.at = performance.now(); if (!m || typeof m !== 'object') return; if (m.full) { bad('full'); return; } if (m.you) { this.me = String(m.you); done(); } if (m.a) for (const [id, f] of Object.entries(m.a)) if (id !== this.me && f && typeof f === 'object') this.merge(id, f); if (m.x && this.peers.delete(m.x)) this.onLeft(m.x); }); c.on('close', () => this.ready ? this.fail() : bad('nobody')); c.on('error', () => this.ready ? this.fail() : bad('failed')); });
    });
  }
  merge(id, f, relay) { const o = this.peers.get(id) || {}; Object.assign(o, f); this.peers.set(id, o); if (relay) { const q = (this.out ||= {})[id] ||= {}; Object.assign(q, f); } if (o.p) this.onData(id, o, f); }
  cast(m) { for (const e of this.conns.values()) if (e.c.open) try { e.c.send(m); } catch { } }
  set(k, v) { this.f[k] = v; this.dirty[k] = v; }
  flush(now, quiet) { if (this.closed || !this.ready || now - this.last < (quiet ? 400 : 45)) return; this.last = now; const d = this.dirty; this.dirty = {}; if (this.host) { const a = this.out || {}; this.out = null; a.p0 = d; for (const e of this.conns.values()) if (e.c.open) { const { [e.id]: _, ...rest } = a; try { e.c.send({ a: rest }); } catch { } } } else if (this.up?.open) try { this.up.send({ f: d }); } catch { } }
  check() { const t = performance.now(); if (this.host) { for (const e of [...this.conns.values()]) if (t - e.at > 12000) { e.gone(); try { e.c.close(); } catch { } } } else if (t - this.at > 12000) this.fail(); if (t - this.last > 900) { this.last = 0; this.flush(t); } }
  advertise() { }
  fail() { if (!this.closed) { this.close(); this.onDown('lost'); } }
  close() { if (this.closed) return; this.closed = true; clearInterval(this.beat); try { this.p?.destroy(); } catch { } }
}

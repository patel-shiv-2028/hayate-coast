// Connections between players. Every player owns one small object of named fields; a link keeps
// everyone's copy up to date. On claude.ai this runs over the page's own live room; the downloaded
// game file connects players directly (see net-peer.js).
const LET = 'BCDFGHJKLMNPQRSTVWXZ';
export const newCode = () => Array.from(crypto.getRandomValues(new Uint32Array(4)), n => LET[n % LET.length]).join('');
export const cleanCode = s => String(s || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
export const MAX = 8;
export class LinkError extends Error { constructor(code) { super(code); this.code = code; } }

export class Link {
  constructor() { this.peers = new Map(); this.me = ''; this.onData = this.onLeft = this.onDown = () => { }; this.closed = false; }
  get size() { return this.peers.size + 1; }
}

export class RoomLink extends Link {
  static async lobby() { if (!window.claude?.use) return null; try { return this._l ||= await window.claude.use('room'); } catch { return null; } }
  // rooms other people have open on this page right now
  static async watch(fn) { const l = await this.lobby(); if (!l) { fn(null); return () => { }; } const list = ps => ps.filter(p => !p.sameTab && p.presence?.open && typeof p.presence.open === 'object').map(p => ({ code: cleanCode(p.presence.open.c), name: p.presence.open.n, n: +p.presence.open.k || 1 })).filter(o => o.code.length === 4).slice(0, 5); return l.onPeers(c => fn(list(c.peers)), () => fn(null)); }
  async open(code, host) {
    const l = this.l = await RoomLink.lobby(); if (!l) throw new LinkError('unavailable'); let r; try { r = this.r = await l.join('hayate-' + code.toLowerCase()); } catch (e) { throw new LinkError(e?.code === 'not_permitted' || e?.code === 'not_granted' ? 'unavailable' : 'failed'); }
    const seen = ps => ps.some(p => !p.sameTab && p.presence?.h); const settle = t => new Promise(ok => { const t0 = performance.now(), k = setInterval(() => { if (seen(r.peers()) || performance.now() - t0 > t) { clearInterval(k); ok(); } }, 80); }); await settle(host ? 900 : 5000); const there = seen(r.peers());
    if (host && there) { await r.leave(); throw new LinkError('taken'); } if (!host && !there) { await r.leave(); throw new LinkError('nobody'); } if (!host && r.peers().filter(p => !p.sameTab).length >= MAX) { await r.leave(); throw new LinkError('full'); }
    this.me = r.peers().find(p => p.sameTab)?.peer || 'me'; this.off = r.onPeers(c => { if (this.closed) return; for (const p of c.peers) if (p.sameTab) this.me = p.peer; for (const p of [...c.joined, ...c.updated]) if (!p.sameTab && p.kind !== 'agent' && p.presence?.p) { this.peers.set(p.peer, p.presence); this.onData(p.peer, p.presence); } for (const p of c.left) if (this.peers.delete(p.peer)) this.onLeft(p.peer); }, () => this.fail()); this.f = {}; this.last = 0;
  }
  set(k, v) { this.f[k] = v; }
  flush(now, quiet) { if (this.closed || now - this.last < (quiet ? 400 : 48)) return; this.last = now; this.r.presence(this.f).catch(() => { }); }
  advertise(o) { this.l?.presence({ open: o }).catch(() => { }); }
  fail() { if (!this.closed) { this.close(); this.onDown('lost'); } }
  close() { if (this.closed) return; this.closed = true; this.off?.(); this.l?.presence({ open: null }).catch(() => { }); this.r?.leave().catch(() => { }); }
}

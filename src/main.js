// Start-up: checks the browser, picks a quality level, loads fonts and shows progress.
import { Store } from './store.js';
import { Game } from './game.js';
const $ = id => document.getElementById(id), bar = $('bar'), msg = $('what');
const fail = (t, d) => { $('load').classList.add('err'); msg.innerHTML = `<b>${t}</b><br>${d}`; bar.parentNode.style.display = 'none'; };

function gpuTier() { // a first guess from the graphics card's name; resolution then adapts by itself
  try { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return null; const e = g.getExtension('WEBGL_debug_renderer_info'), n = String(e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER)); g.getExtension('WEBGL_lose_context')?.loseContext(); const phone = /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 2 && innerWidth < 1100);
    if (/swiftshader|llvmpipe|software|basic render/i.test(n)) return ['low', n, true]; if (phone || /mali|adreno|powervr|intel.*(hd|uhd) graphics|gma|geforce (gt|mx|9\d\dm|8\d\dm)|radeon r[2-7] /i.test(n)) return ['low', n]; if (/rtx [2-9]0[5-9]0|rtx 50|radeon rx (6[6-9]|7|8|9)\d\d\d?|apple m\d (pro|max|ultra)|gtx 1080/i.test(n)) return ['high', n]; if (/apple m[2-9]|gtx 1(66|07|08)|rtx/i.test(n)) return ['high', n]; return ['medium', n]; } catch { return null; }
}
async function fonts() { const E = globalThis.__HAYATE_ASSETS__, list = [['Hud', '500', 'font-500.woff2'], ['Hud', '600', 'font-600.woff2'], ['HudI', '700', 'font-700i.woff2']]; await Promise.allSettled(list.map(async ([f, weight, n]) => { const r = await fetch(E ? E[n] : `assets/${n}`).catch(() => null); let b; if (r?.ok) b = await r.arrayBuffer(); else if (E) { const s = atob(E[n].split(',')[1]); b = Uint8Array.from(s, c => c.charCodeAt(0)).buffer; } else return; document.fonts.add(await new FontFace(f, b, { weight }).load()); })); }

(async () => {
  const tier = gpuTier(); if (!tier) { fail('This browser has no WebGL 2.', 'Update it, or turn on hardware acceleration in its settings, then reload.'); return; }
  const store = new Store(), q = ['low', 'medium', 'high', 'ultra'].includes(store.set.quality) ? store.set.quality : tier[0]; await fonts(); if (tier[2]) $('soft').hidden = false;
  const game = globalThis.game = new Game($('c'), $('hud'), $('ui'), store, q); let shown = 0; const on = (p, t) => { shown = Math.max(shown, p); bar.style.transform = `scaleX(${shown})`; if (t) msg.textContent = t; return new Promise(r => setTimeout(r)); };
  $('c').addEventListener('webglcontextlost', e => { e.preventDefault(); game.dead = true; $('load').classList.remove('gone'); fail('The graphics card stopped responding.', 'Reload the page to carry on. If it happens again, choose a lower quality in Settings.'); });
  try { await game.load(on); } catch (e) { console.error(e); fail('The game could not start.', String(e?.message || e).replace(/[<>&]/g, '')); return; }
  $('load').classList.add('gone'); setTimeout(() => { if (!game.dead) $('load').style.visibility = 'hidden'; }, 700); globalThis.ready = true; game.run();
})();

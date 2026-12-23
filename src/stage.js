// Owns the renderer, the sun with its shadow cascades, the sky and the static world.
import * as THREE from 'three';
import { QUALITY, U, patchChunks, Post } from './gfx.js';
import { Sky } from './sky.js';
import { bakeAll } from './bakes.js';
import { Terrain } from './terrain.js';
import { Builder, worldMaterial } from './build.js';
import { buildRoads, buildRails, buildBridge, buildTunnel } from './roads.js';
import { clamp, lerp, smooth, damp } from './noise.js';

export class Stage {
  constructor(canvas, qname) {
    this.qname = qname; const q = this.q = { ...QUALITY[qname] }; this.canvas = canvas;
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false, alpha: false, preserveDrawingBuffer: false });
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = true; r.setPixelRatio(1); q.aniso = Math.min(q.aniso, r.capabilities.getMaxAnisotropy());
    patchChunks(q); this.scene = new THREE.Scene(); this.scene.fog = new THREE.FogExp2(0, 0); this.scene.matrixWorldAutoUpdate = true; this.cam = new THREE.PerspectiveCamera(60, 1, .12, 17000); this.set = { time: 0, uKey: .16, blur: .55, uFade: 1, uSat: 1.08, uBloom: .05, uVig: .32, uBias: 1 }; this.focus = new THREE.Vector3(); this.scale = 1; this.frame = 0;
  }
  bake() { this.T = bakeAll(this.r, this.q); this.post = new Post(this.r, this.q); this.sky = new Sky(this.r, this.q); this.sky.scene = this.scene; this.scene.add(this.sky.dome); this.lights(); }
  lights() {
    const q = this.q, S = [[15, 1, .03], [72, 1.6, .10], [430, 1.8, .55]]; this.suns = S.map(([h, rad, nb], i) => { const l = new THREE.DirectionalLight(0xffffff, i ? 0 : 1); l.castShadow = true; const s = l.shadow; s.mapSize.set(q.shadow, q.shadow); s.camera.left = s.camera.bottom = -h; s.camera.right = s.camera.top = h; s.camera.near = 1; s.camera.far = i === 2 ? 3400 : 1900; s.radius = rad; s.bias = -[.00006, .00012, .0004][i]; s.normalBias = nb * Math.max(1, 2048 / q.shadow) * (i ? 1.25 : 1); s.camera.updateProjectionMatrix(); this.scene.add(l, l.target); l.userData.h = h; return l; }); this.suns[2].shadow.autoUpdate = false; this._sf = new THREE.Vector3(1e9, 0, 0); this._sd = new THREE.Vector3();
    this.hemi = null;
  }
  // keep cascades centred on what the player looks at, snapped to shadow texels
  aimSun(force) {
    const D = U.uSunDir.value, f = this.focus, q = this.q, fw = this._fw ||= new THREE.Vector3(); this.cam.getWorldDirection(fw); fw.y = 0; fw.normalize(); const M = this._m ||= new THREE.Matrix4(), Mi = this._mi ||= new THREE.Matrix4(), p = this._p ||= new THREE.Vector3(), O = this._o ||= new THREE.Vector3(), up = this._up ||= new THREE.Vector3(0, 1, 0);
    M.lookAt(D, O.set(0, 0, 0), up); Mi.copy(M).invert(); this.suns[0].color.copy(U.uSunCol.value);
    this.suns.forEach((l, i) => { if (i === 2) { const moved = this._sf.distanceTo(f) > 26 || this._sd.distanceTo(D) > .004; if (!moved && !force && this.frame % 240) return; this._sf.copy(f); this._sd.copy(D); l.shadow.needsUpdate = true; } const h = l.userData.h; p.copy(f).addScaledVector(fw, i ? h * .62 : h * .25); const t = 2 * h / q.shadow; p.applyMatrix4(Mi); p.x = Math.round(p.x / t) * t; p.y = Math.round(p.y / t) * t; p.applyMatrix4(M); l.target.position.copy(p); l.position.copy(p).addScaledVector(D, i === 2 ? 1700 : 1500); l.updateMatrixWorld(); l.target.updateMatrixWorld(); });
  }
  world(w, A, atlas) {
    this.w = w; this.A = A; this.terrain = new Terrain(w, this.T, A, this.q); this.scene.add(this.terrain.group); this.scene.add(buildRoads(w, this.T, A, this.q)); this.wmat = worldMaterial(this.T, atlas || this.T.plaster); const B = this.B = new Builder(320); buildRails(w, B); buildBridge(w, B); this.tunnelLamps = []; buildTunnel(w, B, this.tunnelLamps); for (const m of B.meshes(this.wmat)) this.scene.add(m);
  }
  // fog, exposure and ambient follow the hour and the weather
  mood(tun = 0) {
    const s = this.sky, y = s.sun.y, o = s.over, n = s.night, u = U; u.uNight.value = n; const dawn = smooth(.4, .02, Math.abs(y)); u.uFog.value.set(lerp(.000085, .00034, o) * (1 + dawn * 1.1) * (1 + n * .5), lerp(.0042, .0022, o), 0, 1); u.uCloud.value.set(s.off.x * 5.7, s.off.y * 5.7, lerp(.66 - s.cov * .28, .0, o), lerp(.72, 1, o) * (1 - n * .7));
    const wa = this.terrain?.wm.uniforms.uAmb.value; if (wa) { const k = Math.max(y, 0) * .55 + .025; wa.setRGB(.30 * k * (1 + o), .48 * k * (1 + o * .3), .78 * k); wa.r += n * .001; wa.g += n * .0016; wa.b += n * .003; }
    this.set.uKey = lerp(.19, .10, n) * lerp(1, .85, o); this.set.uMin = .028; this.set.uMax = lerp(1.6, 4.2, n) + tun * 1.6; this.set.uBloom = lerp(.045, .085, n); this.set.uSat = lerp(1.06, 1.0, o);
  }
  resize(w, h) { const s = this.q.scale * this.scale; w = Math.max(320, Math.round(w * s)); h = Math.max(180, Math.round(h * s)); if (w === this.pw && h === this.ph) return; this.pw = w; this.ph = h; this.r.setSize(w, h, false); this.post.resize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  render(dt) {
    const s = this.set; this.frame++; s.time += dt; U.uTime.value = s.time; this.cam.updateMatrixWorld(); this.terrain?.update(this.cam, this.q.view, this.focus); this.aimSun(s.cut);
    const p = this._ss ||= new THREE.Vector3(), D = this.sky.sun; p.copy(this.cam.position).addScaledVector(D, 1000).project(this.cam); const f = this._fd ||= new THREE.Vector3(); this.cam.getWorldDirection(f); const fr = f.dot(D); (s.sunUV ||= new THREE.Vector2()).set(p.x * .5 + .5, p.y * .5 + .5); s.rays = fr > .1 && D.y > -.03 ? .11 * smooth(.1, .5, fr) * smooth(1.6, .9, Math.max(Math.abs(p.x), Math.abs(p.y))) * (1 - this.sky.over) * (1 - U.uTunnel.value) : 0;
    this.post.render(this.scene, this.cam, s, dt); s.cut = false;
  }
}

// Static world geometry: a small mesh builder that merges into map cells, and the single
// material that shades all of it (roof tiles, timber, windows with rooms behind them, signs ...).
import * as THREE from 'three';
import { patch, rep } from './gfx.js';
export const K = { PLAIN: 0, ROOF: 1, WOOD: 2, CONCRETE: 3, WINDOW: 4, GLOW: 5, PLASTER: 6, METAL: 7, TOWER: 8, SIGN: 9, STONE: 10, TUNNEL: 11, CLOTH: 12, RED: 13 };
const v = (x, y, z) => new THREE.Vector3(x, y, z);
export class Builder {
  constructor(cell = 256) { this.cell = cell; this.cells = new Map(); this.M = new THREE.Matrix4(); this.R = new THREE.Matrix3(); this.st = { c: [200, 200, 200, 0], m: [200, 0, 0, 0] }; this.key = '0'; this.t = v(); this.t2 = v(); }
  // colour (linear rgb 0..1), roughness, metalness, glow, kind, always lit
  set(c, r = .8, m = 0, g = 0, k = 0, on = 0) { this.st = { c: [Math.sqrt(c[0]) * 255, Math.sqrt(c[1]) * 255, Math.sqrt(c[2]) * 255, on * 255], m: [r * 255, m * 255, g * 255, k] }; return this; }
  place(x, y, z, ry = 0, s = 1) { this.M.makeRotationY(ry).scale(this.t.set(s, s, s)).setPosition(x, y, z); this.R.setFromMatrix4(this.M); this.at(x, z); return this; }
  at(x, z) { this.key = Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell); return this; }
  get b() { let b = this.cells.get(this.key); if (!b) this.cells.set(this.key, b = { p: [], n: [], u: [], c: [], m: [], i: [] }); return b; }
  vert(p, n, uu, uv) { const b = this.b, id = b.p.length / 3, a = this.t.copy(p).applyMatrix4(this.M), q = this.t2.copy(n).applyMatrix3(this.R).normalize(); b.p.push(a.x, a.y, a.z); b.n.push(q.x * 127, q.y * 127, q.z * 127, 0); b.u.push(uu, uv); b.c.push(...this.st.c); b.m.push(...this.st.m); return id; }
  // corners counter-clockwise seen from outside; uv in metres unless given
  quad(a, b, c, d, uv, n) { n ||= v().subVectors(c, a).cross(v().subVectors(d, b)).normalize(); const w = a.distanceTo(b), h = a.distanceTo(d); uv ||= [0, 0, w, 0, w, h, 0, h]; const i = this.vert(a, n, uv[0], uv[1]); this.vert(b, n, uv[2], uv[3]); this.vert(c, n, uv[4], uv[5]); this.vert(d, n, uv[6], uv[7]); this.b.i.push(i, i + 1, i + 2, i, i + 2, i + 3); return this; }
  tri(a, b, c, uv) { const n = v().subVectors(b, a).cross(v().subVectors(c, a)).normalize(); uv ||= [0, 0, 1, 0, .5, 1]; const i = this.vert(a, n, uv[0], uv[1]); this.vert(b, n, uv[2], uv[3]); this.vert(c, n, uv[4], uv[5]); this.b.i.push(i, i + 1, i + 2); return this; }
  // box with its base centre at x,y,z
  box(x, y, z, w, h, d, skip = '') {
    const a = w / 2, e = d / 2, P = (i, j, k) => v(x + i * a, y + j * h, z + k * e);
    if (!skip.includes('f')) this.quad(P(-1, 0, 1), P(1, 0, 1), P(1, 1, 1), P(-1, 1, 1)); if (!skip.includes('b')) this.quad(P(1, 0, -1), P(-1, 0, -1), P(-1, 1, -1), P(1, 1, -1));
    if (!skip.includes('r')) this.quad(P(1, 0, 1), P(1, 0, -1), P(1, 1, -1), P(1, 1, 1)); if (!skip.includes('l')) this.quad(P(-1, 0, -1), P(-1, 0, 1), P(-1, 1, 1), P(-1, 1, -1));
    if (!skip.includes('t')) this.quad(P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1), P(-1, 1, -1)); if (!skip.includes('u')) this.quad(P(-1, 0, -1), P(1, 0, -1), P(1, 0, 1), P(-1, 0, 1)); return this;
  }
  cyl(x, y, z, r0, r1, h, seg = 8, cap = true) {
    const n = v(), p = v(), sl = (r0 - r1) / h; let first; const b = this.b; for (let i = 0; i <= seg; i++) { const a = i / seg * 6.28318, c = Math.cos(a), s = Math.sin(a); n.set(c, sl, s); const id = this.vert(p.set(x + c * r0, y, z + s * r0), n, a * r0, 0); this.vert(p.set(x + c * r1, y + h, z + s * r1), n, a * r0, h); if (!i) first = id; else b.i.push(id - 2, id - 1, id, id - 1, id + 1, id); }
    if (cap) { n.set(0, 1, 0); const c = this.vert(p.set(x, y + h, z), n, 0, 0); for (let i = 0; i <= seg; i++) { const a = i / seg * 6.28318; const id = this.vert(p.set(x + Math.cos(a) * r1, y + h, z + Math.sin(a) * r1), n, Math.cos(a) * r1, Math.sin(a) * r1); if (i) b.i.push(c, id, id - 1); } } return this;
  }
  // round bar through world or local points
  tube(P, r, seg = 6, closed = false) {
    const N = P.length, up = v(0, 1, 0), T = v(), A = v(), B = v(), n = v(), p = v(); let L = 0, prev = 0; const b = this.b, rr = i => Array.isArray(r) ? r[i] : r;
    for (let i = 0; i < N; i++) { const a = P[closed ? (i - 1 + N) % N : Math.max(0, i - 1)], c = P[closed ? (i + 1) % N : Math.min(N - 1, i + 1)]; T.subVectors(c, a).normalize(); if (Math.abs(T.y) > .95) A.set(1, 0, 0); else A.copy(up); B.crossVectors(T, A).normalize(); A.crossVectors(B, T).normalize(); if (i) L += P[i].distanceTo(P[i - 1]); let id; for (let k = 0; k <= seg; k++) { const w = k / seg * 6.28318; n.copy(B).multiplyScalar(Math.cos(w)).addScaledVector(A, Math.sin(w)); id = this.vert(p.copy(P[i]).addScaledVector(n, rr(i)), n, w * rr(i), L); } const st = id - seg; if (i) for (let k = 0; k < seg; k++) b.i.push(prev + k, st + k, prev + k + 1, prev + k + 1, st + k, st + k + 1); prev = st; }
    return this;
  }
  bar(ax, ay, az, bx, by, bz, r, seg = 6) { return this.tube([v(ax, ay, az), v(bx, by, bz)], r, seg); }
  // sweep an open 2D profile [[side, up], ...] along frames {x,y,z,rx,rz} (r = right vector)
  sweep(F, prof, smoothN = false) {
    const b = this.b, p = v(), n = v(); let prev = -1, L = 0; const m = prof.length;
    F.forEach((f, q) => { if (q) L += Math.hypot(f.x - F[q - 1].x, f.z - F[q - 1].z); let id0 = b.p.length / 3, pl = 0; for (let k = 0; k < m - 1; k++) { const [s0, u0] = prof[k], [s1, u1] = prof[k + 1], l = Math.hypot(s1 - s0, u1 - u0), ns = (u1 - u0) / l, nu = -(s1 - s0) / l; for (const [s, u, w] of [[s0, u0, pl], [s1, u1, pl + l]]) { n.set(f.rx * ns, nu, f.rz * ns); this.vert(p.set(f.x + f.rx * s, f.y + u + (f.bank || 0) * s, f.z + f.rz * s), n, w, L); } pl += l; } if (prev >= 0) for (let k = 0; k < m - 1; k++) { const a = prev + k * 2, c = id0 + k * 2; b.i.push(a, c, a + 1, a + 1, c, c + 1); } prev = id0; }); return this;
  }
  meshes(mat, o = {}) {
    const out = []; for (const [k, b] of this.cells) { if (!b.i.length) continue; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.p), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(b.n), 4, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(b.u), 2)); g.setAttribute('aCol', new THREE.BufferAttribute(new Uint8Array(b.c), 4, true)); g.setAttribute('aMat', new THREE.BufferAttribute(new Uint8Array(b.m), 4, true)); g.setIndex(b.p.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(b.i), 1) : new THREE.BufferAttribute(new Uint16Array(b.i), 1)); g.computeBoundingSphere(); const m = new THREE.Mesh(g, mat); m.castShadow = o.cast ?? true; m.receiveShadow = true; m.matrixAutoUpdate = false; m.userData.far = o.far || 1e9; out.push(m); }
    this.cells.clear(); return out;
  }
  geometry() { const m = this.meshes(null); return m[0].geometry; }
}

let shared = null;
export function worldMaterial(T, atlas) {
  if (shared) return shared; const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide }); m.shadowSide = THREE.DoubleSide;
  return shared = patch(m, 'world', s => {
    s.vertexShader = rep(rep(s.vertexShader, '#include <common>', '#include <common>\nattribute vec4 aCol,aMat; varying vec4 vC,vK; varying vec2 vQ; varying vec3 vNw;'), '#include <fog_vertex>', `#include <fog_vertex>\nvC=aCol; vK=aMat; vQ=uv; vNw=objectNormal;
#ifdef USE_INSTANCING
vNw=mat3(instanceMatrix)*vNw;
#endif
vNw=normalize(mat3(modelMatrix)*vNw);`);
    s.fragmentShader = rep(s.fragmentShader, '#include <fog_pars_fragment>', `#include <fog_pars_fragment>
varying vec4 vC,vK; varying vec2 vQ; varying vec3 vNw; uniform sampler2D tPl,tRo,tAt; float gR,gM,gSun=1.,gIbl=1.; vec3 gE=vec3(0.),gX=vec3(0.),gN;
#define SUN_MASK gSun
#define IBL_MASK gIbl
#define EXTRA_IRR gX
float h1(vec2 p){ p=fract(p*vec2(.1031,.1030)+.017); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
// a lit or dark room behind glass; q metres on the facade, cell size sz
vec3 room(vec2 q,vec2 sz,vec3 T,vec3 N,float id,out float lit){ vec3 V=normalize(vFogW-cameraPosition); vec3 d=vec3(dot(V,T),V.y,-dot(V,N)); d.z=max(d.z,.02); vec2 f=fract(q/sz)*sz; float dep=sz.x*1.1; vec3 t=vec3((d.x>0.?sz.x-f.x:-f.x)/(abs(d.x)<1e-3?1e-3:d.x),(d.y>0.?sz.y-f.y:-f.y)/(abs(d.y)<1e-3?1e-3:d.y),dep/d.z); float m=min(t.x,min(t.y,t.z)); vec3 p=vec3(f,0.)+d*m; lit=step(id,.62); vec3 wall=mix(vec3(.62,.56,.46),vec3(.45,.5,.55),h1(vec2(id*91.,3.))); vec3 c=wall*(m==t.z?.8:m==t.y?(d.y>0.?1.1:.35):.6); if(m==t.z){ vec2 g=p.xy/sz; float sh=step(.12,g.x)*step(g.x,.46)*step(.0,g.y)*step(g.y,.62)*step(.4,h1(vec2(id*37.,1.))); c=mix(c,vec3(.16,.10,.06),sh); float pic=step(.6,g.x)*step(g.x,.85)*step(.45,g.y)*step(g.y,.72); c=mix(c,vec3(.25,.3,.2),pic); } if(sz.y>2.1&&sz.y<3.2){ vec2 u=m==t.z?p.xy:p.zy; float sd=id*17.; if(m!=t.y){ float row=floor(u.y/.46),fy=fract(u.y/.46)*.46; float ux=u.x/.125+h1(vec2(row,sd))*3.; float cx=floor(ux); float hh=.10+.24*h1(vec2(cx,row+sd)); hh*=step(.24,h1(vec2(cx*.7+3.,row*2.3+sd)))*step(.30,h1(vec2(floor(cx/7.),row*1.7+sd))); vec3 pc=mix(vec3(.62,.10,.07),vec3(.08,.28,.42),h1(vec2(cx*1.7,row*3.1+sd))); pc=mix(pc,vec3(.75,.62,.28),step(.62,h1(vec2(cx*2.3+sd,row)))); pc=mix(pc,vec3(.70,.70,.66),step(.72,h1(vec2(cx*3.9,row*1.3+sd)))); float it=step(.03,fy)*step(fy,.03+hh)*step(.16,fract(ux))*step(u.y,2.05); c=mix(c*(.22+.16*u.y),pc*(m==t.z?.75:.55),it); c=mix(c,vec3(.30,.22,.15),step(fy,.03)*step(u.y,2.05)); } else if(d.y>0.){ float st=smoothstep(.10,.06,abs(fract(p.x/1.3)-.5))*step(.3,p.z); c=vec3(.30)+st*3.2; } else c=vec3(.16,.13,.10); lit=step(id,.85); }
 c*=1.15-.5*p.z/dep; float cur=step(h1(vec2(id*13.,7.)),.35)*(sz.y>2.1&&sz.y<3.2?0.:1.); vec2 g=f/sz; float cs=step(g.x,.24+.2*id)+step(.8,g.x); c=mix(c,vec3(.7,.66,.58)*(.8+.2*sin(f.x*42.)),cur*min(cs,1.)); vec2 fw=fwidth(q); return mix(c,wall*.62,smoothstep(.05,.22,max(fw.x,fw.y))); }
void surf(){ vec3 N=normalize(vNw)*(gl_FrontFacing?1.:-1.); vec3 T=abs(N.y)>.92?vec3(1.,0.,0.):normalize(cross(vec3(0.,1.,0.),N)), B=cross(N,T); vec3 w=vFogW; float k=floor(vK.w*255.+.5); vec3 c=vC.rgb*vC.rgb; gR=vK.x; gM=vK.y; float gl=vK.z; vec2 q=vQ, nn=vec2(0.); vec2 wp=abs(N.y)>.6?w.xz:vec2(dot(w.xz,T.xz),w.y); vec4 g1=texture2D(uNoise,wp*.071),g2=texture2D(uNoise,wp*.43); float dist=length(w-cameraPosition), nr=1.-smoothstep(30.,140.,dist); float on=max(uNight,vC.a); float grime=1.;
 if(k<.5){ c*=.86+.28*g1.r; gR+=(g2.r-.5)*.22*(1.-gM); }
 else if(k<1.5){ float a=q.x/.27,b=q.y/.25; float id=h1(floor(vec2(a,b))); float fx=fract(a),fy=fract(b); c*=mix(1.,(.72+.5*id)*(.62+.38*smoothstep(0.,.14,fy))*(.72+.28*smoothstep(.02,.2,min(fx,1.-fx))),nr*.9+.1); nn=vec2(cos(fx*6.28318)*.75,-.18+.5*(1.-smoothstep(0.,.12,fy)))*nr; c=mix(c,vec3(.07,.09,.04),smoothstep(.62,.8,g1.g)*.4); gR=mix(.5,.38,id); }
 else if(k<2.5){ float a=q.x/.19,f=fract(a),id=h1(vec2(floor(a),3.)); float gn=texture2D(uNoise,vec2(q.x*2.6+id*5.,q.y*.18+id*3.)).g; c*=(.7+.45*id)*(.65+.7*gn)*mix(1.,.45+.55*smoothstep(0.,.08,min(f,1.-f)),nr); nn.x=(smoothstep(.1,0.,f)*0.+(f<.06?.5:f>.94?-.5:0.))*nr; gR=.85; }
 else if(k<3.5){ vec4 p=texture2D(tPl,wp*.11); c*=.6+.55*p.r; float st=texture2D(uNoise,vec2(wp.x*.35,wp.y*.03)).r; c*=mix(1.,.72+.4*st,step(abs(N.y),.6)); vec2 f=abs(fract(q/vec2(1.8,.9))-.5); float jt=max(step(.494,f.x),step(.490,f.y)); c*=1.-.28*jt*nr; gR=.86; nn=(vec2(g2.r,g2.g)-.5)*.18*nr; }
 else if(k<4.5){ float id=floor(vC.a*255.+.5)/255., lit; vec3 r=room(q,vec2(max(.6,vC.r*vC.r*8.),max(.6,vC.g*vC.g*8.)),T,N,id,lit); float day=1.-uNight; c=r*.22*day*.6; gE=r*lit*uNight*mix(vec3(1.5,.92,.42),vec3(1.15,1.05,.9),step(.75,h1(vec2(id,8.))))*(vC.g*vC.g*8.>2.1?1.5:1.7); gR=.06+.05*g1.r; gM=0.; c+=.012; }
 else if(k<5.5){ gE=c*gl*on*60.; c*=.35; }
 else if(k<6.5){ vec4 p=texture2D(tPl,wp*.16); float st=texture2D(uNoise,vec2(wp.x*.5,wp.y*.04)).g; c*=(.62+.5*p.r)*(.84+.24*st); c=mix(c,vec3(.1,.09,.07),smoothstep(.9,.0,q.y)*.22*g2.r*step(abs(N.y),.5)); nn=(vec2(g2.r,g2.g)-.5)*.16*nr; }
 else if(k<7.5){ float f=q.x/.12; nn.x=sin(f*6.28318)*.55*nr; c*=.85+.3*g1.r; float ru=smoothstep(.62,.82,g1.r*.6+g2.r*.4); c=mix(c,vec3(.20,.085,.035),ru*.6); gR=mix(gR,.9,ru); gM*=1.-ru; }
 else if(k<8.5){ vec2 sz=vec2(2.7,3.3); vec2 cl=floor(q/sz),f=fract(q/sz)*sz; float se=floor(gl*255.+.5), id=h1(cl+se*7.13); float style=h1(vec2(se,2.)); vec2 a0=style<.35?vec2(.0,.85):vec2(.42,.8),a1=style<.35?vec2(2.7,3.0):vec2(2.28,2.75); if(style>.72){ a0.x=.25; a1.x=2.45; a0.y=.35; a1.y=2.9; } vec2 aa=fwidth(q)*.7+.012; float win=smoothstep(a0.x-aa.x,a0.x+aa.x,f.x)*(1.-smoothstep(a1.x-aa.x,a1.x+aa.x,f.x))*smoothstep(a0.y-aa.y,a0.y+aa.y,f.y)*(1.-smoothstep(a1.y-aa.y,a1.y+aa.y,f.y)); float mul=min(1.,smoothstep(.025,.05+aa.x,abs(f.x-1.35))); vec4 p=texture2D(tPl,wp*.12); vec3 wall=c*(.62+.5*p.r); float tl=max(step(.95,fract(q.x/.3)),step(.92,fract(q.y/.15))); wall*=1.-.22*tl*nr*step(style,.72); wall*=1.-.45*(1.-smoothstep(0.,.22,abs(f.y-a0.y+.12)))*step(f.y,a0.y); float lit; vec3 r=room(q-vec2(0.,.0),sz,T,N,id,lit); lit*=step(id,.28+.34*uNight); vec3 gc=r*.05*(1.-uNight)+.01; c=mix(wall,mix(vec3(.05),gc,mul),win); gE=r*lit*uNight*win*mul*mix(vec3(1.5,.95,.5),vec3(1.05,1.1,1.05),step(.5,h1(vec2(id,8.))))*1.7; gR=mix(.85,.05,win*mul); nn=vec2(0.,(smoothstep(.0,.12,f.y-a1.y)-smoothstep(.12,.24,f.y-a1.y))*-.3)*nr*(1.-win); }
 else if(k<9.5){ vec4 t=texture2D(tAt,q); c=t.rgb; gE=t.rgb*gl*mix(.0,34.,on); gR=.42; if(t.a<.4) discard; }
 else if(k<10.5){ vec3 r=texture2D(tRo,wp*.17).rgb; vec2 sz=vec2(1.1,.55); vec2 g=q/sz; g.x+=.5*step(1.,mod(g.y,2.)); vec2 f=fract(g); float id=h1(floor(g)); float e=min(min(f.x,1.-f.x)*sz.x,min(f.y,1.-f.y)*sz.y); float jt=1.-smoothstep(.015,.06,e); c*=(.5+r.g*1.0)*(.75+.45*id)*(1.-.62*jt*nr); c=mix(c,vec3(.045,.07,.02),smoothstep(.5,.75,g1.r)*.5); nn=vec2((f.x<.06?-.6:f.x>.94?.6:0.),(f.y<.1?-.6:f.y>.9?.6:0.))*nr; gR=.92; }
 else if(k<11.5){ vec2 g=q/vec2(.3,.15); vec2 f=abs(fract(g)-.5); float jt=max(step(.47,f.x),step(.44,f.y)); float low=vC.a; c*=(.75+.35*g1.r)*(1.-.25*jt*nr*low); float st=texture2D(uNoise,vec2(q.x*.12,q.y*.02)).r; c*=.7+.5*st; gR=mix(.8,.28+.3*g1.r,low); gSun=0.; gIbl=.035; float L=.5+.5*cos(q.x*.62831853); gX=vec3(1.,.50,.17)*(2.6+3.2*L*L)*(.55+.45*smoothstep(0.,4.,q.y)); }
 else if(k<12.5){ float a=sin(q.x*3.+uTime*4.+w.x)*.5; nn.x=a*.35; c*=.9+.12*a; gR=.8; }
 else { c*=.88+.2*g1.r; gR=vK.x+(g2.r-.5)*.15; float ru=smoothstep(.74,.9,g1.g*.6+g2.r*.4); c=mix(c,vec3(.16,.07,.03),ru*.5); }
 if(N.y>.5&&k>.5&&k<1.5||N.y>.7) { gR=mix(gR,.24,uWet*.85); c*=1.-.35*uWet; } else { gR=mix(gR,gR*.6,uWet); c*=1.-.18*uWet; }
 gR=clamp(gR,.06,1.); gN=normalize(N+T*nn.x+B*nn.y); diffuseColor.rgb=c; }`);
    s.fragmentShader = rep(s.fragmentShader, '#include <map_fragment>', 'surf();'.replace('surf()', 'SURF')); s.fragmentShader = s.fragmentShader.replace('void surf(){', 'void surf(inout vec4 diffuseColor){').replace('SURF', 'surf(diffuseColor)');
    s.fragmentShader = rep(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor=gR;'); s.fragmentShader = rep(s.fragmentShader, '#include <metalnessmap_fragment>', 'float metalnessFactor=gM;');
    s.fragmentShader = rep(s.fragmentShader, '#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize((viewMatrix*vec4(gN,0.)).xyz); vec3 nonPerturbedNormal=normal;'); s.fragmentShader = rep(s.fragmentShader, '#include <emissivemap_fragment>', 'totalEmissiveRadiance+=gE;');
  }, { tPl: { value: T.plaster }, tRo: { value: T.rock }, tAt: { value: atlas } });
}

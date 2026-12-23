// Road surface, guard rails, the red bay bridge and the mountain tunnel.
import * as THREE from 'three';
import { patch, rep } from './gfx.js';
import { K } from './build.js';
import { lerp, clamp, smooth } from './noise.js';
const V = (x, y, z) => new THREE.Vector3(x, y, z);

export function buildRoads(world, T, A, q) {
  const group = new THREE.Group(), mat = roadMaterial(T, A), g = {}; group.userData.mat = mat;
  for (const r of world.roads) {
    const lats = [-1, -.72, -.36, 0, .36, .72, 1], W = lats.length + 4, CH = 90, total = r.closed ? r.n : r.n - 1;
    for (let c = 0; c < total; c += CH) {
      const m = Math.min(CH, total - c), P = [], Nn = [], R = [], F = [], G = [], I = [];
      for (let q0 = 0; q0 <= m; q0++) {
        const i = r.i(c + q0), rx = -r.tz[i], rz = r.tx[i], hw = r.hw[i], deck = r.bridge[i] || r.tunnel[i]; let nx = -r.grade[i] * r.tx[i] - r.bank[i] * rx, nz = -r.grade[i] * r.tz[i] - r.bank[i] * rz; const l = Math.hypot(nx, 1, nz); nx /= l; nz /= l;
        const nopass = Math.abs(r.k[i]) > .0035 || r.id === 1 || r.tunnel[i] || r.bridge[i] ? 1 : 0;
        for (let a = 0; a < W; a++) {
          let lat, y; const outer = a === 0 || a === W - 1, sh = a === 1 || a === W - 2, sd = a < W / 2 ? -1 : 1;
          if (outer) lat = sd * (hw + (deck ? 1.15 : 3.3)); else if (sh) lat = sd * (hw + .36); else lat = lats[a - 2] * hw;
          const x = r.x[i] + rx * lat, z = r.z[i] + rz * lat; y = r.y[i] + lat * r.bank[i]; if (outer && !deck) y = world.rawHeight(x, z) - .03;
          if (r.id > 0 || r.junction[i]) { const o = world.nearRoad(x, z, g); if (o && g.road.id !== r.id && g.d < g.hw + (outer ? 1 : .4) && (g.road.id < r.id || outer)) y = Math.min(y, g.y - (outer ? .3 : g.d < g.hw - .4 ? .06 : .02)); }
          P.push(x, y, z); if (outer && !deck) { world.terrainNormal(x, z, g); Nn.push(g.nx, g.ny, g.nz); } else Nn.push(nx, 1 / l, nz); R.push(lat, (c + q0) * r.ds, hw, r.k[i]); F.push(r.tunnel[i] * 255, r.bridge[i] * 255, r.town[i] * 255, r.junction[i] * 255); G.push(rx * 127, rz * 127, nopass * 127, r.fest[i] * 127);
        }
      }
      for (let j = 0; j < m; j++) for (let a = 0; a < W - 1; a++) { const p = j * W + a, n = p + W; I.push(p, p + 1, n, p + 1, n + 1, n); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(Nn), 3)); geo.setAttribute('aR', new THREE.BufferAttribute(new Float32Array(R), 4)); geo.setAttribute('aF', new THREE.BufferAttribute(new Uint8Array(F), 4, true)); geo.setAttribute('aG', new THREE.BufferAttribute(new Int8Array(G), 4, true)); geo.setIndex(I); geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.renderOrder = -10; group.add(mesh);
    }
  }
  return group;
}

function roadMaterial(T, A) {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }); m.defines = { ROAD_SSR: 1 };
  return patch(m, 'road', s => {
    s.vertexShader = rep(rep(s.vertexShader, '#include <common>', '#include <common>\nattribute vec4 aR,aF,aG; varying vec4 vR,vF,vG; varying vec3 vNw;'), '#include <fog_vertex>', '#include <fog_vertex>\nvR=aR; vF=aF; vG=aG; vNw=normal;');
    s.fragmentShader = rep(s.fragmentShader, '#include <fog_pars_fragment>', `#include <fog_pars_fragment>
varying vec4 vR,vF,vG; varying vec3 vNw; uniform sampler2D tAs,tAn,tDi; float gR,gSun=1.,gIbl=1.; vec3 gX=vec3(0.),gN;
#define SUN_MASK gSun
#define IBL_MASK gIbl
#define EXTRA_IRR gX
float ln(float d,float w){ float f=fwidth(d)*.75+1e-4; return clamp((w+f-abs(d))/(2.*f),0.,1.)*min(1.,w/f); }
void surf(inout vec4 diffuseColor){ float lat=vR.x,s=vR.y,hw=vR.z,al=abs(lat),e=al-hw; vec3 w=vFogW; float dist=length(w-cameraPosition), nr=1.-smoothstep(30.,160.,dist), md=1.-smoothstep(200.,700.,dist);
 vec4 n1=texture2D(uNoise,w.xz*.0190),n2=texture2D(uNoise,w.xz*.109),n3=texture2D(uNoise,vec2(lat*.11,s*.0045)),n4=texture2D(uNoise,w.xz*.57);
 vec2 uv=vec2(lat,s)*.3333; vec4 a=texture2D(tAs,uv); vec3 am=textureLod(tAs,uv,8.).rgb; vec3 c=mix(am*am,a.rgb*a.rgb,.55)*1.04; vec3 nm=texture2D(tAn,uv).rgb*2.-1.; nm.xy*=.55; float jn=vF.w;
 // two lanes, each with a pair of polished wheel tracks and an oily centre
 float lc=abs(al-hw*.5); float tk=exp(-pow((lc-.80)/.36,2.))*(.55+.7*n3.r)*(1.-jn*.7); float oil=exp(-pow(lc/.42,2.))*(1.-jn);
 c*=.80+.42*n1.r; c*=1.-.20*tk*md; c*=1.-.24*oil*n3.g*md; gR=.90-.14*tk; 
 // resurfaced patches with sealed joints, and cracks
 float ps=floor(s/37.); float ph=fract(sin(ps*127.1+vF.w)*43758.5453); float pl=step(.62,ph)*step(abs(fract(s/37.)-.5),.18+.2*fract(ph*7.))*step(ph>.8?0.:-99.,lat)*(1.-jn); c*=1.-.30*pl; float ed=min(abs(abs(fract(s/37.)-.5)-(.18+.2*fract(ph*7.)))*37.,9.); c*=1.-.45*step(.62,ph)*(1.-smoothstep(.03,.07,ed))*nr*(1.-jn)*step(ph>.8?0.:-99.,lat);
 float ck=abs(texture2D(uNoise,w.xz*.061+n2.rg*.02).g-.5)+abs(texture2D(uNoise,w.xz*.013).r-.42)*.35; float crk=(1.-smoothstep(.002,.010,ck))*nr*(1.-pl); c*=1.-.62*crk;
 float dust=smoothstep(-1.1,.1,e+(n4.r-.5)*.8)*(1.-vF.x); c=mix(c,vec3(.17,.145,.105)*(.7+.6*n4.g),dust*.42*(1.-vF.z*.5));
 // paint
 float worn=smoothstep(.12,.42,n4.r*.45+n2.g*.55+a.a*.10-tk*.12); float white=ln(e+.45,.075)*(1.-jn*step(.5,1.-vF.z)*0.); float mouth=smoothstep(.02,.98,vF.w); white*=1.-mouth*step(hw,12.)*step(.5,mouth); float yel=0.;
 if(vF.w<.4){ if(vG.z>.5){ yel=vG.x>9.?0.:ln(lat,.075); } else { float d=abs(fract(s/10.)-.5)*10.; white+=ln(lat,.07)*clamp((2.5-d)/(fwidth(s)+.01)+.5,0.,1.); } }
 if(vF.z>.9&&vF.w<.1){ float z=mod(s,232.)-116.; if(abs(z)<2.0&&e<-.5) white+=step(.5,fract(lat/.92+.25))*clamp((2.-abs(z))/fwidth(s),0.,1.); white+=ln(z-5.*sign(lat)*-1.,.2)*step(e,-.6); }
 float slow=0.; if(vG.w>.5) { float ch=fract((s+al*.0)/18.); }
 vec3 pc=mix(vec3(.74,.74,.70),vec3(.80,.47,.055),clamp(yel,0.,1.)); float pt=clamp(white+yel,0.,1.)*worn*step(e,.0); c=mix(c,pc*(.82+.25*a.a),pt*.93); gR=mix(gR,.55,pt); nm.xy*=1.-.55*pt;
 // verge
 float vg=smoothstep(.02,.16,e+(n4.r-.5)*.14*(1.-vF.z)); if(e>-.2&&vF.x+vF.y<.5){ vec3 gv=texture2D(tDi,w.xz*.41).rgb; gv=mix(gv*vec3(1.75,1.65,1.55),vec3(.20,.19,.17)*(.55+.9*n4.g),.72); vec2 f=abs(fract(vec2(e,s)/vec2(.4,.4)+vec2(.1,.0))-.5); float jt=max(f.x,f.y); vec3 pv=vec3(.31,.30,.28)*(.7+.5*n2.r)*(1.-.35*smoothstep(.45,.49,jt)*nr); pv=mix(pv,vec3(.46,.45,.43),step(e,.30)); vec3 fv=mix(gv,vec3(.055,.095,.02)*(.6+.9*n4.r),smoothstep(1.3,2.6,e+(n4.r-.5)*1.8)); c=mix(c,mix(fv,pv,step(.5,vF.z)),vg); gR=mix(gR,.95,vg); nm.xy*=1.-vg*.4; }
 if(vF.y>.5){ float jt=1.-smoothstep(.05,.16,abs(fract(s/24.)-.5)*24.); c=mix(c,vec3(.05),jt*.8); if(e>.05) c=vec3(.26,.255,.24)*(.7+.5*n2.r); }
 // rain: film, then standing water in the low spots and wheel tracks
 float wet=uWet*(1.-vF.x); float pd=smoothstep(.50,.60,n1.r*.62+n2.r*.30+tk*.07+smoothstep(-1.4,-.1,e)*.05)*smoothstep(.15,.8,wet)*(1.-vg*.6); c*=1.-.50*wet*(1.-pt*.4); gR=mix(gR,.34-.10*n2.g,wet*(1.-pt*.3)); gR=mix(gR,.035,pd); c*=1.-.25*pd; nm.xy*=1.-.88*wet; nm.xy*=1.-.96*pd;
 if(uRain>.01&&pd+wet*.3>.1&&dist<45.){ vec2 g=w.xz*3.2; vec2 ri=vec2(0.); for(int k=0;k<2;k++){ vec2 h=g+float(k)*vec2(.37,.61); vec2 i=floor(h),f=fract(h)-.5; float r=fract(sin(dot(i+float(k),vec2(12.9898,78.233)))*43758.5453); float t=fract(uTime*(1.1+r)+r*7.); float d=length(f); ri+=f/max(d,.01)*sin((d-t*.5)*42.)*exp(-abs(d-t*.5)*16.)*(1.-t); } nm.xy+=ri*.22*uRain*max(pd,.3)*(1.-dist/45.); }
 if(vF.x>.02){ float t=smoothstep(.0,1.,vF.x); gSun=1.-t; gIbl=1.-.97*t; float L=.5+.5*cos(s*.62831853); gX=vec3(1.,.50,.17)*(2.4+3.*L*L)*t; }
 nm.xy*=(.35+.65*nr)*.85; vec3 N=normalize(vNw), R=vec3(vG.x,0.,vG.y); R=normalize(R-N*dot(R,N)); vec3 F=cross(N,R)*-1.; gN=normalize(R*nm.x+F*nm.y+N*max(nm.z,.3)); diffuseColor.rgb=c; }`);
    s.fragmentShader = rep(s.fragmentShader, '#include <map_fragment>', 'surf(diffuseColor);'); s.fragmentShader = rep(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor=gR;');
    s.fragmentShader = rep(s.fragmentShader, '#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize((viewMatrix*vec4(gN,0.)).xyz); vec3 nonPerturbedNormal=normal;');
  }, { tAs: { value: T.asphalt }, tAn: { value: T.asphaltN }, tDi: { value: A.tex.dirt_c } });
}

// frames along a road for sweeps
function frames(r, a, b, st = 2) { const F = []; for (let i = a; ; i += st) { if (i > b) i = b; const k = r.i(i); F.push({ x: r.x[k], y: r.y[k], z: r.z[k], rx: -r.tz[k], rz: r.tx[k], bank: r.bank[k], hw: r.hw[k], tx: r.tx[k], tz: r.tz[k], s: i * r.ds, i: k }); if (i >= b) break; } return F; }

export function buildRails(world, B) {
  // galvanised W-beam with posts and reflectors
  for (const run of world.rails) {
    if (run.kind !== 'rail') continue; const r = world.roads[run.road], sd = run.side; if (run.p.length < 3) continue; const F = run.p.map(([x, y, z, i]) => ({ x, y, z, rx: -r.tz[i] * sd, rz: r.tx[i] * sd, bank: 0 }));
    const prof = [[.02, .42], [-.055, .47], [-.055, .52], [.02, .575], [-.055, .63], [-.055, .68], [.02, .73]]; if (sd > 0) prof.reverse();
    for (let c = 0; c < F.length - 1; c += 48) { B.at(F[c].x, F[c].z); B.M.identity(); B.R.identity(); B.set([.52, .54, .56], .42, .85); B.sweep(F.slice(c, c + 49), prof); }
    B.M.identity(); B.R.identity(); for (let c = 0; c < F.length; c++) { const f = F[c]; B.at(f.x, f.z).set([.42, .44, .45], .5, .8).cyl(f.x + f.rx * .1, f.y - .8, f.z + f.rz * .1, .06, .06, 1.58, 6); if (c % 3 === 0) { B.set([1, .55, .08], .3, 0, .05, K.GLOW); B.box(f.x - f.rx * .06, f.y + .53, f.z - f.rz * .06, .07, .1, .07); } }
  }
}

export function buildBridge(world, B) {
  const r = world.roads[0], [a, b] = r.bridgeRange, F = frames(r, a - 3, b + 3, 2), red = [.44, .045, .025], L = F.length; B.M.identity(); B.R.identity();
  const chunk = (fn) => { for (let c = 0; c < L - 1; c += 30) { B.at(F[c].x, F[c].z); fn(F.slice(c, c + 31), c); } };
  const pt = (f, lat, y) => V(f.x + f.rx * lat, f.y + y + f.bank * lat, f.z + f.rz * lat);
  chunk(S => { // deck edge beams, underside, handrails
    const w = S[0].hw + 1.2; B.set([.34, .33, .31], .85, 0, 0, K.CONCRETE).sweep(S, [[-w - .7, -.05], [-w - .7, -.5], [-w + 1.4, -1.15], [w - 1.4, -1.15], [w + .7, -.5], [w + .7, -.05]].reverse().map(p => p).reverse());
    B.set(red, .42, 0, 0, K.RED); for (const s of [-1, 1]) { const o = s * (w - .15); for (const h of [.42, .72, 1.02]) B.tube(S.map(f => pt(f, o, h)), h > 1 ? .055 : .04, 5); B.set([.33, .32, .30], .85, 0, 0, K.CONCRETE).sweep(S, s > 0 ? [[w + .7, -.05], [w + .7, .28], [w - .45, .28], [w - .45, 0]] : [[-w + .45, 0], [-w + .45, .28], [-w - .7, .28], [-w - .7, -.05]]); B.set(red, .42, 0, 0, K.RED); }
    S.forEach((f, i) => { for (const s of [-1, 1]) { const p = pt(f, s * (w - .15), .2); B.box(p.x, p.y, p.z, .09, .85, .09); } });
    // stiffening truss
    for (const s of [-1, 1]) { const o = s * (w - 1.4); B.tube(S.map(f => pt(f, o, -4.4)), .24, 6); B.tube(S.map(f => pt(f, o, -1.25)), .24, 6); for (let i = 0; i < S.length - 1; i++) { const p = pt(S[i], o, -4.4), q = pt(S[i + 1], o, -1.25), p2 = pt(S[i], o, -1.25); i & 1 ? B.bar(p.x, p.y, p.z, q.x, q.y, q.z, .13, 5) : B.bar(...pt(S[i], o, -1.25).toArray(), ...pt(S[i + 1], o, -4.4).toArray(), .13, 5); B.bar(p.x, p.y, p.z, p2.x, p2.y, p2.z, .12, 5); } }
    for (let i = 0; i < S.length - 1; i += 2) { const p = pt(S[i], -w + 1.4, -4.4), q = pt(S[i], w - 1.4, -4.4); B.bar(p.x, p.y, p.z, q.x, q.y, q.z, .14, 5); }
  });
  // two portal towers, main cables and hangers
  const t0 = Math.round(L * .2), t1 = Math.round(L * .8), TH = 52, W = F[0].hw + 2.6, seabed = f => Math.min(-3, world.rawHeight(f.x, f.z)) - 2;
  for (const t of [t0, t1]) {
    const f = F[t], ang = Math.atan2(-f.rz, f.rx); B.place(f.x, 0, f.z, ang); B.set(red, .4, 0, 0, K.RED);
    for (const s of [-1, 1]) { const lo = seabed(f); B.set([.3, .29, .27], .9, 0, 0, K.CONCRETE).box(s * (W + 1.4), lo, 0, 7.5, 5 - lo, 11); B.set(red, .4, 0, 0, K.RED); const y0 = 5, y1 = f.y + TH, n = 7; for (let k = 0; k < n; k++) { const u = k / n, u2 = (k + 1) / n, ya = lerp(y0, y1, u), yb = lerp(y0, y1, u2), x = s * lerp(W + 1.4, W, (u + u2) / 2), w = lerp(3, 2.1, u); B.box(x, ya, 0, w, yb - ya, w * 1.45); B.box(x, yb - .25, 0, w + .25, .3, w * 1.45 + .25); } B.box(s * W, y1, 0, 3, 1.6, 4.2); }
    for (const [y, h] of [[-6.8, 2.6], [15, 2.2], [32, 2.2], [TH - 4, 3]]) B.box(0, f.y + y, 0, W * 2 + 2, h, 2.3); for (const [ya, yb] of [[17.2, 32], [34.2, TH - 4]]) for (const s of [-1, 1]) B.bar(-W * s, f.y + ya, 0, W * s, f.y + yb, 0, .55, 8);
    B.set([1, .05, .02], .5, 0, .9, K.GLOW).box(-W, f.y + TH + 1.6, 0, .5, .6, .5).box(W, f.y + TH + 1.6, 0, .5, .6, .5); B.set([1, .62, .28], .5, 0, .16, K.GLOW); for (const s of [-1, 1]) B.box(s * (W + 1.4), 5.05, 5.7, 2.2, .3, .3).box(s * (W + 1.4), 5.05, -5.7, 2.2, .3, .3);
  }
  B.M.identity(); B.R.identity(); const cy = i => { const sag = 4.2; if (i <= t0) { const u = i / t0; return lerp(1.6, TH + .6, u * u * .55 + u * .45); } if (i >= t1) { const u = (L - 1 - i) / (L - 1 - t1); return lerp(1.6, TH + .6, u * u * .55 + u * .45); } const u = (i - t0) / (t1 - t0) * 2 - 1; return lerp(sag, TH + .6, u * u); };
  for (const s of [-1, 1]) for (let c = 0; c < L - 1; c += 30) { const e = Math.min(L - 1, c + 30); B.at(F[c].x, F[c].z).set(red, .45, 0, 0, K.RED); const P = []; for (let i = c; i <= e; i++) P.push(pt(F[i], s * W, cy(i))); B.tube(P, .27, 7); for (let i = c; i < e; i++) { if (i === t0 || i === t1) continue; const p = pt(F[i], s * W, cy(i)), q = pt(F[i], s * W, -.2); if (i % 2 === 0) { B.set([.35, .06, .04], .5, .3).bar(p.x, p.y, p.z, q.x, q.y, q.z, .055, 4); } B.set([1, .80, .52], .5, 0, .5, K.GLOW).box(p.x, p.y + .3, p.z, .22, .22, .22); } }
  // piers under the approach spans
  for (const t of [Math.round(L * .09), Math.round(L * .91)]) { const f = F[t], lo = Math.min(0, world.rawHeight(f.x, f.z)) - 3; B.place(f.x, 0, f.z, Math.atan2(-f.rz, f.rx)); B.set([.33, .32, .3], .9, 0, 0, K.CONCRETE).box(0, lo, 0, 9, f.y - 1.2 - lo, 3.2).box(0, f.y - 2.6, 0, W * 2, 1.5, 3.8); }
}

export function buildTunnel(world, B, lampsOut) {
  const r = world.roads[0], [a, b] = r.tunnelRange, F = frames(r, a - 4, b + 4, 2), L = F.length; B.M.identity(); B.R.identity(); const w = F[0].hw + 1.25;
  const prof = [[w, -.1]], N = 14, hy = 2.6, top = 6.6; prof.push([w, hy]); for (let k = 1; k <= N; k++) { const t = k / N * Math.PI; prof.push([Math.cos(t) * w, hy + Math.sin(t) * (top - hy)]); } prof.push([-w, -.1]);
  for (let c = 0; c < L - 1; c += 24) {
    const S = F.slice(c, c + 25); B.at(S[0].x, S[0].z); const lower = [[w, -.1], [w, 1.0], [w, hy]], up = prof.slice(1, -1), lo2 = [[-w, hy], [-w, 1.], [-w, -.1]];
    // inward facing: walk the profile the other way round
    B.set([.62, .60, .54], .35, 0, 0, K.TUNNEL, 1); B.sweep2 = null; sweepUV(B, S, lower); sweepUV(B, S, lo2); B.set([.30, .29, .27], .85, 0, 0, K.TUNNEL, 0); sweepUV(B, S, up);
    B.set([.72, .70, .62], .7, 0, 0, K.TUNNEL, 0); for (const s of [-1, 1]) sweepUV(B, S, s > 0 ? [[w - .55, 0], [w - .55, .32], [w, .32]].reverse() : [[-w + .55, 0], [-w + .55, .32], [-w, .32]]);
  }
  // lamps
  for (let i = 0; i < L; i += 1) { const f = F[i], s = f.s; if (Math.round(s / 2) % 5) continue; for (const sd of [-1, 1]) { const lat = sd * w * .74, y = f.y + 5.15; B.place(f.x + f.rx * lat, y, f.z + f.rz * lat, Math.atan2(f.tx, f.tz)).set([1, .56, .20], .5, 0, .42, K.GLOW, 1).box(0, 0, 0, .34, .14, 2.3); B.set([.2, .2, .2], .6, .5).box(0, .14, 0, .5, .12, 2.6); } lampsOut?.push(f); }
  // portals
  for (const [k, dir] of [[4, -1], [L - 5, 1]]) {
    const f = F[k], ang = Math.atan2(f.tx * dir, f.tz * dir); B.place(f.x, f.y, f.z, ang); const H = 11.5, W = w + 5.5, R = [], n = 24, zf = 5; const arch = t => { const c = Math.cos(t), s = Math.sin(t); return [c * (w + .02), s > 0 ? hy + s * (top - hy) : hy]; };
    B.set([.42, .40, .36], .92, 0, 0, K.STONE); const pts = [[w, -.6], ...Array.from({ length: n + 1 }, (_, q) => arch(q / n * Math.PI)), [-w, -.6]];
    for (let q = 0; q < pts.length - 1; q++) { const [x0, y0] = pts[q], [x1, y1] = pts[q + 1]; const out = (x, y) => { if (y <= hy + .01) return [Math.sign(x) * W, y]; const dx = x, dy = y - hy, s = Math.min(W / Math.max(1e-3, Math.abs(dx)), (H - hy) / Math.max(1e-3, dy)); return [dx * s, hy + dy * s]; }; const o0 = out(x0, y0), o1 = out(x1, y1); const uv = (x, y) => [x, y]; B.quad(V(x0, y0, zf), V(o0[0], o0[1], zf), V(o1[0], o1[1], zf), V(x1, y1, zf), [...uv(x0, y0), ...uv(...o0), ...uv(...o1), ...uv(x1, y1)], V(0, 0, 1)); if ((Math.abs(o0[0]) === W) !== (Math.abs(o1[0]) === W) && o0[1] !== o1[1]) { const cx = Math.sign(o0[0] || o1[0]) * W; B.tri(V(o0[0], o0[1], zf), V(cx, H, zf), V(o1[0], o1[1], zf), [o0[0], o0[1], cx, H, o1[0], o1[1]]); } B.set([.5, .48, .43], .85, 0, 0, K.CONCRETE).quad(V(x0, y0, zf), V(x1, y1, zf), V(x1, y1, -9), V(x0, y0, -9)); B.set([.42, .40, .36], .92, 0, 0, K.STONE); }
    B.box(0, H, zf - .9, W * 2 + .9, .7, 2.3); for (const s of [-1, 1]) { B.box(s * (W - .8), -1, zf + .1, 1.9, H + 1.9, 1.2); B.box(s * (W - .8), H + .9, zf + .1, 2.3, .4, 1.6); } B.set([.36, .35, .32], .92, 0, 0, K.STONE); for (const s of [-1, 1]) { const x = s * W; B.quad(V(x, -1, zf), V(x + s * 16, -1, zf + 7), V(x + s * 16, 5, zf + 7), V(x, H, zf)); B.quad(V(x, H, zf), V(x + s * 16, 5, zf + 7), V(x + s * 16, 5, zf + 5), V(x, H, zf - 2)); }
    B.set([.08, .08, .08], .5, .2).box(0, 8.0, zf + .02, 5.6, 1.5, .14); B.set([1, 1, 1], .5, 0, 0, K.SIGN); const u = SIGN_TUNNEL; B.quad(V(-2.7, 8.08, zf + .1), V(2.7, 8.08, zf + .1), V(2.7, 9.42, zf + .1), V(-2.7, 9.42, zf + .1), u);
  }
}
export let SIGN_TUNNEL = [0, 0, 1, 0, 1, 1, 0, 1]; export const setTunnelSign = u => { SIGN_TUNNEL = u; };
// tunnel lining uses u = distance along, v = height
function sweepUV(B, F, prof) { const b0 = B.b.u.length; B.sweep(F, prof.slice().reverse().map(p => p)); const u = B.b.u; let q = 0; const per = (prof.length - 1) * 2, rev = prof.slice().reverse(); for (let i = 0; i < F.length; i++) for (let k = 0; k < rev.length - 1; k++) for (const p of [rev[k], rev[k + 1]]) { u[b0 + q * 2] = F[i].s; u[b0 + q * 2 + 1] = p[1]; q++; } }

// Terrain chunks (height fetched on the GPU), ocean, and the distant mountains with the volcano.
import * as THREE from 'three';
import { U, patch, rep, GLOBAL_PARS } from './gfx.js';
import { N, CELL, HALF, SIZE } from './world.js';
import { clamp, smooth, lerp } from './noise.js';

const CH = 32, CS = SIZE / CH, CELLS = N / CH; // 32x32 chunks, 192 m each, 64 cells

export const HEIGHT_FN = `uniform highp sampler2D uH; float hAt(vec2 w){ vec2 g=clamp((w+3072.)/3.,vec2(0.),vec2(2046.99)); ivec2 i=ivec2(g); vec2 f=fract(g); float a=texelFetch(uH,i,0).r,b=texelFetch(uH,i+ivec2(1,0),0).r,c=texelFetch(uH,i+ivec2(0,1),0).r,d=texelFetch(uH,i+1,0).r; return mix(mix(a,b,f.x),mix(c,d,f.x),f.y); }`;

export class Terrain {
  constructor(world, tex, A, q) {
    this.w = world; this.q = q; this.group = new THREE.Group(); const H = world.H;
    const ht = this.hTex = new THREE.DataTexture(H, N, N, THREE.RedFormat, THREE.FloatType); ht.minFilter = ht.magFilter = THREE.NearestFilter; ht.needsUpdate = true;
    // normals, road distance and tree cover packed into one mipmapped texture
    const cover = new Float32Array(N * N); for (const t of world.trees) { if (t.t === 'bush') continue; const r = t.t[0] === 's' ? 1.6 : 2.2, cx = (t.x + HALF) / CELL, cz = (t.z + HALF) / CELL; for (let j = Math.max(0, Math.ceil(cz - r)); j <= Math.min(N - 1, cz + r); j++) for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(N - 1, cx + r); i++) { const d = Math.hypot(i - cx, j - cz) / r; if (d < 1) cover[j * N + i] += (1 - d * d) * (t.t[0] === 's' ? .3 : .7); } }
    const D = new Uint8Array(N * N * 4), RD = world.roadDV; for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const o = j * N + i, a = H[j * N + Math.max(0, i - 1)], b = H[j * N + Math.min(N - 1, i + 1)], c = H[Math.max(0, j - 1) * N + i], d = H[Math.min(N - 1, j + 1) * N + i], nx = (a - b) / (2 * CELL), nz = (c - d) / (2 * CELL), l = Math.hypot(nx, 1, nz); D[o * 4] = (nx / l * .5 + .5) * 255; D[o * 4 + 1] = (nz / l * .5 + .5) * 255; D[o * 4 + 2] = clamp((RD[o] + 8) / 40, 0, 1) * 255; D[o * 4 + 3] = Math.min(1, cover[o]) * 255; }
    const nt = this.nTex = new THREE.DataTexture(D, N, N, THREE.RGBAFormat, THREE.UnsignedByteType); nt.minFilter = THREE.LinearMipmapLinearFilter; nt.magFilter = THREE.LinearFilter; nt.generateMipmaps = true; nt.anisotropy = 4; nt.needsUpdate = true;
    const r0 = world.roads[0], [pa, pb] = r0.tunnelRange; const port = [pa, pb].map(i => new THREE.Vector4(r0.x[i], r0.z[i], r0.tx[i], r0.tz[i]));
    const zt = new THREE.DataTexture(world.zone, 1024, 1024, THREE.RedFormat, THREE.UnsignedByteType); zt.minFilter = zt.magFilter = THREE.LinearFilter; zt.needsUpdate = true;
    this.uni = { uZ: { value: zt }, uH: { value: ht }, uTN: { value: nt }, tGr: { value: A.tex.grass_c }, tDi: { value: A.tex.dirt_c }, tDn: { value: A.tex.dirt_n }, tRo: { value: tex.rock }, tRn: { value: tex.rockN }, uPort: { value: port }, uPortY: { value: new THREE.Vector4(r0.y[pa], r0.y[pb], 0, 0) } };
    this.mat = this.material(); this.depth = patch(new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }), 'terrD', s => { s.vertexShader = rep(rep(s.vertexShader, '#include <common>', '#include <common>\nattribute vec2 iOff; uniform highp sampler2D uH;'), '#include <begin_vertex>', this.vtx + '\ntransformed.y-=.30;'); }, this.uni);
    this.lods = [1, 2, 4, 8].map(st => this.grid(st)); this.meshes = this.lods.map((g, i) => { const m = new THREE.Mesh(this.inst(g, CH * CH), this.mat); m.frustumCulled = false; m.receiveShadow = true; m.castShadow = false; this.group.add(m); return m; });
    // hidden low-resolution copy that only casts into the far shadow cascade
    const sh = this.shadow = new THREE.Mesh(this.inst(this.lods[1], 200), patch(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), 'none')); sh.material.onBeforeCompile = () => { }; sh.material.fog = false; sh.onBeforeRender = () => { sh.geometry.instanceCount = 0; }; sh.castShadow = true; sh.frustumCulled = false; sh.customDepthMaterial = this.depth; sh.geometry.instanceCount = 0; this.group.add(sh); this.nNear = this.nAll = 0; sh.onBeforeShadow = (r, o, c, sc) => { sh.geometry.instanceCount = sc.right > 200 ? this.nAll : this.nNear; };
    this.bounds = []; for (let j = 0; j < CH; j++) for (let i = 0; i < CH; i++) { let lo = 1e9, hi = -1e9; for (let b = 0; b <= CELLS; b += 4) for (let a = 0; a <= CELLS; a += 4) { const h = H[Math.min(N - 1, j * CELLS + b) * N + Math.min(N - 1, i * CELLS + a)]; lo = Math.min(lo, h); hi = Math.max(hi, h); } this.bounds.push({ x: i * CS - HALF, z: j * CS - HALF, lo, hi, box: new THREE.Box3(new THREE.Vector3(i * CS - HALF, lo - 14, j * CS - HALF), new THREE.Vector3((i + 1) * CS - HALF, hi + 6, (j + 1) * CS - HALF)) }); }
    this.fr = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.water(tex); this.backdrop(tex);
  }
  get vtx() { return `vec2 hw=position.xz+iOff; ivec2 hi=clamp(ivec2((hw+3072.)/3.+.5),ivec2(0),ivec2(2047)); vec3 transformed=vec3(hw.x,texelFetch(uH,hi,0).r-position.y,hw.y);`; }
  grid(st) {
    const n = CELLS / st, P = [], I = [], W = n + 1, skirt = 1.2 * st + 1; for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) P.push(i * st * CELL, 0, j * st * CELL);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const a = j * W + i, b = a + 1, c = a + W, d = c + 1; I.push(a, c, b, b, c, d); }
    const edge = (f, flip) => { let prev = -1, pi = -1; for (let k = 0; k <= n; k++) { const [i, j] = f(k), top = j * W + i, id = P.length / 3; P.push(i * st * CELL, skirt, j * st * CELL); if (prev >= 0) { flip ? I.push(pi, top, prev, top, id, prev) : I.push(pi, prev, top, top, prev, id); } prev = id; pi = top; } };
    edge(k => [k, 0], true); edge(k => [k, n], false); edge(k => [0, k], false); edge(k => [n, k], true);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I); return g;
  }
  inst(g, max) { const a = new THREE.InstancedBufferGeometry(); a.index = g.index; a.setAttribute('position', g.attributes.position); const n = new Float32Array(g.attributes.position.count * 3); for (let i = 1; i < n.length; i += 3) n[i] = 1; a.setAttribute('normal', new THREE.BufferAttribute(n, 3)); const o = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2); o.setUsage(THREE.DynamicDrawUsage); a.setAttribute('iOff', o); a.instanceCount = 0; return a; }
  material() {
    const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0 }); m.normalMapType = THREE.TangentSpaceNormalMap;
    return patch(m, 'terrain', s => {
      s.vertexShader = rep(rep(s.vertexShader, '#include <common>', '#include <common>\nattribute vec2 iOff; uniform highp sampler2D uH; uniform sampler2D uTN;'), '#include <begin_vertex>', this.vtx + ' { float ds=distance(transformed,cameraPosition); float rd=texelFetch(uTN,hi,0).b*40.-8.; transformed.y-=smoothstep(140.,1300.,ds)*7.*(1.-smoothstep(2.,24.,rd)); }');
      s.fragmentShader = rep(s.fragmentShader, '#include <fog_pars_fragment>', `#include <fog_pars_fragment>
uniform sampler2D uTN,tGr,tDi,tDn,tRo,tRn,uZ; uniform vec4 uPort[2]; uniform vec4 uPortY;
vec3 gN; float gR; vec3 gD;
vec3 tri(sampler2D t,vec3 p,vec3 b){ return texture2D(t,p.zy).rgb*b.x+texture2D(t,p.xz).rgb*b.y+texture2D(t,p.xy).rgb*b.z; }
void ground(){ vec3 w=vFogW; vec4 t=texture2D(uTN,(w.xz+3073.5)/6144.); vec3 n; n.xz=t.rg*2.-1.; n.y=sqrt(max(.02,1.-dot(n.xz,n.xz))); float dist=length(w-cameraPosition), near=1.-smoothstep(25.,110.,dist), mid=1.-smoothstep(120.,520.,dist);
 for(int i=0;i<2;i++){ vec2 r=w.xz-uPort[i].xy; float al=dot(r,uPort[i].zw), la=dot(r,vec2(-uPort[i].w,uPort[i].z)); float y=w.y-(i==0?uPortY.x:uPortY.y); if(abs(al)<17.&&abs(la)<7.6&&y<7.4-la*la*.055) discard; float ou=i==0?-al:al; if(ou>.0&&ou<14.&&abs(la)<13.4&&y>max(1.2,(abs(la)-11.)*2.)) discard; }
 float rd=t.b*40.-8., cov=t.a; vec4 n1=texture2D(uNoise,w.xz*.0017), n2=texture2D(uNoise,w.xz*.0137), n3=texture2D(uNoise,w.xz*.093);
 vec3 g=texture2D(tGr,w.xz*.21).rgb; g=mix(g,texture2D(tGr,mat2(.8,-.6,.6,.8)*w.xz*.047).rgb,.35+.4*(1.-near)); float gl=dot(g,vec3(.33)); vec3 lush=vec3(.082,.118,.030), dry=vec3(.142,.140,.048), deep=vec3(.040,.066,.020); vec3 tint=mix(mix(lush,dry,smoothstep(.45,.78,n1.r*.6+n2.r*.4)),deep,smoothstep(.5,.25,n1.g)*.0+cov*.55); vec3 gc=tint*(.35+gl/.052*.55); gc=mix(tint*(.75+.5*n3.r),gc,.35+.65*mid);
 vec3 dc=texture2D(tDi,w.xz*.23).rgb; dc=mix(dc,texture2D(tDi,w.xz*.061).rgb,.4)*vec3(1.55,1.45,1.3);
 vec3 b=pow(abs(n),vec3(5.)); b/=b.x+b.y+b.z; vec3 r1=tri(tRo,w*.085,b),r2=tri(tRo,w*.0193,b); vec3 rc=mix(r1*r1,r2*r2,.45)*1.25; float rh=dot(r1,vec3(.33));
 vec3 sc=mix(vec3(.50,.41,.275),vec3(.60,.51,.37),n3.r)*(.86+.28*n2.r);
 float slope=n.y+(n2.r-.5)*.16+(rh-.45)*.18; float kr=1.-smoothstep(.70,.80,slope); float ks=(1.-smoothstep(2.0,3.0,w.y+(n2.g-.5)*1.4))*(1.-kr*.9); float kd=max(1.-smoothstep(.4,2.6,rd+(n3.r-.5)*2.6),0.)*.92; kd=max(kd,smoothstep(.25,.9,cov+(n3.g-.5)*.5)*.62); kd=max(kd,smoothstep(.63,.74,n2.r*.6+n3.g*.4)*.55)*(1.-kr);
 float zn=texture2D(uZ,(w.xz+3072.)/6144.).r; kd=max(kd,smoothstep(.15,.5,zn+(n3.r-.5)*.5)*(1.-smoothstep(.45,.6,zn))*.6); vec3 c=mix(gc,dc,kd); c=mix(c,rc,kr); c=mix(c,sc,ks); float hi=smoothstep(330.,560.,w.y+(n1.g-.5)*160.); c=mix(c,mix(rc,vec3(.20,.19,.13),.4),hi*.75*(1.-kr));
 if(zn>.45){ float pv=smoothstep(.5,.62,zn+(n2.r-.5)*.22); vec2 sl=abs(fract(w.xz/vec2(.6,.6))-.5); float jt=smoothstep(.455,.49,max(sl.x,sl.y))*near; vec3 pc=mix(vec3(.23,.225,.215),vec3(.30,.29,.27),n2.g)*(.72+.5*n3.r)*(1.-.35*jt); pc=mix(pc,vec3(.10,.10,.10)*(.7+.5*n3.g),smoothstep(.5,.56,n1.r)*.8); c=mix(c,pc,pv*(1.-kr)); kd=mix(kd,1.,pv); }
 vec3 dn=texture2D(tDn,w.xz*.23).rgb*2.-1.; vec3 rn=(texture2D(tRn,w.zy*.085).rgb*2.-1.)*b.x+(texture2D(tRn,w.xz*.085).rgb*2.-1.)*b.y+(texture2D(tRn,w.xy*.085).rgb*2.-1.)*b.z; vec2 d2=mix(dn.xy*.55*near,rn.xy*.9*mid,kr); d2=mix(d2,(vec2(texture2D(uNoise,w.xz*.31).r,texture2D(uNoise,w.xz*.31+.4).r)-.5)*.35*near,ks); float gm=(1.-kr)*(1.-ks)*(1.-kd); vec4 n4=texture2D(uNoise,mat2(.8,.6,-.6,.8)*w.xz*.0571+.3); d2+=(vec2(n3.r+n4.g,n3.g+n4.r)*.5-.5)*.42*gm*mid*(1.-.6*smoothstep(40.,160.,distance(w,cameraPosition)));
 n=normalize(n+vec3(d2.x,0.,d2.y)); gR=mix(.93,.82,kr); float wetS=ks*(1.-smoothstep(.25,.9,w.y+(n2.r-.5)*.5)); c*=mix(1.,.42,wetS); gR=mix(gR,.22,wetS); float wt=uWet*(1.-.25*gm); c*=1.-.42*wt; gR=mix(gR,.42,wt*.8);
 c*=1.-.35*cov*(1.-kr); if(w.y<0.) c*=exp(w.y*vec3(.5,.18,.15)); gN=n; gD=c; }`);
      s.fragmentShader = rep(s.fragmentShader, '#include <map_fragment>', 'ground(); diffuseColor.rgb=gD;'); s.fragmentShader = rep(s.fragmentShader, '#include <roughnessmap_fragment>', 'float roughnessFactor=gR;'); s.fragmentShader = rep(s.fragmentShader, '#include <normal_fragment_begin>', 'vec3 normal=normalize((viewMatrix*vec4(gN,0.)).xyz); vec3 nonPerturbedNormal=normal; float faceDirection=1.;');
    }, this.uni);
  }
  water(tex) {
    const P = [], I = [], A = 160, rs = [0]; for (let r = 3; r < 15500; r *= 1.075) rs.push(r); for (const r of rs) for (let a = 0; a < A; a++) P.push(Math.cos(a / A * 6.28318) * r, 0, Math.sin(a / A * 6.28318) * r); for (let j = 0; j < rs.length - 1; j++) for (let a = 0; a < A; a++) { const p = j * A + a, q = j * A + (a + 1) % A; I.push(p, q, p + A, q, q + A, p + A); } const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I);
    this.wm = new THREE.ShaderMaterial({ transparent: true, fog: false, uniforms: { ...U, uH: this.uni.uH, tW: { value: tex.waterN }, uAmb: { value: new THREE.Color() } },
      vertexShader: `uniform float uTime; varying vec3 vW; ${HEIGHT_FN} void main(){ vec4 w=modelMatrix*vec4(position,1.); float dp=clamp(-hAt(w.xz)*.25,0.,1.); float d=length(w.xz-cameraPosition.xz); float f=dp*(1.-smoothstep(150.,600.,d)); vec2 a=vec2(.9,.43)*.18,b=vec2(.5,-.86)*.31; float p=dot(w.xz,a)+uTime*1.25,q=dot(w.xz,b)+uTime*1.7; w.y+=(sin(p)*.17+sin(q)*.09)*f; vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
      fragmentShader: `precision highp float; varying vec3 vW; uniform sampler2D tW; uniform vec3 uAmb; #define SSR_STEPS 0
`.replace(' #define', '\n#define') + `__SSR__${GLOBAL_PARS}${HEIGHT_FN}
      void main(){ vec3 V=cameraPosition-vW; float d=length(V); V/=d; vec2 p=vW.xz; float in1=step(max(abs(p.x),abs(p.y)),3070.); float dep=in1>.5?-hAt(p):40.; if(dep<-.6) discard; float t=uTime;
       vec2 n=(texture2D(tW,p*.021+vec2(.012,.007)*t).xy-.5)*1.1+(texture2D(tW,mat2(.8,.6,-.6,.8)*p*.0063-vec2(.004,.005)*t).xy-.5)*1.5+(texture2D(tW,mat2(.6,-.8,.8,.6)*p*.083+vec2(-.03,.022)*t).xy-.5)*.7*(1.-smoothstep(40.,260.,d)); float gust=.55+.7*texture2D(uNoise,p*.0011+t*.0012).r; n*=gust*(.55+.45*smoothstep(0.,3.,dep))*(1.+uWet*.5); if(uRain>.01){ n+=(vec2(texture2D(uNoise,p*.9+t*.9).a,texture2D(uNoise,p*.9-t*.7).a)-.5)*.35*uRain*(1.-smoothstep(20.,90.,d)); } float flat1=1./(1.+d*.0022); vec3 N=normalize(vec3(n.x*flat1,1.,n.y*flat1));
       float nv=max(dot(N,V),.02), F=.02+.98*pow(1.-nv,5.); vec3 R=reflect(-V,N); R.y=abs(R.y)+.004; R=normalize(R); vec3 sky=skyLod(R,1.+smoothstep(200.,3000.,d)*2.5);
       if(uSSR>.5){ float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); vec4 h=ssr(vW,normalize(mix(reflect(-V,vec3(0.,1.,0.)),R,.35)),j); sky=mix(sky,h.rgb,h.a*.9); }
       float sh=cloudShadow(vW); vec3 L=uSunDir,H=normalize(L+V); float a=.055+.16*smoothstep(100.,2500.,d)+uWet*.05,a2=a*a; a2*=a2; float nh=max(dot(N,H),0.),q=nh*nh*(a2-1.)+1.; float sp=a2/(3.14159*q*q)*F*.5; float nl=max(dot(N,L),0.);
       vec3 irr=uSunCol*max(L.y,0.)*sh+uAmb*3.14159; float dd=max(dep,0.); vec3 deep=vec3(.0035,.020,.030),shal=vec3(.018,.115,.105); vec3 body=mix(shal,deep,1.-exp(-dd*.22)); vec3 sand=vec3(.45,.38,.26)*.55*exp(-dd*vec3(1.15,.42,.36)); vec3 c=(body*.9+sand*.32)*irr*(1.-F); c+=pow(max(dot(V,-L)*.5+.5,0.),4.)*shal*uSunCol*.03*gust; c+=sky*F+uSunCol*min(sp,90.)*nl*sh;
       float fn=texture2D(uNoise,p*.05+t*.01).r,fm=texture2D(uNoise,p*.31-t*.02).g; float w1=sin(dd*2.1-t*.9+fn*7.)*.5+.5; float foam=smoothstep(.55,.95,w1*(.55+fm*.7))*(1.-smoothstep(.4,2.4,dd))+(1.-smoothstep(.0,.22,dd+(fm-.5)*.25)); foam=clamp(foam*in1,0.,1.); c=mix(c,vec3(.75)*irr*.32,foam*.8);
       gl_FragColor=vec4(applyFog(c,vW),mix(1.,smoothstep(-.05,.30,dep),in1)); }` });
    this.wm._key = 'water'; const m = this.sea = new THREE.Mesh(g, this.wm); m.frustumCulled = false; m.renderOrder = -5; this.group.add(m); this.setSSR(this.q.ssr);
  }
  setSSR(n) { this.wm.fragmentShader = this.wm.fragmentShader.replace(/#define SSR_STEPS 0\n__SSR__|#define SSR_STEPS \d+\n#define SSR_GROW [\d.]+\n/, `#define SSR_STEPS ${n}\n#define SSR_GROW ${(n ? Math.pow(400, 1 / n) : 1.5).toFixed(4)}\n`); this.wm.needsUpdate = true; }
  backdrop(tex) { // coarse polar mesh beyond the playable square; includes the volcano
    const w = this.w, A = 420, rs = []; for (let r = 2900; r < 15800; r *= 1.031) rs.push(r); const P = [], Cc = [], I = [], V = [-4300, -10400]; const n = w.noise2;
    const h = (x, z) => { const inn = Math.max(Math.abs(x), Math.abs(z)); let y = w.shape(clamp(x, -4090, 4090), clamp(z, -4090, 4090)); if (x > 3300 || z > 2700 && x > -4090) y = Math.min(y, -20); if (inn > 4090 && y > 0) y = y * .8 + 260 * n.ridge(x / 1900, z / 1900, 5) * smooth(4090, 6000, inn); const d = Math.hypot(x - V[0], z - V[1]), ang = Math.atan2(z - V[1], x - V[0]); const gul = n.n(Math.cos(ang) * 5.5, Math.sin(ang) * 5.5) * .6 + n.n(Math.cos(ang) * 14, Math.sin(ang) * 14) * .4; let f = 3150 * Math.exp(-d / 2650) - 90; f = Math.min(f, 2790 + gul * 38 - Math.max(0, 210 - d) * .28); f += gul * 95 * smooth(300, 1600, d) * smooth(7500, 2500, d); return { y: Math.max(y, f), f }; };
    for (const r of rs) for (let a = 0; a < A; a++) { const t = a / A * 6.283185, x = Math.cos(t) * r, z = Math.sin(t) * r, q = h(x, z); let y = q.y; if (Math.max(Math.abs(x), Math.abs(z)) < 3080) y = Math.min(y, w.rawHeight(x, z)) - 30; P.push(x, y, z); }
    for (let j = 0; j < rs.length - 1; j++) for (let a = 0; a < A; a++) { const p = j * A + a, q = j * A + (a + 1) % A; if (P[p * 3 + 1] < -15 && P[q * 3 + 1] < -15 && P[(p + A) * 3 + 1] < -15) continue; I.push(p, q, p + A, q, q + A, p + A); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setIndex(I); g.computeVertexNormals();
    // a dedicated high-resolution cone for the volcano
    const m = patch(new THREE.MeshStandardMaterial({ roughness: .95 }), 'far', s => { s.fragmentShader = rep(s.fragmentShader, '#include <map_fragment>', `vec3 fn=normalize(cross(dFdx(vFogW),dFdy(vFogW))); fn*=sign(fn.y+1e-5); vec4 q1=texture2D(uNoise,vFogW.xz*.0004),q2=texture2D(uNoise,vFogW.xz*.0031); float sl=fn.y+(q2.r-.5)*.3; vec3 c=mix(vec3(.028,.052,.02),vec3(.06,.085,.03),q2.r); c=mix(c,vec3(.13,.115,.10),1.-smoothstep(.62,.80,sl)); c=mix(c,vec3(.12,.085,.07),smoothstep(850.,1350.,vFogW.y+(q2.r-.5)*420.)); float sn=smoothstep(1500.,2000.,vFogW.y+(q2.r-.5)*760.+(q1.g-.5)*420.); c=mix(c,vec3(.86,.89,.94),sn); diffuseColor.rgb=c;`); s.fragmentShader = rep(s.fragmentShader, '#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nvec3 qn=vec3(texture2D(uNoise,vFogW.xz*.0021).r-.5,0.,texture2D(uNoise,vFogW.xz*.0021+.37).r-.5); normal=normalize(normal+(viewMatrix*vec4(qn*.9,0.)).xyz);'); });
    this.far = new THREE.Mesh(g, m); this.far.frustumCulled = false; this.group.add(this.far);
    { const R = [], pp = [], ii = [], AA = 240; for (let r = 0; r < 5200; r = r * 1.05 + 26) R.push(r); for (const r of R) for (let a = 0; a < AA; a++) { const t = a / AA * 6.283185, x = V[0] + Math.cos(t) * r, z = V[1] + Math.sin(t) * r; pp.push(x, h(x, z).f + 2, z); } for (let j = 0; j < R.length - 1; j++) for (let a = 0; a < AA; a++) { const p = j * AA + a, q = j * AA + (a + 1) % AA; ii.push(p, q, p + AA, q, q + AA, p + AA); } const g2 = new THREE.BufferGeometry(); g2.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pp), 3)); g2.setIndex(ii); g2.computeVertexNormals(); this.fuji = new THREE.Mesh(g2, m); this.fuji.frustumCulled = false; this.group.add(this.fuji); }
  }
  update(cam, view = 1, f = null) {
    this.pm.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.fr.setFromProjectionMatrix(this.pm); const c = cam.position, cnt = [0, 0, 0, 0], D = [150 * view, 420 * view, 1100 * view]; const arr = this.meshes.map(m => m.geometry.attributes.iOff.array);
    for (const b of this.bounds) { if (b.hi < -12) continue; if (!this.fr.intersectsBox(b.box)) continue; const dx = Math.max(b.x - c.x, 0, c.x - b.x - CS), dz = Math.max(b.z - c.z, 0, c.z - b.z - CS), d = Math.hypot(dx, dz); const l = d < D[0] ? 0 : d < D[1] ? 1 : d < D[2] ? 2 : 3, k = cnt[l]++; arr[l][k * 2] = b.x; arr[l][k * 2 + 1] = b.z; }
    this.meshes.forEach((m, i) => { m.geometry.instanceCount = cnt[i]; m.visible = cnt[i] > 0; const a = m.geometry.attributes.iOff; a.clearUpdateRanges(); a.addUpdateRange(0, cnt[i] * 2); a.needsUpdate = true; });
    if (f) { // chunks that can shade the area around f, nearest to the light ray first
      const L = U.uSunDir.value, hl = Math.hypot(L.x, L.z) || 1, ux = L.x / hl, uz = L.z / hl, a = this.shadow.geometry.attributes.iOff, l = []; for (const b of this.bounds) { const dx = b.x + CS / 2 - f.x, dz = b.z + CS / 2 - f.z, al = dx * ux + dz * uz; if (al < -640 || al > 1700) continue; const la = Math.abs(dx * uz - dz * ux); if (la > 620) continue; l.push([al < 0 ? Math.hypot(dx, dz) : la, b]); }
      l.sort((p, q) => p[0] - q[0]); this.nAll = Math.min(198, l.length); this.nNear = 0; for (let i = 0; i < this.nAll; i++) { if (l[i][0] < 210) this.nNear = i + 1; a.array[i * 2] = l[i][1].x; a.array[i * 2 + 1] = l[i][1].z; } this.shadow.geometry.instanceCount = this.nAll; a.needsUpdate = true;
    }
    this.sea.position.set(c.x, 0, c.z);
  }
}

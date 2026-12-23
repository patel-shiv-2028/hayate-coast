// Physically based single-scattering sky with ray-marched clouds, rendered progressively into a
// panorama that also feeds fog, ambient light and reflections. Handles sun, moon and stars.
import * as THREE from 'three';
import { Pass, rt, U } from './gfx.js';
import { rng, clamp, lerp, smooth } from './noise.js';

const ATM = `
const float RE=6360e3, RA=6420e3; const vec3 BR=vec3(5.8e-6,13.5e-6,33.1e-6), BO=vec3(.65e-6,1.881e-6,.085e-6); uniform float uMie;
vec2 rs(vec3 o,vec3 d,float r){ float b=dot(o,d),c=dot(o,o)-r*r,h=b*b-c; if(h<0.) return vec2(1e9,-1e9); h=sqrt(h); return vec2(-b-h,-b+h); }
vec3 dens(float h){ return vec3(exp(-h/8000.),exp(-h/1200.),max(0.,1.-abs(h-25000.)/15000.)); }
vec3 ext(vec3 t){ return exp(-(BR*t.x+vec3(uMie*1.1)*t.y+BO*t.z)); }
vec3 sunT(vec3 p,vec3 s){ vec2 g=rs(p,s,RE-200.); if(g.x>0.&&g.x<1e8) return vec3(0.); float L=rs(p,s,RA).y/7.; vec3 t=vec3(0.); for(int i=0;i<7;i++){ vec3 q=p+s*L*(float(i)+.5); t+=dens(length(q)-RE)*L; } return ext(t); }
float pr(float m){ return .0596831*(1.+m*m); } float pm(float m,float g){ float k=1.+g*g-2.*g*m; return .1193662*(1.-g*g)*(1.+m*m)/((2.+g*g)*k*sqrt(k)); }`;
const CLOUD = `
uniform highp sampler3D tN; uniform sampler2D tW; uniform float uCov,uDen,uOver; uniform vec2 uOff;
float rm(float v,float a,float b,float c,float d){ return c+(clamp(v,a,b)-a)/(b-a)*(d-c); }
float cd(vec3 p,float hi){ float h=clamp((p.y-1500.)/2100.,0.,1.); vec2 w=p.xz*.000028+uOff; float c=texture(tW,w).r*.62+texture(tW,w*2.9+.17).r*.38; c=smoothstep(1.-uCov,1.-uCov+.42,c); float pf=smoothstep(0.,.10,h)*(1.-smoothstep(.35+.3*c,1.,h)); vec3 q=p*.00032; q.xz+=uOff*4.; vec4 n=textureLod(tN,q,0.); float b=n.r*.7+n.g*.2+n.b*.1; float d=rm(b*pf,1.-c,1.,0.,1.)*c; d=mix(d,pf*c*(.35+.65*b)*.7,uOver); if(d>0.&&hi>.5){ vec4 e=textureLod(tN,p*.0021+vec3(uOff*9.,0.).xzy,0.); d=rm(d,(e.g*.6+e.b*.4)*.34,1.,0.,1.); } return max(d,0.)*uDen; }`;

export class Sky {
  constructor(renderer, q) {
    this.r = renderer; this.q = q; this.day = 10; this.rate = 0; this.cov = .46; this.over = 0; this.off = new THREE.Vector2(.13, .37); this.phase = 0; this.queue = 0; this.sun = new THREE.Vector3(); this.ld = new THREE.Vector3(); this.col = new THREE.Color();
    this.noise3(); const mk = () => rt(q.sky[0], q.sky[1], { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping }); this.A = mk(); this.B = mk(); this.C = mk();
    this.p = new Pass(`varying vec2 vUv; uniform vec3 uL,uE; uniform float uNightAmt,uSteps; ${ATM}${CLOUD}
      void main(){ float az=(vUv.x-.5)*6.2831853, el=vUv.y*vUv.y*1.6707963-.1; vec3 d=vec3(cos(el)*cos(az),sin(el),cos(el)*sin(az)); vec3 o=vec3(0.,RE+60.,0.), dd=d; if(dd.y<.002) dd=normalize(vec3(d.x,.002,d.z)); float m=dot(dd,uL); float L=rs(o,dd,RA).y; vec3 t=vec3(0.),R=vec3(0.),M=vec3(0.),ms=vec3(0.); float pv=0.;
       for(int i=0;i<18;i++){ float x=(float(i)+.5)/18.; float s=L*x*x, ds=L*(2.*x)/18.; vec3 p=o+dd*s; vec3 e=dens(length(p)-RE); t+=e*ds*.5; vec3 a=sunT(p,uL)*ext(t); R+=a*e.x*ds; M+=a*e.y*ds; ms+=ext(t)*e.x*ds; t+=e*ds*.5; }
       vec3 sunG=sunT(o,uL); float up=clamp(uL.y*1.5+.18,0.,1.); vec3 c=uE*(R*BR*pr(m)+M*uMie*(pm(m,.78)+.0)+ ms*BR*.055*up*vec3(.8,.95,1.1)); vec3 sky=c;
       float my=clamp((el+.1)/.1,0.,1.);
       if(uCov>.01&&d.y>.004){ vec3 oc=vec3(0.,RE,0.); vec2 a=rs(o,d,RE+1500.),b=rs(o,d,RE+3600.); float t0=a.y,t1=min(b.y,a.y+16000.); if(t0<62000.){ float N=uSteps, ds=(t1-t0)/N; float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); float T=1.; vec3 acc=vec3(0.); float dist=0.,wsum=0.; vec3 amb=uE*(ms*BR*.12*up)+sky*.55+uNightAmt*vec3(.0022,.0027,.0040); float ph=mix(pm(m,.72),pm(m,-.18),.45)*1.0+.035; vec3 sl=sunT(vec3(0.,RE+2500.,0.),uL)*uE;
         for(int i=0;i<110;i++){ if(float(i)>=N||T<.015) break; float s=t0+ds*(float(i)+j); vec3 p=d*s; p.y=length(o+d*s)-RE; float k=cd(p,1.); if(k>.001){ float ls=0.; float st=70.; vec3 lp=p; for(int q=0;q<5;q++){ lp+=uL*st; ls+=cd(lp,q<2?1.:0.)*st; st*=1.7; } float hh=clamp((p.y-1500.)/2100.,0.,1.); float od=k*ds; float be=exp(-ls)*.72+exp(-ls*.22)*.28; float pw=1.-exp(-k*180.-.12); vec3 li=sl*(be*ph*pw*2.1)*9.+amb*(.55+.75*hh); float tr=exp(-od); acc+=T*li*(1.-tr); wsum+=T*(1.-tr); dist+=s*T*(1.-tr); T*=tr; } }
         float av=dist/max(wsum,1e-4); float fade=exp(-av/30000.)*smoothstep(.004,.04,d.y); c=mix(c,acc+c*T,fade); pv=(1.-T)*fade; } }
       // thin high cirrus
       if(d.y>.01){ float s=8200./max(d.y,.05); vec2 q=d.xz*s*.00004+uOff*2.; float ci=texture(tW,q*vec2(1.,3.2)).r*.6+texture(tW,q*vec2(3.,7.)+.4).r*.4; ci=smoothstep(.5,.86,ci)*(1.-pv)*smoothstep(.01,.2,d.y)*.42; vec3 sl=sunT(vec3(0.,RE+8000.,0.),uL)*uE; c=mix(c,c*.6+sl*(pm(m,.7)*.35+.02),ci); }
       c+=uNightAmt*vec3(.0032,.0050,.0098)*(1.+1.6*exp(-max(d.y,0.)*5.))*(1.-pv*.4); gl_FragColor=vec4(max(c,vec3(0.)),pv); }`,
      { uL: { value: this.ld }, uE: { value: new THREE.Vector3(20, 20, 20) }, uNightAmt: { value: 0 }, uSteps: { value: q.sky[0] > 2500 ? 100 : 72 }, uMie: { value: 5e-6 }, tN: { value: this.n3 }, tW: { value: null }, uCov: { value: .5 }, uDen: { value: .011 }, uOver: { value: 0 }, uOff: { value: new THREE.Vector2() } });
    // visible dome
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false, uniforms: { ...U, uSunDisc: { value: new THREE.Color() }, uTrue: { value: this.sun }, uMoon: { value: new THREE.Vector3() }, uStar: { value: 0 }, uProbe: { value: 0 }, uGround: { value: new THREE.Color() } },
      vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position*100.,1.); gl_Position=p.xyww; }',
      fragmentShader: `varying vec3 vD; uniform sampler2D uSkyA,uSkyB; uniform float uSkyMix,uStar,uProbe,uTime; uniform vec3 uSunDisc,uTrue,uMoon,uGround; vec2 skyUV(vec3 d){ float el=asin(clamp(d.y,-1.,1.)); return vec2(atan(d.z,d.x)*.15915494+.5, sqrt(clamp((el+.1)/1.6707963,0.,1.))); }
       float hh(vec3 p){ p=fract(p*.3183099+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
       void main(){ vec3 d=normalize(vD); vec2 u=skyUV(d); vec2 px=.85/vec2(textureSize(uSkyA,0)); vec4 s=vec4(0.); for(int i=0;i<5;i++){ vec2 o=i==0?vec2(0.):vec2(i<3?float(i)*2.-3.:0.,i>2?float(i)*2.-7.:0.); vec2 q=u+o*px; s+=mix(textureLod(uSkyA,q,uProbe*2.),textureLod(uSkyB,q,uProbe*2.),uSkyMix)*.2; } vec3 c=s.rgb; float clr=1.-s.a; float m=dot(d,uTrue); if(uProbe<.5){ float r=smoothstep(.99995,.999972,m); c+=uSunDisc*(r*260.+pow(max(m,0.),2600.)*3.)*clr*smoothstep(-.02,.01,d.y);
          if(uStar>.01&&d.y>-.02){ vec3 g=d*190.; vec3 i=floor(g); float h=hh(i); if(h>.985){ vec3 f=fract(g)-.5-(vec3(hh(i+1.),hh(i+2.),hh(i+3.))-.5)*.5; float b=(1.-smoothstep(0.,.16,length(f)))*(.4+3.*pow(hh(i+5.),9.)); c+=b*mix(vec3(1.,.8,.65),vec3(.7,.85,1.),hh(i+7.))*uStar*.05*clr*(.75+.25*sin(uTime*3.+h*900.))*smoothstep(0.,.25,d.y); } float mm=dot(d,uMoon); float r2=smoothstep(.99985,.99990,mm); vec3 mt=normalize(cross(uMoon,vec3(0.,1.,0.))); vec2 q=vec2(dot(d,mt),dot(d,cross(mt,uMoon)))*60.; c=mix(c,vec3(1.,.96,.88)*.55*(.8+.2*sin(q.x*7.)*sin(q.y*9.+1.)),r2*clr*uStar); c+=vec3(.6,.7,.9)*pow(max(mm,0.),900.)*.012*uStar*clr; } }
        if(uProbe>.5&&d.y<0.) c=mix(c,uGround,1.-smoothstep(-.12,0.,d.y)); gl_FragColor=vec4(c,1.); }`
    })); this.dome.material._key = 'dome'; this.dome.material.onBeforeCompile = () => { }; this.dome.frustumCulled = false; this.dome.renderOrder = 1000; this.dome.material.depthFunc = THREE.LessEqualDepth;
    this.cube = new THREE.WebGLCubeRenderTarget(64, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); this.cc = new THREE.CubeCamera(.1, 1000, this.cube); this.ps = new THREE.Scene(); this.pd = this.dome.clone(); this.pd.material = this.dome.material.clone(); this.pd.material._key = 'dome'; this.pd.material.onBeforeCompile = () => { }; Object.assign(this.pd.material.uniforms, this.dome.material.uniforms, { uProbe: { value: 1 } }); this.ps.add(this.pd); this.pmrem = new THREE.PMREMGenerator(renderer);
  }
  noise3() { // tileable worley/value mix, 64^3
    const S = 64, d = new Uint8Array(S * S * S * 4), R = rng(5); const wor = f => { const pts = []; for (let i = 0; i < f * f * f; i++) pts.push([R(), R(), R()]); return (x, y, z) => { x *= f; y *= f; z *= f; const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z); let b = 9; for (let k = -1; k < 2; k++) for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const p = pts[((Z + k + f) % f * f + (Y + j + f) % f) * f + (X + i + f) % f], dx = X + i + p[0] - x, dy = Y + j + p[1] - y, dz = Z + k + p[2] - z, q = dx * dx + dy * dy + dz * dz; if (q < b) b = q; } return 1 - Math.min(1, Math.sqrt(b)); }; };
    const val = f => { const g = new Float32Array(f * f * f).map(() => R()), s = t => t * t * (3 - 2 * t); return (x, y, z) => { x *= f; y *= f; z *= f; const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = s(x - X), v = s(y - Y), w = s(z - Z), at = (i, j, k) => g[((Z + k) % f * f + (Y + j) % f) * f + (X + i) % f]; return lerp(lerp(lerp(at(0, 0, 0), at(1, 0, 0), u), lerp(at(0, 1, 0), at(1, 1, 0), u), v), lerp(lerp(at(0, 0, 1), at(1, 0, 1), u), lerp(at(0, 1, 1), at(1, 1, 1), u), v), w); }; };
    const w1 = wor(4), w2 = wor(8), w3 = wor(14), v1 = val(4), v2 = val(8), v3 = val(16); let o = 0; for (let k = 0; k < S; k++) for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) { const x = i / S, y = j / S, z = k / S, a = w1(x, y, z), b = w2(x, y, z), c = w3(x, y, z), p = v1(x, y, z) * .55 + v2(x, y, z) * .3 + v3(x, y, z) * .15; const wf = a * .6 + b * .28 + c * .12; d[o++] = 255 * clamp(p * .55 + wf * .62 - .06, 0, 1); d[o++] = 255 * (b * .65 + c * .35); d[o++] = 255 * c; d[o++] = 255 * p; }
    const t = this.n3 = new THREE.Data3DTexture(d, S, S, S); t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
  }
  // solar path for a spring day at ~35 N. hour in 0..24
  solar(h) { const H = (h - 11.8) / 12 * Math.PI, lat = .61, dec = .16; const y = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos(H), e = -Math.cos(dec) * Math.sin(H), n = Math.cos(lat) * Math.sin(dec) - Math.sin(lat) * Math.cos(dec) * Math.cos(H); return new THREE.Vector3(e, y, -n).normalize(); }
  trans(y) { // JS twin of the shader's transmittance for the directional light
    const RE = 6360e3, RA = 6420e3, dx = Math.sqrt(Math.max(0, 1 - y * y)), oy = RE + 60, b = oy * y, L = -b + Math.sqrt(Math.max(0, b * b - oy * oy + RA * RA)); let a = 0, m = 0, o = 0; for (let i = 0; i < 24; i++) { const s = L * (i + .5) / 24, h = Math.hypot(dx * s, oy + y * s) - RE; if (h < -300) return [0, 0, 0]; a += Math.exp(-h / 8000) * L / 24; m += Math.exp(-h / 1200) * L / 24; o += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * L / 24; } const mie = this.p.u.uMie.value * 1.1; return [[5.8e-6, .65e-6], [13.5e-6, 1.881e-6], [33.1e-6, .085e-6]].map(([r, z]) => Math.exp(-(r * a + mie * m + z * o))); }
  // derive light colours for the current hour and weather
  update() {
    const s = this.sun.copy(this.solar(this.day)), over = this.over; const moon = new THREE.Vector3(-s.x * .8, Math.max(.35, -s.y), -s.z * .55 - .5).normalize(); this.dome.material.uniforms.uMoon.value.copy(moon);
    const night = smooth(-.045, -.13, s.y), useMoon = s.y < -.075; this.night = smooth(.09, -.06, s.y); const mie = 6.5e-6 + 9e-6 * over + 5e-6 * smooth(.35, .02, Math.abs(s.y)); this.p.u.uMie.value = mie;
    const tr = this.trans(Math.max(s.y, -.012)), fade = smooth(-.03, .03, s.y); let c = tr.map(v => v * 20 * fade * (1 - .985 * smooth(.25, .85, over))); if (useMoon) { const k = .20 * smooth(-.075, -.16, s.y) * (1 - .9 * over); c = [.62 * k, .78 * k, 1.05 * k]; }
    this.ld.copy(useMoon ? moon : s); this.col.setRGB(...c); U.uSunDir.value.copy(this.ld); U.uSunCol.value.copy(this.col); const d = this.dome.material.uniforms; d.uSunDisc.value.setRGB(...tr.map(v => v * (1 - over * .97) * fade)); d.uStar.value = smooth(-.02, -.16, s.y) * (1 - over);
    this.lightVis = useMoon ? 1 : fade; return this;
  }
  setPassUniforms() {
    const u = this.p.u, s = this.sun, useMoon = s.y < -.075; u.uL.value = this._L ||= new THREE.Vector3(); this._L.copy(useMoon ? this.dome.material.uniforms.uMoon.value : s); const e = useMoon ? .05 : 20; u.uE.value.set(e, e, e * (useMoon ? 1.2 : 1)); u.uNightAmt.value = smooth(.02, -.12, s.y); u.uCov.value = lerp(this.cov, .98, this.over); u.uOver.value = this.over; u.uDen.value = lerp(.010, .0065, this.over); u.uOff.value.copy(this.off); u.tW.value = U.uNoise.value; this.pendingSun = s.clone();
  }
  // full refresh, used at start-up and after teleporting through time
  now() { this.update(); this.setPassUniforms(); for (const t of [this.A, this.B]) { this.p.render(this.r, t); } U.uSkyA.value = this.A.texture; U.uSkyB.value = this.B.texture; U.uSkyMix.value = 0; this.stage = 0; this.tile = 0; this.mix = 1; this.env(); }
  // spread the next panorama over many frames, then cross-fade to it
  tick(dt, scene) {
    this.update(); const T = this.q.sky[0] > 2500 ? 96 : 64;
    if (this.stage === 0) { this.setPassUniforms(); this.stage = 1; this.tile = 0; }
    if (this.stage === 1) { const W = this.C.width, H = this.C.height, w = Math.ceil(W / T); this.C.scissorTest = true; this.C.scissor.set(this.tile * w, 0, w, H); this.p.render(this.r, this.C); this.C.scissorTest = false; if (++this.tile >= T) { this.stage = 2; this.C.scissor.set(0, 0, W, H); } }
    else if (this.stage === 2) { const o = this.A; this.A = this.B; this.B = this.C; this.C = o; U.uSkyA.value = this.A.texture; U.uSkyB.value = this.B.texture; U.uSkyMix.value = 0; this.stage = 3; this.mix = 0; }
    else { this.mix = Math.min(1, this.mix + dt / 2.2); U.uSkyMix.value = this.mix; if (this.mix >= .5 && !this._e) { this._e = 1; this.env(); } if (this.mix >= 1) { this.stage = 0; this._e = 0; } }
  }
  env() { // refresh ambient and specular image-based light
    const s = this.sun, g = this.dome.material.uniforms.uGround.value, k = Math.max(0, this.ld.y) * .16 / Math.PI; g.setRGB(this.col.r * k * .85 + .0, this.col.g * k, this.col.b * k * .7); g.r += .0002; g.g += .0002; g.b += .0003; const sa = this.r.shadowMap.autoUpdate; this.r.shadowMap.autoUpdate = false; this.cc.update(this.r, this.ps); this.envRT = this.pmrem.fromCubemap(this.cube.texture, this.envRT || null); this.r.shadowMap.autoUpdate = sa; if (this.scene) { this.scene.environment = this.envRT.texture; }
  }
}

// Renderer setup, shared shader patches (fog, cascaded sun shadow, night light map, SSR) and
// the post-processing chain.
import * as THREE from 'three';

export const QUALITY = {
  low: { lod0: [14, 22], lod1: [150, 85], label: 'Low', scale: .7, msaa: 2, shadow: 1024, cascades: 3, ssr: 0, ao: 0, blur: 0, rays: 0, grass: .3, trees: .55, cube: 64, cubeFaces: 1, sky: [1024, 320], aniso: 2, view: .7 },
  medium: { lod0: [60, 40], lod1: [420, 125], label: 'Medium', scale: .85, msaa: 4, shadow: 1536, cascades: 3, ssr: 12, ao: 1, blur: 1, rays: 1, grass: .6, trees: .8, cube: 128, cubeFaces: 1, sky: [2048, 512], aniso: 4, view: .85 },
  high: { lod0: [140, 55], lod1: [800, 170], label: 'High', scale: 1, msaa: 4, shadow: 2048, cascades: 3, ssr: 20, ao: 1, blur: 1, rays: 1, grass: 1, trees: 1, cube: 256, cubeFaces: 1, sky: [3072, 768], aniso: 8, view: 1 },
  ultra: { lod0: [260, 80], lod1: [1300, 230], label: 'Ultra', scale: 1.25, msaa: 4, shadow: 3072, cascades: 3, ssr: 32, ao: 1, blur: 1, rays: 1, grass: 1.5, trees: 1.3, cube: 256, cubeFaces: 2, sky: [4096, 1024], aniso: 16, view: 1.3 },
};

const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;
// uniforms shared by reference across every material in the world
export const U = {
  uTime: { value: 0 }, uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunCol: { value: new THREE.Color(1, 1, 1) },
  uSkyA: { value: black }, uSkyB: { value: black }, uSkyMix: { value: 0 },
  uFog: { value: new THREE.Vector4(.00012, .0045, 0, 1) }, // density, falloff, base height, inscatter gain
  uWet: { value: 0 }, uNight: { value: 0 }, uLight: { value: black }, uNoise: { value: black }, uCloud: { value: new THREE.Vector4(0, 0, .5, .4) },
  uHist: { value: black }, uPrevVP: { value: new THREE.Matrix4() }, uSSR: { value: 1 }, uCarCube: { value: null }, uTunnel: { value: 0 }, uWind: { value: new THREE.Vector4(.8, .6, 1, 0) }, uRain: { value: 0 },
  uHP: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uHD: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, // headlights: position+power, direction
};

const SKYFN = `
vec2 skyUV(vec3 d){ float el=asin(clamp(d.y,-1.,1.)); return vec2(atan(d.z,d.x)*.15915494+.5, sqrt(clamp((el+.1)/1.6707963,0.,1.))); }
vec3 skyLod(vec3 d,float l){ vec2 u=skyUV(d); return mix(textureLod(uSkyA,u,l).rgb,textureLod(uSkyB,u,l).rgb,uSkyMix); }`;
export const GLOBAL_PARS = `
#ifndef HAYATE_G
#define HAYATE_G
uniform float uTime,uWet,uNight,uSkyMix,uSSR,uTunnel,uRain; uniform vec3 uSunDir,uSunCol; uniform vec4 uFog,uCloud,uWind; uniform sampler2D uSkyA,uSkyB,uLight,uNoise,uHist; uniform mat4 uPrevVP; uniform samplerCube uCarCube; uniform vec4 uHP[6],uHD[6];
${SKYFN}
#ifndef NIGHT_K
#define NIGHT_K 1.
#endif
vec3 nightLight(vec3 w){ vec4 l=texture2D(uLight,w.xz*(1./6144.)+.5); return l.rgb*l.rgb*uNight*24.; }
vec3 headlights(vec3 w,vec3 n){ vec3 s=vec3(0.); for(int i=0;i<6;i++){ float I=uHP[i].w; if(I<=0.) continue; vec3 v=w-uHP[i].xyz; float d=length(v); if(d>190.) continue; v/=max(d,.01); vec3 D=uHD[i].xyz,R=normalize(vec3(-D.z,0.,D.x)),Up=cross(R,D); float x=dot(v,R),y=dot(v,Up),f=dot(v,D); if(f<.2) continue; float sp=.78/max(d,1.); float b=exp(-pow((x-sp)*3.4,2.))+exp(-pow((x+sp)*3.4,2.)); float cut=1.-smoothstep(-.012,.022,y-.02*x); float hi=exp(-(x*x*26.+y*y*120.))*.5; float gz=max(n.y,0.); gz*=gz*gz; float c0=max(dot(n,-v),0.); float nl=mix(pow(c0,.7)*.34,pow(c0,.3)*2.4,gz); s+=vec3(.92,.97,1.08)*I*(b*(cut*.9+.012)+hi)*nl/mix(d*d*.42+24.,d*d*.12+90.,gz)*smoothstep(.2,.6,f)*mix(.28,1.,smoothstep(2.,18.,d)); } return s; }
float cloudShadow(vec3 w){ vec2 p=(w.xz+uSunDir.xz/max(uSunDir.y,.12)*1500.)*.00016+uCloud.xy; float n=texture2D(uNoise,p).r*.65+texture2D(uNoise,p*2.7+.3).r*.35; return 1.-smoothstep(uCloud.z,uCloud.z+.16,n)*uCloud.w; }
vec3 applyFog(vec3 col,vec3 w){ vec3 v=w-cameraPosition; float d=length(v); vec3 r=v/max(d,.001); float k=uFog.y, h=cameraPosition.y-uFog.z, e=r.y*k; float od=uFog.x*exp(-max(h,-40.)*k)*(abs(e*d)>.0005?(1.-exp(-e*d))/e:d); vec3 T=exp(-od*vec3(.82,1.,1.24)); vec3 f=skyLod(normalize(vec3(r.x,max(r.y,.015)+.02,r.z)),4.5)*uFog.w; return col*T+f*(1.-T); }
// march last frame's half-resolution colour+depth along the reflected ray
vec4 ssr(vec3 w,vec3 r,float jit){
#if SSR_STEPS > 0
 float t=.35, pt=0.; vec3 hit; vec4 c; for(int i=0;i<SSR_STEPS;i++){ vec3 p=w+r*(t*(1.+jit*.12)); vec4 q=uPrevVP*vec4(p,1.); if(q.w<.2) return vec4(0.); vec2 u=q.xy/q.w*.5+.5; if(u.x<0.||u.x>1.||u.y<0.||u.y>1.) return vec4(0.); float z=textureLod(uHist,u,0.).a; float dz=q.w-z;
  if(dz>0.&&dz<t*.28+.6){ float a=pt,b=t; for(int j=0;j<4;j++){ float m=(a+b)*.5; q=uPrevVP*vec4(w+r*m,1.); u=q.xy/q.w*.5+.5; z=textureLod(uHist,u,0.).a; if(q.w>z) b=m; else a=m; } vec2 e=smoothstep(0.,.12,u)*smoothstep(0.,.12,1.-u); vec3 hc=vec3(0.); for(int k=0;k<5;k++) hc+=min(textureLod(uHist,u+vec2((jit-.5)*.004,(float(k)-2.+jit-.5)*.011),0.).rgb,vec3(9.)); return vec4(hc*.2,e.x*e.y*(1.-smoothstep(120.,220.,t))*step(z,9000.)); }
  pt=t; t*=SSR_GROW; }
#endif
 return vec4(0.); }
#endif
`;

let ssrSteps = 20;
export function patchChunks(q) {
  ssrSteps = q.ssr; const C = THREE.ShaderChunk; const defs = `#define SSR_STEPS ${q.ssr}\n#define SSR_GROW ${(q.ssr ? Math.pow(400, 1 / q.ssr) : 1.5).toFixed(4)}\n`;
  C.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogW;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\nvFogW = transpose(mat3(viewMatrix))*mvPosition.xyz+cameraPosition;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\nvarying vec3 vFogW;\n#endif\n${defs}${GLOBAL_PARS}`;
  C.fog_fragment = '#ifdef USE_FOG\n#ifdef CAR_MASK\n{ float hm=max(gl_FragColor.r,max(gl_FragColor.g,gl_FragColor.b)); gl_FragColor.rgb*=1./max(1.,hm*.045); }\n#endif\ngl_FragColor.rgb = applyFog(clamp(gl_FragColor.rgb,vec3(0.),vec3(70.)), vFogW);\n#endif\n#ifdef CAR_MASK\ngl_FragColor.a = min(gl_FragColor.a, 0.0);\n#endif';
  // fog pars must precede the lighting chunks that use the shared functions
  for (const k of ['meshstandard', 'meshphysical', 'meshlambert', 'meshbasic', 'standard', 'physical', 'lambert', 'basic', 'points']) { const L = THREE.ShaderLib[k]; if (L && !L._h) { L._h = 1; L.fragmentShader = L.fragmentShader.replace('#include <fog_pars_fragment>', '').replace('#include <common>', '#include <common>\n#include <fog_pars_fragment>'); } }
  C.shadowmap_pars_fragment = C.shadowmap_pars_fragment.includes('sunShade') ? C.shadowmap_pars_fragment : C.shadowmap_pars_fragment + `
#if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 2
float sunShade(){
 vec3 a=vDirectionalShadowCoord[0].xyz, b=vDirectionalShadowCoord[1].xyz, c=vDirectionalShadowCoord[2].xyz; vec3 ea=abs(a-.5), eb=abs(b-.5), ec=abs(c-.5); float ma=max(ea.x,ea.y), mb=max(eb.x,eb.y), mc=max(ec.x,ec.y);
 float s=1.;
 if(ma<.49&&ea.z<.5){ s=getShadow(directionalShadowMap[0],directionalLightShadows[0].shadowMapSize,1.,directionalLightShadows[0].shadowBias,directionalLightShadows[0].shadowRadius,vDirectionalShadowCoord[0]); float f=smoothstep(.42,.49,ma); if(f>0.) s=mix(s,getShadow(directionalShadowMap[1],directionalLightShadows[1].shadowMapSize,1.,directionalLightShadows[1].shadowBias,directionalLightShadows[1].shadowRadius,vDirectionalShadowCoord[1]),f); }
 else if(mb<.49&&eb.z<.5){ s=getShadow(directionalShadowMap[1],directionalLightShadows[1].shadowMapSize,1.,directionalLightShadows[1].shadowBias,directionalLightShadows[1].shadowRadius,vDirectionalShadowCoord[1]); float f=smoothstep(.42,.49,mb); if(f>0.) s=mix(s,getShadow(directionalShadowMap[2],directionalLightShadows[2].shadowMapSize,1.,directionalLightShadows[2].shadowBias,directionalLightShadows[2].shadowRadius,vDirectionalShadowCoord[2]),f); }
 else if(mc<.49&&ec.z<.5){ s=getShadow(directionalShadowMap[2],directionalLightShadows[2].shadowMapSize,1.,directionalLightShadows[2].shadowBias,directionalLightShadows[2].shadowRadius,vDirectionalShadowCoord[2]); s=mix(s,1.,smoothstep(.42,.49,mc)); }
 return s; }
#endif`;
  if (!C.lights_fragment_begin.includes('sunShade')) {
    const s = C.lights_fragment_begin, a = s.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), b = s.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
    C.lights_fragment_begin = s.slice(0, a) + `
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
 DirectionalLight directionalLight = directionalLights[0]; getDirectionalLightInfo( directionalLight, directLight ); float hSun=1.;
 #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 2
  hSun = receiveShadow ? sunShade() : 1.0;
 #endif
 #ifdef USE_FOG
  hSun *= cloudShadow(vFogW);
 #endif
 #ifdef SUN_MASK
  hSun *= SUN_MASK;
 #endif
 directLight.color *= hSun;
 #ifdef FOLIAGE
  { float bl=saturate(dot(-geometryNormal,directLight.direction)*.6+.4); reflectedLight.directDiffuse+=directLight.color*FOLIAGE*material.diffuseColor*bl*(1.-saturate(dot(geometryNormal,directLight.direction)))*RECIPROCAL_PI*1.5; }
 #endif
 RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
#endif
` + s.slice(b).replace('vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );', `vec3 irradiance = getAmbientLightIrradiance( ambientLightColor );
 #ifdef USE_FOG
  { vec3 wn=transformNormalByInverseViewMatrix(geometryNormal,viewMatrix); irradiance += nightLight(vFogW)*(.55+.45*wn.y)*NIGHT_K+headlights(vFogW,wn); }
 #endif
 #ifdef EXTRA_IRR
  irradiance += EXTRA_IRR;
 #endif`);
  }
  if (!C.envmap_physical_pars_fragment.includes('CAR_CUBE')) C.envmap_physical_pars_fragment = C.envmap_physical_pars_fragment
    .replace('vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );', `
 #ifdef ROAD_SSR
  reflectVec.y=abs(reflectVec.y)+.004;
 #endif
 vec4 envMapColor = textureCubeUV( envMap, envMapRotation * reflectVec, roughness );
 #ifdef CAR_CUBE
  envMapColor.rgb = textureLod(uCarCube, reflectVec, sqrt(roughness)*5.5).rgb;
 #endif
 #ifdef ROAD_SSR
  if(uSSR>.5 && roughness<.5 && reflectVec.y>-.05){ float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); vec4 h=ssr(vFogW+vec3(0.,.03,0.),normalize(vec3(reflectVec.x,max(reflectVec.y,.01),reflectVec.z)+(j-.5)*roughness*vec3(.05,.5,.05)),j); envMapColor.rgb=mix(envMapColor.rgb,h.rgb,h.a*(1.-smoothstep(.3,.5,roughness))); }
 #endif
 #ifdef IBL_MASK
  envMapColor.rgb*=IBL_MASK;
 #endif`).replace('return PI * envMapColor.rgb * envMapIntensity;', `
 #ifdef IRR_MASK
  envMapColor.rgb*=IRR_MASK;
 #endif
 #ifdef IBL_MASK
  envMapColor.rgb*=IBL_MASK;
 #endif
 return PI * envMapColor.rgb * envMapIntensity;`);
}
// Every material gets the shared uniforms; patch() layers extra shader edits on top.
THREE.Material.prototype.onBeforeCompile = function (s) { Object.assign(s.uniforms, U); };
THREE.Material.prototype.customProgramCacheKey = function () { return this._key || 'base'; };
export function patch(m, key, fn, uniforms) { m._key = key; m.onBeforeCompile = s => { Object.assign(s.uniforms, U, uniforms || {}); fn && fn(s); }; return m; }
export const rep = (s, a, b) => { if (!s.includes(a)) console.warn('shader anchor missing:', a); return s.replace(a, b); };

/* ------------------------------------------------------------ full-screen passes */
const VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
const fsScene = new THREE.Scene(), fsMesh = new THREE.Mesh(tri); fsMesh.frustumCulled = false; fsScene.add(fsMesh); const fsCam = new THREE.Camera();
export class Pass {
  constructor(fs, uniforms = {}, opts = {}) { this.u = uniforms; this.m = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, fog: false, ...opts }); this.m.onBeforeCompile = () => { }; this.m._key = 'pass' + (Pass.n = (Pass.n || 0) + 1); }
  render(r, target, clear) { fsMesh.material = this.m; r.setRenderTarget(target || null); const a = r.autoClear; r.autoClear = !!clear; const sa = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; r.render(fsScene, fsCam); r.shadowMap.autoUpdate = sa; r.autoClear = a; }
}
export const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false, ...o });
// bake a tiling texture on the GPU
export function bake(r, size, fs, o = {}) { const t = rt(size, size, { type: THREE.UnsignedByteType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8, ...o }); const p = new Pass(fs, o.uniforms || {}); p.render(r, t); p.m.dispose(); return t.texture; }

export class Post {
  constructor(renderer, q) { this.r = renderer; this.q = q; this.expo = 1; this.build(); }
  build() {
    const V2 = () => ({ value: new THREE.Vector2() }), T = () => ({ value: null }), F = (v = 0) => ({ value: v }), M4 = () => ({ value: new THREE.Matrix4() });
    this.pAO = new Pass(`varying vec2 vUv; uniform sampler2D tD; uniform mat4 uInv,uP; uniform vec2 uR; uniform float uRad,uFar;
      float D(vec2 u){return textureLod(tD,u,0.).x;} vec3 P(vec2 u){ vec4 p=uInv*vec4(vec3(u,D(u))*2.-1.,1.); return p.xyz/p.w; }
      void main(){ float d=D(vUv); if(d>=1.){gl_FragColor=vec4(1.);return;} vec3 p=P(vUv); vec2 e=uR; vec3 l=P(vUv-vec2(e.x,0.)),r=P(vUv+vec2(e.x,0.)),b=P(vUv-vec2(0.,e.y)),t=P(vUv+vec2(0.,e.y));
       vec3 dx=abs(l.z-p.z)<abs(r.z-p.z)?p-l:r-p, dy=abs(b.z-p.z)<abs(t.z-p.z)?p-b:t-p; vec3 n=normalize(cross(dx,dy)); float z=-p.z; float rad=uRad*(1.+z*.02); float pr=rad*uP[1][1]/z*.5; if(pr<.0025||z>420.){gl_FragColor=vec4(1.,z/uFar,0.,1.);return;} pr=min(pr,.12);
       float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))), o=0.; float asp=uR.x/uR.y;
       for(int i=0;i<6;i++){ float a=(float(i)+j)*1.0471976; vec2 dir=vec2(cos(a)*asp,sin(a))*pr; float h=.08; for(int k=1;k<=4;k++){ vec3 s=P(vUv+dir*(float(k)-.5+j*.5)/4.)-p; float L=length(s); float c=dot(n,s)/max(L,.001); float f=1.-smoothstep(rad*.5,rad*1.4,L); h=max(h,mix(h,c,f)); } o+=h-.08; }
       float ao=1.-o/6.*1.35; ao=mix(ao,1.,smoothstep(220.,420.,z)); gl_FragColor=vec4(clamp(ao,0.,1.),z/uFar,0.,1.); }`, { tD: T(), uInv: M4(), uP: M4(), uR: V2(), uRad: F(.95), uFar: F(16000) });
    this.pAOb = new Pass(`varying vec2 vUv; uniform sampler2D tA; uniform vec2 uR; void main(){ vec4 c=texture2D(tA,vUv); float s=0.,w=0.; for(int y=-2;y<=1;y++)for(int x=-2;x<=1;x++){ vec4 q=texture2D(tA,vUv+(vec2(x,y)+.5)*uR); float k=exp(-abs(q.y-c.y)/(c.y*.04+1e-6)); s+=q.x*k; w+=k; } gl_FragColor=vec4(s/max(w,.0001),c.y,0.,1.); }`, { tA: T(), uR: V2() });
    this.pMain = new Pass(`varying vec2 vUv; uniform sampler2D tC,tD,tA; uniform mat4 uInvVP,uPrev; uniform vec2 uR; uniform float uBlur,uAO,uKick; uniform vec3 uCam;
      vec4 S(vec2 u){ vec4 c=texture2D(tC,u); c.rgb=min(c.rgb,vec3(600.)); if(uAO>.5){ float a=texture2D(tA,u).x; c.rgb*=mix(1.,a,.85); } return c; }
      void main(){ vec4 c=S(vUv); if(uBlur>0.){ float d=texture2D(tD,vUv).x; vec4 w=uInvVP*vec4(vec3(vUv,d)*2.-1.,1.); w/=w.w; vec4 q=uPrev*vec4(w.xyz,1.); vec2 v=(vUv-(q.xy/q.w*.5+.5))*uBlur; float l=length(v*uR); v*=min(1.,uR.y*.035/max(l,1e-4)); l=min(l,uR.y*.035); float self=1.-c.a; v*=1.-smoothstep(.4,.95,self);
        if(l>1.&&self<.9){ float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); vec3 s=c.rgb; float n=1.; for(int i=0;i<9;i++){ float t=(float(i)+j)/9.-.5; vec4 k=S(vUv+v*t); float g=smoothstep(.2,.8,k.a); s+=k.rgb*g; n+=g; } c.rgb=s/n; } }
       if(any(isnan(c.rgb))||any(isinf(c.rgb))) c.rgb=vec3(0.); gl_FragColor=vec4(c.rgb,1.); }`, { tC: T(), tD: T(), tA: T(), uInvVP: M4(), uPrev: M4(), uR: V2(), uBlur: F(), uAO: F(), uKick: F(), uCam: { value: new THREE.Vector3() } });
    this.pHist = new Pass(`varying vec2 vUv; uniform sampler2D tC,tD; uniform float uN,uF; void main(){ float d=texture2D(tD,vUv).x; float z=d>=1.?1e4:uN*uF/(uF-d*(uF-uN)); gl_FragColor=vec4(min(texture2D(tC,vUv).rgb,vec3(60.)),z); }`, { tC: T(), tD: T(), uN: F(), uF: F() });
    this.pDown = new Pass(`varying vec2 vUv; uniform sampler2D tC; uniform vec2 uR; uniform float uFirst; vec3 s(vec2 o){ vec3 c=texture2D(tC,vUv+o*uR).rgb; return c; } float k(vec3 c){ return 1./(1.+max(c.r,max(c.g,c.b))*uFirst); }
      void main(){ vec3 a=s(vec2(-1.)),b=s(vec2(1.,-1.)),c=s(vec2(-1.,1.)),d=s(vec2(1.)),e=s(vec2(0.)),f=s(vec2(-2.,0.)),g=s(vec2(2.,0.)),h=s(vec2(0.,-2.)),i=s(vec2(0.,2.)),j=s(vec2(-2.)),l=s(vec2(2.,-2.)),m=s(vec2(-2.,2.)),n=s(vec2(2.)); vec3 A=(a+b+c+d)*.25,B=(j+f+h+e)*.25,C=(l+g+h+e)*.25,D=(m+f+i+e)*.25,E=(n+g+i+e)*.25; float wa=k(A)*.5,wb=k(B)*.125,wc=k(C)*.125,wd=k(D)*.125,we=k(E)*.125; gl_FragColor=vec4((A*wa+B*wb+C*wc+D*wd+E*we)/(wa+wb+wc+wd+we),1.); }`, { tC: T(), uR: V2(), uFirst: F() });
    this.pUp = new Pass(`varying vec2 vUv; uniform sampler2D tC; uniform vec2 uR; uniform float uK; void main(){ vec3 c=texture2D(tC,vUv).rgb*4.; for(int i=0;i<4;i++){ float a=float(i)*1.5707963; vec2 d=vec2(cos(a),sin(a)); c+=texture2D(tC,vUv+d*uR).rgb*2.; c+=texture2D(tC,vUv+vec2(d.x-d.y,d.x+d.y)*uR).rgb; } gl_FragColor=vec4(c/16.*uK,1.); }`, { tC: T(), uR: V2(), uK: F(1) }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor });
    this.pRay = new Pass(`varying vec2 vUv; uniform sampler2D tC,tD; uniform vec2 uSun; uniform float uOn; void main(){ if(uOn<=0.){gl_FragColor=vec4(0.);return;} vec2 d=(uSun-vUv); float j=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); vec3 s=vec3(0.); float w=1.; for(int i=0;i<28;i++){ vec2 u=vUv+d*(float(i)+j)/28.*.92; float k=step(.99999,texture2D(tD,u).x); vec2 b=smoothstep(vec2(-.02),vec2(.03),u)*smoothstep(vec2(-.02),vec2(.03),1.-u); s+=min(texture2D(tC,u).rgb,vec3(30.))*k*w*b.x*b.y; w*=.965; } float f=exp(-dot(d,d)*2.2); gl_FragColor=vec4(s/28.*f*uOn,1.); }`, { tC: T(), tD: T(), uSun: V2(), uOn: F() });
    this.pLum = new Pass(`uniform sampler2D tC,tP; uniform float uK; void main(){ float s=0.,w=0.; for(int y=0;y<6;y++)for(int x=0;x<8;x++){ vec2 u=(vec2(x,y)+.5)/vec2(8.,6.); float k=exp(-dot(u-vec2(.5,.45),u-vec2(.5,.45))*5.); s+=log2(max(dot(texture2D(tC,u).rgb,vec3(.2126,.7152,.0722)),1e-4))*k; w+=k; } float l=s/w,p=texture2D(tP,vec2(.5)).x; gl_FragColor=vec4(mix(p,l,uK),0.,0.,1.); }`, { tC: T(), tP: T(), uK: F(1) });
    this.pOut = new Pass(`varying vec2 vUv; uniform sampler2D tC,tB,tR,tL; uniform vec2 uR; uniform float uT,uKey,uMin,uMax,uBloom,uVig,uGrain,uSat,uFlash,uSpeed,uFade,uDrops,uBias; uniform vec3 uTint,uSunS;
      vec3 aces(vec3 c){ const mat3 a=mat3(.59719,.076,.0284,.35458,.90834,.13383,.04823,.01566,.83777); const mat3 b=mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602); c=a*c; c=(c*(c+.0245786)-.000090537)/(c*(.983729*c+.4329510)+.238081); return clamp(b*c,0.,1.); }
      float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453); }
      vec2 rain(vec2 u,float t){ vec2 o=vec2(0.); for(int k=0;k<3;k++){ float s=7.+float(k)*6.; vec2 g=u*vec2(s*uR.x/uR.y,s); vec2 i=floor(g),f=fract(g)-.5; float r=h(i+float(k)*17.); float life=fract(t*(.25+r*.3)+r*9.); vec2 c=(vec2(h(i+3.1),h(i+7.7))-.5)*.6; c.y+=life*life*.35*step(.7,r); float rad=.20*(1.-life)*step(1.-uDrops*.55,r); vec2 d=f-c; float l=length(d); if(l<rad) o+=d*(1.-l/rad)*-1.6/s; } return o; }
      void main(){ vec2 u=vUv; if(uDrops>.01) u+=rain(u,uT); vec2 p=u-.5; float r2=dot(p,p); vec2 ca=p*r2*(.0035+uSpeed*.009); vec3 c; c.r=texture2D(tC,u+ca).r; c.g=texture2D(tC,u).g; c.b=texture2D(tC,u-ca).b;
       vec2 e=1./uR; vec3 n=texture2D(tC,u+vec2(0.,e.y)).rgb,s=texture2D(tC,u-vec2(0.,e.y)).rgb,w=texture2D(tC,u-vec2(e.x,0.)).rgb,q=texture2D(tC,u+vec2(e.x,0.)).rgb; vec3 mn=min(c,min(min(n,s),min(w,q))),mx=max(c,max(max(n,s),max(w,q))); vec3 sh=c+(c*4.-n-s-w-q)*.13; c=clamp(sh,mn,mx);
       float L=exp2(texture2D(tL,vec2(.5)).x); float ex=clamp(uKey/max(L,1e-4),uMin,uMax)*uBias; vec3 b=texture2D(tB,u).rgb; c=mix(c,b,uBloom)+texture2D(tR,u).rgb; c*=ex*uTint; c*=1.-r2*uVig;
       c=aces(c*1.25); float g=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(g),c,uSat); c=mix(c,c*c*(3.-2.*c),.22); c=mix(c,vec3(1.),uFlash); c*=uFade; c=clamp(c,0.,1.);
       c=mix(c*12.92,1.055*pow(max(c,vec3(.0001)),vec3(1./2.4))-.055,step(.0031308,c)); c+=(h(gl_FragCoord.xy+fract(uT)*61.)-.5)*uGrain; gl_FragColor=vec4(c,1.); }`, { tC: T(), tB: T(), tR: T(), tL: T(), uR: V2(), uT: F(), uKey: F(.16), uMin: F(.05), uMax: F(8), uBloom: F(.045), uVig: F(.55), uGrain: F(.012), uSat: F(1.06), uFlash: F(), uSpeed: F(), uFade: F(1), uDrops: F(), uBias: F(1), uTint: { value: new THREE.Vector3(1, 1, 1) }, uSunS: { value: new THREE.Vector3() } });
    this.lum = [rt(1, 1), rt(1, 1)]; this.warm = 0;
  }
  resize(w, h) {
    this.w = w; this.h = h; for (const t of ['scene', 'main', 'ao', 'ao2', 'hist', 'ray']) this[t]?.dispose(); this.mips?.forEach(m => m.dispose()); const q = this.q;
    const dt = new THREE.DepthTexture(w, h, THREE.UnsignedIntType); this.scene = rt(w, h, { depthBuffer: true, depthTexture: dt, samples: q.msaa }); this.main = rt(w, h); this.ao = rt(w / 2, h / 2); this.ao2 = rt(w / 2, h / 2); this.hist = rt(w / 2, h / 2, { minFilter: THREE.NearestFilter, magFilter: THREE.LinearFilter }); this.ray = rt(w / 4, h / 4); this.mips = []; let a = w / 2, b = h / 2; for (let i = 0; i < 7 && Math.min(a, b) > 4; i++) { this.mips.push(rt(a, b)); a /= 2; b /= 2; } U.uHist.value = this.hist.texture;
  }
  // camera matrices of this and the previous frame drive blur and reflections
  render(scene, cam, s, dt) {
    const r = this.r, q = this.q, D = this.scene.depthTexture, VP = this._vp ||= new THREE.Matrix4(), prev = this._prev ||= new THREE.Matrix4(); cam.updateMatrixWorld(); VP.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (!this._has || s.cut) { prev.copy(VP); this._has = 1; } U.uPrevVP.value.copy(prev);
    r.setRenderTarget(this.scene); r.autoClear = true; r.render(scene, cam); this.info = { calls: r.info.render.calls, tris: r.info.render.triangles };
    if (q.ao) { const u = this.pAO.u; u.tD.value = D; u.uInv.value.copy(cam.projectionMatrixInverse); u.uP.value.copy(cam.projectionMatrix); u.uR.value.set(2 / this.w, 2 / this.h); this.pAO.render(r, this.ao); this.pAOb.u.tA.value = this.ao.texture; this.pAOb.u.uR.value.set(2 / this.w, 2 / this.h); this.pAOb.render(r, this.ao2); }
    { const u = this.pMain.u; u.tC.value = this.scene.texture; u.tD.value = D; u.tA.value = this.ao2.texture; u.uInvVP.value.copy(VP).invert(); u.uPrev.value.copy(prev); u.uR.value.set(this.w, this.h); u.uBlur.value = q.blur ? (s.blur ?? .55) * Math.min(1.5, .0167 / Math.max(dt, .004)) : 0; u.uAO.value = q.ao; this.pMain.render(r, this.main); }
    if (q.ssr) { const u = this.pHist.u; u.tC.value = this.scene.texture; u.tD.value = D; u.uN.value = cam.near; u.uF.value = cam.far; this.pHist.render(r, this.hist); }
    let src = this.main, w = this.w, h = this.h; const d = this.pDown.u; this.mips.forEach((m, i) => { d.tC.value = src.texture; d.uR.value.set(1 / w, 1 / h); d.uFirst.value = i ? 0 : 1; this.pDown.render(r, m); src = m; w = m.width; h = m.height; });
    { const L = this.lum, u = this.pLum.u; u.tC.value = this.mips[Math.min(4, this.mips.length - 1)].texture; u.tP.value = L[0].texture; u.uK.value = this.warm < 4 || s.cut ? 1 : 1 - Math.exp(-dt * 1.7); this.warm++; this.pLum.render(r, L[1]); L.reverse(); }
    const k = this.pUp.u; for (let i = this.mips.length - 1; i > 0; i--) { k.tC.value = this.mips[i].texture; k.uR.value.set(1 / this.mips[i].width, 1 / this.mips[i].height); k.uK.value = i > 3 ? .95 : .8; this.pUp.render(r, this.mips[i - 1]); }
    { const u = this.pRay.u; u.uOn.value = q.rays ? s.rays || 0 : 0; u.tC.value = this.mips[1].texture; u.tC.value = this.scene.texture; u.tD.value = D; u.uSun.value.copy(s.sunUV || u.uSun.value); if (u.uOn.value > 0 || this._ray) { this._ray = u.uOn.value > 0; this.pRay.render(r, this.ray); } }
    { const u = this.pOut.u; u.tC.value = this.main.texture; u.tB.value = this.mips[0].texture; u.tR.value = this.ray.texture; u.tL.value = this.lum[0].texture; u.uR.value.set(this.w, this.h); u.uT.value = s.time % 1000; for (const k2 of ['uKey', 'uMin', 'uMax', 'uBloom', 'uFlash', 'uSpeed', 'uFade', 'uDrops', 'uSat', 'uVig', 'uBias']) if (s[k2] != null) u[k2].value = s[k2]; if (s.tint) u.uTint.value.copy(s.tint); this.pOut.render(r, null); }
    prev.copy(VP);
  }
}

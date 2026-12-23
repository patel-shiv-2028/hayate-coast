// GPU-baked tiling textures: noise, asphalt, rock, water, plaster. Nothing to download.
import * as THREE from 'three';
import { bake, U } from './gfx.js';
const N = `varying vec2 vUv; float h1(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); } vec2 h2(vec2 p){ vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q+=dot(q,q.yzx+33.33); return fract((q.xx+q.yz)*q.zy); }
float vn(vec2 p,float f){ p*=f; vec2 i=floor(p),u=fract(p); u=u*u*u*(u*(u*6.-15.)+10.); return mix(mix(h1(mod(i,f)),h1(mod(i+vec2(1.,0.),f)),u.x),mix(h1(mod(i+vec2(0.,1.),f)),h1(mod(i+1.,f)),u.x),u.y); }
float fbm(vec2 p,float f,int o){ float s=0.,a=.5,t=0.; for(int i=0;i<o;i++){ s+=a*vn(p+float(i)*.137,f); t+=a; a*=.5; f*=2.; } return s/t; }
vec3 vor(vec2 p,float f){ p*=f; vec2 i=floor(p),u=fract(p); float a=9.,b=9.,id=0.; for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){ vec2 g=vec2(x,y),q=mod(i+g,f),o=h2(q),r=g+o-u; float d=dot(r,r); if(d<a){ b=a; a=d; id=h1(q+7.); } else if(d<b) b=d; } return vec3(sqrt(a),sqrt(b),id); }`;
const nrm = (h, k) => `vec3 nr(vec2 u,float e){ float a=${h('u-vec2(e,0.)')},b=${h('u+vec2(e,0.)')},c=${h('u-vec2(0.,e)')},d=${h('u+vec2(0.,e)')}; return normalize(vec3((a-b)*${k},(c-d)*${k},1.)); }`;
export function bakeAll(r, q) {
  const T = {}, o = { anisotropy: q.aniso };
  T.noise = bake(r, 512, `${N} void main(){ float a=fbm(vUv,4.,7),b=fbm(vUv+.31,16.,5); vec3 v=vor(vUv,12.); gl_FragColor=vec4(clamp((a-.5)*1.9+.5,0.,1.),clamp((b-.5)*1.7+.5,0.,1.),v.x,h1(floor(vUv*512.))); }`, o); U.uNoise.value = T.noise;
  // asphalt, 3 m tile: bound aggregate with bitumen between the stones
  const AH = `float ah(vec2 u){ vec3 v=vor(u,190.),w=vor(u+.37,96.); float s=smoothstep(.62,.18,v.x)*(.55+.45*v.z); float b=smoothstep(.5,.15,w.x)*step(.45,w.z); return max(s*.75,b)+fbm(u,24.,3)*.35; }`.replace('smoothstep(.62,.18,v.x)', '(1.-smoothstep(.18,.62,v.x))').replace('smoothstep(.5,.15,w.x)', '(1.-smoothstep(.15,.5,w.x))');
  T.asphalt = bake(r, 1024, `${N}${AH} void main(){ vec3 v=vor(vUv,190.),w=vor(vUv+.37,96.); float h=ah(vUv); float g=mix(.105,.20,v.z)*mix(.62,1.12,1.-smoothstep(.15,.6,v.x)); g=mix(g,mix(.19,.34,w.z),(1.-smoothstep(.2,.45,w.x))*step(.62,w.z)*.7); g*=.86+.28*fbm(vUv,6.,4); vec3 c=vec3(g)*mix(vec3(1.02,1.,.97),vec3(.95,.99,1.04),v.z); gl_FragColor=vec4(sqrt(c),h); }`, o);
  T.asphaltN = bake(r, 1024, `${N}${AH}${nrm(p => `ah(${p})`, '1.15')} void main(){ gl_FragColor=vec4(nr(vUv,1./1024.)*.5+.5,1.); }`, o);
  const RH = `float rh(vec2 u){ vec2 w=vec2(fbm(u,5.,4),fbm(u+.5,5.,4))-.5; vec3 v=vor(u+w*.10,7.),k=vor(u+w*.05,19.); float a=fbm(u+w*.06,9.,6); return (v.y-v.x)*.55*(.6+.4*v.z)+min(k.y-k.x,.35)*.55+a*.75; }`;
  T.rock = bake(r, 1024, `${N}${RH} void main(){ float h=rh(vUv),m=fbm(vUv+.7,3.,5),l=fbm(vUv+.2,22.,4); vec3 c=mix(vec3(.20,.185,.165),vec3(.36,.335,.30),smoothstep(.35,1.05,h)); c=mix(c,c*vec3(1.12,.94,.78),smoothstep(.45,.7,m)*.6); c=mix(c,vec3(.17,.20,.10),smoothstep(.56,.72,l)*.35); gl_FragColor=vec4(sqrt(c*(.65+.5*smoothstep(.1,.9,h))),h*.6); }`, o);
  T.rockN = bake(r, 1024, `${N}${RH}${nrm(p => `rh(${p})`, '7.')} void main(){ gl_FragColor=vec4(nr(vUv,1.4/1024.)*.5+.5,1.); }`, o);
  // water: a stack of random directional waves that tiles exactly
  const waves = []; let sd = 11; const R = () => (sd = sd * 16807 % 2147483647) / 2147483647; for (let i = 0; i < 46; i++) { const k = 2 + Math.floor(Math.pow(R(), 1.3) * 26), a = (R() - .5) * 2.4 + .5; waves.push([Math.round(Math.cos(a) * k) || 1, Math.round(Math.sin(a) * k), R() * 6.28, .55 / Math.pow(k, 1.12)]); }
  T.waterN = bake(r, 512, `${N} float wh(vec2 u){ float s=0.; ${waves.map(w => `s+=${w[3].toFixed(4)}*pow(.5+.5*sin(6.2831853*(u.x*${w[0]}.+u.y*${w[1]}.)+${w[2].toFixed(3)}),1.7);`).join('')} return s; }${nrm(p => `wh(${p})`, '4.6')} void main(){ gl_FragColor=vec4(nr(vUv,1./512.)*.5+.5,1.); }`, o);
  T.plaster = bake(r, 512, `${N} void main(){ float a=fbm(vUv,6.,6),b=fbm(vUv+vec2(.4,.1),40.,3); float streak=fbm(vec2(vUv.x*1.,vUv.y*.0)+.2,32.,4); float g=.86+.16*(a-.5)*2.+.08*(b-.5)*2.; g*=mix(1.,.82+.3*streak,.5); gl_FragColor=vec4(vec3(clamp(g*.9,0.,1.)),b); }`, o);
  return T;
}

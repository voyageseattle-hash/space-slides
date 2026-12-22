// Stylized materials. All are plain ShaderMaterials with no post-processing,
// so they render identically in a flat browser and in WebXR (stereo).
import * as THREE from 'three';
import { MU } from './music.js';

const NOISE = /* glsl */`
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
float hash3(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
float noise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y); }
float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=.5; } return v; }
float noise3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  float n000=hash3(i), n100=hash3(i+vec3(1,0,0)), n010=hash3(i+vec3(0,1,0)), n110=hash3(i+vec3(1,1,0));
  float n001=hash3(i+vec3(0,0,1)), n101=hash3(i+vec3(1,0,1)), n011=hash3(i+vec3(0,1,1)), n111=hash3(i+vec3(1,1,1));
  return mix(mix(mix(n000,n100,f.x),mix(n010,n110,f.x),f.y), mix(mix(n001,n101,f.x),mix(n011,n111,f.x),f.y), f.z); }
float fbm3(vec3 p){ float v=0., a=.5; for(int i=0;i<5;i++){ v+=a*noise3(p); p*=2.02; a*=.5; } return v; }
`;

const LIGHT = new THREE.Vector3(0.45, 0.8, 0.4).normalize();

// Opaque half-pipe shell: level color with a white lip band, stripe bands
// across the slide and chevrons on the walls pointing downstream.
export function shellMaterial(color, opts = {}) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(color) },
      uAlt: { value: new THREE.Color(opts.alt || '#fff4ea') },
      uLight: { value: LIGHT },
      uHi: { value: 0 },
      uTile: { value: opts.tile ? 1 : 0 },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal);
        vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor, uAlt, uLight; uniform float uHi, uTile, uTime;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 n = normalize(gl_FrontFacing ? vN : -vN);
        float u = vUv.x, s = vUv.y;
        // broad stripes across the channel, like the striped bowl art
        float band = step(0.5, fract(s/18.));
        vec3 base = mix(uColor, uColor*0.82, band);
        // white lip
        float lip = smoothstep(0.1, 0.06, min(u, 1.-u));
        base = mix(base, uAlt, lip);
        // chevrons on the walls
        float side = abs(u-.5);
        if (side > 0.22 && side < 0.36) {
          float c = fract((s + abs(side-.29)*40.)/14.);
          base = mix(base, uAlt, smoothstep(0.08,0.0,abs(c-.5)-0.06)*0.9);
        }
        if (uTile > .5) { // pink tile mosaic for secret routes
          vec2 g = vec2(u*24., s/1.2); vec2 f = fract(g);
          float grout = step(0.92, max(f.x,f.y));
          base = mix(uColor*(0.85+0.3*fract(sin(dot(floor(g),vec2(12.9,78.2)))*437.)), vec3(1.), grout*0.7);
        }
        vec3 V = normalize(cameraPosition - vW);
        float dif = 0.78 + 0.32*max(dot(n, uLight), 0.);
        float rim = pow(max(1. - abs(dot(n, V)), 0.), 3.);
        vec3 col = base*dif + rim*0.15*uAlt;
        if (!gl_FrontFacing) col *= 0.82; // outside of the slide
        col += uHi * (0.35 + 0.25*sin(uTime*8.)) * vec3(1.,.95,.7);
        gl_FragColor = vec4(col, 1.);
      }`,
  });
}

// Clear glass tube: fresnel tint with ring bands, transparent.
export function glassMaterial(color) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uHi: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal);
        vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uHi, uTime;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        float f = pow(max(1. - abs(dot(normalize(vN), V)), 0.), 2.5);
        float ring = smoothstep(0.06, 0.0, abs(fract(vUv.y/10.)-.5)-0.44);
        float edge = smoothstep(0.03,0.,abs(fract(vUv.x*4.)-.5)-0.47);
        vec3 col = mix(uColor, vec3(1.), 0.2 + f*0.4);
        float a = 0.03 + f*0.16 + ring*0.32 + edge*0.06;
        col += uHi*(0.4+0.3*sin(uTime*8.))*vec3(1.,.95,.7); a += uHi*0.25;
        gl_FragColor = vec4(col, clamp(a,0.,0.9));
      }`,
  });
}

// Flowing water layer. uFlow scrolls the pattern downstream.
export function waterMaterial(tint) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uFlow: { value: 14 }, uTint: { value: new THREE.Color(tint || '#38d4ff') }, ...MU },
    vertexShader: /* glsl */`
      varying vec2 vUv; varying vec3 vW; varying vec3 vN;
      void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz;
        gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: NOISE + /* glsl */`
      uniform float uTime, uFlow, uBeat, uHype; uniform vec3 uTint;
      varying vec2 vUv; varying vec3 vW; varying vec3 vN;
      void main(){
        float s = vUv.y - uTime*uFlow; float u = vUv.x;
        vec2 p = vec2(u*16., s/2.5);
        float n = fbm(p + vec2(0., uTime*0.3));
        float caust = pow(abs(sin(n*12.)), 8.);
        float streak = smoothstep(0.72, 0.95, noise(vec2(u*30., s/14.)));
        float edgeFoam = smoothstep(0.28, 0.0, min(u, 1.-u)) * (0.5+0.5*noise(vec2(u*20., s/3.)));
        vec3 deep = uTint*0.42, light = mix(uTint, vec3(0.75,1.,1.), 0.35);
        vec3 col = mix(deep, light, smoothstep(0.25,0.85,n));
        col += caust*(0.28+uBeat*0.25) + streak*(0.3+uBeat*0.3) + edgeFoam*0.7 + uHype*vec3(0.06,0.02,0.10);
        vec3 V = normalize(cameraPosition - vW);
        float fr = pow(max(1. - abs(dot(normalize(vN),V)), 0.), 3.);
        col += fr*0.3;
        gl_FragColor = vec4(col, 0.72 + edgeFoam*0.2);
      }`,
  });
}

export function skyMaterial(c1, c2, c3) {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uA: { value: new THREE.Color(c1) }, uB: { value: new THREE.Color(c2) }, uC: { value: new THREE.Color(c3) } },
    vertexShader: /* glsl */`varying vec3 vD; void main(){ vD=normalize(position);
      vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }`,
    fragmentShader: NOISE + /* glsl */`
      uniform vec3 uA,uB,uC; varying vec3 vD;
      void main(){
        vec3 d = normalize(vD);
        float n = fbm3(d*2.2);
        float n2 = fbm3(d*5.1+7.);
        float band = exp(-pow(d.y*2.2 + (n-.5)*1.6, 2.));
        vec3 col = vec3(0.012,0.016,0.05);
        col += uA * pow(n, 2.5) * 0.9;
        col += uB * band * pow(n2, 1.6) * 1.1;
        col += uC * pow(max(n2-0.45,0.),2.)*3.;
        // stars
        vec3 g = d*260.; vec3 c = floor(g);
        float h = hash3(c);
        float st = step(0.985, h) * smoothstep(0.5, 0.0, length(fract(g)-.5));
        col += st * (0.6 + 0.4*hash3(c+3.));
        gl_FragColor = vec4(col, 1.);
      }`,
  });
}

// Swirling disc: used for whirlpools, portals and the accretion disk.
export function swirlMaterial(c1, c2, opts = {}) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: { uTime: { value: 0 }, uA: { value: new THREE.Color(c1) }, uB: { value: new THREE.Color(c2) },
      uInner: { value: opts.inner ?? 0.0 }, uSpeed: { value: opts.speed ?? 1 }, uAlpha: { value: opts.alpha ?? 1 } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: NOISE + /* glsl */`
      uniform float uTime, uInner, uSpeed, uAlpha; uniform vec3 uA, uB; varying vec2 vUv;
      void main(){
        vec2 p = vUv*2.-1.; float r = length(p); if (r>1.) discard;
        float a = atan(p.y,p.x);
        float sw = a + 3.5/(r+0.15) - uTime*uSpeed;
        float n = fbm(vec2(sw*1.6, r*6.));
        float arms = 0.5+0.5*sin(sw*5. + n*4.);
        vec3 col = mix(uA, uB, arms*n*1.4);
        float alpha = smoothstep(1., 0.8, r) * smoothstep(uInner, uInner+0.12, r);
        col += pow(arms,6.)*0.6;
        gl_FragColor = vec4(col, alpha*uAlpha);
      }`,
  });
}

// Simple glowing sprite-like billboard (additive radial falloff).
export function glowMaterial(color, strength = 1) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uColor: { value: new THREE.Color(color) }, uS: { value: strength } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: /* glsl */`uniform vec3 uColor; uniform float uS; varying vec2 vUv;
      void main(){ float r = length(vUv*2.-1.); float a = pow(max(1.-r,0.),2.2)*uS; gl_FragColor=vec4(uColor*a, a); }`,
  });
}

// Lit-from-within surface with fresnel rim (sun, crystals, planets).
export function rimMaterial(color, rimColor, opts = {}) {
  return new THREE.ShaderMaterial({
    transparent: !!opts.transparent, depthWrite: !opts.transparent,
    uniforms: { uC: { value: new THREE.Color(color) }, uR: { value: new THREE.Color(rimColor) },
      uTime: { value: 0 }, uNoise: { value: opts.noise ?? 0 }, uAlpha: { value: opts.alpha ?? 1 },
      uLight: { value: LIGHT }, uEmit: { value: opts.emit ?? 0 } },
    vertexShader: /* glsl */`varying vec3 vN; varying vec3 vW; varying vec3 vP;
      void main(){ vP=position; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz;
        gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: NOISE + /* glsl */`
      uniform vec3 uC,uR,uLight; uniform float uTime,uNoise,uAlpha,uEmit; varying vec3 vN; varying vec3 vW; varying vec3 vP;
      void main(){
        vec3 n=normalize(vN); vec3 V=normalize(cameraPosition-vW);
        float f=pow(max(1. - max(dot(n,V),0.), 0.),2.);
        float dif = mix(0.35+0.65*max(dot(n,uLight),0.), 1., uEmit);
        vec3 base = uC;
        if (uNoise>0.) { float k = fbm3(normalize(vP)*3.+uTime*0.05); base = mix(uC*0.6, uC*1.4, k); }
        vec3 col = base*dif + uR*f*1.2;
        gl_FragColor = vec4(col, uAlpha*(0.6+0.4*f));
      }`,
  });
}

// Falling (or rising) water curtain.
export function fallMaterial(c1, dir = 1) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uA: { value: new THREE.Color(c1) }, uDir: { value: dir } },
    vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
    fragmentShader: NOISE + /* glsl */`uniform float uTime,uDir; uniform vec3 uA; varying vec2 vUv;
      void main(){ float n = fbm(vec2(vUv.x*14., vUv.y*3. + uTime*1.6*uDir));
        float streak = pow(noise(vec2(vUv.x*60., vUv.y*1.5 + uTime*2.5*uDir)), 3.);
        float edge = smoothstep(0.,0.15,vUv.x)*smoothstep(1.,0.85,vUv.x)*smoothstep(0.,0.1,vUv.y)*smoothstep(1.,0.9,vUv.y);
        vec3 col = uA*(0.4+n) + streak*0.8;
        gl_FragColor = vec4(col*edge*0.75, edge); }`,
  });
}

// ---------------------------------------------------------------- v2 tubes

const TUBE_VS = /* glsl */`
  varying vec2 vUv; varying vec3 vN; varying vec3 vW;
  void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal);
    vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;

// Opaque lower body of every slide. style: 0 rush, 1 flow, 2 secret, 3 entry.
export function tubeBodyMaterial(color, alt, style, levelId) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(color) }, uAlt: { value: new THREE.Color(alt) },
      uStyle: { value: style }, uLevel: { value: levelId }, uHi: { value: 0 }, uDim: { value: 0 }, uTime: { value: 0 },
      uLight: { value: LIGHT }, ...MU,
    },
    vertexShader: TUBE_VS,
    fragmentShader: NOISE + /* glsl */`
      uniform vec3 uColor, uAlt, uLight; uniform float uStyle, uLevel, uHi, uDim, uTime, uBeat, uBeatT, uEnergy, uHype;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      vec3 hue(float h){ return clamp(abs(mod(h*6.+vec3(0,4,2),6.)-3.)-1.,0.,1.); }
      void main(){
        vec3 n = normalize(gl_FrontFacing ? vN : -vN);
        float u = vUv.x, s = vUv.y;
        vec3 base = uColor;
        if (uLevel > 4.5) base = mix(uColor, hue(fract(s/400.)), 0.45);
        if (uLevel > 3.5 && uLevel < 4.5) base = uColor*0.32;
        // classic spiral bands
        float sw = fract(u*3. + s/26.);
        float sp = smoothstep(0.02,0.0,abs(sw-0.25)-0.09) + smoothstep(0.02,0.0,abs(sw-0.45)-0.025);
        base = mix(base, uAlt, clamp(sp,0.,1.)*(uStyle > 0.5 && uStyle < 1.5 ? 0.6 : 0.8));
        if (uLevel > 2.5 && uLevel < 3.5) { // crystal facets
          vec2 g = vec2(u*10., s/6.); float f = abs(fract(g.x+g.y)-.5)+abs(fract(g.x-g.y)-.5);
          base *= 0.85 + 0.3*step(0.5,f);
        }
        if (uStyle > 1.5 && uStyle < 2.5) { // pink tile, gold grout
          vec2 g = vec2(u*22., s/1.3); vec2 f = fract(g);
          float grout = step(0.9, max(f.x,f.y));
          base = mix(uColor*(0.85+0.3*hash(floor(g))), vec3(1.,.85,.4), grout);
        }
        vec3 V = normalize(cameraPosition - vW);
        float dif = 0.62 + 0.45*max(dot(n, uLight), 0.);
        vec3 col = base*dif;
        // glossy plastic: a moving sheen band and specular highlight
        vec3 Rf = reflect(-V, n);
        col += pow(max(dot(Rf, uLight), 0.), 24.) * 0.6;
        col += smoothstep(0.85, 1.0, sin(s*0.05 + u*6.) ) * 0.12;
        col += pow(max(1. - abs(dot(n, V)), 0.), 4.) * uAlt * 0.25;
        // neon rails along both edges of the body, pulsing on the beat
        float edge = smoothstep(0.05, 0.0, min(u, 1.-u));
        vec3 neon = mix(uAlt, vec3(1.), 0.3);
        col += edge * neon * (0.8 + 1.6*uBeat);
        // chase rings: every 12 m, lit in a pattern that runs with the beat
        float idx = floor(s/12.);
        float ringD = abs(fract(s/12.)-0.5);
        float ring = smoothstep(0.47, 0.49, ringD);
        float lit = step(mod(idx + floor(uBeatT*2.), 4.), 0.5);
        col += ring * neon * (0.35 + lit*(1.2 + uEnergy) + 0.35*uHype);
        // dotted lanterns (Deep End) and sparkle
        if (uLevel > 3.5 && uLevel < 4.5) {
          float dots = smoothstep(0.35, 0.0, length(vec2(fract(s/4.)-.5, (min(u,1.-u)-0.12)*20.)));
          col += dots * vec3(.4,.8,1.) * (1. + uBeat*2.);
        }
        // downstream chevrons on the floor
        float side = abs(u-.5);
        float chev = fract((s + side*30.)/10. - uBeatT*0.0);
        col += (side < 0.18 ? 1. : 0.) * smoothstep(0.06,0.0,abs(chev-.5)-0.05) * neon * 0.15;
        if (!gl_FrontFacing) col *= 0.85;
        col = mix(col, col*0.35, uDim);
        col += uHi * (0.25 + 0.25*uBeat) * vec3(1.,.95,.7);
        gl_FragColor = vec4(col, 1.);
      }`,
  });
}

// Clear upper canopy: mostly see-through so space stays visible, with ribs
// that flash with the beat.
export function canopyMaterial(color, levelId) {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: { uColor: { value: new THREE.Color(color) }, uHi: { value: 0 }, uDim: { value: 0 }, uTime: { value: 0 }, uLevel: { value: levelId }, ...MU },
    vertexShader: TUBE_VS,
    fragmentShader: /* glsl */`
      uniform vec3 uColor; uniform float uHi, uDim, uTime, uLevel, uBeat, uBeatT, uEnergy, uHype;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        float f = pow(max(1. - abs(dot(normalize(vN), V)), 0.), 3.);
        float s = vUv.y;
        float rib = smoothstep(0.035, 0.0, abs(fract(s/6.)-.5)-0.46);
        float idx = floor(s/6.);
        float lit = step(mod(idx + floor(uBeatT*2.), 8.), 0.5);
        float spine = smoothstep(0.02, 0.0, abs(vUv.x-.5)-0.005);
        vec3 tint = mix(uColor, vec3(1.), 0.4);
        vec3 col = tint*(0.4 + f) + rib*tint*(0.4 + lit*1.4 + uBeat*0.6 + 0.35*uHype) + spine*tint*0.5;
        float a = 0.025 + f*0.14 + rib*(0.18 + lit*0.4) + spine*0.25;
        a *= (1. - uDim*0.6);
        col += uHi*0.5*vec3(1.,.95,.7); a += uHi*0.12;
        gl_FragColor = vec4(col, clamp(a,0.,0.85));
      }`,
  });
}

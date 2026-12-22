// v3 art pass: every slide is a full 360° tube. One shader draws it in two
// passes over the same geometry: an opaque "light show" wall and a glass
// pass for the windows, so space is always in view somewhere. No
// post-processing is required for it to read (VR-safe); bloom on flat
// screens just adds to it.
import { SOFT } from './calm.js';
import * as THREE from 'three';
import { MU } from './music.js';

export const ENV = { value: null };                       // baked sky cube (reflections)
// Outside view: x = how far the slides are peeled open (0 closed .. 1), at the
// rider the camera is following.
export const PEEK = { uPeek: { value: 0 }, uPeekAt: { value: new THREE.Vector3() } };
export const RIDER = { uRider: { value: new THREE.Vector3() }, uSpeed: { value: 0 } };

export const GLSL_LIB = /* glsl */`
#define TAU 6.2831853
float h11(float p){ return fract(sin(p*127.1)*43758.5453); }
float h21(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
vec2  h22(vec2 p){ return fract(sin(vec2(dot(p,vec2(127.1,311.7)), dot(p,vec2(269.5,183.3))))*43758.5453); }
float h31(vec3 p){ return fract(sin(dot(p, vec3(127.1,311.7,74.7)))*43758.5453); }
float n1(float x){ float i=floor(x), f=fract(x); f=f*f*(3.-2.*f); return mix(h11(i),h11(i+1.),f); }
float n3(vec3 p){ vec3 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h31(i),h31(i+vec3(1,0,0)),f.x),mix(h31(i+vec3(0,1,0)),h31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h31(i+vec3(0,0,1)),h31(i+vec3(1,0,1)),f.x),mix(h31(i+vec3(0,1,1)),h31(i+vec3(1,1,1)),f.x),f.y), f.z); }
float fbm3l(vec3 p){ return n3(p)*.55 + n3(p*2.03+3.1)*.3 + n3(p*4.1+7.7)*.15; }
vec3 hue(float h){ return clamp(abs(mod(h*6.+vec3(0,4,2),6.)-3.)-1.,0.,1.); }
`;

const VS = /* glsl */`
  varying vec2 vUv; varying vec3 vN; varying vec3 vW;
  void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal);
    vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;

const HEAD = GLSL_LIB + /* glsl */`
  uniform vec3 uColor, uAlt, uC3;
  uniform float uKind, uLevel, uSeed, uLen, uTime, uHi, uDim, uCutA, uCutB;
  uniform float uBeat, uBeatT, uEnergy, uHype, uSpeed;
  uniform float uLaneN, uLaneFrom, uLaneSel; uniform vec3 uLaneCol[4];
  uniform samplerCube uEnv; uniform vec3 uRider;
  uniform vec2 uOpen; // metres at each end where sibling slides overlap: only the floor is drawn there
  uniform vec4 uFive; // high-five windows: two [s0, s1] ranges where the tube is all glass
  varying vec2 vUv; varying vec3 vN; varying vec3 vW;

  uniform float uPeek, uSelf; uniform vec3 uPeekAt;
  uniform float uSoft;
  // 0..1: detail this close, at this speed, would strobe. Flatten it. (calm.js)
  float rush(vec3 w){ return uSoft * smoothstep(30. + 30.*step(0.99, uSoft), 12. + 14.*step(0.99, uSoft), distance(cameraPosition, w)) * smoothstep(10., 26., uSpeed); }
  // From outside, anything between the camera and the rider melts away, and so
  // does whatever slide the camera itself is flying through.
  bool inTheWay(vec3 w){
    if (uPeek < 0.02) return false;
    vec3 d = uPeekAt - cameraPosition; float L = length(d); d /= L;
    vec3 a = w - cameraPosition; float t = dot(a, d), r = length(a - d*t);
    float hole = mix(9., 4.4, clamp(t/L, 0., 1.)) * uPeek;
    float grain = h21(floor(gl_FragCoord.xy)) * 0.25;
    return t < L - 1.6 && r + grain < hole;
  }
  // 1 on the side of your own slide that faces an outside camera: opened up so
  // you see the water, the riders and what's coming. n points into the tube.
  float nearSide(vec3 w, vec3 n){
    if (uPeek * uSelf < 0.02) return 0.;
    float face = dot(-normalize(n), normalize(cameraPosition - w));
    return smoothstep(0.05, 0.16, face) * uPeek * uSelf * (1. - smoothstep(150., 230., distance(w, uPeekAt)));
  }

  // How open the canopy is at this point of the slide (0 closed .. 1 all glass)
  float openness(float s){
    float base = uKind < 0.5 ? 0.2 : uKind < 1.5 ? 0.62 : uKind < 2.5 ? 0.15 : 0.45;
    float o = base + (n1(s/55. + uSeed*13.) - 0.5) * 1.3;
    float f = max(smoothstep(uFive.x - 12., uFive.x, s) * (1. - smoothstep(uFive.y, uFive.y + 12., s)),
                  smoothstep(uFive.z - 12., uFive.z, s) * (1. - smoothstep(uFive.w, uFive.w + 12., s)));
    return clamp(max(o, f * 1.15), 0.0, 1.0);
  }
  // >0.5 = glass, <0.5 = wall. Continuous so the boundary can carry a trim light.
  float windowField(float th, float s){
    float up = 0.5 - 0.5*cos(th);
    float o = openness(s);
    float edge = 1.0 - o*0.78;                 // canopy opens from the top down
    float w = (up - edge) * 9. + 0.5;
    // rush/secret slides also get spiral slot windows low on the wall
    if (uKind < 0.5 || (uKind > 1.5 && uKind < 2.5)) {
      float sp = abs(fract(vUv.x*2. + s/46. + uSeed) - 0.5);
      float slot = (0.07 - sp) * 30. + 0.5;
      float band = smoothstep(0.22, 0.3, up);
      w = max(w, slot*band + (1.-band)*-1.);
    }
    return w;
  }
  // diamond lattice of struts that frames the glass, so windows still read as tube
  float strut(float u, float s){
    float a = fract(u*12. + s/5.), b = fract(u*12. - s/5.);
    float d = min(min(a, 1.-a), min(b, 1.-b));
    return smoothstep(0.026, 0.016, d);
  }
  // lanes painted on the floor before a fork; returns rgb, a = strength
  vec4 lanes(float th, float s){
    if (uLaneN < 1.5 || s < uLaneFrom) return vec4(0.);
    float x = clamp(th/1.1, -0.999, 0.999);
    float fi = (x + 1.) * 0.5 * uLaneN;
    float li = floor(fi), lf = fract(fi);
    vec3 c = uLaneCol[0];
    if (li > 0.5) c = uLaneCol[1];
    if (li > 1.5) c = uLaneCol[2];
    if (li > 2.5) c = uLaneCol[3];
    float sel = step(abs(li - uLaneSel), 0.5);
    float fin = smoothstep(uLaneFrom, uLaneFrom + 30., s);
    float fl = smoothstep(1.75, 1.25, abs(th));
    float chev = fract((s - abs(lf - .5)*7.) / 7. - uTime*1.6);
    float arrows = smoothstep(0.5, 0.42, abs(chev - .5) * 2.); arrows = mix(arrows, 0.4, 0.85*rush(vW));
    float div = smoothstep(0.06, 0.02, min(lf, 1.-lf)) * step(abs(th), 1.1);
    vec3 col = c * mix(0.6, 0.95 + 0.7*arrows + 0.3*uBeat, sel) + vec3(1.)*div*(0.5 + 0.5*sel);
    // unpicked lanes are a tint over the wall material, the picked lane is solid paint with running arrows
    float edgeL = smoothstep(0.16, 0.04, min(lf, 1.-lf));
    return vec4(col, fin * fl * mix(0.3 + 0.4*edgeL, 0.62 + 0.3*max(arrows, edgeL), sel));
  }
`;

const WALL = /* glsl */`
  vec3 wallPattern(float th, float u, float s, vec3 n, vec3 V, out float gloss, out vec3 emit){
    vec3 base = uColor; gloss = 0.5; emit = vec3(0.);
    float t = uTime;
    vec3 cyl = vec3(cos(th), sin(th), 0.);
    if (uKind > 2.5) {                                    // arrival chute: white sci-fi panels
      vec2 g = vec2(u*12., s/5.); vec2 f = fract(g);
      float seam = smoothstep(0.04, 0.0, min(min(f.x,1.-f.x), min(f.y,1.-f.y)) - 0.02);
      base = mix(vec3(0.5,0.54,0.62), vec3(0.3,0.34,0.44), h21(floor(g)));
      base = mix(base, uAlt, seam*0.7);
      float run = smoothstep(0.9, 1.0, sin(s*0.35 - t*9.));
      emit = uAlt * (seam*0.5 + run*step(0.5, fract(u*6.))*0.6);
      gloss = 0.8;
    } else if (uKind > 1.5) {                             // secret: mirror-ball tiles
      vec2 g = vec2(u*30., s/1.05); vec2 id = floor(g), f = fract(g);
      float grout = smoothstep(0.1, 0.04, min(min(f.x,1.-f.x), min(f.y,1.-f.y)));
      vec3 tilt = normalize(n + (vec3(h21(id), h21(id+7.), h21(id+19.)) - .5) * 0.9);
      vec3 refl = textureCube(uEnv, reflect(-V, tilt)).rgb;
      float flash = pow(h21(id + floor(uBeatT)*3.7), 14.) * (1.5 + 3.*uEnergy);
      vec3 tint = mix(uColor, uAlt, h21(id+3.));
      base = tint*0.35 + refl*1.2*tint;
      base = mix(base, vec3(0.08,0.02,0.1), grout);
      emit = (tint + .4) * flash * (1.-grout);
      gloss = 0.9;
    } else if (uLevel < 1.5) {                            // Great Knot: candy swirl
      float w = fwidth(u*8. + s/22.) * 1.5 + 0.005;
      float sp = fract(u*8. + s/22. + 0.04*sin(s*0.12));
      float st = smoothstep(0.5-w, 0.5+w, sp) * (1. - smoothstep(1.-w, 1., sp)) + (1.-smoothstep(0., w, sp));
      vec3 cream = vec3(1.0, 0.95, 0.88);
      base = mix(uColor*0.85, vec3(0.3,0.08,0.38), clamp(st,0.,1.));
      float pin = smoothstep(0.05, 0.03, abs(fract(u*8. + s/22. + .25) - .5));
      base = mix(base, uAlt*0.8, pin);
      float sheen = pow(0.5 + 0.5*sin(s*0.09 - t*2.5 + u*TAU), 14.);
      emit = uAlt * sheen * 0.15 + uAlt * pin * (0.1 + 0.7*uBeat);
      gloss = 0.85;
    } else if (uLevel < 2.5) {                            // Solar Rush: living lava
      float nA = fbm3l(vec3(cyl.xy*2.2, s*0.07 - t*0.35));
      float nB = fbm3l(vec3(cyl.xy*7. + nA, s*0.32 + t*0.25));
      float vein = smoothstep(0.93, 1.0, 1. - abs(2.*nB - 1.));
      float heat = smoothstep(0.35, 0.8, nA);
      vec3 crust = mix(vec3(0.13,0.015,0.02), vec3(0.55,0.09,0.02), heat);
      base = crust;
      emit = mix(vec3(1.0,0.28,0.04), vec3(1.0,0.86,0.35), vein) * vein * (0.7 + 0.9*uEnergy + 0.9*uBeat)
           + vec3(1.,0.35,0.06) * heat * heat * 0.3;
      gloss = 0.35;
    } else if (uLevel < 3.5) {                            // Crystal Orbit: ice facets
      vec2 g = vec2(u*14., s/3.8); vec2 gi = floor(g), gf = fract(g);
      float d1 = 9., d2 = 9.; vec2 cid = vec2(0.);
      for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++){
        vec2 o = vec2(float(i),float(j)); vec2 cell = gi + o; cell.x = mod(cell.x, 14.);
        vec2 p = o + h22(cell) - gf; float d = dot(p,p);
        if (d < d1) { d2 = d1; d1 = d; cid = cell; } else if (d < d2) d2 = d;
      }
      float edge = smoothstep(0.09, 0.0, sqrt(d2) - sqrt(d1));
      float shade = h21(cid);
      vec3 tilt = normalize(n + (vec3(shade, h21(cid+5.), h21(cid+9.)) - .5) * 0.7);
      vec3 refl = textureCube(uEnv, reflect(-V, tilt)).rgb;
      base = mix(vec3(0.01,0.04,0.15), vec3(0.05,0.22,0.42), shade) + refl*0.22;
      float tw = pow(h21(cid + floor(uBeatT)*1.3), 18.);
      emit = vec3(0.5,0.9,1.) * (edge*(0.2 + 0.8*uBeat) + tw*2.);
      gloss = 0.95;
    } else if (uLevel < 4.5) {                            // Deep End: bioluminescence
      float nA = fbm3l(vec3(cyl.xy*1.8, s*0.05 + t*0.05));
      base = mix(vec3(0.015,0.02,0.07), vec3(0.09,0.04,0.22), nA);
      vec2 g = vec2(u*26., s/1.5); vec2 id = floor(g); vec2 f = fract(g) - .5;
      vec2 jit = (h22(id) - .5) * 0.6;
      float r = length(f - jit);
      float wave = pow(0.5 + 0.5*sin(s*0.09 - uBeatT*TAU*0.5 + h21(id)*2.5 + nA*5.), 3.);
      float on = step(0.45, h21(id+2.));
      float dot_ = smoothstep(0.26, 0.0, r) * on;
      vec3 dc = mix(vec3(0.2,0.9,1.0), mix(uColor, vec3(1.,0.4,0.9), h21(id+4.)), h21(id+8.));
      float veins = smoothstep(0.9, 1.0, 1. - abs(2.*fbm3l(vec3(cyl.xy*3.5, s*0.1 - t*0.12)) - 1.));
      emit = dc * dot_ * (0.35 + 2.4*wave*(0.6+uEnergy)) + vec3(0.25,0.5,1.) * veins * (0.5 + uBeat);
      gloss = 0.7;
    } else {                                              // Nebula Falls: prism aurora
      float nA = fbm3l(vec3(cyl.xy*1.6, s*0.035 - t*0.12));
      float h = fract(u + s/150. + nA*0.6 - t*0.02);
      vec3 rb = hue(h);
      base = mix(vec3(1.), rb, 0.75) * 0.55;
      float rib = pow(0.5 + 0.5*sin((u*3. + nA*1.5)*TAU + s*0.05 - t*1.2), 6.);
      emit = hue(h + 0.15) * rib * (0.35 + 0.8*uBeat + 0.5*uEnergy);
      gloss = 0.8;
    }
    return base;
  }
`;

function uniforms(o) {
  return {
    uColor: { value: new THREE.Color(o.color) }, uAlt: { value: new THREE.Color(o.alt) }, uC3: { value: new THREE.Color(o.c3) },
    uKind: { value: o.kind }, uLevel: { value: o.level }, uSeed: { value: o.seed }, uLen: { value: o.len },
    uTime: { value: 0 }, uHi: { value: 0 }, uDim: { value: 0 }, uCutA: o.cutA, uCutB: o.cutB,
    uLaneN: o.laneN, uLaneFrom: o.laneFrom, uLaneSel: o.laneSel, uLaneCol: o.laneCol, uFive: o.five, uOpen: o.open,
    uEnv: ENV, uSelf: o.self, ...RIDER, ...PEEK, ...SOFT, ...MU,
  };
}

// o: { color, alt, c3, kind (0 rush,1 flow,2 secret,3 entry), level, seed, len }
// returns [wall, glass, water] sharing the per-slide cut and lane uniforms.
export function tubeMaterials(o) {
  o.cutA = { value: 0 }; o.cutB = { value: 0 };
  o.laneN = { value: 0 }; o.laneFrom = { value: 1e9 }; o.laneSel = { value: 0 };
  o.laneCol = { value: [new THREE.Color(), new THREE.Color(), new THREE.Color(), new THREE.Color()] };
  o.self = { value: 0 };
  o.open = { value: new THREE.Vector2(0, 0) };
  o.five = { value: new THREE.Vector4(-1e9, -1e9, -1e9, -1e9) };

  const wall = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: uniforms(o), vertexShader: VS,
    fragmentShader: HEAD + WALL + /* glsl */`
      void main(){
        float u = vUv.x, s = vUv.y;
        if (s < uCutA || s > uLen - uCutB) discard;
        float th = (u - 0.5) * TAU;
        // inside a junction the canopies of sibling slides would cross: keep just the floor troughs
        float jd = min(s - uOpen.x, uLen - uOpen.y - s);
        float lip = 1.25 + 1.9*smoothstep(-6., 0., jd);
        if (jd < 0. && abs(th) > lip) discard;
        if (inTheWay(vW)) discard;
        float ribD = abs(fract(s/6.) - .5) * 6.;          // meters from the nearest rib
        if (ribD > 0.16 && nearSide(vW, vN) > 0.5) discard;   // the light ribs stay, as hoops
        float inJ = step(0., jd);
        float rib = smoothstep(0.15, 0.11, ribD) * inJ;          // the light strip itself
        float housing = smoothstep(0.34, 0.3, ribD) * inJ;       // dark moulded ring that carries it
        float W = windowField(th, s);
        float st = strut(u, s);
        float frame = max(housing, st);
        if (W > 0.5 && frame < 0.5) discard;              // window: drawn by the glass pass
        vec3 n = normalize(gl_FrontFacing ? vN : -vN);
        vec3 V = normalize(cameraPosition - vW);
        float gloss; vec3 emit;
        vec3 base = wallPattern(th, u, s, n, V, gloss, emit);
        float rs = rush(vW);
        // rushing past: the same pattern pulled out into long streaks, so it moves without strobing
        if (rs > 0.01) { float g2; vec3 e2; vec3 b2 = wallPattern(th, u, s*0.08 + 31., n, V, g2, e2);
          b2 = mix(b2, mix(uColor, uC3, 0.4)*0.3, 0.3) * (0.78 + 0.5*n3(vec3(u*110., s*0.05, uSeed*7.)));
          base = mix(base, b2, rs); emit = mix(emit, e2*0.6, rs); gloss *= 1. - 0.6*rs; }
        // moulded panel seams and a little per-panel variation: gives scale and speed
        vec2 pg = vec2(u*24., s/2.); vec2 pf = fract(pg);
        float seam = smoothstep(0.03, 0.0, min(pf.x, 1.-pf.x)) * 0.5 + smoothstep(0.02, 0.0, min(pf.y, 1.-pf.y));
        base *= (0.9 + 0.2*h21(floor(pg) + uSeed)) * (1. - 0.35*min(seam, 1.));
        // moulded relief: each panel is slightly pillowed and the seams are grooves, so
        // highlights break across them (bump from screen-space height derivatives)
        vec2 pe = min(pf, 1. - pf);
        float hgt = smoothstep(0., 0.12, pe.x) * smoothstep(0., 0.07, pe.y) + 0.25*n3(vec3(pg*3., uSeed));
        vec3 dpx = dFdx(vW), dpy = dFdy(vW);
        vec3 r1 = cross(dpy, n), r2 = cross(n, dpx); float det = dot(dpx, r1);
        vec3 grad = sign(det) * (dFdx(hgt)*r1 + dFdy(hgt)*r2);
        n = normalize(abs(det)*n - grad*0.05);
        // tube axis (downstream) from the derivatives of the slide coordinate
        vec3 ax = dpx*dFdy(u) - dpy*dFdx(u); ax = normalize(ax * sign(dFdx(s)*dFdy(u) - dFdy(s)*dFdx(u)) + 1e-5);
        // LED ribs: a packet of light runs down the slide once per bar, all flash on the beat
        vec3 neon = mix(uAlt, vec3(1.), 0.12);
        float idx = floor(s/6.);
        float run = pow(0.5 + 0.5*cos((idx/16. - uBeatT/4.) * TAU), 6.);
        vec3 ledC = mix(neon, uC3, step(0.5, fract(idx*0.5)));
        float ledB = min(0.35 + 1.7*run*(0.5 + uEnergy) + 0.9*uBeat + 0.35*uHype, 2.6) * (1. - 0.88*rs);
        ledC = mix(ledC, vec3(1.0, 0.36, 0.78), 0.45*uHype);   // hype tints the ribs instead of whiting them out
        // the ribs are the tube's real lights: pools of coloured light on the wall, fading between them
        float sgnR = fract(s/6.) < 0.5 ? -1. : 1.;          // which way the nearest rib is
        vec3 Lr = normalize(ax*sgnR*ribD + n*1.6);
        float pool = exp(-ribD*0.75);
        vec3 L = normalize(vec3(0.45, 0.8, 0.4));
        float up01 = 0.5 - 0.5*cos(th);
        float ao = mix(0.55, 1., smoothstep(0.02, 0.3, up01)) * (0.8 + 0.2*smoothstep(1., 0.6, up01));   // darker down by the water and in the crown
        float dif = (0.16 + 0.3*max(dot(n, L)*0.5 + 0.5, 0.)) * ao;
        float fres = pow(max(1. - max(dot(n, V), 0.), 0.), 3.);
        vec3 Rf = reflect(-V, n);
        vec3 env = textureCube(uEnv, Rf).rgb;
        vec3 col = base*dif + base*ledC*pool*max(dot(n, Lr), 0.)*ledB*0.75
                 + env*(0.05 + 0.3*fres)*gloss*ao + pow(max(dot(Rf, L), 0.), 40.)*gloss*0.35
                 + ledC*pow(max(dot(Rf, Lr), 0.), 24.)*gloss*pool*ledB*0.55 + emit;
        // wet band: the water climbs the wall and leaves it dark, glossy and glittering
        float wet = smoothstep(1.25, 0.8, abs(th)) * smoothstep(0.55, 0.75, abs(th));
        col = mix(col, col*0.55 + env*(0.12 + 0.5*fres), wet*0.8);
        col += vec3(0.8, 0.95, 1.) * wet * pow(n3(vec3(th*40., s*3. - uTime*2., uTime*3.)), 7.) * 1.4;

        if (W > 0.5) col = vec3(0.03,0.035,0.07) + env*fres*0.3 + neon*(0.1 + 0.35*uBeat + 0.7*run)*(1. - 0.8*rs);   // struts over glass
        col = mix(col, vec3(0.025, 0.03, 0.05) + env*fres*0.25, housing * (1. - rib));
        col = mix(col, ledC * ledB * (0.75 + 0.25*smoothstep(0.15, 0., ribD)), rib);
        col += ledC * exp(-ribD*2.2) * ledB * 0.06 * (1. - housing);
        // window trim light
        float trim = smoothstep(0.5, 0.0, abs(W - 0.5)) * (1. - rib) * step(W, 0.5);
        col += neon * trim * (0.5 + 1.2*uBeat);
        // caustics thrown up the lower walls by the water
        float ca = n3(vec3(th*5., s*0.6 - uTime*4., uTime*0.8));
        col += vec3(0.6,0.95,1.) * pow(abs(sin(ca*9.)), 10.) * smoothstep(2.0, 0.9, abs(th)) * 0.14;
        // downstream speed chevrons beside the water
        float side = abs(th);
        float chev = fract((s + side*4.5)/9. - uTime*(0.4 + uSpeed*0.02));
        col += neon * step(0.95, side) * step(side, 1.5) * smoothstep(0.1, 0.02, abs(chev - .5)) * 0.35;
        // fork lanes
        vec4 ln = lanes(th, s); col = mix(col, ln.rgb, ln.a);
        // light carried by the rider, and depth glow so the tunnel ahead blooms
        float dr = distance(vW, uRider);
        col += neon * exp(-dr*0.09) * (0.12 + 0.12*uHype);
        float d = distance(cameraPosition, vW);
        float fog = 1. - exp(-d*0.0045);
        col = mix(col, mix(uColor, uC3, 0.5) * (0.16 + 0.3*uBeat), fog*0.3);
        col *= 0.88;
        if (!gl_FrontFacing) col = col*0.8 + neon*fres*0.35;
        col = mix(col, col*0.22, uDim);
        col += uHi * (0.12 + 0.2*uBeat) * vec3(1.,.95,.7);
        col += neon * smoothstep(0.2, 0.5, nearSide(vW, vN)) * step(0.16, ribD) * 0.9;   // lit edge where the slide is peeled open
        col += neon * smoothstep(1.2, 0., min(s - uCutA, uLen - uCutB - s)) * 1.5;   // lit mouth
        if (jd < 0.) col += neon * smoothstep(0.22, 0.02, lip - abs(th)) * (0.9 + 0.8*uBeat);   // glowing lip of the open trough
        gl_FragColor = vec4(col, 1.);
      }`,
  });

  const glass = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: uniforms(o), vertexShader: VS,
    fragmentShader: HEAD + /* glsl */`
      void main(){
        float u = vUv.x, s = vUv.y;
        if (s < uCutA || s > uLen - uCutB) discard;
        float th = (u - 0.5) * TAU;
        float ribD = abs(fract(s/6.) - .5) * 6.;
        if (min(s - uOpen.x, uLen - uOpen.y - s) < 0.) discard;
        if (ribD < 0.3) discard;
        float W = windowField(th, s);
        if (W <= 0.5 || strut(u, s) > 0.5 || inTheWay(vW)) discard;
        vec3 n = normalize(gl_FrontFacing ? vN : -vN);
        vec3 V = normalize(cameraPosition - vW);
        float fres = pow(max(1. - abs(dot(n, V)), 0.), 2.2);
        vec3 env = textureCube(uEnv, reflect(-V, n)).rgb;
        vec3 tint = mix(uAlt, vec3(1.), 0.2);
        // translucent acrylic bands between the ribs, like sunlight through a real slide
        float bi = floor(s/6. + 0.5);
        vec3 band = mix(uColor, uC3, 0.5 + 0.5*sin(bi*1.7 + uSeed*9.));
        band = mix(band, uAlt, step(0.66, fract(bi*0.37 + uSeed)));
        float rs = rush(vW);
        float bandOn = mix(step(0.45, fract(bi*0.618 + uSeed*3.)), 0.55, rs);
        band = mix(band, mix(uColor, uC3, 0.5), rs*0.8);
        vec3 irid = hue(fract(fres*1.3 + s*0.012 + u + uTime*0.03));
        vec3 col = band*(0.16 + 0.3*bandOn + 0.25*uBeat*bandOn) + env*fres*0.55 + irid*fres*0.3;
        float a = 0.1 + 0.28*bandOn + fres*0.4;
        // droplets streaking back along the glass
        float dn = n3(vec3(u*90., s*0.35 + uTime*(3. + uSpeed*0.08), 1.7));
        float drop = smoothstep(0.82, 0.95, dn);
        col += vec3(0.8,0.95,1.) * drop * 0.5 * (1. - 0.6*rs); a += drop*0.18*(1. - 0.6*rs);
        // a fine spiral filament that lights with the beat
        float fl = smoothstep(0.012, 0.0, abs(fract(u*3. - s/24.) - .5) - 0.004);
        col += tint * fl * (0.5 + 1.6*uBeat) * (1. - 0.8*rs); a += fl*0.25;
        // rib glow bleeding into the glass
        col += tint * mix(exp(-ribD*1.8), 0.12, rs) * (0.25 + 0.8*uBeat); a += mix(exp(-ribD*2.2)*0.2, 0.03, rs);
        float d = distance(cameraPosition, vW);
        a = mix(a, 0.75, (1. - exp(-d*0.004))*0.6);
        a *= (1. - uDim*0.7) * (1. - 0.9*nearSide(vW, vN));
        col += uHi*0.25*vec3(1.,.95,.7);
        gl_FragColor = vec4(col, clamp(a, 0., 0.9));
      }`,
  });

  // ---- water. Its own mesh banks up the outside of turns (see waterGeometry
  // in level.js); this shader gives it a moving surface, depth colour, sky and
  // light-rib reflections, sparkle, foam and the wakes of riders.
  const wu = uniforms(o);
  wu.uTint = { value: new THREE.Color(o.water) };
  wu.uFlow = { value: 16 };
  wu.uWake = { value: [new THREE.Vector2(-1e9, 0), new THREE.Vector2(-1e9, 0), new THREE.Vector2(-1e9, 0), new THREE.Vector2(-1e9, 0)] };
  const water = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, uniforms: wu,
    vertexShader: GLSL_LIB + /* glsl */`
      attribute float aTh; attribute vec3 aTan;
      uniform float uTime, uFlow; uniform vec2 uWake[4];
      varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vTh; varying vec3 vT;
      void main(){ vUv = uv; vTh = aTh; vT = aTan;
        float s = uv.y, e = sin(uv.x*3.14159);
        // rolling swells moving downstream, flattened at the edges
        float h = 0.07*sin(s*0.8 - uTime*5. + uv.x*4.) + 0.05*sin(s*2.1 - uTime*8.5 - uv.x*7.) + 0.04*sin(s*0.33 - uTime*2.2);
        // bow wave and trough around each rider
        for (int k = 0; k < 4; k++) { float ds = uWake[k].x - s; float lat = (aTh - uWake[k].y) * 5.;
          h += 0.22*exp(-pow((ds + 1.6)/1.3, 2.) - lat*lat*0.35) - 0.12*exp(-pow((ds - 2.5)/2.5, 2.) - lat*lat*0.6); }
        vec3 p = position + normal * max(h * e, -0.09);
        vN = normalize(mat3(modelMatrix)*normal);
        vec4 w = modelMatrix*vec4(p,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: HEAD.replace('varying vec2 vUv; varying vec3 vN; varying vec3 vW;', 'varying vec2 vUv; varying vec3 vN; varying vec3 vW; varying float vTh; varying vec3 vT;') + /* glsl */`
      uniform vec3 uTint; uniform float uFlow; uniform vec2 uWake[4];
      float height(vec2 p, float t){
        return n3(vec3(p.x*0.9, p.y*0.32, t*0.7))*0.55 + n3(vec3(p.x*2.7 + 3., p.y*1.05, t*1.3))*0.3 + n3(vec3(p.x*6.5, p.y*0.16, 4.))*0.22;
      }
      void main(){
        float u = vUv.x, s0 = vUv.y;
        if (s0 < uCutA || s0 > uLen - uCutB || inTheWay(vW)) discard;
        float th = vTh, t = uTime;
        float edge = min(u, 1. - u) * 2.;                     // 0 at the waterline, 1 mid-stream
        vec2 p = vec2((u - .5) * 6.2, s0 - t*uFlow);
        float h0 = height(p, t), hx = height(p + vec2(0.18, 0.), t), hy = height(p + vec2(0., 0.5), t);
        vec3 N0 = normalize(gl_FrontFacing ? vN : -vN);
        vec3 T = normalize(vT), A = normalize(cross(N0, T));
        vec3 n = normalize(N0 - (A*(hx - h0)/0.18*0.11 + T*(hy - h0)/0.5*0.3));
        vec3 V = normalize(cameraPosition - vW);
        float nv = max(dot(n, V), 0.);
        float fres = 0.03 + 0.97*pow(max(1. - nv, 0.), 5.);
        vec3 Rf = reflect(-V, n);
        vec3 env = textureCube(uEnv, Rf).rgb;

        // body colour: pale and thin at the waterline, deep and saturated mid-stream
        float depth = smoothstep(0., 0.7, edge);
        vec3 deep = uTint * vec3(0.12, 0.42, 0.62), shallow = mix(uTint, vec3(0.7, 1., 0.95), 0.3) * 0.85;
        vec3 col = mix(shallow, deep, depth);
        col += uTint * pow(max(1. - nv, 0.), 2.) * 0.25;               // light scattering through wave backs
        // caustic net on the bed, visible where the water is thin
        float ca = n3(vec3(p.x*1.6, p.y*0.5, t*0.9)); ca = pow(abs(sin(ca*11.)), 9.);
        float rs = rush(vW); ca *= 1. - 0.85*rs;
        col += mix(vec3(1.), uAlt, 0.5) * ca * (1. - depth*0.75) * (0.3 + 0.4*uBeat);

        vec3 body = col;
        // reflections: sky, the LED ribs overhead (pulsing with the music), and the sun
        col = mix(col, env*mix(vec3(1.), uTint, 0.35)*1.2, fres*0.42);
        col += (h0 - 0.5) * uTint * 0.55;                              // lighter crests, darker troughs
        float ribD = abs(fract((s0 + (hy - h0)*9.)/6.) - .5) * 6.;
        float idx = floor(s0/6.);
        float run = pow(0.5 + 0.5*cos((idx/16. - uBeatT/4.) * TAU), 6.);
        vec3 ledC = mix(mix(uAlt, vec3(1.), 0.12), uC3, step(0.5, fract(idx*0.5)));
        col += ledC * exp(-ribD*1.1) * (0.12 + 1.3*run*(0.5 + uEnergy) + 0.5*uBeat + 0.25*uHype) * (0.35 + fres);
        vec3 L = normalize(vec3(0.45, 0.8, 0.4));
        float glint = pow(max(dot(Rf, L), 0.), 180.);
        float sparkle = step(0.86, n3(vec3(p.x*9., p.y*3.2, t*3.))) * pow(max(dot(Rf, L), 0.), 12.);
        col += vec3(1., 0.97, 0.9) * (glint*2.5 + sparkle*1.6*(1. + uBeat));

        // up close the surface becomes long flow lines
        float stk = n3(vec3(p.x*6., p.y*0.05, 1.)), stf = n3(vec3(p.x*15., p.y*0.045, 5.));
        col = mix(col, body*(0.75 + 0.6*stk) + uTint*0.08 + vec3(0.75, 0.95, 1.)*smoothstep(0.62, 0.95, stf)*0.5, rs*0.9);
        // foam: streaks carried by the flow, a line at the waterline, and rider wakes
        float fn = fbm3l(vec3(p.x*1.7, p.y*0.38, t*0.5));
        float foam = smoothstep(0.66, 0.84, fn + (1. - edge)*0.16) * 0.4;
        foam *= 1. - 0.8*rs;
        foam += smoothstep(0.16, 0.02, edge) * (0.75 + 0.25*n3(vec3(p.x*3., p.y*1.4, t*2.)));
        for (int k = 0; k < 4; k++) {
          float ds = uWake[k].x - s0; float lat = (th - uWake[k].y) * 5.;
          if (ds > -2.5 && ds < 60.) {
            float arm = exp(-pow((abs(lat) - (0.7 + max(ds, 0.)*0.11)) / (0.22 + max(ds, 0.)*0.03), 2.)) * exp(-max(ds, 0.)*0.06);
            float churn = exp(-lat*lat / (0.3 + max(ds, 0.)*0.03)) * exp(-max(ds, 0.)*0.16);
            float bow = exp(-pow((ds + 1.3)/0.7, 2.) - lat*lat*0.5);
            foam += (arm*0.8 + churn*0.7) * step(0., ds + 0.5) * (0.25 + 0.85*n3(vec3(p.x*4., s0*1.3, t*4.))) + bow*0.6;
          }
        }
        foam = clamp(foam, 0., 1.) * (1. - 0.45*rs);
        vec3 foamC = vec3(0.92, 0.98, 1.) * (0.7 + 0.3*max(dot(n, L), 0.)) + uAlt*0.08;
        col = mix(col, foamC, foam*0.88);
        col += uHype * vec3(0.10, 0.03, 0.14) * (0.4 + fn);

        float dr = distance(vW, uRider);
        col += uTint * exp(-dr*0.4) * 0.12;
        vec4 ln = lanes(th, s0); col = mix(col, ln.rgb*(0.8 + 0.5*mix(fn, 0.5, rs)) + foamC*foam*0.5, ln.a*0.6);
        float d = distance(cameraPosition, vW);
        col = mix(col, mix(uColor, uC3, 0.5) * (0.3 + 0.45*uBeat), (1. - exp(-d*0.0045))*0.4);
        col = mix(col, col*0.25, uDim);
        float a = mix(0.3, 0.82, depth) + foam*0.5 + fres*0.4;
        a *= smoothstep(0., 0.03, edge);                      // feather the waterline
        gl_FragColor = vec4(col, clamp(a, 0., 0.97));
      }`,
  });
  return [wall, glass, water];
}

// Neon "noodle" for the distant decorative slides: a pulse of light chases
// around each one in time with the music.
export function neonTubeMaterial(color, seed) {
  return new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uSeed: { value: seed }, uTime: { value: 0 }, ...MU },
    vertexShader: VS,
    fragmentShader: GLSL_LIB + /* glsl */`
      uniform vec3 uColor; uniform float uSeed, uTime, uBeat, uBeatT, uEnergy;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){
        vec3 V = normalize(cameraPosition - vW);
        float f = pow(max(1. - abs(dot(normalize(vN), V)), 0.), 1.6);
        float run = pow(0.5 + 0.5*cos((vUv.x*3. - uBeatT/8. + uSeed) * TAU), 10.);
        float rings = smoothstep(0.1, 0.0, abs(fract(vUv.x*90.) - .5) - 0.38);
        vec3 col = uColor*(0.22 + 0.5*f) + uColor*rings*0.35 + mix(uColor, vec3(1.), 0.5) * run * (1.2 + 1.5*uEnergy);
        gl_FragColor = vec4(col, 1.);
      }`,
  });
}

// Skies. The nebula is expensive (domain-warped noise), so it is rendered
// once per level into a cube map. That costs nothing per frame, works in VR,
// and doubles as the reflection map for tubes, water and riders.
import * as THREE from 'three';
import { GLSL_LIB } from './tubes.js';
import { MU } from './music.js';

let renderer = null;
export function initSky(r) { renderer = r; }

const BAKE_FS = GLSL_LIB + /* glsl */`
  uniform vec3 uA, uB, uC; uniform float uSeed; uniform vec3 uSun; varying vec3 vD;
  float fbm(vec3 p){ float v=0., a=.5; for(int i=0;i<6;i++){ v+=a*n3(p); p=p*2.03+vec3(1.7,9.2,3.1); a*=.5; } return v; }
  void main(){
    vec3 d = normalize(vD);
    vec3 p = d*1.7 + uSeed;
    vec3 q = vec3(fbm(p), fbm(p + 5.2), fbm(p + 9.1));
    float n = fbm(p + q*1.8);
    float n2 = fbm(p*2.3 + q*2.5 + 13.);
    // a tilted galactic band
    vec3 ax = normalize(vec3(0.25, 1., 0.35 + uSeed*0.1));
    float band = exp(-pow(dot(d, ax)*2.4 + (n - .5)*1.3, 2.));
    vec3 col = vec3(0.008, 0.012, 0.035);
    col += uA * pow(smoothstep(0.3, 0.9, n), 1.6) * 0.95;
    col += uB * band * pow(n2, 1.4) * 1.35;
    col += uC * pow(max(n2 - 0.52, 0.), 2.) * 5.;
    col += mix(uB, vec3(1.), 0.5) * band * band * 0.12;
    // dark dust lanes cut through the bright parts
    float dust = smoothstep(0.42, 0.62, fbm(p*3.1 - q*2. + 31.));
    col *= 1. - dust * 0.6 * band;
    // warm glow around the level's sun
    float sd = max(dot(d, normalize(uSun)), 0.);
    col += mix(uC, vec3(1.), 0.3) * (pow(sd, 6.)*0.25 + pow(sd, 40.)*0.5);
    // fine star dust
    vec3 g = d*190.; vec3 c = floor(g);
    float st = step(0.988, h31(c)) * smoothstep(0.45, 0.0, length(fract(g) - .5));
    col += st * (0.35 + 0.5*h31(c + 3.)) * (0.5 + band);
    col += (h21(gl_FragCoord.xy) - .5) / 200.;      // dither against banding
    gl_FragColor = vec4(col, 1.);
  }`;

// One bake material for every level, kept for good, so its shader compiles once.
let bake = null;
function baker() {
  if (bake) return bake;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uC: { value: new THREE.Color() },
      uSeed: { value: 0 }, uSun: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: BAKE_FS,
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), mat));
  return (bake = { mat, scene });
}
// compiles it in the background, so the first bake doesn't stall the page
export const warmSky = () => renderer.compileAsync(baker().scene, new THREE.PerspectiveCamera());

export function bakeSky(colors, seed, sunDir) {
  const rt = new THREE.WebGLCubeRenderTarget(512, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  const { mat, scene } = baker(), u = mat.uniforms;
  u.uA.value.set(colors[0]); u.uB.value.set(colors[1]); u.uC.value.set(colors[2]);
  u.uSeed.value = seed; u.uSun.value.copy(sunDir);
  const cam = new THREE.CubeCamera(0.1, 100, rt);
  const xr = renderer.xr.enabled; renderer.xr.enabled = false;
  cam.update(renderer, scene);
  renderer.xr.enabled = xr;
  return rt.texture;
}

// The visible sky: the baked cube plus live twinkling stars and a slow
// colour breath on the beat.
export function makeSky(cube) {
  const g = new THREE.Group();
  const dome = new THREE.Mesh(new THREE.SphereGeometry(6000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: { uSky: { value: cube }, ...MU },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*viewMatrix*vec4(position+cameraPosition,1.); gl_Position=p.xyww; }',
    fragmentShader: 'uniform samplerCube uSky; uniform float uBeat, uEnergy; varying vec3 vD; void main(){ vec3 c=textureCube(uSky, normalize(vD)).rgb; c*=1.05+0.22*uBeat*uEnergy; gl_FragColor=vec4(c,1.); }',
  }));
  dome.renderOrder = -10; dome.frustumCulled = false;
  g.add(dome);

  const N = 3500, pos = new Float32Array(N * 3), dat = new Float32Array(N * 3);
  let s = 12345; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < N; i++) {
    const z = rnd() * 2 - 1, a = rnd() * Math.PI * 2, r = Math.sqrt(1 - z * z);
    pos.set([r * Math.cos(a) * 5000, z * 5000, r * Math.sin(a) * 5000], i * 3);
    dat.set([Math.pow(rnd(), 6) * 7 + 1.2, rnd() * 6.28, rnd()], i * 3);   // size, phase, colour temperature
  }
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  sg.setAttribute('aDat', new THREE.BufferAttribute(dat, 3));
  const stars = new THREE.Points(sg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPx: { value: 1 }, ...MU },
    vertexShader: /* glsl */`attribute vec3 aDat; uniform float uTime, uPx, uBeat; varying vec3 vC; varying float vS;
      void main(){ float tw = 0.65 + 0.35*sin(uTime*(1.5 + aDat.z*3.) + aDat.y);
        vC = mix(vec3(1.,0.8,0.6), vec3(0.65,0.8,1.), aDat.z) * tw * (1. + uBeat*0.5*step(4., aDat.x));
        vS = aDat.x;
        vec4 p = projectionMatrix*viewMatrix*vec4(position + cameraPosition, 1.);
        gl_Position = p.xyww; gl_PointSize = aDat.x * uPx * (1. + 0.3*uBeat*step(4., aDat.x)); }`,
    fragmentShader: /* glsl */`varying vec3 vC; varying float vS;
      void main(){ vec2 p = gl_PointCoord*2.-1.; float r = length(p);
        float core = smoothstep(1., 0., r); core *= core;
        float spike = vS > 4. ? max(0., 1. - abs(p.x)*9.) * max(0., 1. - abs(p.y)) + max(0., 1. - abs(p.y)*9.) * max(0., 1. - abs(p.x)) : 0.;
        gl_FragColor = vec4(vC * (core + spike*0.6), 1.); }`,
  }));
  stars.frustumCulled = false; stars.renderOrder = -9;
  g.add(stars);

  // shooting stars: a handful of streaks that fire on a loop
  const M = 10, sp = new Float32Array(M * 2 * 3), sd = new Float32Array(M * 2 * 4), sdir = new Float32Array(M * 2 * 3);
  for (let i = 0; i < M; i++) {
    const z = rnd() * 1.2 - 0.2, a = rnd() * Math.PI * 2, r = Math.sqrt(Math.max(0, 1 - z * z));
    const o = [r * Math.cos(a) * 4000, z * 4000, r * Math.sin(a) * 4000];
    const dir = new THREE.Vector3(rnd() - 0.5, -rnd() * 0.6 - 0.1, rnd() - 0.5).normalize();
    const period = 5 + rnd() * 9, ph = rnd() * period;
    for (let k = 0; k < 2; k++) {
      sp.set(o, (i * 2 + k) * 3); sdir.set([dir.x, dir.y, dir.z], (i * 2 + k) * 3);
      sd.set([k, period, ph, 0], (i * 2 + k) * 4);
    }
  }
  const mg = new THREE.BufferGeometry();
  mg.setAttribute('position', new THREE.BufferAttribute(sp, 3));
  mg.setAttribute('aDir', new THREE.BufferAttribute(sdir, 3));
  mg.setAttribute('aDat', new THREE.BufferAttribute(sd, 4));
  const meteors = new THREE.LineSegments(mg, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 } },
    vertexShader: /* glsl */`attribute vec3 aDir; attribute vec4 aDat; uniform float uTime; varying float vA;
      void main(){ float t = mod(uTime + aDat.z, aDat.y); float life = t / 0.9;
        vec3 p = position + aDir * (t*2600. - aDat.x*420.);
        vA = (1. - aDat.x) * step(life, 1.) * sin(clamp(life,0.,1.)*3.14159);
        vec4 q = projectionMatrix*viewMatrix*vec4(p + cameraPosition, 1.); gl_Position = q.xyww; }`,
    fragmentShader: 'varying float vA; void main(){ gl_FragColor = vec4(vec3(0.85,0.95,1.)*vA*1.6, 1.); }',
  }));
  meteors.frustumCulled = false; meteors.renderOrder = -8;
  g.add(meteors);
  g.userData.mats = [stars.material, meteors.material];
  g.userData.stars = stars;
  return g;
}

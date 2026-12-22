// The Hamster Works, Big Wheel test: how it looks. Clear tubes held by glowing
// purple and cyan clamp rings, a wire cage with space showing through, padded
// hammers and bumper posts. Colour management is off, as in the main game.
import * as THREE from 'three';
import { R, newFrame, sampleFrame, surfaceOffset, buildChannelGeometry } from '../track.js';
import { ENV, GLSL_LIB, tubeMaterials } from '../tubes.js';
import { MU } from '../music.js';
import { RING_R, DOORS, DOOR_HALF, EXITS, START } from './course.js';

export const CYAN = '#25c4ff', PURPLE = '#8b3dff', GREEN = '#7dffb0';
export const mats = [];                              // everything with a uTime
const track = (m) => { mats.push(m); return m; };
const f1 = (x) => Number(x).toFixed(4);

// The ring and an exit slide start out in the same place. While you're on the
// first stretch of an exit, uHole (start x, y and heading x, y) cuts the ring
// away inside your tube, so nothing of the wheel swings through your view.
export const HOLE = { value: new THREE.Vector4(0, 0, 0, 0) };
const HOLE_GLSL = `uniform vec4 uHole;
  bool holed(vec3 w){ if (dot(uHole.zw, uHole.zw) < .5) return false; vec2 p = w.xy - uHole.xy; float t = dot(p, uHole.zw);
    return t > 0. && t < 75. && length(vec2(p.x*uHole.w - p.y*uHole.z, w.z)) < 5.6; }
`;

const VS = /* glsl */`varying vec2 vUv; varying vec3 vN; varying vec3 vW;
  void main(){ vUv=uv; vec4 p=vec4(position,1.); vec3 n=normal;
    #ifdef USE_INSTANCING
    p=instanceMatrix*p; n=mat3(instanceMatrix)*n;
    #endif
    vN=normalize(mat3(modelMatrix)*n); vec4 w=modelMatrix*p; vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`;

// ---------------------------------------------------------------- tubes
// `ring` tubes open at a door only while it is lined up with an exit; the
// slides hide the part of themselves that sits inside the ring.
export const SPIN = { value: 0 };
export function clearTube(path, ring) {
  const m = track(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    defines: ring ? { RING: 1 } : {},
    uniforms: { uTime: { value: 0 }, uSpin: SPIN, uEnv: ENV, uLen: { value: path.len }, uHole: HOLE, uFull: { value: 0 }, ...MU },
    vertexShader: VS,
    fragmentShader: GLSL_LIB + HOLE_GLSL + /* glsl */`uniform float uFull, uTime, uSpin, uLen, uBeat, uBeatT, uEnergy; uniform samplerCube uEnv;
      varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){
        #ifdef RING
        if (holed(vW)) discard;
        float a = atan(vW.y, vW.x);
        if (abs(vW.x + ${f1(RING_R)}) < 9. && vW.y < 0. && length(vec2(vW.x + ${f1(RING_R)}, vW.z)) < 4.9) discard;   // the feed slide joins here
        float q = ${f1(Math.PI * 2 / DOORS)};
        float dd = abs(mod(a - uSpin + q*.5, q) - q*.5);
        if (dd < ${f1(DOOR_HALF)}) {
          bool ex = (vW.x > 0. && length(vec2(vW.y - ${f1(RING_R)}, vW.z)) < 4.9) || (vW.y < 0. && length(vec2(vW.x - ${f1(RING_R)}, vW.z)) < 4.9)
                 || (vW.x < 0. && length(vec2(vW.y + ${f1(RING_R)}, vW.z)) < 4.9);
          if (ex) discard;
        }
        #else
        if ((uFull < .5 && length(vec2(length(vW.xy) - ${f1(RING_R)}, vW.z)) < 4.9) || distance(vW, vec3(${START.map(f1)})) < 9.5) discard;
        #endif
        float th = (vUv.x - .5) * TAU, s = vUv.y;
        vec3 n = normalize(gl_FrontFacing ? vN : -vN), V = normalize(cameraPosition - vW);
        float f = pow(max(1. - abs(dot(n, V)), 0.), 2.4);
        vec3 env = textureCube(uEnv, reflect(-V, n)).rgb;
        vec3 col = env*(.5 + f*1.4) + vec3(.35, .65, 1.)*(.12 + f*.6);
        float al = .13 + f*.42;
        // long soft highlights, like light sliding along acrylic
        float hl = pow(max(0., cos(th*2. + .9)), 24.) + .6*pow(max(0., cos(th*2. - 1.4)), 40.);
        col += vec3(.75, .9, 1.)*hl*.55; al += hl*.2;
        // moulding lines along and around the tube: scale and speed
        float seam = smoothstep(.012, .004, abs(fract(vUv.x*12.) - .5)) * .6 + smoothstep(.12, .04, abs(fract(s/4.) - .5)*4.) * .6;
        col += vec3(.6, .85, 1.) * seam * .5; al += seam * .3;
        // cyan light strips set in the wall between the clamps
        float strip = smoothstep(.055, .03, abs(abs(th) - 1.95)) * smoothstep(.02, .06, abs(fract(s/16. + .5) - .5) - .16);
        float run = pow(.5 + .5*cos((s/128. - uBeatT/8.) * TAU), 8.);
        col += vec3(.3, .9, 1.) * strip * (.7 + 1.6*run + .7*uBeat); al += strip * .75;
        gl_FragColor = vec4(col, clamp(al, 0., .92)); }`,
  }));
  const mesh = new THREE.Mesh(buildChannelGeometry(path, -Math.PI, Math.PI, 40, R), m);
  mesh.renderOrder = 2;
  return mesh;
}

// the game's own water, banked by the same forces the riders feel
export function waterFor(path, pace, cutA = 0, ring = false) {
  const o = { color: '#2456c8', alt: '#2a86d8', c3: '#5a48e0', kind: 1, level: 1, seed: 0.3, len: path.len, water: '#2fb0ff' };
  const water = tubeMaterials(o)[2];
  o.cutA.value = cutA;
  if (ring) {                                       // no ring water inside the feed slide or your exit
    water.uniforms.uHole = HOLE;
    water.fragmentShader = water.fragmentShader.replace('void main(){', `${HOLE_GLSL} void main(){
      if (holed(vW) || (vW.y < 0. && vW.x < 0. && length(vec2(vW.x + ${f1(RING_R)}, vW.z)) < 4.8 && vW.y > -60.)) discard;`);
  }
  track(water);
  const mesh = new THREE.Mesh(waterGeometry(path, pace), water);
  mesh.renderOrder = 1; mesh.userData.cutA = o.cutA;
  return mesh;
}
// Same shape as waterGeometry in ../level.js, which isn't exported; fold the
// two together when the wheel moves into the main game.
function waterGeometry(path, pace) {
  const N = path.n + 1, SEG = 18, HALF = 0.72, G = 26, bank = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const eff = Math.max(G + pace * pace * path.vertK[i], 0.3 * G);
    bank[i] = Math.max(-1, Math.min(1, Math.atan2(-pace * pace * path.latK[i], eff))) * 0.85;
  }
  for (let k = 0; k < 6; k++) for (let i = 1; i < N - 1; i++) bank[i] = (bank[i - 1] + 2 * bank[i] + bank[i + 1]) / 4;
  const pos = [], nor = [], uv = [], ath = [], tan = [], idx = [];
  const fr = newFrame(), off = new THREE.Vector3(), rad = R - 0.13;
  for (let i = 0; i < N; i++) {
    const s = i * path.step; sampleFrame(path, s, fr);
    for (let j = 0; j <= SEG; j++) {
      const th = bank[i] + (j / SEG - 0.5) * 2 * HALF; surfaceOffset(fr, th, rad, off);
      pos.push(fr.pos.x + off.x, fr.pos.y + off.y, fr.pos.z + off.z); nor.push(-off.x / rad, -off.y / rad, -off.z / rad);
      uv.push(j / SEG, s); ath.push(th); tan.push(fr.tan.x, fr.tan.y, fr.tan.z);
    }
    if (i < N - 1) for (let j = 0; j < SEG; j++) { const a = i * (SEG + 1) + j, b = a + SEG + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  for (const [k, v, n] of [['position', pos, 3], ['normal', nor, 3], ['uv', uv, 2], ['aTh', ath, 1], ['aTan', tan, 3]]) g.setAttribute(k, new THREE.Float32BufferAttribute(v, n));
  g.setIndex(idx); g.computeBoundingSphere();
  return g;
}

// ---------------------------------------------------------------- clamps
const clampGeo = new THREE.LatheGeometry([[5.03, -0.85], [5.42, -0.72], [5.5, -0.3], [5.5, 0.3], [5.42, 0.72], [5.03, 0.85]].map(([x, y]) => new THREE.Vector2(x, y)), 48);
export function glowMat(color, { core = 0.2, body = 0.25, power = 1.3, hole = false } = {}) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uC: { value: new THREE.Color(color) }, uP: { value: power }, uEnv: ENV, uHole: hole ? HOLE : { value: new THREE.Vector4() }, ...MU }, vertexShader: VS,
    fragmentShader: HOLE_GLSL + /* glsl */`uniform vec3 uC; uniform float uP, uBeat; uniform samplerCube uEnv; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ if (holed(vW)) discard; vec3 n = normalize(vN), V = normalize(cameraPosition - vW); if (dot(n, V) < 0.) n = -n;
        float f = pow(max(1. - max(dot(n, V), 0.), 0.), 2.);
        float c = smoothstep(${f1(core)}, ${f1(core * 0.6)}, abs(vUv.y - .5));
        vec3 col = uC*(${f1(body)} + .12*uBeat) + textureCube(uEnv, reflect(-V, n)).rgb*(.15 + f*.5) + uC*f*.4;
        gl_FragColor = vec4(mix(col, mix(uC, vec3(1.), .12) * uP * (1. + .3*uBeat), c), 1.); }`,
  });
}
const _m = new THREE.Matrix4(), _q = new THREE.Vector3(), _off = new THREE.Vector3(), fr = newFrame();
// place something across a path: x right, y along, z = right x along
const across = (path, s) => { sampleFrame(path, s, fr); _q.crossVectors(fr.right, fr.tan); return _m.makeBasis(fr.right, fr.tan, _q).setPosition(fr.pos); };
export function clamps(path, from, to, gap) {
  const n = Math.floor((to - from) / gap) + 1, g = new THREE.Group();
  [CYAN, PURPLE].forEach((c, k) => {
    const list = []; for (let i = k; i < n; i += 2) list.push(from + i * gap);
    const im = new THREE.InstancedMesh(clampGeo, glowMat(c), list.length);
    list.forEach((s, i) => im.setMatrixAt(i, across(path, s)));
    im.frustumCulled = false; g.add(im);
  });
  return g;
}

// ---------------------------------------------------------------- the ring's own parts
// Built in the ring's frame (door 0 at angle 0); the group turns with the music.
export function ringParts(ringSeg) {
  const g = new THREE.Group(), p = ringSeg.path;
  // clamps between the doors
  const at = (a, r = RING_R) => new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, 0);
  const basisAt = (a, m = new THREE.Matrix4()) => m.makeBasis(new THREE.Vector3(Math.cos(a), Math.sin(a), 0), new THREE.Vector3(-Math.sin(a), Math.cos(a), 0), new THREE.Vector3(0, 0, 1)).setPosition(at(a));
  const angs = []; for (let i = 0; i < 24; i++) if (i % 6) angs.push(i);
  for (const k of [0, 1]) {
    const l = angs.filter((i) => i % 2 === k), im = new THREE.InstancedMesh(clampGeo, glowMat(k ? PURPLE : CYAN, { hole: true }), l.length);
    l.forEach((i, j) => im.setMatrixAt(j, basisAt(i * Math.PI / 12))); im.frustumCulled = false; g.add(im);
  }
  // doors: a pair of green arches with a lit hatch in the floor between them
  g.userData.hatches = [];
  const archM = glowMat('#2dff7c', { core: 0.4, power: 1.5, hole: true });
  for (let i = 0; i < DOORS; i++) {
    const a = i * Math.PI * 2 / DOORS;
    for (const d of [-DOOR_HALF, DOOR_HALF]) { const c = new THREE.Mesh(clampGeo, archM); c.applyMatrix4(basisAt(a + d)); c.scale.set(1.04, 0.8, 1.04); g.add(c); }
    const v = [], uv = [], ix = [], NA = 20, NT = 14;
    for (let x = 0; x <= NA; x++) for (let y = 0; y <= NT; y++) {
      const aa = a + (x / NA - .5) * 2 * DOOR_HALF, th = (y / NT - .5) * 1.7, rr = RING_R + Math.cos(th) * 4.52;
      v.push(Math.cos(aa) * rr, Math.sin(aa) * rr, Math.sin(th) * 4.52); uv.push(y / NT, x / NA);
    }
    for (let x = 0; x < NA; x++) for (let y = 0; y < NT; y++) { const q = x * (NT + 1) + y; ix.push(q, q + NT + 1, q + 1, q + NT + 1, q + NT + 2, q + 1); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(ix);
    const hm = track(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uOpen: { value: 0 }, uC: { value: new THREE.Color('#25f074') }, uHole: HOLE, ...MU },
      vertexShader: 'varying vec2 vUv; varying vec3 vW; void main(){ vUv=uv; vW=(modelMatrix*vec4(position,1.)).xyz; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: HOLE_GLSL + /* glsl */`varying vec3 vW; uniform float uTime, uOpen, uBeat; uniform vec3 uC; varying vec2 vUv;
        void main(){ if (holed(vW)) discard; vec2 e = min(vUv, 1. - vUv); float edge = smoothstep(.05, .02, min(e.x, e.y*2.2));
          float ch = smoothstep(.12, .04, abs(fract(vUv.y*5. - abs(vUv.x - .5)*2. + uTime*1.4) - .5));
          float v = edge*(.9 + .1*uBeat) + ch*(.3 + .6*uOpen);
          gl_FragColor = vec4(uC*(1. + .5*uOpen), clamp(v + .12, 0., .95)); }` }));
    const h = new THREE.Mesh(geo, hm); h.renderOrder = 3; g.add(h); g.userData.hatches.push(hm);
  }
  // bumper posts, standing on the floor and pointing at the middle of the tube
  const pg = new THREE.CapsuleGeometry(0.72, 1.4, 8, 24), pm = postMat();
  for (let i = 0, p = pg.attributes.position; i < p.count; i++) pg.attributes.uv.setY(i, p.getY(i) / 2.84 + 0.5);   // bands by height
  const posts = new THREE.InstancedMesh(pg, pm, ringSeg.posts.length); posts.frustumCulled = false;
  const up = new THREE.Vector3(), ax = new THREE.Vector3();
  const floorAt = (o, h, out) => {  // position and up at ring angle o.a, tube angle o.th, h above the floor
    const c = Math.cos(o.a), s = Math.sin(o.a);
    // riders go clockwise, so their right-hand side is -z here
    up.set(-c * Math.cos(o.th), -s * Math.cos(o.th), Math.sin(o.th));
    out.set(c * RING_R, s * RING_R, 0).addScaledVector(up, -(R - 0.2 - h)); return out;
  };
  ringSeg.posts.forEach((o, i) => {
    floorAt(o, 1.4, ax); const z = new THREE.Vector3(-Math.sin(o.a), Math.cos(o.a), 0), x = new THREE.Vector3().crossVectors(up, z);
    posts.setMatrixAt(i, new THREE.Matrix4().makeBasis(x, up, z).setPosition(ax));
  });
  g.add(posts);
  // boost pads
  const padM = track(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, ...MU },
    vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `uniform float uTime, uBeat; varying vec2 vUv; void main(){ float c=smoothstep(.2,.08,abs(fract(vUv.y*3.+abs(vUv.x-.5)*1.6+uTime*2.5)-.5)); vec2 e=min(vUv,1.-vUv);
      gl_FragColor=vec4(vec3(1.,.82,.25)*(c+smoothstep(.06,.02,min(e.x,e.y)))*(1.+uBeat),1.); }` }));
  for (const o of ringSeg.pads) {
    floorAt(o, 0.5, ax); const y = new THREE.Vector3(-Math.sin(o.a), Math.cos(o.a), 0), x = new THREE.Vector3().crossVectors(y, up);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 7), padM); m.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, up).setPosition(ax)); m.renderOrder = 3; g.add(m);
  }
  // spokes and hub, like a real hamster wheel
  const sp = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.16, 0.16, 1, 6), wireMat('#cfe6ff', 0.55), 24); sp.frustumCulled = false;
  for (let i = 0; i < 24; i++) { const a = (i + .5) * Math.PI / 12; sp.setMatrixAt(i, new THREE.Matrix4().compose(at(a, 30.5), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a - Math.PI / 2), new THREE.Vector3(1, 47, 1))); }
  g.add(sp);
  // the outer rails run either side of the tubes, so they never cross a slide
  for (const [r, t, c, z] of [[7, 1.1, CYAN, 0], [54, 0.22, '#dcecff', 0], [64, 0.12, '#dcecff', 6.6], [64, 0.12, '#dcecff', -6.6]]) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(r, t, 10, 120), z || r > 7 ? wireMat(c, 0.6) : glowMat(c, { core: 0.12 })); m.position.z = z; g.add(m);
  }
  return g;
}
function postMat() {
  return new THREE.ShaderMaterial({ uniforms: { uEnv: ENV, uHole: HOLE, ...MU }, vertexShader: VS,
    fragmentShader: HOLE_GLSL + /* glsl */`uniform float uBeat; uniform samplerCube uEnv; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ if (holed(vW)) discard; vec3 n = normalize(vN), V = normalize(cameraPosition - vW); float f = pow(max(1. - max(dot(n, V), 0.), 0.), 3.);
        vec3 c = vec3(.86, .9, .97)*(.55 + .4*n.y*n.y) + textureCube(uEnv, reflect(-V, n)).rgb*(.12 + .5*f);
        float y = vUv.y; float b1 = smoothstep(.09, .07, abs(y - .68)), b2 = smoothstep(.09, .07, abs(y - .3));
        c = mix(c, vec3(.12, .75, 1.)*(1. + .7*uBeat), b1); c = mix(c, vec3(.55, .2, 1.)*(1. + .7*uBeat), b2);
        gl_FragColor = vec4(c, 1.); }` });
}
export const wireMat = (c, k) => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), toneMapped: false });

// ---------------------------------------------------------------- hammers
export const HAMMER_ARM = 7.4, HAMMER_SWING = 0.5;
export const hammerAngle = (beats, i) => HAMMER_SWING * Math.cos(Math.PI * (beats + (i % 2)));   // one side on the beat, the other on the next
export function makeHammer(path, s) {
  sampleFrame(path, s, fr);
  const g = new THREE.Group(), arm = new THREE.Group();
  g.matrixAutoUpdate = false;
  g.matrix.makeBasis(fr.right, fr.up, fr.tan.clone().negate()).setPosition(fr.pos.clone().addScaledVector(fr.up, 4.8));
  const steel = solid('#8a97ad', 0.9), pad = solid('#22366e', 0.3);
  const mount = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 0.8, 0.7, 20), steel);
  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, HAMMER_ARM, 10), steel); rod.position.y = -HAMMER_ARM / 2;
  const head = new THREE.Mesh(new THREE.CapsuleGeometry(1, 1.7, 8, 20), pad); head.rotation.z = Math.PI / 2; head.position.y = -HAMMER_ARM;
  arm.add(rod, head);
  for (const [x, c] of [[-0.55, PURPLE], [0.55, CYAN]]) { const b = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.14, 8, 28), glowMat(c, { core: 0.6 })); b.rotation.y = Math.PI / 2; b.position.set(x, -HAMMER_ARM, 0); arm.add(b); }
  g.add(mount, arm); g.userData.arm = arm;
  return g;
}
function solid(c, gloss) {
  return new THREE.ShaderMaterial({ uniforms: { uC: { value: new THREE.Color(c) }, uEnv: ENV }, vertexShader: VS,
    fragmentShader: `uniform vec3 uC; uniform samplerCube uEnv; varying vec3 vN; varying vec3 vW; void main(){ vec3 n=normalize(vN),V=normalize(cameraPosition-vW); float f=pow(max(1. - max(dot(n, V), 0.), 0.),3.);
      gl_FragColor=vec4(uC*(.6+.4*max(dot(n,normalize(vec3(.4,.8,.4))),0.))+textureCube(uEnv,reflect(-V,n)).rgb*(.1+f)*${f1(gloss)}+uC*f*.6,1.); }` });
}

// ---------------------------------------------------------------- signs, exits, cage, planet
export function sign(text, color, w = 9) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const x = c.getContext('2d');
  x.font = '700 74px "Lilita One","Baloo 2",Arial,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 14; x.strokeStyle = '#04102e'; x.lineJoin = 'round'; x.strokeText(text, 256, 66, 490); x.fillStyle = color; x.fillText(text, 256, 66, 490);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, depthTest: false })); s.scale.set(w, w / 4, 1); s.renderOrder = 8; return s;
}
export function exitMarks() {
  const g = new THREE.Group();
  for (const e of EXITS) {
    const c = Math.cos(e.angle), s = Math.sin(e.angle), arch = new THREE.Mesh(new THREE.TorusGeometry(6.4, 0.42, 10, 64), glowMat(e.color, { core: 2, power: 1.5 }));
    arch.position.set(c * RING_R, s * RING_R, 0); arch.rotation.set(Math.PI / 2, 0, 0); arch.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(-s, c, 0));
    const t = sign(e.name, e.color); t.position.set(c * (RING_R - 2.6), s * (RING_R - 2.6), 0);
    e.arch = arch; g.add(arch, t);
  }
  return g;
}
export function cage(radius, center) {
  const g = new THREE.Group(); g.position.copy(center);
  const m = wireMat('#9cc4ff', 0.5), mer = new THREE.TorusGeometry(radius, 0.42, 5, 160);
  for (let i = 0; i < 14; i++) { const t = new THREE.Mesh(mer, m); t.rotation.y = i * Math.PI / 14; g.add(t); }
  for (let i = 1; i < 14; i++) { const a = i * Math.PI / 14, t = new THREE.Mesh(new THREE.TorusGeometry(radius * Math.sin(a), 0.42, 5, 140), m); t.rotation.x = Math.PI / 2; t.position.y = radius * Math.cos(a); g.add(t); }
  return g;
}
// clear bubble where the three ways back meet the feed slide
export function bubble() {
  const m = track(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 }, uEnv: ENV, ...MU }, vertexShader: VS,
    fragmentShader: `uniform float uBeat; uniform samplerCube uEnv; varying vec3 vN; varying vec3 vW; void main(){ vec3 n=normalize(vN),V=normalize(cameraPosition-vW); float f=pow(1.-abs(dot(n,V)),2.5);
      gl_FragColor=vec4(textureCube(uEnv,reflect(-V,n)).rgb*f+vec3(.4,.8,1.)*f*(.7+.4*uBeat),.03+f*.4); }` }));
  const b = new THREE.Mesh(new THREE.SphereGeometry(10.4, 40, 28), m); b.position.set(...START); b.renderOrder = 2; return b;
}
export function planet() {
  const m = track(new THREE.ShaderMaterial({ uniforms: { uTime: { value: 0 } }, vertexShader: 'varying vec3 vP; varying vec3 vN; varying vec3 vW; void main(){ vP=position; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: GLSL_LIB + `uniform float uTime; varying vec3 vP, vN, vW; void main(){ vec3 d=normalize(vP); float a=fbm3l(d*4.+fbm3l(d*9.)*.8); float land=smoothstep(.52,.58,a);
      vec3 c=mix(vec3(.01,.07,.26),vec3(.05,.2,.3),land); float cl=smoothstep(.5,.75,fbm3l(d*vec3(7.,14.,7.)+uTime*.004)); c=mix(c,vec3(.55,.75,1.),cl*.55);
      vec3 V=normalize(cameraPosition-vW); float r=pow(max(1. - max(dot(vN, V), 0.), 0.),3.); float lit=.35+.65*smoothstep(-.2,.7,dot(vN,normalize(vec3(-.3,.8,.5)))); gl_FragColor=vec4(c*lit+vec3(.15,.5,1.)*r*1.5,1.); }` }));
  const p = new THREE.Mesh(new THREE.SphereGeometry(1500, 96, 48), m); p.position.set(500, -1950, -900); return p;
}

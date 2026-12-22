// Riders. The Duet model (models/rider.glb: rigged girl on a pink ring tube,
// clips idle / lean_left / lean_right / splash_hit) replaces the low-poly
// fallback below as soon as it has loaded. The fallback is the original
// procedural rider, used until then or if the file is missing.
import * as THREE from 'three';
import { ENV } from './tubes.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/examples/jsm/utils/SkeletonUtils.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const geo = {
  tube: new THREE.TorusGeometry(0.95, 0.38, 12, 28),
  handle: new THREE.TorusGeometry(0.16, 0.05, 6, 12, Math.PI),
  body: new THREE.CapsuleGeometry(0.34, 0.6, 6, 12),
  helmet: new THREE.SphereGeometry(0.33, 16, 12),
  visor: new THREE.SphereGeometry(0.335, 16, 8, -0.9, 1.8, 1.0, 0.9),
  stripe: new THREE.TorusGeometry(0.335, 0.05, 6, 20),
  leg: new THREE.CapsuleGeometry(0.11, 0.6, 4, 8),
  arm: new THREE.CapsuleGeometry(0.09, 0.5, 4, 8),
};

const mats = {};
// Glossy toy-plastic look: soft light, sky reflections and a bright rim so
// riders pop against the light show. `glow` makes the inner tube self-lit.
function mat(key, color, glow = 0x000000) {
  if (!mats[key]) mats[key] = new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(color) }, uG: { value: new THREE.Color(glow) }, uEnv: ENV },
    vertexShader: 'varying vec3 vN; varying vec3 vW; void main(){ vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: `uniform vec3 uC, uG; uniform samplerCube uEnv; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 n=normalize(vN); vec3 V=normalize(cameraPosition-vW); vec3 L=normalize(vec3(.45,.8,.4));
        float dif=0.62+0.38*max(dot(n,L),0.); float f=pow(max(1. - max(dot(n,V),0.), 0.),3.);
        vec3 R=reflect(-V,n);
        vec3 col=uC*dif + textureCube(uEnv,R).rgb*(0.1+0.6*f) + pow(max(dot(R,L),0.),50.)*0.8 + uG + mix(uC,vec3(1.),0.5)*f*0.5;
        gl_FragColor=vec4(col,1.); }`,
  });
  return mats[key];
}

function makeProcedural(opts = {}) {
  const g = new THREE.Group();
  const tubeColor = opts.tubeColor ?? 0xffc928;
  const tube = new THREE.Mesh(geo.tube, mat('tube' + tubeColor, tubeColor, new THREE.Color(tubeColor).multiplyScalar(0.3)));
  tube.rotation.x = Math.PI / 2; // lie flat in the slide
  tube.position.y = 0.38;
  g.add(tube);
  for (const side of [-1, 1]) {
    const h = new THREE.Mesh(geo.handle, mat('handle', 0x333a48));
    h.position.set(side * 0.95, 0.75, -0.1);
    h.rotation.y = Math.PI / 2;
    g.add(h);
  }
  const body = new THREE.Group();
  body.name = 'body';
  const suit = mat('suit', 0xf4f2ee), orange = mat('orange', 0xff7a3d), visor = mat('visor', 0x1b2335, 0x0a1830);
  const torso = new THREE.Mesh(geo.body, suit);
  torso.position.set(0, 1.0, 0.25); torso.rotation.x = -0.45;
  body.add(torso);
  const helm = new THREE.Mesh(geo.helmet, suit);
  helm.position.set(0, 1.62, -0.02);
  body.add(helm);
  const v = new THREE.Mesh(geo.visor, visor);
  v.position.copy(helm.position); v.rotation.y = Math.PI; // faces forward (-Z)
  v.rotation.x = 0.0;
  body.add(v);
  const st = new THREE.Mesh(geo.stripe, orange);
  st.position.copy(helm.position); st.rotation.y = Math.PI / 2;
  body.add(st);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(geo.leg, suit);
    leg.position.set(side * 0.2, 0.85, -0.6); leg.rotation.x = Math.PI / 2 - 0.25;
    body.add(leg);
    const arm = new THREE.Mesh(geo.arm, side > 0 ? orange : suit);
    arm.position.set(side * 0.55, 1.05, 0.05); arm.rotation.z = side * 0.9;
    arm.name = side > 0 ? 'armR' : 'armL';
    body.add(arm);
  }
  g.add(body);
  g.userData.body = body;
  return g;
}

// ---------------------------------------------------------------- Duet model
// Game space: forward -Z, up +Y. The GLB faces -X (feet forward) with its
// ring tube 1.26 m wide; the procedural rider's tube was 2.66 m wide.
const MODEL_URL = 'models/rider.glb';
const MODEL_SCALE = 1.75;          // tube 2.2 m wide, helmet top ~2.45 m
const LEAN = 0.35;                 // main.js leans body.rotation.z by -steer * 0.35

// Same toy-plastic look as the rest of the game (sky reflection, rim, soft
// light), with skinning. `uMap` is used for the painted face only.
function riderMat({ color = 0xffffff, glow = 0x000000, map = null, glass = false, vcol = false }) {
  const m = new THREE.ShaderMaterial({
    uniforms: { uC: { value: new THREE.Color(color) }, uG: { value: new THREE.Color(glow) }, uEnv: ENV, uMap: { value: map } },
    defines: { ...(map ? { HAS_MAP: 1 } : {}), ...(glass ? { GLASS: 1 } : {}), ...(vcol ? { VCOL: 1 } : {}) },
    vertexShader: `#include <common>
      #include <skinning_pars_vertex>
      varying vec3 vN; varying vec3 vW; varying vec2 vUv; varying vec3 vCol;
      #ifdef VCOL
      attribute vec3 tint;
      #endif
      void main(){
        #include <skinbase_vertex>
        #include <beginnormal_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        vN = normalize(mat3(modelMatrix) * objectNormal);
        vec4 w = modelMatrix * vec4(transformed, 1.); vW = w.xyz;
        #ifdef HAS_MAP
        vUv = uv;
        #endif
        #ifdef VCOL
        vCol = tint;
        #else
        vCol = vec3(1.);
        #endif
        gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `uniform vec3 uC, uG; uniform samplerCube uEnv; uniform sampler2D uMap;
      varying vec3 vN; varying vec3 vW; varying vec2 vUv; varying vec3 vCol;
      void main(){ vec3 n = normalize(vN); vec3 V = normalize(cameraPosition - vW); if (dot(n, V) < 0.) n = -n;
        vec3 L = normalize(vec3(.45, .8, .4)); vec3 R = reflect(-V, n);
        float f = pow(max(1. - max(dot(n, V), 0.), 0.), 3.);
        vec3 base = uC * vCol;
        #ifdef HAS_MAP
        base *= texture2D(uMap, vUv).rgb;
        #endif
        #ifdef GLASS
        vec3 env = textureCube(uEnv, R).rgb;
        float a = 0.12 + 0.7 * f;
        gl_FragColor = vec4(env * 0.6 + vec3(0.7, 0.9, 1.) * f + pow(max(dot(R, L), 0.), 80.), a);
        #else
        float dif = 0.62 + 0.38 * max(dot(n, L), 0.);
        vec3 col = base * dif + textureCube(uEnv, R).rgb * (0.08 + 0.5 * f) + pow(max(dot(R, L), 0.), 50.) * 0.6 + uG + mix(base, vec3(1.), 0.5) * f * 0.45;
        gl_FragColor = vec4(col, 1.);
        #endif
      }`,
    transparent: glass, depthWrite: !glass, side: glass ? THREE.FrontSide : THREE.DoubleSide,
  });
  return m;
}

// glTF colours are linear; the game runs with colour management off and
// writes display colours directly, so convert factors to sRGB once.
const srgb = (c) => new THREE.Color().copy(c).convertLinearToSRGB();

let template = null;   // { scene, clips }
const live = new Set(); // riders waiting for, or using, the model

// Merge the model's ~20 primitives into 6 skinned draws: body (per-vertex
// colour), neon (tintable), tube (tintable), face front, face side, helmet glass.
function buildTemplate(gltf) {
  let skeleton = null, bindMatrix = null;
  const buckets = { body: [], neon: [], tube: [], face_front: [], face_side: [], glass: [] };
  const faceMaps = {};
  let neonColor = null, tubeColor = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => {
    if (!o.isSkinnedMesh) return;
    skeleton ??= o.skeleton; bindMatrix ??= o.bindMatrix.clone();
    const name = o.material.name;
    const g = o.geometry.clone();
    const c = o.material.color ? srgb(o.material.color) : new THREE.Color(1, 1, 1);
    let key = 'body';
    if (name.startsWith('SLOT_Neon')) { key = 'neon'; neonColor ??= c; }
    else if (name === 'M_Tube_Pink') { key = 'tube'; tubeColor ??= c; }
    else if (name === 'M_Face_front') { key = 'face_front'; faceMaps.face_front = o.material.map; }
    else if (name === 'M_Face_side') { key = 'face_side'; faceMaps.face_side = o.material.map; }
    else if (name === 'M_Helmet_Glass') key = 'glass';
    if (key === 'body') {
      const n = g.attributes.position.count, t = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { t[i * 3] = c.r; t[i * 3 + 1] = c.g; t[i * 3 + 2] = c.b; }
      g.setAttribute('tint', new THREE.BufferAttribute(t, 3));
    }
    if (key !== 'face_front' && key !== 'face_side') g.deleteAttribute('uv');
    buckets[key].push(g);
  });
  const root = gltf.scene;
  const old = []; root.traverse((o) => { if (o.isSkinnedMesh) old.push(o); });
  old.forEach((o) => o.parent.remove(o));
  const mats = {
    body: riderMat({ vcol: true }),
    neon: riderMat({ color: 0x000000, glow: neonColor ?? 0x20f0ff }),
    tube: riderMat({ color: tubeColor ?? 0xe0307a, glow: new THREE.Color(tubeColor ?? 0xe0307a).multiplyScalar(0.18) }),
    face_front: riderMat({ map: faceMaps.face_front }),
    face_side: riderMat({ map: faceMaps.face_side }),
    glass: riderMat({ glass: true }),
  };
  for (const [key, list] of Object.entries(buckets)) {
    if (!list.length) continue;
    const geo = list.length > 1 ? mergeGeometries(list, false) : list[0];
    const m = new THREE.SkinnedMesh(geo, mats[key]);
    m.name = 'rider_' + key; m.frustumCulled = false;
    if (key === 'glass') m.renderOrder = 2;
    root.add(m);
    m.bind(skeleton, bindMatrix);
  }
  root.rotation.y = -Math.PI / 2;   // GLB faces -X, game faces -Z
  root.scale.setScalar(MODEL_SCALE);
  return { scene: root, clips: gltf.animations };
}

function upgrade(g) {
  if (g.userData.model || !template) return;
  const opts = g.userData.opts;
  const model = SkeletonUtils.clone(template.scene);
  const meshes = {};
  model.traverse((o) => { if (o.isSkinnedMesh) { meshes[o.name.replace('rider_', '')] = o; } });
  if (opts.tubeColor != null) {
    const c = new THREE.Color(opts.tubeColor);
    meshes.tube.material = riderMat({ color: c, glow: c.clone().multiplyScalar(0.25) });
    meshes.neon.material = riderMat({ color: 0x000000, glow: c.clone().lerp(new THREE.Color(1, 1, 1), 0.35) });
  }
  // Replace the procedural meshes; keep the `body` object main.js leans and hides.
  for (const ch of [...g.children]) if (ch !== g.userData.body) g.remove(ch);
  for (const ch of [...g.userData.body.children]) g.userData.body.remove(ch);
  g.add(model);
  const mixer = new THREE.AnimationMixer(model);
  const act = {};
  for (const clip of template.clips) { act[clip.name] = mixer.clipAction(clip); }
  for (const k of ['idle', 'lean_left', 'lean_right']) if (act[k]) { act[k].play(); act[k].setEffectiveWeight(k === 'idle' ? 1 : 0); }
  if (act.idle) act.idle.time = Math.random() * act.idle.getClip().duration;
  if (act.splash_hit) { act.splash_hit.setLoop(THREE.LoopOnce, 1); act.splash_hit.clampWhenFinished = false; }
  const riderParts = ['body', 'neon', 'face_front', 'face_side', 'glass'].map((k) => meshes[k]).filter(Boolean);
  g.userData.model = { model, mixer, act, riderParts, last: performance.now(), frame: -1 };
  // Self-updating: animate whenever the tube is drawn (no frame-loop hook needed).
  meshes.tube.onBeforeRender = (renderer) => tick(g, renderer.info.render.frame);
}

function tick(g, frame) {
  const M = g.userData.model;
  if (M.frame === frame) return;
  M.frame = frame;
  const now = performance.now(), dt = Math.min(0.05, (now - M.last) / 1000); M.last = now;
  const body = g.userData.body;
  const s = THREE.MathUtils.clamp(-body.rotation.z / LEAN, -1, 1);   // +1 = steering right
  const { act } = M;
  if (act.lean_right) act.lean_right.setEffectiveWeight(Math.max(0, s));
  if (act.lean_left) act.lean_left.setEffectiveWeight(Math.max(0, -s));
  if (act.idle) act.idle.setEffectiveWeight(1 - Math.abs(s));
  for (const p of M.riderParts) p.visible = body.visible;
  if (M.rest) for (const [b, q, v] of M.rest) { b.quaternion.copy(q); b.position.copy(v); } // undo last frame's overlay on bones the clips don't key
  M.mixer.update(dt);
  // knocked off: koPose moves the (empty) body group, so carry that onto the model
  const y0 = body.userData.y0;
  if (y0 != null) { M.model.position.set(0, body.position.y - y0, body.position.z - (body.userData.z0 ?? 0)); M.model.rotation.x = body.rotation.x; }
  if (body.visible) react(g, M, s, dt);
}

// ------------------------------------------------------- seated reactions
// Small procedural poses layered on top of the clips: cheer (arms up),
// brace (hunch over the handles), bump (a jolt that rings out), and the air
// tricks main.js reports in g.userData.trick ('grab' | 'flip' | 'spin' | 'air').
// Targets are directions in the rider's own frame (x right, y up, -z forward),
// so they read the same whichever way up the rider is.
const V = (x, y, z) => new THREE.Vector3(x, y, z).normalize();
const POSE = {
  //            upperarm L       forearm L          thigh L            shin L          chest, head (pitch, + = back)
  cheer: { ua: V(-0.5, 1, 0.08), fa: V(-0.18, 1, -0.05), chest: 0.14, head: 0.22 },
  grab: { ua: V(-1, 0.35, 0.1), fa: V(-1, 0.6, 0.05), uaR: V(0.45, -0.55, -0.8), faR: V(0.25, -0.75, -0.7),
    th: V(-0.25, 0.5, -0.85), sh: V(-0.1, -0.9, -0.3), chest: -0.35, spine: -0.3, head: 0.12 },
  flip: { ua: V(-0.32, -0.3, -0.95), fa: V(0.25, -0.45, -0.85), th: V(-0.2, 0.8, -0.6), sh: V(-0.06, -0.55, 0.45), chest: -0.5, spine: -0.15, head: -0.28 },
  spin: { ua: V(-1, 0.12, 0.05), fa: V(-1, 0.25, -0.05), chest: -0.05, head: 0 },
  air: { ua: V(-0.85, 0.5, -0.3), fa: V(-0.75, 0.65, -0.35), chest: -0.08, head: 0.05 },
};
const mirror = (v) => (v ? new THREE.Vector3(-v.x, v.y, v.z) : null);
for (const k in POSE) { const p = POSE[k]; p.uaR ??= mirror(p.ua); p.faR ??= mirror(p.fa); p.thR = mirror(p.th); p.shR = mirror(p.sh); }
const TRICKS = ['grab', 'flip', 'spin', 'air'];
const _qg = new THREE.Quaternion(), _qgi = new THREE.Quaternion(), _qp = new THREE.Quaternion(), _qb = new THREE.Quaternion(), _qd = new THREE.Quaternion();
const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _t = new THREE.Vector3(), _ax = new THREE.Vector3();
const AX = { x: new THREE.Vector3(1, 0, 0), y: new THREE.Vector3(0, 1, 0), z: new THREE.Vector3(0, 0, 1) };

// rotate a bone by qLocal, given in the rider's frame
function turn(bone, q) {
  _qd.copy(_qg).multiply(q).multiply(_qgi);                  // rider frame -> world
  bone.parent.getWorldQuaternion(_qp); bone.getWorldQuaternion(_qb);
  bone.quaternion.copy(_qp.invert().multiply(_qd.multiply(_qb)));
  bone.updateMatrixWorld(true);
}
function spinBone(bone, axis, ang) { if (bone && Math.abs(ang) > 1e-4) turn(bone, _qd.setFromAxisAngle(axis, ang).clone()); }
// point bone -> child along a blend of its animated direction and the targets
function aim(bone, child, list) {
  if (!bone || !child) return;
  let W = 0; _t.set(0, 0, 0);
  for (const [dir, w] of list) if (dir && w > 0.001) { _t.addScaledVector(dir, w); W += w; }
  if (W < 0.001) return;
  bone.getWorldPosition(_a); child.getWorldPosition(_b);
  _b.sub(_a).applyQuaternion(_qgi).normalize();               // animated direction, rider frame
  const k = Math.min(1, W);
  _t.multiplyScalar(k / W).addScaledVector(_b, 1 - k).normalize();
  turn(bone, new THREE.Quaternion().setFromUnitVectors(_b, _t));
}

function react(g, M, steer, dt) {
  const ud = g.userData, R = ud.react || (ud.react = {});
  if (!M.bones) { M.bones = {}; M.model.traverse((o) => { if (o.isBone) M.bones[o.name] = o; }); M.rest = Object.values(M.bones).map((b) => [b, b.quaternion.clone(), b.position.clone()]); M.w = { cheer: 0, brace: 0, grab: 0, flip: 0, spin: 0, air: 0 }; M.bump = 0; M.bumpT = 0; M.t = 0; }
  const B = M.bones, w = M.w;
  M.t += dt;
  // what we want this frame
  const trick = ud.trick || null;
  R.cheer = Math.max(0, (R.cheer || 0) - dt);
  if (R.bump > 0) { M.bump = Math.max(M.bump, Math.min(1, R.bump)); M.bumpT = 0; M.bumpSide = R.bumpSide || (Math.random() < 0.5 ? -1 : 1); R.bump = 0; }
  const want = { cheer: !trick && R.cheer > 0 ? 1 : 0, brace: trick ? 0 : Math.min(1, R.brace || 0) };
  for (const k of TRICKS) want[k] = trick === k ? 1 : 0;
  // grabs and cheers snap in, everything eases out
  for (const k in w) { const rate = want[k] > w[k] ? (k === 'cheer' || k === 'grab' ? 14 : 9) : 5; w[k] += (want[k] - w[k]) * Math.min(1, dt * rate); }
  M.bumpT += dt; const bump = M.bump * Math.exp(-M.bumpT * 5) * Math.cos(M.bumpT * 26); if (M.bumpT > 1.2) M.bump = 0;
  const any = w.cheer + w.brace + w.grab + w.flip + w.spin + w.air + Math.abs(bump) + Math.abs(steer);
  if (any < 0.01) return;
  g.updateMatrixWorld(true);
  g.getWorldQuaternion(_qg); _qgi.copy(_qg).invert();
  const pump = w.cheer * 0.12 * Math.sin(M.t * 9);              // fists pump while cheering
  // torso: hunch, lean back, jolt; head looks into the turn
  const chestP = w.brace * -0.3 + bump * -0.12 + TRICKS.reduce((a, k) => a + w[k] * POSE[k].chest, 0) + w.cheer * POSE.cheer.chest;
  const headP = w.brace * -0.14 + TRICKS.reduce((a, k) => a + w[k] * POSE[k].head, 0) + w.cheer * POSE.cheer.head;
  spinBone(B.spine, AX.z, bump * 0.22 * (M.bumpSide || 1));
  spinBone(B.spine, AX.x, TRICKS.reduce((a, k) => a + w[k] * (POSE[k].spine || 0), 0));
  spinBone(B.chest, AX.x, chestP);
  spinBone(B.head, AX.x, headP);
  spinBone(B.head, AX.y, -steer * 0.32 * (1 - w.flip) + w.spin * 0.45 * Math.sign(ud.spinDir || 1));
  spinBone(B.head, AX.z, -bump * 0.18 * (M.bumpSide || 1));
  // arms and legs
  const L = (k) => [POSE[k], w[k]];
  const poses = [L('cheer'), L('grab'), L('flip'), L('spin'), L('air')];
  const up = pump ? new THREE.Vector3(0, pump, 0) : null;
  aim(B.upperarm_L, B.forearm_L, poses.map(([p, k]) => [p.ua, k]));
  aim(B.forearm_L, B.hand_L, poses.map(([p, k]) => [p.fa, k]).concat(up ? [[up, Math.abs(pump)]] : []));
  aim(B.upperarm_R, B.forearm_R, poses.map(([p, k]) => [p.uaR, k]));
  aim(B.forearm_R, B.hand_R, poses.map(([p, k]) => [p.faR, k]).concat(up ? [[up, Math.abs(pump)]] : []));
  aim(B.thigh_L, B.shin_L, poses.map(([p, k]) => [p.th, k]));
  aim(B.shin_L, B.foot_L, poses.map(([p, k]) => [p.sh, k]));
  aim(B.thigh_R, B.shin_R, poses.map(([p, k]) => [p.thR, k]));
  aim(B.shin_R, B.foot_R, poses.map(([p, k]) => [p.shR, k]));
}

// main.js calls these on the player's (or a rival's) group
export function riderCheer(g, secs = 1.2) { const R = g.userData.react || (g.userData.react = {}); R.cheer = Math.max(R.cheer || 0, secs); }
export function riderBump(g, k = 0.6, side = 0) { const R = g.userData.react || (g.userData.react = {}); R.bump = Math.max(R.bump || 0, k); R.bumpSide = side; }
export function riderBrace(g, k) { const R = g.userData.react || (g.userData.react = {}); R.brace = k; }

// Plays the splash_hit clip once (for a wipe-out, a bump or a big landing).
export function riderSplash(g) {
  const a = g?.userData.model?.act.splash_hit;
  if (a) { a.reset(); a.setEffectiveWeight(1); a.play(); }
}

export function makeRider(opts = {}) {
  const g = makeProcedural(opts);
  g.userData.opts = opts;
  live.add(g);
  if (template) upgrade(g);
  return g;
}

// The model is a separate file next to music/. Builds made with
// INLINE_MODELS=1 (for hosts that can't serve .glb) embed it as base64 instead.
function loadModelBytes() {
  const b64 = typeof window !== 'undefined' && window.__RIDER_GLB_B64;
  if (b64) return Promise.resolve(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)).buffer);
  return fetch(MODEL_URL).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(r.status)));
}
// resolves once the Duet model is in (or has failed and the fallback stays)
export const riderReady = typeof fetch !== 'function' ? Promise.resolve() :
  loadModelBytes()
    .then((buf) => new Promise((res, rej) => new GLTFLoader().parse(buf, '', res, rej)))
    .then((gltf) => { template = buildTemplate(gltf); for (const g of live) upgrade(g); })
    .catch((e) => console.warn('rider model not loaded, using fallback', e));

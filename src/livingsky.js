// The living sky: things that move through each level besides the riders.
//   - comet storms that swell every so often and whenever hype is on
//   - rocket ships and UFOs flying looped routes that buzz the tubes, with
//     one escort that drops in beside the rider now and then
//   - critters crawling on the outside of the tube glass, which scurry
//     when the rider goes by
//   - one giant cosmic being per level (whale, sun dragon, ice manta, the
//     Watcher, the Nebula Queen) that moves with the music and notices the rider
// Everything is instanced or a single mesh: about a dozen draw calls per
// level and no extra render passes, so it is safe in a headset.
import * as THREE from 'three';
import { sampleFrame, newFrame, R } from './track.js';
import { GLSL_LIB, ENV, RIDER } from './tubes.js';
import { MU } from './music.js';
import { SUN_POS } from './scenery.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
const C = (hex, k = 1) => { const c = new THREE.Color(hex); return [c.r * k, c.g * k, c.b * k]; };
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();
const T = (px = 0, py = 0, pz = 0, sx = 1, sy = sx, sz = sx, rx = 0, ry = 0, rz = 0) =>
  new THREE.Matrix4().compose(_p.set(px, py, pz), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));

// Small mesh builder: merges primitives into one geometry with two extra
// per-vertex attributes (aA: four free floats, aCol: colour).
class Geo {
  constructor() { this.p = []; this.n = []; this.a = []; this.c = []; this.i = []; }
  get base() { return this.p.length / 3; }
  v(x, y, z, nx, ny, nz, a, c) { this.p.push(x, y, z); this.n.push(nx, ny, nz); this.a.push(a[0], a[1], a[2], a[3]); this.c.push(c[0], c[1], c[2]); }
  // a and c may be arrays or functions of the primitive's own (untransformed) vertex
  add(g, m, a, c) {
    const b = this.base, P = g.attributes.position, N = g.attributes.normal;
    const nm = new THREE.Matrix3().getNormalMatrix(m), v = new THREE.Vector3(), n = new THREE.Vector3(), l = new THREE.Vector3();
    for (let i = 0; i < P.count; i++) {
      l.fromBufferAttribute(P, i);
      const aa = typeof a === 'function' ? a(l) : a, cc = typeof c === 'function' ? c(l) : c;
      v.copy(l).applyMatrix4(m); n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
      this.v(v.x, v.y, v.z, n.x, n.y, n.z, aa, cc);
    }
    if (g.index) for (let k = 0; k < g.index.count; k++) this.i.push(b + g.index.getX(k));
    else for (let k = 0; k < P.count; k++) this.i.push(b + k);
    g.dispose();
  }
  // flat fan of points (double sided material), a per point
  fan(pts, as, c) {
    const b = this.base, n = new THREE.Vector3().subVectors(pts[1], pts[0]).cross(new THREE.Vector3().subVectors(pts[2], pts[0])).normalize();
    pts.forEach((p, i) => this.v(p.x, p.y, p.z, n.x, n.y, n.z, as[i], c));
    for (let i = 1; i < pts.length - 1; i++) this.i.push(b, b + i, b + i + 1);
  }
  // body lofted along -z: f 0 (head, +z) .. 1 (tail)
  loft(len, M, N, rad, a, c) {
    const b = this.base;
    for (let j = 0; j <= M; j++) {
      const f = j / M, [rx, ry, yo = 0] = rad(f), z = len * (0.5 - f);
      // slope of the profile tilts the normal along the body, so the rim light reads from any angle
      const [ax, ay] = rad(Math.max(0, f - 0.5 / M)), [bx, by] = rad(Math.min(1, f + 0.5 / M));
      const slope = ((bx + by) - (ax + ay)) / 2 / (len / M);
      for (let i = 0; i <= N; i++) {
        const ang = (i / N) * Math.PI * 2, cx = Math.cos(ang), sy = Math.sin(ang);
        let nx = cx / Math.max(rx, 1e-3), ny = sy / Math.max(ry, 1e-3); const nh = Math.hypot(nx, ny) || 1; nx /= nh; ny /= nh;
        const nl = Math.hypot(1, slope);
        this.v(cx * rx, sy * ry + yo, z, nx / nl, ny / nl, slope / nl, a(f, ang), c);
      }
    }
    for (let j = 0; j < M; j++) for (let i = 0; i < N; i++) {
      const o = b + j * (N + 1) + i;
      this.i.push(o, o + 1, o + N + 1, o + 1, o + N + 2, o + N + 1);
    }
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('aA', new THREE.Float32BufferAttribute(this.a, 4));
    g.setAttribute('aCol', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    return g;
  }
}

// What lives where.
const THEME = {
  1: { comet: ['#ffd27a', '#ff7ad0'], rockets: 3, ufos: 2, critter: 'beetle', being: 'whale' },
  2: { comet: ['#ffb040', '#ff4a1a'], rockets: 4, ufos: 0, critter: 'salamander', being: 'dragon' },
  3: { comet: ['#c8f6ff', '#5aa8ff'], rockets: 1, ufos: 3, critter: 'crab', being: 'manta' },
  4: { comet: ['#b98cff', '#5ad8ff'], rockets: 0, ufos: 4, critter: 'slug', being: 'watcher' },
  5: { comet: ['#ffd84a', '#ff6fc0'], rockets: 3, ufos: 3, critter: 'gecko', being: 'queen' },
};

function bounds(level) {
  const c = new THREE.Vector3(); let n = 0, minY = Infinity, maxY = -Infinity;
  for (const e of level.edges) for (let i = 0; i <= e.path.n; i += 6) {
    const y = e.path.pos[i * 3 + 1]; c.x += e.path.pos[i * 3]; c.y += y; c.z += e.path.pos[i * 3 + 2]; n++;
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  }
  c.divideScalar(Math.max(1, n));
  let rad = 0;
  for (const e of level.edges) for (let i = 0; i <= e.path.n; i += 6) rad = Math.max(rad, Math.hypot(e.path.pos[i * 3] - c.x, e.path.pos[i * 3 + 2] - c.z));
  return { c, rad, minY, maxY };
}

// ------------------------------------------------------------ comet storm
function makeComets(level, group, th) {
  const N = 70, BOX = 1900, rand = rng(level.data.id * 911 + 5);
  const g = new THREE.InstancedBufferGeometry();
  const q = new THREE.PlaneGeometry(1, 1);
  g.index = q.index; g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
  const o = new Float32Array(N * 3), d = new Float32Array(N * 4), p = new Float32Array(N * 4);
  const radiant = new THREE.Vector3(rand() - 0.5, -0.35 - rand() * 0.3, rand() - 0.5).normalize(), v = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    o.set([rand() * BOX, rand() * BOX, rand() * BOX], i * 3);
    v.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(0.28).add(radiant).normalize();
    d.set([v.x, v.y, v.z, 240 + rand() * 320], i * 4);
    p.set([110 + rand() * 230, 2.5 + rand() * 4.5, i / N, rand()], i * 4);
  }
  g.setAttribute('aO', new THREE.InstancedBufferAttribute(o, 3));
  g.setAttribute('aD', new THREE.InstancedBufferAttribute(d, 4));
  g.setAttribute('aP', new THREE.InstancedBufferAttribute(p, 4));
  g.instanceCount = N;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uStorm: { value: 0.15 }, uBox: { value: BOX }, uA: { value: new THREE.Color(th.comet[0]) }, uB: { value: new THREE.Color(th.comet[1]) }, ...MU },
    vertexShader: /* glsl */`attribute vec3 aO; attribute vec4 aD, aP; uniform float uTime, uStorm, uBox; varying vec2 vUv; varying float vK, vH;
      void main(){ vec3 P = aO + aD.xyz*aD.w*uTime;
        vec3 r = mod(P - cameraPosition + uBox*.5, uBox) - uBox*.5; P = cameraPosition + r;
        vec3 side = normalize(cross(aD.xyz, normalize(-r)));
        vec3 w = P - aD.xyz*uv.x*aP.x + side*(uv.y - .5)*aP.y*(1. - uv.x*.75);
        vec3 e = abs(r)/(uBox*.5);
        vK = step(aP.z, uStorm) * smoothstep(1., .8, max(e.x, max(e.y, e.z))) * smoothstep(50., 160., length(r));
        vUv = uv; vH = aP.w;
        gl_Position = projectionMatrix*viewMatrix*vec4(w, 1.); }`,
    fragmentShader: /* glsl */`uniform vec3 uA, uB; uniform float uBeat; varying vec2 vUv; varying float vK, vH;
      void main(){ float ac = 1. - abs(vUv.y - .5)*2.;
        float tail = pow(ac, 2.)*pow(1. - vUv.x, 2.2);
        float head = pow(ac, 1.5)*smoothstep(.05, 0., vUv.x);
        vec3 c = mix(uA, uB, vH)*tail*0.9 + mix(vec3(1.), uA, .3)*head*3.;
        gl_FragColor = vec4(c*vK*(1. + .35*uBeat), 1.); }`,
  });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.renderOrder = 2;
  group.add(mesh); level.mats.push(m);
  return (t) => {
    // a storm front rolls through about every 50 seconds; hype calls one in at once
    const cyc = THREE.MathUtils.smoothstep(Math.sin(t * 0.125 + level.data.id), 0.5, 0.92);
    const want = Math.max(0.16 + 0.84 * cyc, 0.55 * MU.uHype.value);
    m.uniforms.uStorm.value += (want - m.uniforms.uStorm.value) * 0.03;
  };
}

// ------------------------------------------------------- rockets and UFOs
const FLY_VS = /* glsl */`attribute vec4 aA; attribute vec3 aCol; uniform float uTime, uSeed; varying vec3 vN, vW, vC; varying vec4 vA;
  void main(){ vec3 p = position;
    if (aA.y > 0.) { float f = aA.y; p.xy *= 1. + .3*sin(uTime*43. + f*9. + uSeed)*f; p.z -= f*f*(1.2 + 1.2*sin(uTime*31. + uSeed)); }
    vA = aA; vC = aCol; vN = normalize(mat3(modelMatrix)*normal);
    vec4 w = modelMatrix*vec4(p, 1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`;
const FLY_FS = /* glsl */`uniform samplerCube uEnv; uniform vec3 uL; uniform float uBeat, uBeatT, uGlow; varying vec3 vN, vW, vC; varying vec4 vA;
  void main(){ vec3 n = normalize(vN), V = normalize(cameraPosition - vW);
    float fres = pow(max(1. - max(dot(n, V), 0.), 0.), 3.);
    vec3 c = vC*(.28 + .72*max(dot(n, uL), 0.)) + textureCube(uEnv, reflect(-V, n)).rgb*(.12 + fres*.6);
    float em = vA.x;
    if (vA.z > 0.) em *= .35 + 1.3*step(.5, fract(vA.z*3. - uBeatT*.5));      // chasing rim lights
    vec3 e = vC*(1.4 + 1.2*uBeat + .9*uGlow);
    if (vA.y > 0.) e = mix(vec3(1.6, 1.5, 1.2), vC, smoothstep(0., .6, vA.y))*(2.6 - 2.1*vA.y);   // engine flame
    gl_FragColor = vec4(mix(c, e, min(em, 1.)), 1.); }`;

function rocketGeometry(body, accent, flame) {
  const G = new Geo(), up = T(0, 0, 0, 1, 1, 1, Math.PI / 2, 0, 0);   // lathe axis (y) becomes forward (z)
  const prof = [[0, -5], [1.5, -5], [1.95, -3], [2.0, 0], [1.75, 3.4], [1.05, 5.7], [0.01, 7]].map(([r, y]) => new THREE.Vector2(r, y));
  const cb = C(body), ca = C(accent);
  G.add(new THREE.LatheGeometry(prof, 20), up, [0, 0, 0, 0], (l) => (l.y > 4.4 || (l.y > 0.8 && l.y < 2.0) || l.y < -3.6 ? ca : cb));
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2 + Math.PI / 2;
    G.add(new THREE.BoxGeometry(3.0, 0.28, 3.4), new THREE.Matrix4().multiplyMatrices(T(0, 0, 0, 1, 1, 1, 0, 0, a), T(2.9, 0, -4.2, 1, 1, 1, 0, 0.5, 0)), [0, 0, 0, 0], ca);
  }
  for (const s of [-1, 1]) G.add(new THREE.SphereGeometry(0.62, 10, 8), T(s * 1.6, 0.4, 1.4), [1, 0, 0, 0], C('#8ff4ff'));
  G.add(new THREE.CylinderGeometry(1.15, 1.5, 1.2, 14), T(0, 0, -5.5, 1, 1, 1, Math.PI / 2, 0, 0), [0, 0, 0, 0], C('#22222a'));
  G.add(new THREE.ConeGeometry(1.35, 11, 12, 6, true), T(0, 0, -11.4, 1, 1, 1, -Math.PI / 2, 0, 0), (l) => [1, Math.max(0.02, (l.y + 5.5) / 11), 0, 0], C(flame));
  return G.build();
}
function ufoGeometry(hull, lights, dome) {
  const G = new Geo(), I = T();
  const prof = [[0.01, -1.3], [3, -1.15], [7, -0.35], [8.2, 0], [7, 0.55], [3.5, 1.25], [0.01, 1.35]].map(([r, y]) => new THREE.Vector2(r, y));
  G.add(new THREE.LatheGeometry(prof, 28), I, [0, 0, 0, 0], C(hull));
  G.add(new THREE.SphereGeometry(3.2, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), T(0, 0.95, 0, 1, 1.05, 1), [0.45, 0, 0, 0], C(dome));
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    G.add(new THREE.SphereGeometry(0.6, 8, 6), T(Math.cos(a) * 7.25, -0.12, Math.sin(a) * 7.25), [1, 0, (k + 1) / 12, 0], C(lights));
  }
  G.add(new THREE.CylinderGeometry(2.6, 3.2, 0.5, 20), T(0, -1.35, 0), [1, 0, 0, 0], C(lights));
  return G.build();
}

function makeFlyers(level, group, th, B) {
  const id = level.data.id, rand = rng(id * 577 + 13), pal = level.pal;
  const L = SUN_POS[id].clone().normalize();
  const flyers = [], fr = newFrame();
  const long = level.edges.filter((e) => e.path.len > 260);
  if (!long.length) return () => {};
  const rocketGeos = [], ufoGeo = th.ufos ? ufoGeometry('#9aa3b8', id === 3 ? '#9ff6ff' : pal.c3, id === 4 ? '#7dffb0' : '#8ff4ff') : null;
  const liveries = [['#f4f4f8', pal.color, '#ffb04a'], ['#f4f4f8', pal.c3, '#6fe8ff'], [pal.alt, '#2a2a3a', '#ff7ad0'], ['#e8e8f0', '#ff4a4a', '#ffd84a']];
  const mk = (geo, kind, k) => {
    const m = new THREE.ShaderMaterial({
      uniforms: { uEnv: ENV, uL: { value: L }, uTime: { value: 0 }, uSeed: { value: rand() * 50 }, uGlow: { value: 0 }, ...MU },
      vertexShader: FLY_VS, fragmentShader: FLY_FS,
    });
    level.mats.push(m);
    const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; group.add(mesh);
    // looped route: skim along two slides, swing wide in between
    const pts = [];
    for (let leg = 0; leg < 2; leg++) {
      const e = long[Math.floor(rand() * long.length)], s0 = 50 + rand() * (e.path.len - 240), a = rand() * Math.PI * 2, dist = 15 + rand() * 12;
      const dir = rand() < 0.5 ? 1 : -1;
      for (let j = 0; j < 3; j++) {
        sampleFrame(e.path, s0 + (dir > 0 ? j : 2 - j) * 70, fr);
        pts.push(fr.pos.clone().addScaledVector(fr.right, Math.cos(a) * dist).addScaledVector(fr.up, Math.abs(Math.sin(a)) * dist + 4));
      }
      const far = B.rad * (0.9 + rand() * 0.7), fa = rand() * Math.PI * 2;
      pts.push(new THREE.Vector3(B.c.x + Math.cos(fa) * far, B.maxY + 60 + rand() * 260, B.c.z + Math.sin(fa) * far));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    flyers.push({ mesh, m, kind, curve, len: curve.getLength(), u: rand(), v: kind === 'rocket' ? 70 + rand() * 40 : 38 + rand() * 26, ph: rand() * 6, k });
  };
  for (let i = 0; i < th.ufos; i++) mk(ufoGeo, 'ufo', i);
  for (let i = 0; i < th.rockets; i++) { const lv = liveries[i % liveries.length]; rocketGeos.push(rocketGeometry(...lv)); mk(rocketGeos[i], 'rocket', i); }

  level.living.flyers = flyers;
  // the first flyer is the escort: every so often it drops in just ahead of the rider
  const prev = new THREE.Vector3(), vdir = new THREE.Vector3(0, 0, 1), side = new THREE.Vector3(), tgt = new THREE.Vector3(), pos = new THREE.Vector3(), tan = new THREE.Vector3();
  const UP = new THREE.Vector3(0, 1, 0), look = new THREE.Vector3();
  let esc = 0, first = true;
  return (t, dt) => {
    const rp = RIDER.uRider.value;
    if (first) { prev.copy(rp); first = false; }
    _p.subVectors(rp, prev); const moved = _p.length(); prev.copy(rp);
    if (moved > 0.02 && moved < 30) vdir.lerp(_p.multiplyScalar(1 / moved), Math.min(1, dt * 4)).normalize();
    const cyc = (t + id * 7) % 42, want = cyc > 16 && cyc < 26 ? 1 : 0;
    esc += (want - esc) * Math.min(1, dt * (want ? 1.1 : 0.7));
    for (const f of flyers) {
      f.u = (f.u + (f.v * dt) / f.len) % 1;
      f.curve.getPointAt(f.u, pos); f.curve.getTangentAt(f.u, tan);
      const isEsc = f === flyers[0];
      if (isEsc && esc > 0.002) {
        const sgn = Math.floor((t + id * 7) / 42) % 2 ? 1 : -1;
        side.crossVectors(vdir, UP); if (side.lengthSq() < 0.01) side.set(1, 0, 0); side.normalize();
        tgt.copy(rp).addScaledVector(vdir, 34).addScaledVector(side, sgn * (5 + Math.sin(t * 0.9) * 3)).addScaledVector(UP, 11 + Math.sin(t * 1.7) * 1.5);
        const k = esc * esc * (3 - 2 * esc);
        pos.lerp(tgt, k); tan.lerp(vdir, k).normalize();
      }
      f.mesh.position.copy(pos);
      if (f.kind === 'rocket') {
        f.mesh.lookAt(look.copy(pos).add(tan)); f.mesh.rotateZ(t * 0.8 + f.ph);
      } else {
        f.mesh.rotation.set(Math.sin(t * 1.3 + f.ph) * 0.14 + tan.z * 0.2, t * 1.4 + f.ph, Math.cos(t * 1.1 + f.ph) * 0.14 - tan.x * 0.2);
        f.mesh.position.y += Math.sin(t * 2.1 + f.ph) * 0.8;
      }
      f.m.uniforms.uGlow.value = isEsc ? esc : 0;
    }
  };
}

// ------------------------------------------------- critters on the glass
const CRITTERS = {
  //            len  wid  leg pairs  tail  body       glow A     glow B
  beetle:     { len: 1.5, wid: 0.75, legs: 3, tail: 0, body: '#3a1430', g1: '#ffd27a', g2: '#ff7ad0', horn: 1 },
  salamander: { len: 2.2, wid: 0.42, legs: 2, tail: 2.2, body: '#3a0c04', g1: '#ffb040', g2: '#ff5a1a' },
  crab:       { len: 1.0, wid: 0.95, legs: 4, tail: 0, body: '#143a52', g1: '#c8f6ff', g2: '#7ab8ff', claws: 1 },
  slug:       { len: 2.0, wid: 0.55, legs: 0, tail: 1.6, body: '#160a3a', g1: '#7dffb0', g2: '#b98cff', stalks: 1 },
  gecko:      { len: 1.7, wid: 0.45, legs: 2, tail: 1.9, body: '#2a1040', g1: '#ffd84a', g2: '#59e0ff' },
};
function critterGeometry(o) {
  const G = new Geo(), body = C(o.body), glow = [1, 1, 1], none = [0, 0, 0, 0];
  const hz = o.len / 2;
  G.add(new THREE.SphereGeometry(1, 14, 10), T(0, 0.42, 0, o.wid, 0.36, hz), none, body);
  G.add(new THREE.SphereGeometry(1, 10, 8), T(0, 0.42, hz + 0.18, o.wid * 0.72, 0.3, 0.4), none, body);
  for (const s of [-1, 1]) G.add(new THREE.SphereGeometry(0.11, 6, 5), T(s * o.wid * 0.45, 0.5, hz + 0.45), [1, 0, 0, 0], glow);
  // glowing spots on the back and the belly (riders mostly see the belly through the glass)
  for (let k = 0; k < 4; k++) for (const y of [0.74, 0.1]) {
    G.add(new THREE.SphereGeometry(1, 8, 6), T(((k % 2) - 0.5) * o.wid * 0.55, y, hz * (0.6 - k * 0.42), 0.17, 0.06, 0.24), [1, 0, 0, 0], glow);
  }
  for (let i = 0; i < o.legs; i++) for (const s of [-1, 1]) {
    const z = o.legs > 1 ? hz * (0.7 - (1.4 * i) / (o.legs - 1)) : 0, id = s * (i + 1), reach = o.wid + 0.75;
    G.add(new THREE.BoxGeometry(0.85, 0.11, 0.14), T(s * (o.wid * 0.6 + 0.4), 0.42, z, 1, 1, 1, 0, 0, s * -0.25), (l) => [0, id, (l.x * s + 0.42) / 0.85 * 0.6, 0], body);
    G.add(new THREE.BoxGeometry(0.12, 0.5, 0.12), T(s * reach, 0.2, z), [0, id, 1, 0], body);
    G.add(new THREE.SphereGeometry(0.13, 6, 5), T(s * reach, 0.03, z), [1, id, 1, 0], glow);
  }
  if (o.tail) G.add(new THREE.ConeGeometry(o.wid * 0.6, o.tail, 8, 5), T(0, 0.36, -hz - o.tail / 2 + 0.2, 1, 1, 0.7, -Math.PI / 2, 0, 0), (l) => [l.y < -o.tail * 0.42 ? 1 : 0, 0, 0, (0.5 - l.y / o.tail)], body);
  if (o.horn) G.add(new THREE.ConeGeometry(0.13, 0.9, 6), T(0, 0.65, hz + 0.55, 1, 1, 1, 0.9, 0, 0), [0.6, 0, 0, 0], glow);
  if (o.claws) for (const s of [-1, 1]) G.add(new THREE.SphereGeometry(1, 8, 6), T(s * (o.wid + 0.35), 0.42, hz + 0.5, 0.3, 0.2, 0.42), [0.35, 0, 0, 0], glow);
  if (o.stalks) for (const s of [-1, 1]) {
    G.add(new THREE.CylinderGeometry(0.05, 0.07, 0.8, 5), T(s * 0.22, 0.85, hz + 0.35, 1, 1, 1, 0.5, 0, 0), none, body);
    G.add(new THREE.SphereGeometry(0.16, 7, 6), T(s * 0.22, 1.2, hz + 0.56), [1, 0, 0, 0], glow);
  }
  return G.build();
}

function makeCritters(level, group, th) {
  const spec = CRITTERS[th.critter], rand = rng(level.data.id * 331 + 7), list = [];
  const total = level.edges.reduce((a, e) => a + e.path.len, 0), want = Math.min(90, Math.round(total / 95));
  for (const e of level.edges) {
    if (e.path.len < 220) continue;
    const n = Math.round(want * e.path.len / total);
    for (let i = 0; i < n; i++) {
      // crawl in little troops so a window usually shows several at once
      const s = 70 + rand() * (e.path.len - 140);
      if (e.air && s > e.air[0] - 50 && s < e.air[1] + 50) continue;
      list.push({ e, s, s0: s - 45, s1: s + 45, th: Math.PI + (rand() - 0.5) * 2.2, h: rand() * 6.28, ph: rand() * 20, seed: rand(), v: 0.5 + rand() * 0.9, sc: 1.1 + rand() * 0.9, run: 0 });
    }
  }
  if (!list.length) return () => {};
  const g = critterGeometry(spec);
  const aI = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 4), 4); aI.setUsage(THREE.DynamicDrawUsage);
  g.setAttribute('aI', aI);
  const m = new THREE.ShaderMaterial({
    uniforms: { uEnv: ENV, uTime: { value: 0 }, uG1: { value: new THREE.Color(spec.g1) }, uG2: { value: new THREE.Color(spec.g2) }, ...MU },
    vertexShader: /* glsl */`attribute vec4 aA, aI; attribute vec3 aCol; varying vec3 vN, vW, vC; varying float vG, vS, vR;
      void main(){ vec3 p = position;
        if (aA.z > 0.) { float ph = aI.y*7. + abs(aA.y)*2.1 + sign(aA.y)*1.57; p.z += sin(ph)*.3*aA.z; p.y += max(0., cos(ph))*.16*aA.z; }
        p.x += sin(aI.y*5. - aA.w*3.)*.35*aA.w*aA.w;
        vG = aA.x; vS = aI.x; vR = aI.z; vC = aCol;
        mat4 mm = modelMatrix*instanceMatrix; vN = normalize(mat3(mm)*normal);
        vec4 w = mm*vec4(p, 1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`uniform samplerCube uEnv; uniform vec3 uG1, uG2; uniform float uBeat, uTime; varying vec3 vN, vW, vC; varying float vG, vS, vR;
      void main(){ vec3 n = normalize(vN), V = normalize(cameraPosition - vW);
        float fres = pow(max(1. - max(dot(n, V), 0.), 0.), 2.5);
        vec3 gc = mix(uG1, uG2, vS);
        vec3 c = vC*(.5 + .5*n.y) + textureCube(uEnv, reflect(-V, n)).rgb*(.08 + fres*.5) + gc*fres*.35;
        float tw = .7 + .3*sin(uTime*3. + vS*40.);
        gl_FragColor = vec4(mix(c, gc*(.95*tw + 1.1*uBeat + 2.5*vR), vG), 1.); }`,
  });
  const mesh = new THREE.InstancedMesh(g, m, list.length); mesh.frustumCulled = false;
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(mesh); level.mats.push(m);
  const fr = newFrame(), n = new THREE.Vector3(), c = new THREE.Vector3(), fw = new THREE.Vector3(), sd = new THREE.Vector3(), mat = new THREE.Matrix4(), pos = new THREE.Vector3();
  level.living.critters = list;
  let init = true;
  return (t, dt) => {
    const rp = RIDER.uRider.value; let dirty = false;
    for (let i = 0; i < list.length; i++) {
      const k = list[i];
      if (!init) {
        const a = k.e.path.pos, j = Math.min(k.e.path.n, Math.floor(k.s / k.e.path.step)) * 3;
        const d2 = (a[j] - rp.x) ** 2 + (a[j + 1] - rp.y) ** 2 + (a[j + 2] - rp.z) ** 2;
        if (d2 > 280 * 280) continue;                       // nobody is looking: stay asleep
        k.run += ((d2 < 34 * 34 ? 1 : 0) - k.run) * Math.min(1, dt * 5);
      }
      const v = k.v * (1 + k.run * 7);
      k.h += Math.sin(t * 0.6 + k.ph) * dt * 0.8;
      k.s += Math.cos(k.h) * v * dt; k.th += (Math.sin(k.h) * v * dt) / R; k.ph += v * dt;
      if (k.s < k.s0 || k.s > k.s1) { k.h = Math.PI - k.h; k.s = Math.min(k.s1, Math.max(k.s0, k.s)); }
      if (k.th < Math.PI - 1.3 || k.th > Math.PI + 1.3) { k.h = -k.h; k.th = Math.min(Math.PI + 1.3, Math.max(Math.PI - 1.3, k.th)); }
      sampleFrame(k.e.path, k.s, fr);
      const st = Math.sin(k.th), ct = Math.cos(k.th);
      n.copy(fr.right).multiplyScalar(st).addScaledVector(fr.up, -ct);          // outward from the tube axis
      c.copy(fr.right).multiplyScalar(ct).addScaledVector(fr.up, st);           // around the tube
      fw.copy(fr.tan).multiplyScalar(Math.cos(k.h)).addScaledVector(c, Math.sin(k.h));
      sd.crossVectors(n, fw);
      pos.copy(fr.pos).addScaledVector(n, R + 0.06);
      mat.makeBasis(sd, n, fw).scale(_s.setScalar(k.sc)).setPosition(pos);
      mesh.setMatrixAt(i, mat);
      aI.setXYZW(i, k.seed, k.ph, k.run, 0);
      dirty = true;
    }
    init = false;
    if (dirty) { mesh.instanceMatrix.needsUpdate = true; aI.needsUpdate = true; }
  };
}

// --------------------------------------------------- giant cosmic beings
// Each giant is a silhouette cut out of a deeper sky: the stars and nebula
// inside it are sampled by view direction, so the body reads as a window
// into another part of space. A soft key light from the level's sun and a
// thin rim carry the sculpted form; glow lines pulse head to tail on the beat.
export function skinMaterial(a, b, o = {}) {
  const defines = {}; if (o.face) defines.FACE = 1; if (o.fade) defines.FADE = 1;
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide, defines,
    uniforms: {
      uTime: { value: 0 }, uA: { value: new THREE.Color(a) }, uB: { value: new THREE.Color(b) }, uNear: { value: 0 },
      uL: { value: o.L || new THREE.Vector3(0, 1, 0) }, uKey: { value: o.key ?? 0.16 }, uNeb: { value: o.neb ?? 0.55 }, uPar: { value: o.par ?? 0.3 },
      uSwim: { value: 0 }, uAmp: { value: o.amp ?? 0 }, uK: { value: o.k ?? 5 }, uMode: { value: o.mode ?? 3 }, uW: { value: o.w ?? 1 },
      uStarK: { value: o.star ?? 46 }, uStyle: { value: o.style ?? 0 }, uVein: { value: o.vein ?? 0.05 },
      uRim: { value: o.rim ?? 1 }, uLook: { value: new THREE.Vector2() }, uBlink: { value: 0 }, ...MU,
    },
    vertexShader: /* glsl */`attribute vec4 aA; uniform float uSwim, uAmp, uK, uMode, uW; varying vec3 vN, vW, vO; varying vec4 vA;
      void main(){ vec3 p = position; float f = aA.y;
        #ifndef FACE
        if (uMode < .5) { float ph = uSwim - f*uK; p.x += sin(ph)*uAmp*mix(.3, 1., f); p.y += cos(ph*.5)*uAmp*.35*f; }
        else if (uMode < 1.5) { p.y += sin(uSwim - f*uK)*uAmp*(.12 + .88*f*f); }
        else if (uMode < 2.5) { float w = abs(position.x)/uW; p.y += sin(uSwim - w*uK)*uAmp*pow(w, 1.4) + sin(uSwim*.5 - f*3.)*uAmp*.15*f; }
        #endif
        vA = aA; vO = position; vN = normalize(mat3(modelMatrix)*normal);
        vec4 w = modelMatrix*vec4(p, 1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: GLSL_LIB + /* glsl */`uniform vec3 uA, uB, uL; uniform vec2 uLook;
      uniform float uTime, uBeat, uBeatT, uNear, uStarK, uBlink, uRim, uStyle, uKey, uNeb, uPar, uVein; varying vec3 vN, vW, vO; varying vec4 vA;
      float starLayer(vec3 d, float k){ vec3 q = d*k, id = floor(q), fq = fract(q) - .5; float h = h31(id);
        vec3 j = (vec3(h31(id + 1.3), h31(id + 2.7), h31(id + 4.1)) - .5)*.7; float sz = mix(.05, .17, h31(id + 9.1)*h31(id + 5.5));
        return smoothstep(sz, 0., length(fq + j))*step(.42, h)*(.55 + .45*sin(uTime*(1. + h*3.) + h*40.)); }
      void main(){
        #ifdef FADE
        if (h21(floor(gl_FragCoord.xy)) > 1. - smoothstep(.4, .98, vA.y)) discard;      // the bust dissolves into space
        #endif
        vec3 n = normalize(gl_FrontFacing ? vN : -vN), V = normalize(cameraPosition - vW);
        float rim = pow(max(1. - abs(dot(n, V)), 0.), 3.5);
        vec3 d = -V;
        float st = starLayer(d, uStarK) + .6*starLayer(d.zxy, uStarK*2.3);
        vec3 q = d*2.4 + vO*uPar + uTime*.012; float w = fbm3l(q + fbm3l(q*1.9 + 3.)*1.3);
        vec3 col = mix(uA, uB, smoothstep(.3, .8, w))*pow(w, 3.)*uNeb + vec3(1.25, 1.2, 1.1)*st*1.6;
        col += mix(uA, uB, .35)*pow(max(dot(n, uL)*.5 + .5, 0.), 2.5)*uKey;
        col += mix(uA, uB, rim)*rim*uRim*(.8 + .6*uBeat + .7*uNear);
        #ifdef FACE
        vec3 u = vA.yzw; float front = smoothstep(.05, .3, u.z); float eyes = 0., hot = 0.;
        for (int i = 0; i < 2; i++) { float sx = i == 0 ? -1. : 1.; vec2 dd = u.xy - vec2(sx*.33, .115); dd.y -= sx*dd.x*.22;
          float sh = smoothstep(1., .7, length(dd/vec2(.15, .042*(1. - .93*uBlink) + .003)));
          eyes += sh; hot += sh*smoothstep(.17, 0., length(dd - uLook*vec2(.075, .012))); }
        col = mix(col, vec3(0.), eyes*front);
        col += (mix(uB, vec3(1.), .1)*eyes*(.55 + .35*uNear) + mix(uB, vec3(1.), .6)*hot*1.1)*front*(1. - .9*uBlink);
        vec2 gd = u.xy - vec2(0., .5); float gem = smoothstep(.07, .035, abs(gd.x)*1.7 + abs(gd.y))*front;
        col += mix(uA, vec3(1.), .5)*gem*(.7 + 2.6*uBeat);
        col += mix(uB, vec3(1.), .35)*vA.x*(1. + 1.4*uBeat);
        #else
        float f = vA.y, a = vA.z, g = vA.x;
        float pulse = pow(.5 + .5*sin(f*22. - uBeatT*TAU), 6.);
        if (a >= 0.) {
          if (uStyle < .5) {            // whale: throat grooves, back speckles, lateral line
            float belly = smoothstep(.57, .63, a)*smoothstep(.93, .87, a)*smoothstep(.02, .08, f)*smoothstep(.6, .42, f);
            g += belly*pow(abs(sin(a*TAU*10.)), 26.)*.8;
            vec2 c = vec2(f*80., a*30.), ci = floor(c);
            g += step(.78, h21(ci))*smoothstep(.28, 0., length(fract(c) - .5 - (h22(ci) - .5)*.4))*smoothstep(.2, .05, abs(a - .25))*.9;
            g += smoothstep(.007, .002, min(abs(a - .5), min(a, 1. - a)))*smoothstep(.06, .12, f)*.7;
          } else if (uStyle < 1.5) {    // dragon: molten cracks
            float r = 1. - abs(2.*n3(vO*uVein) - 1.), r2 = 1. - abs(2.*n3(vO*uVein*2.3 + 5.) - 1.);
            g += (pow(r, 9.)*1.3 + pow(r2, 14.)*.6)*(1. - .75*vA.w);
          } else {                      // manta: frost veins
            float r = 1. - abs(2.*n3(vec3(vO.xz*uVein, 1.)) - 1.);
            g += pow(r, 14.)*.7 + smoothstep(.012, .003, min(a, abs(a - .5)))*.9;
          }
        }
        col += mix(uB, vec3(1.), .3)*g*(.45 + 1.6*pulse + uNear + .4*uBeat);
        #endif
        gl_FragColor = vec4(col, 1.); }`,
  });
}

function whaleGeometry(L) {
  const G = new Geo(), Rw = L * 0.105, c = [0, 0, 0], ss = THREE.MathUtils.smoothstep;
  const prof = (f) => Math.pow(Math.sin(Math.min(f / 0.16, 1) * Math.PI / 2), 0.62) * (1 - 0.93 * Math.pow(Math.max(0, (f - 0.36) / 0.64), 1.15)) + 0.01;
  G.loft(L, 96, 32, (f) => [Rw * prof(f) * (0.94 - 0.1 * ss(f, 0, 0.3)), Rw * prof(f) * (1 + 0.12 * (1 - ss(f, 0.05, 0.45))), -Rw * (0.16 * Math.sin(Math.min(1, f / 0.5) * Math.PI) - 0.1 * f)],
    (f, a) => [0, f, a / (Math.PI * 2), 0], c);
  const zt = -L / 2, V = (x, y, z) => new THREE.Vector3(x, y, z), fin = (g, f) => [g, f, -1, 0];
  for (const s of [-1, 1]) {
    // flukes: swept crescents
    G.fan([V(0, 0, zt + L * 0.04), V(s * L * 0.1, 0, zt + L * 0.0), V(s * L * 0.22, 0, zt - L * 0.075), V(s * L * 0.13, 0, zt - L * 0.035), V(s * L * 0.05, 0, zt - L * 0.018), V(0, 0, zt - L * 0.005)],
      [fin(0, 0.96), fin(0.2, 1), fin(1, 1.14), fin(0.5, 1.08), fin(0.3, 1.03), fin(0.2, 1)], c);
    // long humpback flippers
    G.fan([V(s * Rw * 0.75, -Rw * 0.5, L * 0.25), V(s * Rw * 2.2, -Rw * 1.0, L * 0.17), V(s * Rw * 3.7, -Rw * 1.5, L * 0.0), V(s * Rw * 2.4, -Rw * 1.0, L * 0.06), V(s * Rw * 0.75, -Rw * 0.45, L * 0.15)],
      [fin(0, 0.26), fin(0.3, 0.33), fin(1, 0.5), fin(0.4, 0.44), fin(0, 0.36)], c);
    G.add(new THREE.SphereGeometry(Rw * 0.05, 10, 8), T(s * Rw * 0.86, -Rw * 0.12, L * 0.385), [1.8, 0.12, -1, 0], c);
  }
  G.fan([V(0, Rw * 0.78, -L * 0.2), V(0, Rw * 1.08, -L * 0.25), V(0, Rw * 0.6, -L * 0.27)], [fin(0, 0.7), fin(0.8, 0.75), fin(0, 0.77)], c);   // small dorsal fin
  return G.build();
}
function dragonGeometry(L, Rd) {
  const G = new Geo(), c = [0, 0, 0], V = (x, y, z) => new THREE.Vector3(x, y, z), ss = THREE.MathUtils.smoothstep;
  const prof = (f) => (Math.min(Math.sqrt(f / 0.01), 1) * (1 + 0.5 * (1 - ss(f, 0.0, 0.06))) * (1 - 0.9 * ss(f, 0.4, 1)) + 0.015);
  G.loft(L, 130, 14, (f) => [Rd * prof(f), Rd * prof(f) * 0.92], (f, a) => [0, f, a / (Math.PI * 2), 0], c);
  // head: long snout, lower jaw, swept horns
  const zh = L / 2;
  G.add(new THREE.SphereGeometry(1, 14, 10), T(0, Rd * 0.25, zh + Rd * 1.6, Rd * 1.15, Rd * 0.85, Rd * 3.0), [0, 0, 0.1, 0], c);
  G.add(new THREE.SphereGeometry(1, 12, 8), T(0, -Rd * 0.75, zh + Rd * 1.2, Rd * 0.9, Rd * 0.4, Rd * 2.6, 0.16, 0, 0), [0, 0, 0.1, 0], c);
  for (const s of [-1, 1]) {
    G.add(new THREE.ConeGeometry(Rd * 0.38, Rd * 6.5, 8), T(s * Rd * 0.95, Rd * 2.2, zh - Rd * 2.6, 1, 1, 1, -1.15, 0, s * -0.3), [0.7, 0.01, -1, 0], c);
    G.add(new THREE.ConeGeometry(Rd * 0.22, Rd * 3.2, 6), T(s * Rd * 1.5, Rd * 0.9, zh - Rd * 1.6, 1, 1, 1, -1.3, 0, s * -0.7), [0.7, 0.01, -1, 0], c);
    G.add(new THREE.SphereGeometry(Rd * 0.24, 8, 6), T(s * Rd * 1.0, Rd * 0.75, zh + Rd * 1.9), [2.4, 0.01, -1, 0], c);
    for (const [f, sz] of [[0.14, 1], [0.34, 0.6]]) {       // two pairs of membrane wings with glowing leading edges
      const z = L * (0.5 - f), w = Rd * 15 * sz;
      G.fan([V(s * Rd * 0.8, Rd * 0.4, z + w * 0.2), V(s * w * 0.55, Rd * 3.5, z + w * 0.28), V(s * w, Rd * 2.5, z + w * 0.05), V(s * w * 0.86, Rd * 1.6, z - w * 0.42), V(s * w * 0.6, Rd * 1.9, z - w * 0.22), V(s * w * 0.42, Rd * 0.9, z - w * 0.5), V(s * w * 0.25, Rd * 1.2, z - w * 0.25), V(s * Rd * 0.8, Rd * 0.3, z - w * 0.4)],
        [[0, f, 0.2, 1], [0.25, f + 0.01, 0.2, 1], [0.4, f + 0.03, 0.2, 1], [0.2, f + 0.07, 0.2, 1], [0, f + 0.05, 0.2, 1], [0.2, f + 0.07, 0.2, 1], [0, f + 0.05, 0.2, 1], [0, f + 0.05, 0.2, 1]], c);
    }
  }
  for (let j = 4; j < 124; j += 2) {                         // dorsal sail
    const f = j / 130, z = L * (0.5 - f), r = Rd * prof(f) * 0.92, h = Rd * (1.2 + 0.9 * Math.sin(f * 46)) * (1 - f * 0.75);
    G.fan([V(0, r * 0.9, z + L * 0.007), V(0, r + h, z - L * 0.012), V(0, r * 0.9, z - L * 0.011)], [[0.1, f, -1, 0], [1.2, f, -1, 0], [0.1, f + 0.01, -1, 0]], c);
  }
  return G.build();
}
export function mantaGeometry(Wd, L) {
  const G = new Geo(), c = [0, 0, 0], V = (x, y, z) => new THREE.Vector3(x, y, z), hw = Wd / 2, ss = THREE.MathUtils.smoothstep;
  G.loft(L, 56, 28, (f) => {
    const wing = f < 0.5 ? Math.pow(Math.sin(Math.PI * Math.min(1, (f / 0.5) * 0.9 + 0.05)), 0.7) * (0.55 + 0.45 * Math.sin(Math.PI * f / 0.5)) : 0;
    const tail = 0.008 + 0.03 * (1 - ss(f, 0.42, 0.7));
    return [Math.max(hw * wing, L * tail), L * (0.008 + 0.05 * Math.sin(Math.PI * Math.min(1, f / 0.55)) * (f < 0.55 ? 1 : 0))];
  }, (f, a) => [0, f, a / (Math.PI * 2), 0], c);
  for (const s of [-1, 1]) {
    G.fan([V(s * L * 0.05, 0, L * 0.47), V(s * L * 0.075, -L * 0.012, L * 0.57), V(s * L * 0.02, 0, L * 0.455)], [[0, 0, -1, 0], [1, 0, -1, 0], [0, 0, -1, 0]], c);   // head fins
    G.add(new THREE.SphereGeometry(L * 0.009, 8, 6), T(s * L * 0.07, L * 0.015, L * 0.42), [2, 0.05, -1, 0], c);
  }
  return G.build();
}

// A face sculpted out of a sphere: brow, eye sockets, nose, cheekbones, lips, chin.
function headGeometry() {
  const g = new THREE.SphereGeometry(1, 112, 72, -Math.PI / 2), P = g.attributes.position, unit = new Float32Array(P.count * 3);
  const ss = THREE.MathUtils.smoothstep, ga = (x, w) => Math.exp(-(x / w) * (x / w));
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i), y = P.getY(i), z = P.getZ(i), ax = Math.abs(x);
    unit.set([x, y, z], i * 3);
    const jaw = ss(-y, 0.05, 0.95);
    let px = x * 0.8 * (1 - 0.34 * jaw), py = y * 1.1, pz = z * 0.9 * (1 - 0.14 * jaw);
    if (z < 0) pz *= 1.08;                                    // fuller back of the skull
    const w = ss(z, 0.0, 0.45);
    let dz = 0;
    dz += 0.075 * ga(y - 0.3, 0.085) * ss(0.75 - ax, 0, 0.4);                         // brow ridge
    dz -= 0.1 * ga(ax - 0.33, 0.17) * ga(y - 0.12, 0.11);                             // eye sockets
    dz += ga(x, 0.075) * ss(0.36 - y, 0, 0.2) * ss(y + 0.3, 0, 0.12) * (0.05 + 0.15 * ss(0.3 - y, 0, 0.45));   // nose
    dz += 0.05 * ga(ax - 0.07, 0.05) * ga(y + 0.2, 0.05);                              // nostril wings
    dz += 0.05 * ga(ax - 0.46, 0.2) * ga(y + 0.08, 0.14);                              // cheekbones
    dz -= 0.03 * ga(ax - 0.4, 0.16) * ga(y + 0.42, 0.16);                              // hollow cheeks
    dz += 0.04 * ga(y + 0.4, 0.06) * ga(x, 0.2);                                       // lips
    dz -= 0.016 * ga(y + 0.405, 0.012) * ga(x, 0.16);
    dz -= 0.02 * ga(y + 0.56, 0.05) * ga(x, 0.2);
    dz += 0.06 * ga(y + 0.74, 0.1) * ga(x, 0.2);                                       // chin
    P.setXYZ(i, px, py, pz + dz * w);
  }
  g.computeVertexNormals();
  g.setAttribute('unit', new THREE.BufferAttribute(unit, 3));
  return g;
}

function makeTitan(level, group, B, kind) {
  const id = level.data.id, pal = level.pal, queen = kind === 'queen';
  const S = THREE.MathUtils.clamp(B.rad * 0.36, 130, 270);
  const sun = SUN_POS[id], dir = new THREE.Vector3(-sun.z, 0, sun.x).normalize();   // off to one side of the sun
  const root = new THREE.Group(); root.scale.setScalar(S);
  root.position.set(B.c.x + dir.x * (B.rad + S * 3.0), (B.minY + B.maxY) / 2 + S * 0.55, B.c.z + dir.z * (B.rad + S * 3.0));
  root.lookAt(B.c.x, root.position.y, B.c.z);
  group.add(root);
  const colA = queen ? pal.color : pal.c3, colB = pal.alt, c = [0, 0, 0], back = [0, 0, 0, -1];
  const Ld = sun.clone().sub(root.position).normalize();
  const opts = { L: Ld, par: 0.35, key: queen ? 0.2 : 0.17, neb: 0.5 };
  // head: unit sphere coordinates ride along in aA.yzw for the eyes
  const H = new Geo(), hg = headGeometry(), U = hg.attributes.unit; let vi = 0;
  H.add(hg, T(), () => { const a = [0, U.getX(vi), U.getY(vi), U.getZ(vi)]; vi++; return a; }, c);
  if (!queen) {
    // the Watcher wears a deep cowl
    H.add(new THREE.SphereGeometry(1, 40, 24, Math.PI * 0.72, Math.PI * 1.56), T(0, 0.02, -0.1, 1.0, 1.28, 1.18), back, c);
  }
  const hm = skinMaterial(colA, colB, { ...opts, face: true });
  const head = new THREE.Mesh(H.build(), hm); head.frustumCulled = false; root.add(head);
  // bust: neck flaring into shoulders, dissolving downward
  const Bd = new Geo(), ss = THREE.MathUtils.smoothstep;
  Bd.loft(5.4, 40, 40, (f) => {
    const sh = ss(f, 0.12, 0.34), ch = ss(f, 0.34, 1);
    return [0.4 + 0.1 * f + sh * 2.15 - ch * 0.55, 0.42 + sh * 0.55 + ch * 0.2];
  }, (f) => [0, f, -1, 0], c);
  const bg = Bd.build(); bg.applyMatrix4(T(0, -3.35, -0.1, 1, 1, 1, -Math.PI / 2, 0, 0));
  const bm = skinMaterial(colA, colB, { ...opts, fade: true });
  const body = new THREE.Mesh(bg, bm); body.frustumCulled = false; root.add(body);
  level.mats.push(hm, bm);
  // ornaments: bright solid light, bobbing on the beat
  const om = new THREE.ShaderMaterial({
    uniforms: { uB: { value: new THREE.Color(colB) }, ...MU },
    vertexShader: /* glsl */`attribute vec4 aA; uniform float uBeatT, uBeat; varying vec3 vN, vW; varying float vG;
      void main(){ vec3 p = position; p.y += sin(uBeatT*3.14159 + aA.y)*aA.z; vG = aA.x; vN = normalize(mat3(modelMatrix)*normal);
        vec4 w = modelMatrix*vec4(p, 1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: /* glsl */`uniform vec3 uB; uniform float uBeat; varying vec3 vN, vW; varying float vG;
      void main(){ float fa = pow(1. - abs(dot(normalize(vN), normalize(cameraPosition - vW))), 1.5);
        gl_FragColor = vec4(mix(uB, vec3(1.), .25 + .55*fa)*vG*(1. + .9*uBeat), 1.); }`,
  });
  const O = new Geo();
  let halo = null;
  if (queen) {
    // crown of floating shards over a thin band of light
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2, tall = k % 2 ? 0.26 : 0.46;
      O.add(new THREE.OctahedronGeometry(1), T(Math.sin(a) * 0.66, 1.42 + tall * 0.6, Math.cos(a) * 0.7 - 0.05, 0.04, tall, 0.04), [0.85, k * 1.7, 0.035, 0], c);
    }
    O.add(new THREE.TorusGeometry(0.67, 0.012, 6, 64), T(0, 1.2, -0.05, 1, 1, 1.05, Math.PI / 2, 0, 0), [0.8, 0, 0, 0], c);
    const crown = new THREE.Mesh(O.build(), om); crown.frustumCulled = false; head.add(crown);
  } else {
    O.add(new THREE.TorusGeometry(2.0, 0.016, 6, 96), T(), [1.2, 0, 0, 0], c);
    O.add(new THREE.TorusGeometry(2.4, 0.008, 6, 96), T(0, 0, 0, 1, 1, 1, 0.5, 0, 0), [0.9, 0, 0, 0], c);
    O.add(new THREE.TorusGeometry(2.75, 0.006, 6, 96), T(0, 0, 0, 1, 1, 1, -0.4, 0.5, 0), [0.7, 0, 0, 0], c);
    for (let k = 0; k < 7; k++) { const a = (k / 7) * Math.PI * 2; O.add(new THREE.OctahedronGeometry(0.05), T(Math.cos(a) * 2.0, Math.sin(a) * 2.0, 0, 1, 2.2, 1, 0, 0, a - Math.PI / 2), [1.5, 0, 0, 0], c); }
    halo = new THREE.Mesh(O.build(), om); halo.frustumCulled = false; halo.position.set(0, 0.25, -0.75); root.add(halo);
  }
  level.mats.push(om);
  // veils of light: the Queen's hair, the Watcher's mantle
  const Vg = new Geo(), rand = rng(id * 71 + 3), NR = queen ? 16 : 10, SEG = 28;
  for (let k = 0; k < NR; k++) {
    const a = queen ? Math.PI * (0.62 + 0.76 * (k / (NR - 1))) + Math.PI / 2 : Math.PI * (0.25 + 1.5 * (k / (NR - 1))) + Math.PI / 2;
    const ca = Math.cos(a), sa = Math.sin(a), len = queen ? 5 + rand() * 2.5 : 3.2 + rand() * 1.6, ph = rand() * 20, wd = 0.22 + rand() * 0.2;
    const b = Vg.base;
    for (let i = 0; i <= SEG; i++) {
      const s = i / SEG, wv = wd * (0.35 + 1.6 * Math.sin(Math.PI * Math.pow(s, 0.7)));
      const r0 = queen ? 0.72 : 1.9, y0 = queen ? 0.55 : -1.75, out = queen ? 0.9 + s * 1.6 : s * 0.9;
      const cx = ca * (r0 + s * out), cz = sa * (r0 * (queen ? 0.85 : 0.5) + s * out) - (queen ? s * 0.9 : 0.1), cy = y0 + (queen ? 0.35 * Math.sin(s * 2.4) : 0) - Math.pow(s, 1.25) * len;
      for (const sd of [-1, 1]) Vg.v(cx - sa * sd * wv, cy, cz + ca * sd * wv, ca, 0, sa, [s, ph, sd, 0], c);
      if (i < SEG) { const o = b + i * 2; Vg.i.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
    }
  }
  const vm = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, uA: { value: new THREE.Color(colA) }, uB: { value: new THREE.Color(colB) }, ...MU },
    vertexShader: /* glsl */`attribute vec4 aA; uniform float uTime, uBeat; varying vec4 vA;
      void main(){ vec3 p = position; float s = aA.x, ph = aA.y;
        p.x += sin(uTime*.7 + ph + s*5.)*.3*s*(1. + .3*uBeat); p.z += cos(uTime*.55 + ph*1.7 + s*4.)*.3*s; p.y += sin(uTime*.4 + ph)*.1*s;
        vA = aA; gl_Position = projectionMatrix*modelViewMatrix*vec4(p, 1.); }`,
    fragmentShader: GLSL_LIB + /* glsl */`uniform vec3 uA, uB; uniform float uTime, uBeat, uBeatT; varying vec4 vA;
      void main(){ float s = vA.x, x = vA.z;
        float strands = .35 + .65*pow(.5 + .5*sin(x*9. + vA.y*3. + n1(s*6. + vA.y)*4.), 2.);
        float edge = 1. - x*x, ends = smoothstep(0., .08, s)*pow(1. - s, 1.3);
        float pulse = pow(.5 + .5*sin(s*11. - uBeatT*TAU*.5 + vA.y), 5.);
        vec3 c = mix(uB, uA, smoothstep(0., .7, s))*strands*edge*ends*(.22 + .75*pulse + .2*uBeat);
        gl_FragColor = vec4(c, 1.); }`,
  });
  const veil = new THREE.Mesh(Vg.build(), vm); veil.frustumCulled = false; veil.renderOrder = 3; (queen ? head : root).add(veil);
  level.mats.push(vm);
  level.living.being = root;
  const hw = new THREE.Vector3(), to = new THREE.Vector3(), qT = new THREE.Quaternion(), qI = new THREE.Quaternion(), mL = new THREE.Matrix4(), O0 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  let near = 0;
  return (t, dt) => {
    const rp = RIDER.uRider.value, beat = MU.uBeat.value;
    // head follows the rider, a little late; the eyes make up the difference
    root.updateMatrixWorld(true);
    to.copy(rp); root.worldToLocal(to);
    to.y = THREE.MathUtils.clamp(to.y, -Math.hypot(to.x, to.z) * 0.5, Math.hypot(to.x, to.z) * 0.25);
    mL.lookAt(to, O0, UP); qT.setFromRotationMatrix(mL);
    head.quaternion.slerp(qT, Math.min(1, dt * 0.7));
    qI.copy(head.quaternion).invert(); hw.copy(to).normalize().applyQuaternion(qI);
    hm.uniforms.uLook.value.set(THREE.MathUtils.clamp(hw.x * 3, -1, 1), THREE.MathUtils.clamp(hw.y * 3, -1, 1));
    head.position.y = -beat * (queen ? 0.035 : 0.015);
    const bl = (t * 0.17 + id) % 1;
    hm.uniforms.uBlink.value = bl > 0.97 ? Math.sin((bl - 0.97) / 0.03 * Math.PI) : 0;
    const d = rp.distanceTo(root.position);
    near += ((d < B.rad + S * 2.2 ? 1 : 0.15) - near) * Math.min(1, dt);
    hm.uniforms.uNear.value = bm.uniforms.uNear.value = near;
    if (halo) { halo.rotation.z = t * 0.05; halo.scale.setScalar(1 + beat * 0.03); }
  };
}

function makeSwimmer(level, group, B, kind) {
  const pal = level.pal, id = level.data.id;
  let geo, m, path, speed, swim;
  const top = B.maxY, c = B.c, rad = B.rad, Ld = SUN_POS[id].clone().normalize();
  if (kind === 'whale') {
    const L = 260; geo = whaleGeometry(L);
    m = skinMaterial('#4a6bff', pal.c3, { L: Ld, mode: 1, amp: L * 0.05, k: 4.0, par: 0.004, key: 0.22, neb: 0.85 });
    speed = 15; swim = 1.0;
    // lazy loop that crosses right over the park, where the tube windows look up
    path = (u, o) => o.set(c.x + Math.cos(u) * rad * 0.75, top + 95 + Math.sin(u * 2) * 35, c.z + Math.sin(u * 2 + 0.6) * rad * 0.55);
  } else if (kind === 'dragon') {
    const L = 620; geo = dragonGeometry(L, 17);
    m = skinMaterial(pal.c3, pal.alt, { L: Ld, mode: 0, amp: 36, k: 10, par: 0.004, key: 0.3, neb: 0.25, style: 1, vein: 0.07, rim: 1.2 });
    speed = 40; swim = 2.0;
    // coils around the whole park, dipping below it and arching over it
    path = (u, o) => o.set(c.x + Math.cos(u) * (rad + 70 + 60 * Math.cos(u * 3)), (top + B.minY) / 2 + Math.sin(u * 2 + 1) * ((top - B.minY) / 2 + 110), c.z + Math.sin(u) * (rad + 70 + 60 * Math.cos(u * 3)));
  } else {
    const Wd = 300, L = 280; geo = mantaGeometry(Wd, L);
    m = skinMaterial(pal.c3, pal.alt, { L: Ld, mode: 2, amp: 36, k: 2.6, w: Wd / 2, par: 0.004, key: 0.22, neb: 0.5, style: 2, vein: 0.035, rim: 0.25 });
    speed = 26; swim = 1.5;
    path = (u, o) => o.set(c.x + Math.sin(u) * rad * 0.8, top + 85 + Math.sin(u * 3) * 25, c.z + Math.sin(u * 2) * rad * 0.6);
  }
  const mesh = new THREE.Mesh(geo, m); mesh.frustumCulled = false; group.add(mesh); level.mats.push(m);
  level.living.being = mesh;
  // approximate loop length so speed is in metres per second
  const a = new THREE.Vector3(), b = new THREE.Vector3(); let len = 0;
  for (let i = 0; i < 200; i++) { path((i / 200) * Math.PI * 2, a); path(((i + 1) / 200) * Math.PI * 2, b); len += a.distanceTo(b); }
  let u = id * 1.3, near = 0;
  return (t, dt) => {
    u += (speed * dt / len) * Math.PI * 2;
    path(u, a); path(u + 0.02, b);
    mesh.position.copy(a); mesh.lookAt(b);
    m.uniforms.uSwim.value = t * swim;
    const d = RIDER.uRider.value.distanceTo(a);
    near += ((d < 420 ? 1 : 0) - near) * Math.min(1, dt * 0.8);      // lights up when it passes the rider
    m.uniforms.uNear.value = near;
  };
}

// ------------------------------------------------------------------ entry
export function addLivingSky(level, group) {
  const th = THEME[level.data.id];
  if (!th || !level.edges.length) return;
  const B = bounds(level), ups = [];
  level.living = { B };   // handles for tests and for gameplay hooks
  ups.push(makeComets(level, group, th));
  ups.push(makeFlyers(level, group, th, B));
  ups.push(makeCritters(level, group, th));
  ups.push(th.being === 'watcher' || th.being === 'queen' ? makeTitan(level, group, B, th.being) : makeSwimmer(level, group, B, th.being));
  let last = -1;
  level.updaters.push((t) => {
    const dt = last < 0 ? 0 : Math.min(0.1, Math.max(0, t - last)); last = t;
    for (const u of ups) u(t, dt);
  });
}

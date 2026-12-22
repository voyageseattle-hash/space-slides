// Set pieces and vistas. Everything sits where the route data describes it;
// this file is only about how it looks.
import * as THREE from 'three';
import { sampleFrame, newFrame, R } from './track.js';
import { swirlMaterial, glowMaterial, rimMaterial, fallMaterial } from './shaders.js';
import { GLSL_LIB, neonTubeMaterial, ENV } from './tubes.js';
import { MU } from './music.js';

function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function allPoints(level) {
  const pts = [];
  for (const e of level.edges) for (let i = 0; i <= e.path.n; i += 4) pts.push(new THREE.Vector3().fromArray(e.path.pos, i * 3));
  return pts;
}
function clearance(center, pts) { let d = Infinity; for (const p of pts) d = Math.min(d, p.distanceTo(center)); return d; }
function centroid(path, f0 = 0, f1 = 1) {
  const c = new THREE.Vector3(); let k = 0;
  for (let i = Math.floor(path.n * f0); i <= path.n * f1; i++) { c.add(new THREE.Vector3().fromArray(path.pos, i * 3)); k++; }
  return c.divideScalar(k);
}
// endless zones have generated names: fall back to their longest slide
const byName = (level, name) => level.edges.find((e) => e.data.name === name) || level.edges.reduce((a, b) => (b.path.len > a.path.len ? b : a));

export const SUN_POS = {
  1: new THREE.Vector3(-900, 1300, -2600), 2: new THREE.Vector3(1700, 1100, -2200), 3: new THREE.Vector3(1900, 1500, 1800),
  4: new THREE.Vector3(-2000, 900, 2200), 5: new THREE.Vector3(-1600, 1700, -2000),
};

const WVS = /* glsl */`varying vec3 vN; varying vec3 vW; varying vec3 vP; varying vec2 vUv;
  void main(){ vP=position; vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz;
    gl_Position=projectionMatrix*viewMatrix*w; }`;
const BILL_VS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }';

// ---- sun: boiling plasma sphere with a rayed corona
function makeSun(level, add, pos, radius, c1, c2) {
  const body = new THREE.ShaderMaterial({
    uniforms: { uA: { value: new THREE.Color(c1) }, uB: { value: new THREE.Color(c2) }, uTime: { value: 0 }, ...MU },
    vertexShader: WVS,
    fragmentShader: GLSL_LIB + /* glsl */`uniform vec3 uA, uB; uniform float uTime, uBeat, uEnergy; varying vec3 vN, vW, vP;
      void main(){ vec3 d = normalize(vP); float t = uTime*0.06;
        float a = fbm3l(d*4. + vec3(t, -t, t*0.5)); float b = fbm3l(d*9. + a*2. - t*2.);
        float cells = pow(1. - abs(2.*b - 1.), 3.);
        vec3 V = normalize(cameraPosition - vW); float limb = pow(max(1. - max(dot(normalize(vN), V), 0.), 0.), 2.);
        vec3 col = mix(uA, uB, a) * (0.9 + cells*0.9) + vec3(1., 0.95, 0.8) * pow(b, 4.) * 1.2 + uB * limb * 1.4;
        gl_FragColor = vec4(col * (1.15 + 0.25*uBeat*uEnergy), 1.); }`,
  });
  const sun = add(new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), body));
  sun.position.copy(pos);
  const cm = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uC: { value: new THREE.Color(c2) }, uTime: { value: 0 }, ...MU },
    vertexShader: BILL_VS,
    fragmentShader: GLSL_LIB + /* glsl */`uniform vec3 uC; uniform float uTime, uBeat, uEnergy; varying vec2 vUv;
      void main(){ vec2 p = vUv*2. - 1.; float r = length(p); float a = atan(p.y, p.x);
        float rays = n3(vec3(cos(a)*3., sin(a)*3., uTime*0.15)) * n3(vec3(cos(a)*9., sin(a)*9., -uTime*0.3 + 4.));
        float g = pow(max(1. - r, 0.), 2.6);
        float streak = exp(-abs(p.y)*26.) * exp(-abs(p.x)*1.6) * 0.5;
        float v = g * (0.55 + rays*2.4) * (1. + 0.3*uBeat*uEnergy) + streak;
        gl_FragColor = vec4(mix(uC, vec3(1.), g) * v, 1.); }`,
  });
  const corona = add(new THREE.Mesh(new THREE.PlaneGeometry(radius * 6.5, radius * 6.5), cm));
  corona.position.copy(pos); corona.renderOrder = -5;
  level.mats.push(body, cm);
  level.updaters.push((t, cam) => corona.quaternion.copy(cam.quaternion));
  return sun;
}

// ---- gas giant with optional rings
function makePlanet(level, add, pos, radius, cols, sun, ring) {
  const L = sun.clone().sub(pos).normalize();
  const m = new THREE.ShaderMaterial({
    uniforms: { uA: { value: new THREE.Color(cols[0]) }, uB: { value: new THREE.Color(cols[1]) }, uC: { value: new THREE.Color(cols[2]) }, uL: { value: L }, uTime: { value: 0 } },
    vertexShader: WVS,
    fragmentShader: GLSL_LIB + /* glsl */`uniform vec3 uA, uB, uC, uL; uniform float uTime; varying vec3 vN, vW, vP;
      void main(){ vec3 d = normalize(vP); vec3 n = normalize(vN);
        float warp = fbm3l(d*vec3(2.,7.,2.) + vec3(uTime*0.01, 0., 0.));
        float lat = d.y*7. + warp*2.2;
        float band = 0.5 + 0.5*sin(lat*3.1); float band2 = 0.5 + 0.5*sin(lat*7.7 + 1.);
        vec3 col = mix(uA, uB, band); col = mix(col, uC, band2*0.35);
        float storm = smoothstep(0.72, 0.9, fbm3l(d*vec3(5.,12.,5.) + 3.)); col = mix(col, vec3(1.), storm*0.35);
        float dl = dot(n, uL); float lit = smoothstep(-0.25, 0.6, dl);
        vec3 V = normalize(cameraPosition - vW); float rim = pow(max(1. - max(dot(n, V), 0.), 0.), 2.5);
        col = col * (0.06 + lit) + uC * rim * (0.25 + lit) * 1.3;
        gl_FragColor = vec4(col, 1.); }`,
  });
  const planet = add(new THREE.Mesh(new THREE.SphereGeometry(radius, 64, 32), m));
  planet.position.copy(pos); planet.rotation.z = 0.3;
  level.mats.push(m);
  if (ring) {
    const rm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      uniforms: { uC: { value: new THREE.Color(ring) }, uR0: { value: radius * 1.35 }, uR1: { value: radius * 2.4 }, uL: { value: L }, uRad: { value: radius } },
      vertexShader: WVS,
      fragmentShader: GLSL_LIB + /* glsl */`uniform vec3 uC, uL; uniform float uR0, uR1, uRad; varying vec3 vP, vW, vN;
        void main(){ float r = length(vP.xy); float f = (r - uR0) / (uR1 - uR0);
          float bands = 0.35 + 0.65*n1(f*38.); bands *= smoothstep(0.02, 0.0, abs(f - 0.62) - 0.03) < 0.5 ? 1. : 0.15;
          float a = bands * smoothstep(0., 0.05, f) * smoothstep(1., 0.9, f);
          // the planet's shadow falls across the rings
          vec3 lp = vP; vec3 Ll = uL;
          float along = dot(lp, Ll); float off = length(lp - Ll*along);
          float sh = (along < 0. && off < uRad) ? 0.15 : 1.;
          gl_FragColor = vec4(mix(uC, vec3(1.), n1(f*90.)*0.4) * sh * 1.1, a * 0.8); }`,
    });
    const rg = add(new THREE.Mesh(new THREE.RingGeometry(radius * 1.35, radius * 2.4, 128, 1), rm));
    rg.position.copy(pos); rg.rotation.set(-1.25, 0.25, 0); rg.renderOrder = -4;
    rm.uniforms.uL.value = L.clone().applyQuaternion(rg.quaternion.clone().invert());
  }
  return planet;
}

// ---- black hole: lensed accretion disk drawn on one camera-facing quad
function makeBlackHole(level, add, pos, rs) {
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uTime: { value: 0 }, ...MU },
    vertexShader: BILL_VS,
    fragmentShader: GLSL_LIB + /* glsl */`uniform float uTime, uBeat, uEnergy; varying vec2 vUv;
      void main(){ vec2 p = (vUv*2. - 1.) * 6.; float r = length(p);
        vec2 q = vec2(p.x, p.y/0.2); float rd = length(q); float ang = atan(q.y, q.x);
        float sw = ang + 5./rd - uTime*0.5;
        float n = fbm3l(vec3(cos(sw)*2.5, sin(sw)*2.5, rd*2.2));
        float fil = 0.5 + 0.5*sin(rd*14. + n*8.);
        float disk = smoothstep(1.5, 2.1, rd) * smoothstep(5.8, 3.2, rd);
        float dop = 0.45 + 0.75*pow(0.5 - 0.5*cos(ang), 1.5);
        vec3 hot = vec3(1.0, 0.92, 0.8), warm = vec3(1.0, 0.45, 0.75), cool = vec3(0.5, 0.25, 1.0);
        vec3 dcol = mix(hot, mix(warm, cool, smoothstep(2.5, 5.5, rd)), smoothstep(1.6, 3.2, rd)) * (0.35 + n*1.3) * (0.6 + 0.4*fil) * dop * 2.4;
        float shadow = smoothstep(1.04, 0.97, r);
        float front = step(p.y, 0.);
        vec3 col = dcol * disk * (front + (1. - front)*(1. - shadow));
        // light from the far side of the disk bent over the top and bottom
        float a2 = atan(p.y, p.x); float n2 = fbm3l(vec3(cos(a2)*3., sin(a2)*3., uTime*0.2));
        float halo = exp(-abs(r - 1.32)*5.5) * (0.45 + n2) * (0.55 + 0.45*abs(sin(a2)));
        float photon = exp(-abs(r - 1.05)*55.);
        col += mix(warm, hot, 0.6) * (halo*1.5 + photon*2.2) * (1. - shadow*0.0);
        col *= 1. + 0.3*uBeat*uEnergy;
        col += cool * pow(max(1. - r/6., 0.), 3.) * 0.35;      // faint outer glow
        col *= smoothstep(6., 5., r);
        col = mix(col, col * step(0.99, r), shadow * (1. - front*disk));
        gl_FragColor = vec4(col, shadow * (1. - front*disk*0.9)); }`,
  });
  const q = add(new THREE.Mesh(new THREE.PlaneGeometry(rs * 12, rs * 12), m));
  q.position.copy(pos); q.renderOrder = -3;
  level.mats.push(m);
  level.updaters.push((t, cam) => q.quaternion.copy(cam.quaternion));
}

// ---- jellyfish swarm, one draw call
function makeJellies(level, add, centers, sizes, colors) {
  const pos = [], cen = [], dat = [], col = [], idx = [];
  const bell = new THREE.SphereGeometry(1, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const bp = bell.attributes.position, bi = bell.index;
  const rand = rng(77);
  centers.forEach((c, j) => {
    const ph = rand() * 6.28, sc = sizes[j], cc = new THREE.Color(colors[j % colors.length]);
    let base = pos.length / 3;
    for (let i = 0; i < bp.count; i++) {
      pos.push(bp.getX(i), bp.getY(i) * 0.8, bp.getZ(i)); cen.push(c.x, c.y, c.z); dat.push(sc, ph, 0, 0); col.push(cc.r, cc.g, cc.b);
    }
    for (let i = 0; i < bi.count; i++) idx.push(base + bi.getX(i));
    for (let k = 0; k < 9; k++) {
      const a = (k / 9) * 6.28, rr = 0.55 + rand() * 0.3, len = 2.5 + rand() * 3.5, w = 0.05 + rand() * 0.05;
      base = pos.length / 3;
      const SEG = 14;
      for (let i = 0; i <= SEG; i++) {
        const f = i / SEG;
        for (const sd of [-1, 1]) {
          pos.push(Math.cos(a) * rr + sd * w * Math.sin(a), -f * len, Math.sin(a) * rr - sd * w * Math.cos(a));
          cen.push(c.x, c.y, c.z); dat.push(sc, ph + k, 1, f); col.push(cc.r, cc.g, cc.b);
        }
        if (i < SEG) { const o = base + i * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
      }
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aCen', new THREE.Float32BufferAttribute(cen, 3));
  g.setAttribute('aDat', new THREE.Float32BufferAttribute(dat, 4));
  g.setAttribute('aCol', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: { value: 0 }, ...MU },
    vertexShader: /* glsl */`attribute vec3 aCen, aCol; attribute vec4 aDat; uniform float uTime, uBeatT; varying vec3 vC; varying float vF, vT; varying vec3 vNl, vWp;
      void main(){ float t = uBeatT*3.14159 + aDat.y; vec3 p = position;
        float pulse = sin(t - p.y*1.5);
        if (aDat.z < 0.5) { p.xz *= 1. + 0.16*pulse*(1. - p.y); p.y *= 1. - 0.1*pulse; }
        else { float f = aDat.w; p.x += sin(t*0.7 + f*6. + aDat.y*3.)*0.35*f; p.z += cos(t*0.6 + f*5. + aDat.y)*0.35*f; p.y -= 0.2*pulse*f; }
        p.y += 0.25*sin(t*0.5);
        vNl = normalize(position); vF = aDat.w; vT = aDat.z; vC = aCol;
        vec3 w = aCen + p*aDat.x + vec3(0., sin(uTime*0.2 + aDat.y)*aDat.x*0.6, 0.); vWp = w;
        gl_Position = projectionMatrix*viewMatrix*vec4(w,1.); }`,
    fragmentShader: /* glsl */`uniform float uTime, uBeat; varying vec3 vC; varying float vF, vT; varying vec3 vNl, vWp;
      void main(){ vec3 V = normalize(cameraPosition - vWp);
        float rim = pow(max(1. - abs(dot(normalize(vNl), V)), 0.), 1.8);
        float bell = 0.12 + rim*1.1 + 0.25*smoothstep(0.3, 0.0, vNl.y);
        float tent = (1. - vF)*0.5 + 0.6*pow(0.5 + 0.5*sin(vF*18. - uTime*3.), 6.);
        float v = mix(bell, tent, vT) * (0.8 + 0.6*uBeat);
        gl_FragColor = vec4(mix(vC, vec3(1.), rim*0.35*(1. - vT)) * v, 1.); }`,
  });
  const mesh = add(new THREE.Mesh(g, m)); mesh.frustumCulled = false;
  level.mats.push(m);
}

// ---- aurora / flare curtain along a curve
function makeAurora(level, add, pts, height, c1, c2, closed = false) {
  const curve = new THREE.CatmullRomCurve3(pts, closed, 'centripetal');
  const SEG = 160, pos = [], uv = [], idx = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= SEG; i++) {
    curve.getPointAt(i / SEG, p);
    pos.push(p.x, p.y, p.z, p.x, p.y + height, p.z); uv.push(i / SEG, 0, i / SEG, 1);
    if (i < SEG) { const o = i * 2; idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uA: { value: new THREE.Color(c1) }, uB: { value: new THREE.Color(c2) }, uTime: { value: 0 }, ...MU },
    vertexShader: BILL_VS,
    fragmentShader: GLSL_LIB + /* glsl */`uniform vec3 uA, uB; uniform float uTime, uBeat, uEnergy; varying vec2 vUv;
      void main(){ float x = vUv.x, y = vUv.y;
        float c1 = n3(vec3(x*26. + uTime*0.12, 0.3, uTime*0.1)); float c2 = n3(vec3(x*90. - uTime*0.3, 2.7, uTime*0.2));
        float curtain = pow(c1, 2.) * (0.4 + c2*1.2);
        float rays = 0.6 + 0.4*n3(vec3(x*260., y*1.5 - uTime*0.4, 1.));
        float fall = pow(1. - y, 1.6) * smoothstep(0., 0.06, y);
        float ends = smoothstep(0., 0.08, x) * smoothstep(1., 0.92, x);
        vec3 col = mix(uA, uB, pow(y, 0.7));
        gl_FragColor = vec4(col * curtain * rays * fall * ends * (0.9 + 0.9*uBeat*uEnergy), 1.); }`,
  });
  const mesh = add(new THREE.Mesh(g, m)); mesh.renderOrder = -2;
  level.mats.push(m);
  return mesh;
}

// ---- light gates around the slides, chasing with the music
function makeHyperRings(level, add) {
  const fr = newFrame(), items = [];
  for (const e of level.edges) {
    const a = (e.cutOut || 20) + 25, b = e.path.len - 40;
    for (let s = a; s < b; s += 64) {
      if (e.air && s > e.air[0] - 20 && s < e.air[1] + 20) continue;
      sampleFrame(e.path, s, fr);
      items.push({ pos: fr.pos.clone(), q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(fr.right, fr.up, fr.tan.clone().negate())), k: e.kind === 'flow' ? 1 : 0, i: items.length });
    }
  }
  const mk = (geo, list) => {
    if (!list.length) return;
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uA: { value: new THREE.Color(level.pal.alt) }, uB: { value: new THREE.Color(level.pal.c3) }, uTime: { value: 0 }, ...MU },
      vertexShader: /* glsl */`attribute float aIdx; uniform float uBeatT, uTime; varying float vI; varying vec3 vN, vW;
        void main(){ vI = aIdx; float c = cos(uTime*0.4 + aIdx), s = sin(uTime*0.4 + aIdx);
          vec3 p = vec3(position.x*c - position.y*s, position.x*s + position.y*c, position.z);
          vN = normalize(mat3(modelMatrix*instanceMatrix)*normal);
          vec4 w = modelMatrix*instanceMatrix*vec4(p,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */`uniform vec3 uA, uB; uniform float uBeat, uBeatT, uEnergy, uHype; varying float vI; varying vec3 vN, vW;
        void main(){ float run = pow(0.5 + 0.5*cos((vI/4. - uBeatT/2.) * 6.2831853), 5.);
          vec3 col = mix(uA, uB, step(0.5, fract(vI*0.5)));
          float d = distance(cameraPosition, vW);
          gl_FragColor = vec4(col * (0.22 + 1.5*run*(0.5 + uEnergy) + 0.5*uBeat + 0.35*uHype) * smoothstep(900., 300., d), 1.); }`,
    });
    const im = new THREE.InstancedMesh(geo, m, list.length);
    const mat = new THREE.Matrix4(), idx = new Float32Array(list.length), one = new THREE.Vector3(1, 1, 1);
    list.forEach((it, j) => { mat.compose(it.pos, it.q, one); im.setMatrixAt(j, mat); idx[j] = it.i; });
    geo.setAttribute('aIdx', new THREE.InstancedBufferAttribute(idx, 1));
    im.frustumCulled = false; add(im); level.mats.push(m);
  };
  mk(new THREE.TorusGeometry(R * 2.1, 0.22, 6, 6), items.filter((i) => i.k === 0));
  mk(new THREE.TorusGeometry(R * 1.8, 0.16, 6, 48), items.filter((i) => i.k === 1));
}

export function addSetPieces(level, group) {
  const id = level.data.id, pts = allPoints(level);
  const mats = level.mats;
  const add = (o) => { group.add(o); return o; };
  const sun = SUN_POS[id];

  if (id === 1) {
    // The Great Knot: striped bowl around the Slow Spiral, whirlpool inside.
    const spiral = byName(level, 'Slow Spiral');
    const c = centroid(spiral.path);
    const rimY = level.nodes.B.pos.y + 6;
    let rad = 0;
    for (let i = 0; i <= spiral.path.n; i += 3) {
      const p = new THREE.Vector3().fromArray(spiral.path.pos, i * 3);
      rad = Math.max(rad, Math.hypot(p.x - c.x, p.z - c.z));
    }
    rad += 12;
    const depth = rimY - level.nodes.C.pos.y + 20;
    const prof = [];
    for (let i = 0; i <= 24; i++) { const f = i / 24; prof.push(new THREE.Vector2(14 + (rad - 14) * Math.pow(f, 1.6), -depth * (1 - f))); }
    const bm = new THREE.ShaderMaterial({
      side: THREE.DoubleSide, uniforms: { uEnv: ENV, uTime: { value: 0 }, ...MU }, vertexShader: WVS,
      fragmentShader: /* glsl */`uniform samplerCube uEnv; uniform float uBeat, uBeatT; varying vec2 vUv; varying vec3 vN, vW;
        void main(){ vec3 n = normalize(gl_FrontFacing ? vN : -vN); vec3 V = normalize(cameraPosition - vW);
          float s = smoothstep(0.47, 0.53, abs(fract(vUv.x*16.) - .5)*2.);
          vec3 c = mix(vec3(1.,.46,.24), vec3(1.,.95,.9), s);
          float fres = pow(max(1. - max(dot(n, V), 0.), 0.), 3.);
          c = c*(0.55 + 0.45*abs(n.y)) + textureCube(uEnv, reflect(-V, n)).rgb*(0.15 + fres*0.7);
          float lip = smoothstep(0.96, 1.0, vUv.y);
          float chase = step(0.5, fract(vUv.x*32. - uBeatT*0.25));
          c += vec3(1.,.8,.5) * lip * (0.6 + chase*1.4 + uBeat);
          if (!gl_FrontFacing) c *= 0.75;
          gl_FragColor = vec4(c, 1.); }`,
    });
    const bowl = add(new THREE.Mesh(new THREE.LatheGeometry(prof, 96), bm));
    bowl.position.set(c.x, rimY, c.z); bowl.renderOrder = -1; mats.push(bm);
    const pool = add(new THREE.Mesh(new THREE.CircleGeometry(rad * 0.82, 64), swirlMaterial('#1fb6ff', '#e8ffff', { inner: 0.05, speed: 1.3, alpha: 0.92 })));
    pool.rotation.x = -Math.PI / 2; pool.position.set(c.x, rimY - depth * 0.38, c.z);
    mats.push(pool.material);
    makeSun(level, add, sun, 300, '#ff6a2a', '#ffd9a0');
    makePlanet(level, add, new THREE.Vector3(1500, 500, -2300), 620, ['#c9577a', '#ffb27a', '#ffe3b8'], sun, '#ffd8b0');
    makeAurora(level, add, [new THREE.Vector3(-900, 250, 700), new THREE.Vector3(-200, 330, 1000), new THREE.Vector3(600, 260, 900), new THREE.Vector3(1400, 340, 1100)], 420, '#ff9a5a', '#b56bff');
  } else if (id === 2) {
    makeSun(level, add, sun, 760, '#ff5a10', '#ffd45e');
    // prominences arcing off the sun
    const pm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, ...MU }, vertexShader: WVS,
      fragmentShader: GLSL_LIB + /* glsl */`uniform float uTime, uBeat; varying vec2 vUv; varying vec3 vN, vW;
        void main(){ float n = n3(vec3(vUv.x*30. - uTime*0.8, vUv.y*6., uTime*0.2));
          float ends = sin(vUv.x*3.14159);
          gl_FragColor = vec4(mix(vec3(1.,.35,.05), vec3(1.,.9,.5), n) * (0.35 + n*1.3) * ends * (1. + 0.5*uBeat), 1.); }`,
    });
    mats.push(pm);
    const rand = rng(21);
    for (let i = 0; i < 6; i++) {
      const dir = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() * 0.6 + 0.2).normalize();
      const arc = add(new THREE.Mesh(new THREE.TorusGeometry(120 + rand() * 160, 9 + rand() * 9, 8, 48, Math.PI), pm));
      arc.position.copy(sun).addScaledVector(dir, 740);
      arc.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); arc.rotateY(rand() * 6);
    }
    for (let i = 0; i < 3; i++) {
      const r = add(new THREE.Mesh(new THREE.TorusGeometry(40 + i * 14, 1.6, 8, 64), rimMaterial('#ffffff', '#ffe08a', { emit: 1 })));
      const sp = byName(level, 'Sunspot');
      r.position.copy(centroid(sp.path, 0.4, 0.6));
      r.lookAt(r.position.clone().add(new THREE.Vector3().fromArray(sp.path.tan, Math.floor(sp.path.n / 2) * 3)));
      r.position.y += (i - 1) * 6;
      level.updaters.push((t) => { r.rotation.z = t * 0.2 * (i + 1); });
    }
    makePlanet(level, add, new THREE.Vector3(-1900, 300, 1500), 260, ['#5a2a1a', '#c2622d', '#ffb36b'], sun);
    makeAurora(level, add, [new THREE.Vector3(-600, -200, -900), new THREE.Vector3(200, -120, -1100), new THREE.Vector3(1000, -220, -800)], 520, '#ffb030', '#ff4a1a');
  } else if (id === 3) {
    const c = new THREE.Vector3();
    ['A', 'B', 'C', 'D'].forEach((k) => c.add(level.nodes[k].pos)); c.divideScalar(4);
    const rad = Math.max(25, Math.min(110, clearance(c, pts) * 0.75));
    const g = new THREE.IcosahedronGeometry(rad, 5);
    const p = g.attributes.position, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const n = Math.sin(v.x * 0.07) * Math.cos(v.y * 0.05) + Math.sin(v.z * 0.09 + v.x * 0.03);
      v.multiplyScalar(1 + n * 0.08); p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    const rock = add(new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: 0x8d7a99, flatShading: true })));
    rock.position.copy(c);
    const crystalMat = new THREE.ShaderMaterial({
      uniforms: { uEnv: ENV, uTime: { value: 0 }, ...MU }, vertexShader: WVS,
      fragmentShader: /* glsl */`uniform samplerCube uEnv; uniform float uBeat, uTime; varying vec3 vN, vW, vP;
        void main(){ vec3 n = normalize(cross(dFdx(vW), dFdy(vW))); vec3 V = normalize(cameraPosition - vW);
          if (dot(n, V) < 0.) n = -n;
          float f = pow(max(1. - max(dot(n, V), 0.), 0.), 2.);
          vec3 refl = textureCube(uEnv, reflect(-V, n)).rgb; vec3 refr = textureCube(uEnv, refract(-V, n, 0.7)).rgb;
          vec3 col = vec3(0.2,0.75,1.)*0.35 + refr*vec3(0.6,1.,1.2)*0.9 + refl*f*1.6 + vec3(0.7,0.95,1.)*f*(0.5 + uBeat);
          col += vec3(0.5,0.9,1.) * pow(0.5 + 0.5*sin(vP.y*4. - uTime*2.), 8.) * 0.4;
          gl_FragColor = vec4(col, 1.); }`,
    });
    mats.push(crystalMat);
    const rand = rng(33);
    const crystals = new THREE.Group(); crystals.position.copy(c); add(crystals);
    for (let i = 0; i < 34; i++) {
      const dir = new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize();
      const h = rad * (0.4 + rand() * 0.8);
      const cr = new THREE.Mesh(new THREE.OctahedronGeometry(1, 0), crystalMat);
      cr.scale.set(h * 0.18, h, h * 0.18);
      cr.position.copy(dir).multiplyScalar(rad * 0.95);
      cr.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
      crystals.add(cr);
    }
    rock.add(new THREE.Object3D());
    level.updaters.push((t) => { rock.rotation.y = t * 0.02; crystals.rotation.y = t * 0.02; });
    // a drifting field of shards around the park
    const N = 420, shards = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), crystalMat, N), mm = new THREE.Matrix4(), qq = new THREE.Quaternion(), ss = new THREE.Vector3(), pp = new THREE.Vector3();
    let placed = 0;
    for (let i = 0; i < N * 3 && placed < N; i++) {
      pp.set(-400 + rand() * 1800, -300 + rand() * 1100, -700 + rand() * 1400);
      if (clearance(pp, pts) < 40) continue;
      const sc = 2 + Math.pow(rand(), 3) * 16;
      qq.setFromEuler(new THREE.Euler(rand() * 6, rand() * 6, rand() * 6)); ss.set(sc * 0.35, sc, sc * 0.35);
      mm.compose(pp, qq, ss); shards.setMatrixAt(placed++, mm);
    }
    shards.count = placed; add(shards);
    makeSun(level, add, sun, 180, '#7fd8ff', '#e6fbff');
    makePlanet(level, add, new THREE.Vector3(-1500, 700, -2400), 560, ['#2f5fd0', '#7fd8ff', '#d8fbff'], sun, '#bfefff');
  } else if (id === 4) {
    const coil = byName(level, 'Violet Coil');
    const c = centroid(coil.path, 0.45, 1);
    c.z -= 620; c.y += 140;
    makeBlackHole(level, add, c, 130);
    const rand = rng(44), centers = [], sizes = [], cols = ['#5ad8ff', '#b47bff', '#ff7ad8', '#7bffd0'];
    for (let i = 0; i < 400 && centers.length < 18; i++) {
      const p = new THREE.Vector3(-300 + rand() * 1700, -150 + rand() * 900, -500 + rand() * 1100);
      const sc = 14 + Math.pow(rand(), 2) * 55;
      if (clearance(p, pts) < sc * 1.6 + 20) continue;
      centers.push(p); sizes.push(sc);
    }
    makeJellies(level, add, centers, sizes, cols);
    makeAurora(level, add, [new THREE.Vector3(-800, 300, 900), new THREE.Vector3(0, 380, 1200), new THREE.Vector3(900, 300, 1000), new THREE.Vector3(1700, 400, 1300)], 520, '#3fffc8', '#9a5bff');
    makePlanet(level, add, new THREE.Vector3(2100, -300, 900), 340, ['#1a1440', '#4a2d9a', '#7ad0ff'], sun);
  } else if (id === 5) {
    const mk = (edgeName, col, dir) => {
      const e = byName(level, edgeName);
      const p = centroid(e.path, 0.3, 0.7);
      const f = add(new THREE.Mesh(new THREE.CylinderGeometry(46, 46, 300, 32, 1, true, 0, Math.PI), fallMaterial(col, dir)));
      f.position.copy(p).add(new THREE.Vector3(0, 0, -60));
      mats.push(f.material);
      const mist = add(new THREE.Mesh(new THREE.PlaneGeometry(220, 220), glowMaterial(col, 0.5)));
      mist.position.copy(f.position).add(new THREE.Vector3(0, -150 * dir, 0));
      level.updaters.push((t, cam) => mist.quaternion.copy(cam.quaternion));
    };
    mk('Sideways Falls', '#ff6fd0', 1);
    mk('Upfall', '#3fa8ff', -1);
    mk('Prism Veil', '#ffd36f', 1);
    makeSun(level, add, sun, 240, '#ff8ac8', '#fff0c8');
    makePlanet(level, add, new THREE.Vector3(1800, 1100, -2500), 520, ['#b06bff', '#ff9bd4', '#ffe3a8'], sun, '#ffc6e8');
    // rainbows arching over the park
    const rbm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 }, ...MU }, vertexShader: WVS,
      fragmentShader: GLSL_LIB + /* glsl */`uniform float uBeat; varying vec2 vUv;
        void main(){ float f = vUv.y; vec3 c = hue(0.82 - f*0.82) * smoothstep(0., 0.12, f) * smoothstep(1., 0.88, f);
          float ends = pow(sin(vUv.x*3.14159), 0.6);
          gl_FragColor = vec4(c * ends * (0.4 + 0.35*uBeat), 1.); }`,
    });
    mats.push(rbm);
    const rand = rng(55);
    for (let i = 0; i < 3; i++) {
      const r0 = 420 + i * 260;
      const rb = add(new THREE.Mesh(new THREE.RingGeometry(r0, r0 + 46, 96, 1, 0, Math.PI), rbm));
      // RingGeometry uv is planar; rebuild as (angle, radial)
      const uv = rb.geometry.attributes.uv, ps = rb.geometry.attributes.position;
      for (let k = 0; k < uv.count; k++) { const x = ps.getX(k), y = ps.getY(k); uv.setXY(k, Math.atan2(y, x) / Math.PI, (Math.hypot(x, y) - r0) / 46); }
      rb.position.set(500 + (rand() - 0.5) * 500, -150, (rand() - 0.5) * 500 - i * 200); rb.rotation.y = rand() * 3;
    }
    const cols = ['#ff6f6f', '#ffb36f', '#fff36f', '#6fff9b', '#6fc8ff', '#b36fff'];
    for (let i = 0; i < 18; i++) {
      const g = add(new THREE.Mesh(new THREE.PlaneGeometry(140, 140), glowMaterial(cols[i % 6], 0.3)));
      g.position.set(300 + rand() * 500, 150 + rand() * 300, -100 + rand() * 200);
      level.updaters.push((t, cam) => g.quaternion.copy(cam.quaternion));
    }
    makeAurora(level, add, [new THREE.Vector3(-700, 350, -900), new THREE.Vector3(100, 420, -1200), new THREE.Vector3(900, 340, -1000), new THREE.Vector3(1700, 420, -1300)], 480, '#ff7ad8', '#6fd0ff');
  }

  // the tangled skyline of other slides, now neon
  {
    const rand2 = rng(id * 313 + 1);
    const cols = [level.pal.color, level.pal.alt, level.pal.c3, '#fff4ea', '#59eafa'];
    for (let i = 0; i < 22; i++) {
      const center = new THREE.Vector3(-300 + rand2() * 1600, -150 + rand2() * 900, (rand2() < 0.5 ? -1 : 1) * (380 + rand2() * 900));
      const rr = 60 + rand2() * 220, k = 6 + Math.floor(rand2() * 5), cps = [];
      for (let j = 0; j < k; j++) {
        const a = (j / k) * Math.PI * 2;
        cps.push(new THREE.Vector3(Math.cos(a) * rr * (0.6 + rand2() * 0.6), (rand2() - 0.5) * rr * 1.2, Math.sin(a) * rr * (0.6 + rand2() * 0.6)).add(center));
      }
      const curve = new THREE.CatmullRomCurve3(cps, true, 'centripetal');
      const m = neonTubeMaterial(cols[Math.floor(rand2() * cols.length)], rand2());
      add(new THREE.Mesh(new THREE.TubeGeometry(curve, 160, 4.5, 8, true), m));
      mats.push(m);
    }
  }

  makeHyperRings(level, add);

  // floating bubbles everywhere (the park's signature), now reflecting the sky
  const N = 420, rand = rng(id * 101);
  const bm = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uEnv: ENV, uTime: { value: 0 }, ...MU }, vertexShader: /* glsl */`varying vec3 vN, vW;
      void main(){ vN = normalize(mat3(modelMatrix*instanceMatrix)*normal); vec4 w = modelMatrix*instanceMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
    fragmentShader: GLSL_LIB + /* glsl */`uniform samplerCube uEnv; uniform float uBeat; varying vec3 vN, vW;
      void main(){ vec3 n = normalize(vN); vec3 V = normalize(cameraPosition - vW); float f = pow(max(1. - max(dot(n, V), 0.), 0.), 2.2);
        vec3 col = textureCube(uEnv, reflect(-V, n)).rgb * (0.4 + f) + hue(fract(f*1.2 + n.y*0.3)) * f * 0.7 + vec3(1.) * pow(max(dot(reflect(-V, n), normalize(vec3(.45,.8,.4))), 0.), 60.);
        gl_FragColor = vec4(col * (1. + 0.4*uBeat), 0.12 + f*0.75); }`,
  });
  const bub = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 3), bm, N);
  mats.push(bm);
  const m = new THREE.Matrix4();
  for (let i = 0; i < N; i++) {
    const s = 0.6 + Math.pow(rand(), 2) * 7;
    m.makeScale(s, s, s).setPosition(-200 + rand() * 1400, -100 + rand() * 800, -400 + rand() * 800);
    bub.setMatrixAt(i, m);
  }
  add(bub);
}

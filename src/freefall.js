// Launch-out spectacle: the tube shatters into glass, a ghost tunnel of light
// rings marks the arc through open space, and a flared catch funnel swallows
// you on the downbeat. Game logic lives in main.js (S.ff / S.freefall); this
// file is only what it looks like.
import * as THREE from 'three';
import { GLSL_LIB, ENV } from './tubes.js';
import { MU } from './music.js';
import { R } from './track.js';

const SHARDS = 420, RINGS = 18;

// The funnel at the landing end of a launch slide. Its axis is local +Y,
// mouth at the origin, flaring back toward where the rider arrives from.
export function makeCatchFunnel(pal) {
  const prof = [], LEN = 34;
  for (let i = 0; i <= 28; i++) { const f = i / 28; prof.push(new THREE.Vector2(R + 0.4 + R * 2.6 * Math.pow(f, 1.9), -f * LEN)); }
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    uniforms: { uA: { value: new THREE.Color(pal.alt) }, uB: { value: new THREE.Color(pal.c3) }, uEnv: ENV, uTime: { value: 0 }, uBoost: { value: 0 }, ...MU },
    vertexShader: 'varying vec2 vUv; varying vec3 vN; varying vec3 vW; void main(){ vUv=uv; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: GLSL_LIB + /* glsl */`uniform vec3 uA, uB; uniform samplerCube uEnv; uniform float uTime, uBoost, uBeat, uBeatT; varying vec2 vUv; varying vec3 vN; varying vec3 vW;
      void main(){ vec3 n = normalize(vN); vec3 V = normalize(cameraPosition - vW);
        float f = pow(max(1. - abs(dot(n, V)), 0.), 2.);
        float y = vUv.y;                                   // 0 at the mouth, 1 at the wide rim
        // rings of light falling into the mouth, one per beat
        float ring = pow(0.5 + 0.5*cos((y*3. + uBeatT) * TAU), 14.);
        float ribs = smoothstep(0.03, 0.0, abs(fract(vUv.x*24.) - .5) - 0.47);
        float rim = smoothstep(0.94, 1.0, y) + smoothstep(0.05, 0.0, y);
        vec3 env = textureCube(uEnv, reflect(-V, n)).rgb;
        vec3 c = mix(uA, uB, y);
        float k = 0.4 + uBoost*0.6;
        vec3 col = env*f*0.5 + c*(f*0.5 + ring*(0.7 + uBeat) + ribs*0.25 + rim*1.6) * k;
        float a = (0.06 + f*0.3 + ring*0.2) * (0.6 + 0.4*uBoost);
        gl_FragColor = vec4(col, a); }`,
  });
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(prof, 64), m);
  mesh.renderOrder = 3;
  return mesh;
}

// A crown of broken glass around the open end of the launch tube.
export function makeBurstCrown(pal) {
  const g = new THREE.ConeGeometry(0.55, 4.2, 3, 1), N = 26;
  const m = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uA: { value: new THREE.Color(pal.alt) }, uEnv: ENV, ...MU },
    vertexShader: 'varying vec3 vW; void main(){ vec4 w=modelMatrix*instanceMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
    fragmentShader: /* glsl */`uniform vec3 uA; uniform samplerCube uEnv; uniform float uBeat; varying vec3 vW;
      void main(){ vec3 n = normalize(cross(dFdx(vW), dFdy(vW))); vec3 V = normalize(cameraPosition - vW); if (dot(n, V) < 0.) n = -n;
        float f = pow(max(1. - dot(n, V), 0.), 2.);
        gl_FragColor = vec4(textureCube(uEnv, reflect(-V, n)).rgb*(0.5 + f) + uA*(0.25 + f*0.9 + 0.4*uBeat), 0.5 + f*0.45); }`,
  });
  const im = new THREE.InstancedMesh(g, m, N), mat = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let s = 7; const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + rnd() * 0.1, sc = 0.6 + rnd() * 1.1;
    // local frame: +Z is downstream; spikes lean outward and forward
    e.set(Math.PI / 2 - 0.25 - rnd() * 0.5, 0, 0); q.setFromEuler(e);
    q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a - Math.PI / 2));
    mat.compose(new THREE.Vector3(Math.cos(a) * (R + 0.2), Math.sin(a) * (R + 0.2), 1.6 * sc), q, new THREE.Vector3(sc, sc, sc));
    im.setMatrixAt(i, mat);
  }
  im.renderOrder = 3;
  return im;
}

export class FreefallFX {
  constructor(scene) {
    this.active = false; this.age = 99; this.f = null;
    // --- shards
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.35, 0, 0.6, -0.2, 0, -0.1, 0.55, 0], 3));
    this.aP = new THREE.InstancedBufferAttribute(new Float32Array(SHARDS * 3), 3);
    this.aV = new THREE.InstancedBufferAttribute(new Float32Array(SHARDS * 3), 3);
    const aR = new Float32Array(SHARDS * 4);
    for (let i = 0; i < SHARDS * 4; i++) aR[i] = Math.random();
    tri.setAttribute('aP', this.aP); tri.setAttribute('aV', this.aV); tri.setAttribute('aR', new THREE.InstancedBufferAttribute(aR, 4));
    tri.instanceCount = SHARDS;
    this.shardMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uAge: { value: 99 }, uC: { value: new THREE.Color('#bff6ff') }, uEnv: ENV },
      vertexShader: /* glsl */`attribute vec3 aP, aV; attribute vec4 aR; uniform float uAge; varying vec3 vN; varying vec3 vW; varying float vFade; varying float vR;
        vec3 rot(vec3 v, vec3 k, float a){ return v*cos(a) + cross(k, v)*sin(a) + k*dot(k, v)*(1. - cos(a)); }
        void main(){ vec3 k = normalize(aR.xyz - .5 + 0.001); float a = uAge * (2. + aR.w*9.) + aR.x*6.;
          float sc = (0.5 + aR.y*2.6) * smoothstep(3.4, 2.2, uAge);
          vec3 lp = rot(position * sc, k, a); vN = rot(vec3(0., 0., 1.), k, a);
          float drag = (1. - exp(-uAge*1.3)) / 1.3;
          vec3 w = aP + aV * drag + lp; vW = w; vFade = smoothstep(3.4, 1.6, uAge); vR = aR.z;
          gl_Position = projectionMatrix*viewMatrix*vec4(w, 1.); }`,
      fragmentShader: /* glsl */`uniform vec3 uC; uniform samplerCube uEnv; varying vec3 vN; varying vec3 vW; varying float vFade; varying float vR;
        void main(){ vec3 n = normalize(vN); vec3 V = normalize(cameraPosition - vW); if (dot(n, V) < 0.) n = -n;
          float f = pow(max(1. - dot(n, V), 0.), 2.);
          vec3 Rf = reflect(-V, n);
          float glint = pow(max(dot(Rf, normalize(vec3(.45,.8,.4))), 0.), 30.);
          vec3 col = textureCube(uEnv, Rf).rgb*(0.5 + f) + uC*(0.18 + 0.6*f) + vec3(1.)*glint*(2. + 3.*vR);
          gl_FragColor = vec4(col*vFade, (0.35 + 0.4*f)*vFade); }`,
    });
    this.shards = new THREE.Mesh(tri, this.shardMat);
    this.shards.frustumCulled = false; this.shards.visible = false; this.shards.renderOrder = 4;
    scene.add(this.shards);
    // --- ghost tunnel rings along the arc
    const rg = new THREE.TorusGeometry(R * 1.5, 0.1, 6, 64);
    const aU = new Float32Array(RINGS);
    for (let i = 0; i < RINGS; i++) aU[i] = 0.07 + (i / (RINGS - 1)) * 0.9;
    rg.setAttribute('aU', new THREE.InstancedBufferAttribute(aU, 1));
    this.ringMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uU: { value: 0 }, uOn: { value: 0 }, uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, ...MU },
      vertexShader: /* glsl */`attribute float aU; uniform float uU, uBeat; varying float vK; varying float vU;
        void main(){ float d = aU - uU; vU = aU;
          vK = smoothstep(-0.03, 0.0, d) * smoothstep(0.42, 0.05, d);          // lit in a window ahead of the rider
          float sc = (1. + 0.12*uBeat) * mix(1.0, 0.82, smoothstep(0.7, 1., aU)) * (1. + 0.6*smoothstep(0.0, -0.06, d));
          vec4 w = modelMatrix*instanceMatrix*vec4(position*vec3(sc, sc, 1.), 1.); gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */`uniform vec3 uA, uB; uniform float uOn, uBeat; varying float vK; varying float vU;
        void main(){ gl_FragColor = vec4(mix(uA, uB, vU) * (0.1 + vK*(1.05 + 0.9*uBeat)) * uOn, 1.); }`,
    });
    this.rings = new THREE.InstancedMesh(rg, this.ringMat, RINGS);
    this.rings.frustumCulled = false; this.rings.visible = false; this.rings.renderOrder = 4;
    scene.add(this.rings);
    // --- shockwave at the catch
    this.waveMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uT: { value: 9 }, uC: { value: new THREE.Color() } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform float uT; uniform vec3 uC; varying vec2 vUv; void main(){ float r=length(vUv*2.-1.); float w=exp(-pow((r-uT)/0.06,2.))*(1.-uT)*step(r,1.); gl_FragColor=vec4(mix(uC,vec3(1.),0.4)*w*1.4,1.); }' });
    this.wave = new THREE.Mesh(new THREE.PlaneGeometry(90, 90), this.waveMat);
    this.wave.visible = false; this.wave.renderOrder = 4; scene.add(this.wave);
    this._p = new THREE.Vector3(); this._t = new THREE.Vector3(); this._v = new THREE.Vector3(); this._c = new THREE.Color();
  }

  // f: S.ff from main.js; point(u, out, tan) evaluates its arc; vel in m/s
  start(f, point, pal, vel) {
    this.f = f; this.point = point; this.active = true; this.age = 0; this.pal = pal;
    const T = f.T0, U = f.U0, Rt = new THREE.Vector3().crossVectors(T, U).normalize();
    const p = this.aP.array, v = this.aV.array;
    for (let i = 0; i < SHARDS; i++) {
      const a = Math.random() * Math.PI * 2, back = Math.random() * 14, out = 6 + Math.random() * 26, fw = vel * (0.35 + Math.random() * 0.8);
      const cx = Math.cos(a), sx = Math.sin(a);
      p[i * 3] = f.P0.x + (Rt.x * cx + U.x * sx) * R + T.x * back; p[i * 3 + 1] = f.P0.y + (Rt.y * cx + U.y * sx) * R + T.y * back; p[i * 3 + 2] = f.P0.z + (Rt.z * cx + U.z * sx) * R + T.z * back;
      v[i * 3] = (Rt.x * cx + U.x * sx) * out + T.x * fw; v[i * 3 + 1] = (Rt.y * cx + U.y * sx) * out + T.y * fw + 6; v[i * 3 + 2] = (Rt.z * cx + U.z * sx) * out + T.z * fw;
    }
    this.aP.needsUpdate = true; this.aV.needsUpdate = true;
    this.shardMat.uniforms.uC.value.set(pal.alt);
    this.shards.visible = true;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), Z = new THREE.Vector3(0, 0, 1);
    for (let i = 0; i < RINGS; i++) {
      point(0.07 + (i / (RINGS - 1)) * 0.9, this._p, this._t);
      q.setFromUnitVectors(Z, this._t); m.compose(this._p, q, one); this.rings.setMatrixAt(i, m);
    }
    this.rings.instanceMatrix.needsUpdate = true; this.rings.visible = true;
    this.ringMat.uniforms.uA.value.set(pal.alt); this.ringMat.uniforms.uB.value.set(pal.c3);
  }

  catch(f, cam) {
    this.active = false;
    this.wave.position.copy(f.P1); this.wave.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), f.T1);
    this.waveMat.uniforms.uT.value = 0; this.waveMat.uniforms.uC.value.set(this.pal ? this.pal.alt : '#ffffff'); this.wave.visible = true;
  }

  update(dt, u, playerPos, particles, funnel) {
    this.age += dt;
    this.shardMat.uniforms.uAge.value = this.age;
    if (this.age > 3.4) this.shards.visible = false;
    const on = this.ringMat.uniforms.uOn;
    on.value += ((this.active ? 1 : 0) - on.value) * Math.min(1, dt * (this.active ? 6 : 3));
    if (on.value < 0.02 && !this.active) this.rings.visible = false;
    if (this.active) {
      this.ringMat.uniforms.uU.value = u;
      // a comet tail of sparks off the rider
      for (let i = 0; i < 4; i++) {
        this._v.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(5);
        this._c.set([this.pal.alt, this.pal.c3, '#ffffff'][i % 3]).multiplyScalar(1.4);
        particles.emit(playerPos, this._v, this._c, 0.2 + Math.random() * 0.4, 0.6 + Math.random() * 0.9);
      }
    }
    if (funnel) funnel.material.uniforms.uBoost.value += ((this.active ? 1 : 0) - funnel.material.uniforms.uBoost.value) * Math.min(1, dt * 4);
    const w = this.waveMat.uniforms.uT;
    if (this.wave.visible) { w.value += dt * 1.5; if (w.value > 1) this.wave.visible = false; }
  }
}

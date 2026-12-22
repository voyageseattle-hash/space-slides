// Effects: flat-screen bloom, spray and confetti particles, fireworks and
// drifting star dust. Everything except bloom also runs in VR.
import { CALM, safeFlash } from './calm.js';
import * as THREE from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import { MU } from './music.js';

// ---------------------------------------------------------------- post
// A small hand-rolled bloom (bright pass, two blurred mips, composite) so the
// amount of glow is fully under control. Flat screens only; VR renders direct.
const QVS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const quadMat = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: QVS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false });
const BLUR_FS = /* glsl */`uniform sampler2D tex; uniform vec2 uDir; varying vec2 vUv;
  void main(){ vec3 c = texture2D(tex, vUv).rgb * 0.227;
    c += (texture2D(tex, vUv + uDir*1.385).rgb + texture2D(tex, vUv - uDir*1.385).rgb) * 0.316;
    c += (texture2D(tex, vUv + uDir*3.231).rgb + texture2D(tex, vUv - uDir*3.231).rgb) * 0.070;
    gl_FragColor = vec4(c, 1.); }`;

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    this.enabled = true; this.quality = 2; // 2 full, 1 lighter, 0 off
    this.strength = 0.6;
    const mk = (opt) => new THREE.WebGLRenderTarget(4, 4, opt);
    this.rtScene = mk({ samples: 4, type: THREE.HalfFloatType });   // HDR: only true emitters (>1) bloom
    this.a1 = mk({ depthBuffer: false }); this.b1 = mk({ depthBuffer: false });
    this.a2 = mk({ depthBuffer: false }); this.b2 = mk({ depthBuffer: false });
    this.bright = quadMat(/* glsl */`uniform sampler2D tex; varying vec2 vUv;
      void main(){ vec3 c = texture2D(tex, vUv).rgb; c = all(greaterThanEqual(c, vec3(0.))) ? min(c, vec3(6.)) : vec3(0.); float l = max(c.r, max(c.g, c.b));
        gl_FragColor = vec4(min(c * smoothstep(0.95, 1.6, l), vec3(3.)), 1.); }`, { tex: { value: null } });
    this.blur = quadMat(BLUR_FS, { tex: { value: null }, uDir: { value: new THREE.Vector2() } });
    this.final = quadMat(/* glsl */`uniform sampler2D tDiffuse, tB1, tB2, tLum; uniform float uDamp, uVig; uniform float uBoost, uBeat, uFlash, uBloom; varying vec2 vUv;
      vec3 shoulder(vec3 x){ vec3 k = max(x - 0.8, 0.); return min(x, vec3(0.8)) + 0.2*(1. - exp(-k/0.2)); }
      void main(){
        vec2 c = vUv - 0.5; float r2 = dot(c, c);
        vec3 col = vec3(0.);
        // radial speed blur, strongest at the edges and when boosting
        float amt = uBoost * r2 * 0.2;
        for (int i = 0; i < 6; i++) { float k = 1. - amt * float(i) / 5.; col += texture2D(tDiffuse, 0.5 + c*k).rgb; }
        col /= 6.;
        // a touch of chromatic fringe at the rim
        float ca = (0.0015 + 0.004*uBoost) * r2 * 4.;
        col.r = mix(col.r, texture2D(tDiffuse, 0.5 + c*(1. + ca)).r, 0.6);
        col.b = mix(col.b, texture2D(tDiffuse, 0.5 + c*(1. - ca)).b, 0.6);
        vec3 glow = texture2D(tB1, vUv).rgb * 0.6 + texture2D(tB2, vUv).rgb * 0.75;
        col += glow * uBloom * (1. + 0.25*uBeat);
        col *= 1. - r2*uVig;                  // soft vignette
        vec4 lh = texture2D(tLum, vUv); col *= mix(1., clamp((lh.y + 0.05)/(lh.x + 0.05), 0.35, 2.4), uDamp);   // flash limiter
        // pure red is the riskiest colour to pulse: while an area is moving in or out of red, warm it off pure
        float rq = uDamp * mix(smoothstep(0.004, 0.05, lh.w)*0.7, 1., smoothstep(0.002, 0.02, abs(lh.z - lh.w)));
        vec2 warm = vec2(0.5, 0.36)*col.r; col.gb = mix(col.gb, max(col.gb, warm), rq);
        // grade: a little more contrast and saturation so neon reads against deep colour
        float lum = dot(col, vec3(0.3, 0.55, 0.15));
        col = mix(vec3(lum), col, 1.18);
        // hue-preserving tone map: bright colours roll off toward their own hue, and only the very hottest go white
        col = max(col, 0.); float mx = max(col.r, max(col.g, col.b));
        float tm = mx < 0.7 ? mx : 0.7 + 0.3*(1. - exp(-(mx - 0.7)/0.7));
        col *= tm / max(mx, 1e-4);
        col = mix(col, vec3(tm), smoothstep(1.6, 6., mx)*0.55);
        col = clamp(col, 0., 1.);
        col = col*col*(3. - 2.*col)*0.35 + col*0.65;
        // flashes light the rim more than the middle, so the route ahead stays readable
        col += uFlash * (0.3 + 0.7*smoothstep(0.015, 0.16, r2));
        gl_FragColor = vec4(col, 1.);
      }`, { tDiffuse: { value: null }, tB1: { value: null }, tB2: { value: null }, tLum: { value: null }, uDamp: { value: 0 }, uVig: { value: 0.4 }, uBoost: { value: 0 }, uBeat: { value: 0 }, uFlash: { value: 0 }, uBloom: { value: 0.75 } });
    // Flash limiter. A tiny picture of the frame's brightness (x) and its recent
    // average (y); the final pass leans each area toward the average, so big
    // areas can't pulse faster than about 3 times a second whatever causes it.
    this.lumA = mk({ depthBuffer: false, type: THREE.HalfFloatType }); this.lumB = this.lumA.clone();
    this.lum = quadMat(/* glsl */`uniform sampler2D tex, tPrev; uniform float uK; varying vec2 vUv;
      void main(){ float l = 0., q = 0.;
        for (int i = 0; i < 36; i++) { vec2 o = (vec2(float(i % 6), float(i / 6)) + 0.5)/6. - 0.5;
          vec3 c = texture2D(tex, vUv + o*vec2(1.6/24., 1.6/14.)).rgb; c = all(greaterThanEqual(c, vec3(0.))) ? min(c, vec3(1.)) : vec3(0.);
          l += dot(c, vec3(0.25, 0.65, 0.1));
          vec3 e = c*c; q += max(e.r - 2.5*(e.g + e.b), 0.); }          // how much of it is pure red
        l /= 36.; q /= 36.; vec2 h = texture2D(tPrev, vUv).yw;
        gl_FragColor = vec4(l, mix(h.x, l, uK), q, mix(h.y, q, uK)); }`, { tex: { value: null }, tPrev: { value: null }, uK: { value: 1 } });
    this.quad = new FullScreenQuad(this.bright);
    this._slow = 0; this._t = 0;
    this.lumA.setSize(24, 14); this.lumB.setSize(24, 14);
    this.setSize();
  }
  // edge smoothing (MSAA) of the scene buffer; three rebuilds it on the next draw
  setSamples(n) { this.rtScene.samples = n; this.rtScene.dispose(); }
  setSize() {
    const s = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.rtScene.setSize(s.x, s.y);
    const w1 = Math.max(2, s.x >> 2), h1 = Math.max(2, s.y >> 2), w2 = Math.max(2, s.x >> 4), h2 = Math.max(2, s.y >> 4);
    this.a1.setSize(w1, h1); this.b1.setSize(w1, h1); this.a2.setSize(w2, h2); this.b2.setSize(w2, h2);
  }
  // step quality down if the machine can't hold frame rate
  adapt(dt) {
    if (dt > 1 / 40) this._slow += dt; else this._slow = Math.max(0, this._slow - dt * 0.5);
    if (this._slow > 2.5 && this.quality > 0) {
      this._slow = 0; this.quality--;
      const r = this.renderer, pr = this.quality === 1 ? Math.min(devicePixelRatio, 1.25) : 1;
      r.setPixelRatio(pr); r.setSize(innerWidth, innerHeight); this.setSize();
      if (this.quality === 0) this.enabled = false;
    }
  }
  pass(mat, src, dst, dir) {
    this.quad.material = mat; mat.uniforms.tex.value = src.texture;
    if (dir) mat.uniforms.uDir.value.set(dir[0] / src.width, dir[1] / src.height);
    this.renderer.setRenderTarget(dst); this.quad.render(this.renderer);
  }
  render(boost, flash, t = 0) {
    const r = this.renderer;
    if (r.xr.isPresenting) { r.setRenderTarget(null); r.render(this.scene, this.camera); return; }
    r.setRenderTarget(this.rtScene); r.render(this.scene, this.camera);
    this.finish(boost, flash, t, this.enabled);
  }
  // Split screen: point the next render at one player's part of the frame
  // (null = the whole frame again), then call finish() once for all of them.
  view(q, pr = 1) {
    const t = this.rtScene, on = !!q; q ||= { x: 0, y: 0, w: t.width / pr, h: t.height / pr };
    t.viewport.set(q.x * pr, q.y * pr, q.w * pr, q.h * pr); t.scissor.copy(t.viewport); t.scissorTest = on;
    this.renderer.setRenderTarget(t);
  }
  // bloom is the only optional part: the flash limiter always runs
  finish(boost, flash, t, bloom) {
    const r = this.renderer;
    if (bloom) {
      this.pass(this.bright, this.rtScene, this.a1);
      this.pass(this.blur, this.a1, this.b1, [1, 0]); this.pass(this.blur, this.b1, this.a1, [0, 1]);
      this.pass(this.blur, this.a1, this.b2, [1, 0]); this.pass(this.blur, this.b2, this.a2, [0, 1]);
      this.pass(this.blur, this.a2, this.b2, [1.5, 0]); this.pass(this.blur, this.b2, this.a2, [0, 1.5]);
    }
    const dt = t - this._t; this._t = t;
    const cut = dt < 0 || dt > 0.25;     // new ride or a stall: start from this frame
    this.lum.uniforms.tPrev.value = this.lumA.texture; this.lum.uniforms.uK.value = cut ? 1 : 1 - Math.exp(-dt / (this.damp > 0.9 ? 0.6 : 0.42));
    this.pass(this.lum, this.rtScene, this.lumB); [this.lumA, this.lumB] = [this.lumB, this.lumA];
    const u = this.final.uniforms;
    u.tLum.value = this.lumA.texture; u.uDamp.value = this.damp ?? (CALM.on ? 0.97 : 0.88);
    u.tDiffuse.value = this.rtScene.texture; u.tB1.value = this.a1.texture; u.tB2.value = this.a2.texture;
    u.uBoost.value = CALM.on ? 0 : boost; u.uBeat.value = MU.uBeat.value; u.uFlash.value = safeFlash(flash, t); u.uBloom.value = bloom ? this.strength * (CALM.on ? 0.55 : 1) : 0;
    this.quad.material = this.final; r.setRenderTarget(null); this.quad.render(r);
  }
}

// ---------------------------------------------------------------- particles
const PVS = /* glsl */`attribute vec4 aCol; attribute float aSize; uniform float uPx; varying vec4 vC;
  void main(){ vC = aCol; vec4 mv = viewMatrix*vec4(position,1.); gl_Position = projectionMatrix*mv;
    gl_PointSize = aSize * uPx / max(0.5, -mv.z); }`;
const PFS = /* glsl */`varying vec4 vC; void main(){ float r = length(gl_PointCoord*2.-1.);
  float a = smoothstep(1., 0., r); gl_FragColor = vec4(vC.rgb * a * a * vC.a, 1.); }`;

export class Particles {
  constructor(scene, n = 1400) {
    this.n = n; this.i = 0;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 3);
    this.col = new Float32Array(n * 4); this.size = new Float32Array(n);
    this.life = new Float32Array(n); this.max = new Float32Array(n); this.grav = new Float32Array(n * 3);
    this.base = new Float32Array(n * 4);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 4));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.mat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uPx: { value: 600 } }, vertexShader: PVS, fragmentShader: PFS });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points);
  }
  emit(p, v, color, size, life, grav) {
    const i = this.i; this.i = (i + 1) % this.n;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z;
    this.base[i * 4] = color.r; this.base[i * 4 + 1] = color.g; this.base[i * 4 + 2] = color.b; this.base[i * 4 + 3] = 1;
    this.size[i] = size; this.life[i] = life; this.max[i] = life;
    this.grav[i * 3] = grav ? grav.x : 0; this.grav[i * 3 + 1] = grav ? grav.y : 0; this.grav[i * 3 + 2] = grav ? grav.z : 0;
  }
  update(dt) {
    const { pos, vel, col, life, max, grav, base, n } = this;
    const drag = Math.exp(-dt * 1.2);
    for (let i = 0; i < n; i++) {
      if (life[i] <= 0) { col[i * 4 + 3] = 0; continue; }
      life[i] -= dt;
      const a = i * 3;
      vel[a] = (vel[a] + grav[a] * dt) * drag; vel[a + 1] = (vel[a + 1] + grav[a + 1] * dt) * drag; vel[a + 2] = (vel[a + 2] + grav[a + 2] * dt) * drag;
      pos[a] += vel[a] * dt; pos[a + 1] += vel[a + 1] * dt; pos[a + 2] += vel[a + 2] * dt;
      const f = Math.max(0, life[i] / max[i]);
      col[i * 4] = base[i * 4]; col[i * 4 + 1] = base[i * 4 + 1]; col[i * 4 + 2] = base[i * 4 + 2]; col[i * 4 + 3] = f * f;
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true; g.attributes.aCol.needsUpdate = true; g.attributes.aSize.needsUpdate = true;
  }
}

const _c = new THREE.Color(), _v = new THREE.Vector3();
// a ring-shaped burst in the plane across the slide (hoops, gates, pickups)
export function ringBurst(P, pos, fwd, up, right, vel, colors, count = 60, speed = 9) {
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2, sp = speed * (0.5 + Math.random());
    _v.copy(right).multiplyScalar(Math.cos(a) * sp).addScaledVector(up, Math.sin(a) * sp).addScaledVector(fwd, vel * (0.75 + Math.random() * 0.3));
    _c.set(colors[i % colors.length]).multiplyScalar(1.6);
    P.emit(pos, _v, _c, 0.25 + Math.random() * 0.4, 0.5 + Math.random() * 0.7);
  }
}

// ---------------------------------------------------------------- fireworks
export class Fireworks {
  constructor(scene, pool = 8, n = 260) {
    this.items = []; this.k = 0;
    const dir = new Float32Array(n * 3), rnd = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z), sp = 0.75 + Math.random() * 0.25;
      dir.set([r * Math.cos(a) * sp, z * sp, r * Math.sin(a) * sp], i * 3); rnd[i] = Math.random();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(dir, 3));
    g.setAttribute('aR', new THREE.BufferAttribute(rnd, 1));
    for (let k = 0; k < pool; k++) {
      const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        uniforms: { uAge: { value: 99 }, uPos: { value: new THREE.Vector3() }, uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uR: { value: 60 }, uPx: { value: 600 } },
        vertexShader: /* glsl */`attribute float aR; uniform float uAge, uR, uPx; uniform vec3 uPos, uA, uB; varying vec3 vC;
          void main(){ float e = 1. - exp(-uAge*2.6);
            vec3 p = uPos + position * uR * e + vec3(0., -uAge*uAge*uR*0.04, 0.);
            float fade = exp(-uAge*1.1) * smoothstep(3.2, 2.2, uAge);
            float tw = 0.6 + 0.4*sin(uAge*30.*aR + aR*40.);
            vC = mix(uA, uB, aR) * fade * tw * 2.2;
            vec4 mv = viewMatrix*vec4(p,1.); gl_Position = projectionMatrix*mv;
            gl_PointSize = uR * 0.045 * (0.6 + aR) * uPx / max(1., -mv.z); }`,
        fragmentShader: 'varying vec3 vC; void main(){ float r=length(gl_PointCoord*2.-1.); float a=smoothstep(1.,0.,r); gl_FragColor=vec4(vC*a*a,1.); }' });
      const p = new THREE.Points(g, m); p.frustumCulled = false; p.visible = false; p.renderOrder = 4;
      scene.add(p); this.items.push({ p, m, age: 99 });
    }
  }
  launch(pos, a, b, radius = 60) {
    const it = this.items[this.k]; this.k = (this.k + 1) % this.items.length;
    it.age = 0; it.p.visible = true;
    it.m.uniforms.uPos.value.copy(pos); it.m.uniforms.uA.value.set(a); it.m.uniforms.uB.value.set(b); it.m.uniforms.uR.value = radius;
  }
  update(dt, px) {
    for (const it of this.items) {
      if (!it.p.visible) continue;
      it.age += dt; it.m.uniforms.uAge.value = it.age; it.m.uniforms.uPx.value = px;
      if (it.age > 3.2) it.p.visible = false;
    }
  }
}

// ---------------------------------------------------------------- star dust
// Motes in a box that wraps around the camera: constant parallax at speed.
export function makeDust(n = 500, box = 70) {
  const pos = new Float32Array(n * 3), r = new Float32Array(n);
  for (let i = 0; i < n; i++) { pos.set([Math.random() * box, Math.random() * box, Math.random() * box], i * 3); r[i] = Math.random(); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aR', new THREE.BufferAttribute(r, 1));
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPx: { value: 600 }, uBox: { value: box }, uColor: { value: new THREE.Color('#bff6ff') }, ...MU },
    vertexShader: /* glsl */`attribute float aR; uniform float uTime, uPx, uBox, uBeat; uniform vec3 uColor; varying vec3 vC;
      void main(){ vec3 p = position + vec3(sin(uTime*0.3 + aR*20.), cos(uTime*0.25 + aR*33.), sin(uTime*0.2 + aR*50.)) * 1.5;
        p = mod(p - cameraPosition, uBox) - uBox*0.5 + cameraPosition;
        vec4 mv = viewMatrix*vec4(p,1.); float d = -mv.z;
        float fade = smoothstep(uBox*0.5, uBox*0.3, d) * smoothstep(1.5, 5., d);
        vC = mix(uColor, vec3(1.), aR*0.6) * fade * (0.35 + 0.5*uBeat*step(0.6, aR));
        gl_Position = projectionMatrix*mv; gl_PointSize = (0.08 + aR*0.16) * uPx / max(1., d); }`,
    fragmentShader: 'varying vec3 vC; void main(){ float r=length(gl_PointCoord*2.-1.); float a=smoothstep(1.,0.,r); gl_FragColor=vec4(vC*a*a,1.); }' });
  const p = new THREE.Points(g, m); p.frustumCulled = false; p.renderOrder = 3;
  return p;
}

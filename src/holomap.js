// Holographic globe map.
// Mini mode: a small globe in the corner (flat) or on the tube's dash (VR)
// showing the slides within ~250 m of you, turned so "ahead" is away from you.
// Expanded mode: a big globe with the whole park as you've unlocked it:
// ridden slides glow, unridden ones in visited levels are faint, secrets stay
// hidden until found, and unvisited levels are locked "?" orbs.
import * as THREE from 'three';
import { BEAT } from './music.js';

const KIND = { flow: [0.35, 0.92, 1.0], rush: [1.0, 0.55, 0.3], secret: [1.0, 0.45, 0.85] };
const PARK_R = 1500;           // radius of the ring the 5 levels sit on (map space)
const LEVEL_C = new THREE.Vector3(500, 300, 0);

function levelXform(id) {
  // pentagon like the Level Atlas world map: 1 at the top, clockwise
  const a = -Math.PI / 2 + (id - 1) * (Math.PI * 2 / 5);
  const m = new THREE.Matrix4();
  m.makeRotationY(-a - Math.PI / 2);
  m.setPosition(Math.cos(a) * PARK_R, 0, Math.sin(a) * PARK_R);
  return m.multiply(new THREE.Matrix4().makeTranslation(-LEVEL_C.x, -LEVEL_C.y, -LEVEL_C.z));
}

function labelSprite(text, color) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96;
  const x = c.getContext('2d');
  x.font = '700 54px "Lilita One", system-ui, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.shadowColor = color; x.shadowBlur = 18; x.fillStyle = color; x.fillText(text, 256, 50);
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending }));
  s.renderOrder = 1003;
  return s;
}

const LINE_VS = /* glsl */`
  attribute vec3 aColor; attribute float aState; attribute float aEdge;
  uniform mat4 uContent; uniform float uPt; uniform float uCur; uniform vec3 uOpts; uniform float uSel;
  varying vec3 vColor; varying float vState; varying vec3 vLocal; varying float vCur; varying float vOpt;
  void main(){
    vColor = aColor; vState = aState; vCur = abs(aEdge - uCur) < 0.5 ? 1. : 0.;
    vOpt = abs(aEdge - uSel) < 0.5 ? 2. : (abs(aEdge - uOpts.x) < 0.5 || abs(aEdge - uOpts.y) < 0.5 || abs(aEdge - uOpts.z) < 0.5) ? 1. : 0.;
    vec4 l = uContent * vec4(position, 1.); vLocal = l.xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    gl_PointSize = uPt * (vCur > .5 || vOpt > 1.5 ? 2. : 1.);
  }`;
const LINE_FS = /* glsl */`
  uniform float uTime, uOpen, uBeat;
  varying vec3 vColor; varying float vState; varying vec3 vLocal; varying float vCur; varying float vOpt;
  void main(){
    if (vState < 0.5 && vOpt < 0.5) discard;
    float r = length(vLocal);
    if (r > 0.97) discard;
    float edge = smoothstep(0.97, 0.75, r);
    float a = vState > 1.5 ? 0.95 : 0.22;
    float scan = 0.82 + 0.18 * sin(gl_FragCoord.y * 1.4 - uTime * 14.);
    vec3 c = vColor;
    if (vCur > 0.5) { c = mix(c, vec3(1.), 0.55); a = 1.; c *= 1.6 + 0.6 * sin(uTime * 8.); }
    // upcoming fork: every branch lights up, the one you're steering for burns white-gold
    if (vOpt > 1.5) { c = mix(c, vec3(1., .85, .4), 0.6); a = 1.; c *= 2.2 + 0.8 * sin(uTime * 12.); }
    else if (vOpt > 0.5) { a = max(a, 0.7); c *= 1.1 + 0.4 * sin(uTime * 5.); }
    gl_FragColor = vec4(c * a * scan * edge * GAIN * (1. + 0.45 * uBeat), 1.);
  }`;

export class HoloMap {
  constructor(park, save) {
    this.park = park; this.save = save;
    this.expanded = false; this.k = 0; // 0 mini .. 1 expanded
    this.spin = 0; this.tilt = 0.55; this.drag = null;
    // flat screens draw the map in its own pass after bloom, through a narrow
    // camera, so it stays round in the corner and isn't washed out
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.05, 20);
    this.root = new THREE.Group();          // placed in camera / rig space
    this.globe = new THREE.Group();         // unit sphere space
    this.root.add(this.globe);
    this.content = new THREE.Group();       // park space -> globe space
    this.content.matrixAutoUpdate = false;
    this.globe.add(this.content);
    this.uniforms = { uContent: { value: this.content.matrix }, uTime: { value: 0 }, uPt: { value: 2 }, uCur: { value: -1 }, uOpen: { value: 0 }, uOpts: { value: new THREE.Vector3(-9, -9, -9) }, uSel: { value: -9 }, uBeat: { value: 0 } };

    // shell: fresnel rim, lat/long grid and a scan sweep
    this.shell = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: { uTime: this.uniforms.uTime, uOpen: this.uniforms.uOpen },
      vertexShader: 'varying vec3 vN; varying vec3 vP; varying vec3 vV; void main(){ vP=position; vN=normalize(normalMatrix*normal); vec4 mv=modelViewMatrix*vec4(position,1.); vV=normalize(-mv.xyz); gl_Position=projectionMatrix*mv; }',
      fragmentShader: `uniform float uTime, uOpen; varying vec3 vN; varying vec3 vP; varying vec3 vV;
        void main(){
          float f = pow(max(1. - abs(dot(normalize(vN), vV)), 0.), 2.5);
          float lat = asin(clamp(vP.y, -1., 1.)), lon = atan(vP.z, vP.x);
          float g = max(smoothstep(0.96, 1., cos(lat * 18.)), smoothstep(0.97, 1., cos(lon * 12.))) * 0.35;
          float sweep = smoothstep(0.06, 0., abs(fract(vP.y * 0.5 + 0.5 - uTime * 0.25) - 0.5) - 0.44) * 0.4;
          float a = (f * 0.9 + g * (0.4 + f) + sweep * 0.5) * (gl_FrontFacing ? 1. : 0.35);
          gl_FragColor = vec4(vec3(0.3, 0.9, 1.) * a, 1.);
        }`,
    }));
    this.shell.renderOrder = 1000;
    // dark glass inside the globe so the lines read over a busy scene
    this.inner = new THREE.Mesh(new THREE.SphereGeometry(0.985, 40, 20), new THREE.MeshBasicMaterial({ color: 0x010812, transparent: true, opacity: 0.6, depthTest: false, depthWrite: false }));
    this.inner.renderOrder = 999;
    this.globe.add(this.inner);
    // veil that dims the world while the big map is open
    this.veil = new THREE.Mesh(new THREE.SphereGeometry(4, 16, 8), new THREE.MeshBasicMaterial({ color: 0x000208, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false }));
    this.veil.renderOrder = 998; this.veil.frustumCulled = false;
    this.globe.add(this.shell);
    // projector base ring
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.025, 6, 48), new THREE.MeshBasicMaterial({ color: 0x59eafa, transparent: true, opacity: 0.8, depthTest: false, blending: THREE.AdditiveBlending }));
    ring.rotation.x = Math.PI / 2; ring.position.y = -1.08; ring.scale.setScalar(0.8); ring.renderOrder = 1000;
    this.globe.add(ring);
    this.ring = ring;

    this.build();
    // you: a gold chevron pointing the way you're riding, with a beat ring
    {
      const sh = new THREE.Shape(); sh.moveTo(0, 0.11); sh.lineTo(0.07, -0.06); sh.lineTo(0, -0.025); sh.lineTo(-0.07, -0.06); sh.closePath();
      const mat = (c, o) => new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: o, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      this.meMark = new THREE.Group();
      this.meArrow = new THREE.Mesh(new THREE.ShapeGeometry(sh), mat(0xffd34a, 1));
      this.meGlow = new THREE.Mesh(new THREE.ShapeGeometry(sh), mat(0xffffff, 0.5)); this.meGlow.scale.setScalar(1.45); this.meGlow.position.z = -0.001;
      this.meRing = new THREE.Mesh(new THREE.RingGeometry(0.085, 0.1, 32), mat(0xffd34a, 0.8));
      for (const o of [this.meGlow, this.meArrow, this.meRing]) { o.renderOrder = 1004; o.frustumCulled = false; this.meMark.add(o); }
      this.meGlow.renderOrder = 1003;
      this.globe.add(this.meMark);
    }
    // markers: you (gold) and rivals
    this.markerGeo = new THREE.BufferGeometry();
    this.markerGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(4 * 3), 3));
    this.markerGeo.setAttribute('aColor', new THREE.Float32BufferAttribute([1, 0.8, 0.2, 1, 0.45, 0.75, 0.35, 0.92, 1, 0.7, 0.55, 1], 3));
    this.markers = new THREE.Points(this.markerGeo, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uContent: this.uniforms.uContent, uTime: this.uniforms.uTime, uPt: this.uniforms.uPt },
      vertexShader: `attribute vec3 aColor; uniform mat4 uContent; uniform float uPt, uTime; varying vec3 vC; varying float vR; varying float vMe;
        void main(){ vC=aColor; vMe = gl_VertexID == 0 ? 1. : 0.; vR = length((uContent*vec4(position,1.)).xyz);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
          gl_PointSize = uPt * (vMe > .5 ? 5. + 1.5*sin(uTime*6.) : 3.); }`,
      fragmentShader: `varying vec3 vC; varying float vR; varying float vMe;
        void main(){ if (vR > 0.97) discard; float d = length(gl_PointCoord - .5); if (d > .5) discard;
          float a = smoothstep(.5, .15, d); gl_FragColor = vec4(vC * a * (vMe > .5 ? 2.2 : 1.4), 1.); }`,
    }));
    this.markers.renderOrder = 1002; this.markers.frustumCulled = false;
    this.content.add(this.markers);
  }

  // one LineSegments + Points per level, in park space
  // glowing line + dot geometry for one level's slides, in park space
  lines(L, X, lit) {
    const pos = [], col = [], state = [], eid = [], ranges = [];
    L.edges.forEach((e, ei) => {
      const start = pos.length / 3;
      const v = new THREE.Vector3();
      const curve = new THREE.CatmullRomCurve3(e.points.map((q) => new THREE.Vector3(q[0], q[1], q[2])), false, 'centripetal');
      const sp = curve.getSpacedPoints(Math.max(2, Math.ceil(curve.getLength() / 4)));
      for (let i = 0; i < sp.length - 1; i++) for (const p of [sp[i], sp[i + 1]]) {
        v.copy(p).applyMatrix4(X);
        pos.push(v.x, v.y, v.z); col.push(...KIND[e.kind]); state.push(lit ? 2 : 0); eid.push(ei);
      }
      ranges.push([start, pos.length / 3]);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aState', new THREE.Float32BufferAttribute(state, 1));
    g.setAttribute('aEdge', new THREE.Float32BufferAttribute(eid, 1));
    const mat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.uniforms, vertexShader: LINE_VS, fragmentShader: LINE_FS });
    mat.defines = { GAIN: '0.9' };
    const dmat = mat.clone(); dmat.uniforms = this.uniforms; dmat.defines = { GAIN: '0.28' };
    const lines = new THREE.LineSegments(g, mat), dots = new THREE.Points(g, dmat);
    lines.renderOrder = dots.renderOrder = 1001; lines.frustumCulled = dots.frustumCulled = false;
    return { g, lines, dots, ranges };
  }
  // endless zones are generated, so they get their own lines while you're in one
  setZone(data) {
    if (this.zone) { this.content.remove(this.zone.lines, this.zone.dots); this.zone.g.dispose(); this.zone = null; }
    if (!data) return;
    const X = levelXform(data.id);
    this.zone = { X, ...this.lines(data, X, true), center: LEVEL_C.clone().applyMatrix4(X) };
    this.content.add(this.zone.lines, this.zone.dots);
  }

  build() {
    this.levels = {};
    for (const L of this.park.levels) {
      const X = levelXform(L.id);
      const pos = [], col = [], state = [], eid = [], ranges = [];
      L.edges.forEach((e, ei) => {
        const start = pos.length / 3;
        const v = new THREE.Vector3();
        // resample the slide every ~4 m so the dots read as a solid glowing line
        const curve = new THREE.CatmullRomCurve3(e.points.map((q) => new THREE.Vector3(q[0], q[1], q[2])), false, 'centripetal');
        const sp = curve.getSpacedPoints(Math.max(2, Math.ceil(curve.getLength() / 4)));
        for (let i = 0; i < sp.length - 1; i++) {
          for (const p of [sp[i], sp[i + 1]]) {
            v.copy(p).applyMatrix4(X);
            pos.push(v.x, v.y, v.z); col.push(...KIND[e.kind]); state.push(0); eid.push(ei);
          }
        }
        ranges.push([start, pos.length / 3]);
      });
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('aColor', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('aState', new THREE.Float32BufferAttribute(state, 1));
      g.setAttribute('aEdge', new THREE.Float32BufferAttribute(eid, 1));
      const mat = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: this.uniforms, vertexShader: LINE_VS, fragmentShader: LINE_FS });
      mat.defines = { GAIN: '0.9' };
      const dmat = mat.clone(); dmat.uniforms = this.uniforms; dmat.defines = { GAIN: '0.28' };
      const lines = new THREE.LineSegments(g, mat), dots = new THREE.Points(g, dmat);
      lines.renderOrder = dots.renderOrder = 1001; lines.frustumCulled = dots.frustumCulled = false;
      this.content.add(lines, dots);
      // locked orb + label
      const c = new THREE.Vector3().copy(LEVEL_C).applyMatrix4(X);
      const orb = new THREE.Mesh(new THREE.SphereGeometry(330, 16, 10), new THREE.MeshBasicMaterial({ color: 0x59eafa, wireframe: true, transparent: true, opacity: 0.12, depthTest: false, blending: THREE.AdditiveBlending }));
      orb.position.copy(c); orb.renderOrder = 1001;
      this.content.add(orb);
      const label = labelSprite(L.name, L.color), lock = labelSprite('? ? ?', '#7ff6ff');
      for (const s of [label, lock]) { s.position.copy(c).add(new THREE.Vector3(0, 420, 0)); s.scale.set(1400, 265, 1); this.content.add(s); }
      this.levels[L.id] = { X, g, lines, dots, ranges, orb, label, lock, center: c, nodes: Object.fromEntries(L.nodes.map((n) => [n.id, new THREE.Vector3(...n.p).applyMatrix4(X)])) };
    }
    // exit links between levels (arcs)
    const lp = [], ls = [];
    for (const L of this.park.levels) for (const n of L.nodes) if (n.to) {
      const a = this.levels[L.id].nodes[n.id], b = this.levels[n.to].nodes.A;
      const mid = a.clone().add(b).multiplyScalar(0.5); mid.y += 500;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const pts = curve.getPoints(24);
      for (let i = 0; i < pts.length - 1; i++) { lp.push(...pts[i].toArray(), ...pts[i + 1].toArray()); ls.push(L.id, L.id); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(lp, 3));
    g.setAttribute('aLevel', new THREE.Float32BufferAttribute(ls, 1));
    this.linkMat = new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending,
      uniforms: { uContent: this.uniforms.uContent, uTime: this.uniforms.uTime, uVis: { value: new Array(6).fill(0) } },
      vertexShader: `attribute float aLevel; uniform mat4 uContent; uniform float uVis[6]; varying float vV; varying vec3 vL; varying float vT;
        void main(){ vV = uVis[int(aLevel)]; vL = (uContent*vec4(position,1.)).xyz; vT = float(gl_VertexID);
          gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `uniform float uTime; varying float vV; varying vec3 vL; varying float vT;
        void main(){ if (vV < .5 || length(vL) > .97) discard;
          float dash = step(.5, fract(gl_FragCoord.x*.05 + gl_FragCoord.y*.05 - uTime*2.));
          gl_FragColor = vec4(vec3(1., .85, .4) * .55 * dash, 1.); }`,
    });
    this.links = new THREE.LineSegments(g, this.linkMat);
    this.links.renderOrder = 1001; this.links.frustumCulled = false;
    this.content.add(this.links);
  }

  // refresh unlock state from the save
  refresh() {
    const s = this.save;
    for (const L of this.park.levels) {
      const lv = this.levels[L.id], visited = !!s.visited?.[L.id];
      const st = lv.g.attributes.aState;
      L.edges.forEach((e, ei) => {
        const key = `${L.id}-${e.id}`;
        const ridden = !!s.ridden[key] || (e.kind === 'secret' && s.secrets[key]);
        const v = !visited ? 0 : ridden ? 2 : e.kind === 'secret' ? 0 : 1;
        const [a, b] = lv.ranges[ei];
        for (let i = a; i < b; i++) st.array[i] = v;
      });
      st.needsUpdate = true;
      lv.label.visible = visited; lv.lock.visible = !visited;
      lv.orb.material.opacity = visited ? 0.0 : 0.12;
      this.linkMat.uniforms.uVis.value[L.id] = visited ? 1 : 0;
    }
  }

  toggle(force) {
    this.expanded = force ?? !this.expanded;
    if (this.expanded) this.refresh();
    return this.expanded;
  }

  // place the globe: flat -> in camera space, VR -> on the rig (dashboard)
  attach(camera, rig, vr) {
    const parent = vr ? rig : this.scene;
    if (this.root.parent !== parent) { parent.add(this.root); parent.add(this.veil); }
    this.vr = vr;
    if (vr) this.veil.position.copy(camera.position); else this.veil.position.set(0, 0, 0);
    this.veil.visible = this.root.visible && this.k > 0.01;
  }

  // flat only: draw over the finished frame
  render(renderer) {
    if (this.vr || !this.root.visible) return;
    this.cam.aspect = innerWidth / innerHeight; this.cam.updateProjectionMatrix();
    const ac = renderer.autoClear;
    renderer.autoClear = false; renderer.clearDepth();
    renderer.render(this.scene, this.cam);
    renderer.autoClear = ac;
  }

  rotate(dx, dy) { this.spin += dx; this.tilt = Math.max(0.05, Math.min(1.3, this.tilt + dy)); }

  update(dt, S, rivals, camera) {
    const goal = this.expanded ? 1 : 0;
    this.k += (goal - this.k) * Math.min(1, dt * 6);
    const k = this.k, e = k * k * (3 - 2 * k);
    this.uniforms.uTime.value += dt;
    this.uniforms.uOpen.value = e;
    this.veil.material.opacity = 0.62 * e;
    this.inner.material.opacity = 0.5 + 0.35 * e;

    // ----- placement
    let miniPos, miniR, bigPos, bigR;
    if (this.vr) {
      miniPos = new THREE.Vector3(-0.3, -0.36, -0.62); miniR = 0.075;
      bigPos = new THREE.Vector3(0, -0.08, -0.8); bigR = 0.3;
    } else {
      const D = 1.2, halfH = Math.tan(this.cam.fov * Math.PI / 360) * D, halfW = halfH * camera.aspect;
      const px = (x, y) => new THREE.Vector3((x / innerWidth * 2 - 1) * halfW, -(y / innerHeight * 2 - 1) * halfH, -D);
      const rpx = Math.min(70, innerHeight * 0.1);
      // touch layouts keep the right side for thumb buttons: sit left of pause
      const mx = this.compact ? innerWidth - 100 - rpx : innerWidth - 34 - rpx, my = this.compact ? 20 + rpx : 84 + rpx;
      miniPos = px(mx, my); miniR = rpx / (innerHeight / 2) * halfH;
      bigPos = px(innerWidth / 2, innerHeight * 0.46); bigR = 0.66 * Math.min(halfH, halfW);
      this.screen = { x: mx, y: my, r: rpx };
    }
    this.root.position.lerpVectors(miniPos, bigPos, e);
    const R = miniR + (bigR - miniR) * e;
    this.root.scale.setScalar(R);
    this.pointScale = R;
    // globe faces the viewer, tilted so you look down onto it
    if (!this.expanded) this.spin *= Math.exp(-dt * 2);
    const tilt = 0.5 + (this.tilt - 0.5) * e;
    this.globe.rotation.set(tilt, 0, 0);
    this.ring.visible = true;

    // ----- content transform (park space -> unit globe)
    const lv = this.zone || this.levels[S.level.data.id];
    const me = new THREE.Vector3();
    const fr = S.edge.path;
    const k3 = Math.min(fr.n, Math.max(0, Math.round(Math.min(S.s, fr.len) / fr.step))) * 3;
    me.set(fr.pos[k3], fr.pos[k3 + 1], fr.pos[k3 + 2]).applyMatrix4(lv.X);
    const fwd = new THREE.Vector3(fr.tan[k3], 0, fr.tan[k3 + 2]).transformDirection(new THREE.Matrix4().extractRotation(lv.X));
    const heading = Math.atan2(fwd.x, -fwd.z);
    // mini: 260 m radius around you, ahead = away from viewer
    const sMini = 1 / 260, sBig = this.zone ? 1 / 620 : 1 / (PARK_R + 650);
    const s = Math.exp(Math.log(sMini) + (Math.log(sBig) - Math.log(sMini)) * e);
    const center = me.clone().lerp(this.zone ? this.zone.center : new THREE.Vector3(0, 300, 0), e);
    const yaw = heading * (1 - e) + (this.spin + this.uniforms.uTime.value * 0.08 * e) * e;
    const m = this.content.matrix;
    m.makeRotationY(yaw).multiply(new THREE.Matrix4().makeScale(s, s, s)).multiply(new THREE.Matrix4().makeTranslation(-center.x, -center.y, -center.z));
    this.content.matrixWorldNeedsUpdate = true;

    // which levels to draw: mini shows only where you are
    for (const L of this.park.levels) {
      const l = this.levels[L.id], here = L.id === S.level.data.id;
      const show = !this.zone && (here || e > 0.05);
      l.lines.visible = l.dots.visible = show;
      l.label.visible = !this.zone && e > 0.5 && !!this.save.visited?.[L.id];
      l.lock.visible = !this.zone && e > 0.5 && !this.save.visited?.[L.id];
      l.orb.visible = !this.zone && e > 0.05;
    }
    this.links.visible = !this.zone && e > 0.05;
    this.uniforms.uCur.value = S.edge.idx ?? -1;
    // point size in pixels, scaled with globe size on screen
    this.uniforms.uPt.value = this.vr ? 2.5 : Math.max(1.5, 2 + e * 1.5);

    // upcoming fork + beat
    const op = S.options || [];
    this.uniforms.uOpts.value.set(op[0]?.edge.idx ?? -9, op[1]?.edge.idx ?? -9, op[2]?.edge.idx ?? -9);
    this.uniforms.uSel.value = op.length ? (op[S.choice]?.edge.idx ?? -9) : -9;
    const beat = BEAT.pulse || 0;
    this.uniforms.uBeat.value = beat;
    this.ring.material.opacity = 0.55 + 0.45 * beat;
    this.ring.scale.setScalar(0.8 * (1 + 0.06 * beat));

    // you: chevron in globe space, flat on the map, nose along your heading
    {
      const g = me.clone().applyMatrix4(m);
      const ahead = new THREE.Vector3(fr.pos[k3] + fr.tan[k3] * 20, fr.pos[k3 + 1], fr.pos[k3 + 2] + fr.tan[k3 + 2] * 20).applyMatrix4(lv.X).applyMatrix4(m);
      const d = ahead.sub(g); d.y = 0;
      const inside = g.length() < 0.95;
      this.meMark.visible = inside && !S.auto;
      this.meMark.position.copy(g);
      this.meMark.rotation.set(0, Math.atan2(-d.x, -d.z), 0);
      this.meArrow.rotation.x = this.meGlow.rotation.x = -Math.PI * 0.3; this.meRing.rotation.x = -Math.PI / 2;
      const sc = 1.7 * (1 - e * 0.6) * (1 + 0.2 * beat);
      this.meMark.scale.setScalar(sc);
      this.meRing.scale.setScalar(1 + 0.9 * beat);
      this.meRing.material.opacity = 0.25 + 0.6 * beat;
    }

    // markers
    const a = this.markerGeo.attributes.position.array;
    me.toArray(a, 0);
    rivals.forEach((r, i) => {
      if (r.done || !r.edge) { a[(i + 1) * 3 + 1] = 1e9; return; }
      const p = r.edge.path, kk = Math.min(p.n, Math.max(0, Math.round(Math.min(r.s, p.len) / p.step))) * 3;
      new THREE.Vector3(p.pos[kk], p.pos[kk + 1], p.pos[kk + 2]).applyMatrix4(lv.X).toArray(a, (i + 1) * 3);
    });
    this.markerGeo.attributes.position.needsUpdate = true;
  }
}

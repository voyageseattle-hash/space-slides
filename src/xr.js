// VR: session, tracked controllers / hands, the in-headset menu and haptics.
//
// Controls (Quest Touch layout, any xr-standard controller works):
//   thumbstick left/right ... steer (either hand; head lean also steers)
//   right trigger / stick up . tuck (go faster)
//   left trigger / stick down  brake
//   right grip ............... water cannon (squeeze to fire)
//   left grip or X ........... slow-mo (hold)
//   A ........................ HYPE (or throw both hands up over your head)
//   B ........................ pause menu       Y .......... holo map
//   thumbstick click ......... recenter (re-zero lean and the seat)
// Menus: point and pull the trigger (or pinch with hand tracking); the
// thumbstick moves the highlight, A picks, B goes back.
//
// Everything hangs off the camera rig, so hands and panels ride with you.
import * as THREE from 'three';
import { XRControllerModelFactory } from 'three/examples/jsm/webxr/XRControllerModelFactory.js';
import { XRHandModelFactory } from 'three/examples/jsm/webxr/XRHandModelFactory.js';

const DEAD = 0.18;
const BTN = { trigger: 0, grip: 1, stick: 3, a: 4, b: 5 }; // xr-standard mapping

export class XRPlay {
  constructor({ renderer, rig, camera, S, input, hud, settings, persist, actions }) {
    Object.assign(this, { renderer, rig, camera, S, input, hud, settings, persist, actions });
    this.session = null;
    this.hands = [];
    this.prev = new Map(); // inputSource -> previous button state
    this.handsUpT = 0; this.headX0 = null; this.hintT = 0;
    this.menu = new VRMenu(this);
    this.ray = new THREE.Raycaster();
    renderer.xr.setFoveation(1); // fixed foveated rendering: big win on standalone headsets

    const ctrlFactory = new XRControllerModelFactory();
    const handFactory = new XRHandModelFactory();
    for (let i = 0; i < 2; i++) {
      const target = renderer.xr.getController(i);     // pointing ray space
      const grip = renderer.xr.getControllerGrip(i);   // where the controller sits in the hand
      const hand = renderer.xr.getHand(i);
      const model = ctrlFactory.createControllerModel(grip); // real model from the WebXR input profiles CDN
      const stand = makeStandIn(); // glowing stand-in until (or if) the real model loads
      grip.add(model, stand);
      hand.add(handFactory.createHandModel(hand, 'spheres'));
      const laser = makeLaser();
      target.add(laser);
      const h = { target, grip, hand, laser, model, stand, src: null, hover: null };
      target.addEventListener('connected', (e) => { h.src = e.data; laser.visible = false; });
      target.addEventListener('disconnected', () => { h.src = null; });
      target.addEventListener('select', () => this.menu.click(h)); // trigger or pinch
      rig.add(target, grip, hand);
      this.hands.push(h);
    }
  }

  get active() { return !!this.session; }

  async supported() {
    try { return !!navigator.xr && await navigator.xr.isSessionSupported('immersive-vr'); } catch { return false; }
  }

  async enter() {
    if (!navigator.xr || this.session) return false;
    const s = await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'hand-tracking'] });
    this.renderer.xr.setFramebufferScaleFactor(this.settings.vrRes || 1);
    await this.renderer.xr.setSession(s);
    this.session = s;
    // Quest: pick the highest refresh it offers up to 90 Hz (smoother = less sickness)
    const rates = s.supportedFrameRates;
    if (rates?.length && s.updateTargetFrameRate) s.updateTargetFrameRate(Math.max(...[...rates].filter((r) => r <= 90))).catch(() => {});
    s.addEventListener('end', () => { this.session = null; this.menu.hide(); this.actions.onExit(); });
    // system menu / headset off: pause the ride
    s.addEventListener('visibilitychange', () => { if (s.visibilityState !== 'visible') this.actions.blur(); });
    this.headX0 = null; this.hintT = 8;
    return true;
  }
  exit() { this.session?.end(); }
  recenter() { this.headX0 = null; this.menu.placeIn = 1; this.pulseAll(0.4, 60); }

  // haptics: same signature as pads.rumble so gameplay buzzes both
  rumble(strong, weak, ms) {
    if (!this.session || this.settings.rumble === false) return;
    const v = Math.min(1, Math.max(strong, weak * 0.7));
    if (v > 0.02) this.pulseAll(v, ms);
  }
  pulseAll(v, ms) { for (const h of this.hands) pulse(h.src, v, ms); }

  // per frame, before input.read()
  update(dt) {
    const xi = this.input.xr;
    this.S.xrCannonWas = xi.cannon; // main.js edge-detects the cannon
    Object.assign(xi, { steer: 0, tuck: 0, brake: 0, hype: 0, map: 0, tilt: 0, slow: 0, cannon: 0, reach: 0 });
    if (!this.session) return;
    const menuOn = this.menu.update(dt);
    let handsUp = 0;
    const head = this.camera.position;
    for (const h of this.hands) {
      const src = h.src, gp = src?.gamepad;
      h.laser.visible = menuOn && !!src;
      h.stand.visible = !!src && !src.hand && h.model.children.length === 0;
      // hands-up gesture uses grip pose or hand pose, whichever is tracked
      const p = (src?.hand ? h.hand : h.grip).position;
      if (src && p.y > head.y + 0.12) handsUp++;
      // reaching a hand out to the side, at shoulder height or above: high-five
      if (src && Math.abs(p.x - head.x) > 0.45 && p.y > head.y - 0.35) xi.reach = 1;
      if (!gp) continue;
      const b = gp.buttons, ax = gp.axes;
      const was = this.prev.get(src) || [];
      const hit = (i) => b[i]?.pressed && !was[i];
      this.prev.set(src, b.map((x) => x.pressed));
      const sx = ax[2] ?? ax[0] ?? 0, sy = ax[3] ?? ax[1] ?? 0;
      const right = src.handedness !== 'left';
      if (menuOn) { this.menu.pad(h, { sx, sy, a: hit(BTN.a), b: hit(BTN.b) }); continue; }
      if (Math.abs(sx) > DEAD && Math.abs(sx) > Math.abs(xi.steer)) xi.steer = Math.sign(sx) * (Math.abs(sx) - DEAD) / (1 - DEAD);
      if (sy < -0.4) xi.tuck = Math.max(xi.tuck, -sy);
      if (sy > 0.4) xi.brake = Math.max(xi.brake, sy);
      const trig = b[BTN.trigger]?.value || 0, grip = b[BTN.grip]?.value || 0;
      if (trig > 0.08) { if (right) xi.tuck = Math.max(xi.tuck, trig); else xi.brake = Math.max(xi.brake, trig); }
      if (grip > 0.5) { if (right) xi.cannon = 1; else xi.slow = 1; }
      if (b[BTN.a]?.pressed) { if (right) xi.hype = 1; else xi.slow = 1; }
      if (right && hit(BTN.b)) this.actions.pause();
      if (!right && b[BTN.b]?.pressed) xi.map = 1;
      if (hit(BTN.stick)) this.recenter();
      if (Math.abs(sy) > 0.3) xi.tilt = sy; // spins the open holo map
    }
    // throw both hands up like on a coaster: HYPE
    this.handsUpT = handsUp >= 2 ? this.handsUpT + dt : 0;
    if (this.handsUpT > 0.25 && !menuOn) xi.hype = 1;
    // head lean steering (relative to where you sat when the ride started)
    const hx = head.x;
    if (this.headX0 == null) this.headX0 = hx;
    this.headX0 += (hx - this.headX0) * Math.min(1, dt * 0.05); // slow drift back to centre
    const lean = (hx - this.headX0) / 0.15;
    if (!menuOn && Math.abs(lean) > 0.25 && Math.abs(lean) > Math.abs(xi.steer)) xi.steer = Math.max(-1, Math.min(1, lean));
    // first seconds of a ride: show the controls on the tube dash
    if (this.hintT > 0 && this.S.mode === 'ride' && !this.S.auto) {
      this.hintT -= dt;
      const step = Math.floor((8 - this.hintT) / 2);
      this.hud.popText = ['STICK = STEER  ·  LEAN TOO', 'R TRIGGER = TUCK  ·  L = BRAKE', 'R GRIP = WATER CANNON', 'L GRIP = SLOW-MO  ·  A = HYPE'][Math.min(3, step)];
      this.hud.popT = 0.5;
    }
  }
}

// --------------------------------------------------------------- in-headset menu
// A floating canvas panel. Shows on the title screen and when paused.
const PW = 1024, PH = 1024;
class VRMenu {
  constructor(xr) {
    this.xr = xr;
    this.cv = document.createElement('canvas'); this.cv.width = PW; this.cv.height = PH;
    this.tex = new THREE.CanvasTexture(this.cv);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 1.1), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false }));
    this.mesh.renderOrder = 1000; this.mesh.visible = false;
    this.cursor = new THREE.Mesh(new THREE.CircleGeometry(0.012, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, depthTest: false }));
    this.cursor.renderOrder = 1001; this.mesh.add(this.cursor); this.cursor.position.z = 0.002;
    xr.rig.add(this.mesh);
    this.items = []; this.focus = 0; this.page = 'main'; this.key = ''; this.moveT = 0; this.dirty = true;
  }
  hide() { this.mesh.visible = false; this.key = ''; }

  build() {
    const { S, actions, settings } = this.xr;
    const it = [];
    const add = (label, fn, opt = {}) => it.push({ label, fn, ...opt });
    if (this.page === 'controls') {
      this.title = 'VR CONTROLS';
      this.lines = ['Thumbstick: steer (or lean your head)', 'Right trigger / stick up: tuck, tap on the beat', 'Left trigger / stick down: brake', 'Right grip: water cannon / use power', 'Left grip or X: slow-mo (hold)', 'A: HYPE  (or throw both hands up!)', 'B: pause   ·   Y: holo map', 'Stick click: recenter'];
      add('Back', () => { this.page = 'main'; });
    } else if (S.mode === 'title') {
      this.title = 'SPACE SLIDES'; this.lines = ['Ride in VR'];
      add('Race ▶', () => actions.startRide(1), { big: true });
      for (const L of actions.levels()) add(`${L.id}  ${L.name}`, () => actions.startRide(L.id), { color: L.color, half: true });
      add('Endless ∞', () => actions.endless(), { big: true });
      add('VR controls', () => { this.page = 'controls'; }, { half: true });
      add(`Comfort vignette: ${settings.vrVignette === false ? 'off' : 'on'}`, () => { settings.vrVignette = settings.vrVignette === false; this.xr.persist(); }, { half: true });
      add('Exit VR', () => this.xr.exit());
    } else {
      this.title = 'PAUSED'; this.lines = [];
      add('Resume', () => actions.resume(), { big: true });
      add('Holo map', () => { actions.resume(); actions.toggleMap(); }, { half: true });
      add('Recenter', () => this.xr.recenter(), { half: true });
      add(`Comfort vignette: ${settings.vrVignette === false ? 'off' : 'on'}`, () => { settings.vrVignette = settings.vrVignette === false; this.xr.persist(); }, { half: true });
      add(`Camera roll: ${settings.roll}`, () => { settings.roll = settings.roll === 'full' ? 'gentle' : 'full'; this.xr.persist(); }, { half: true });
      add(`Sound: ${settings.muted ? 'off' : 'on'}`, () => actions.toggleMute(), { half: true });
      add('VR controls', () => { this.page = 'controls'; }, { half: true });
      add('Back to title', () => actions.quit(), { half: true });
      add('Exit VR', () => this.xr.exit());
    }
    // layout: full-width rows, "half" items pair up
    let y = 250 + this.lines.length * 46, col = 0;
    for (const t of it) {
      const h = t.big ? 96 : 78;
      if (t.half) { t.r = [60 + col * 462, y, 442, h]; col++; if (col === 2) { col = 0; y += h + 14; } }
      else { if (col) { col = 0; y += 78 + 14; } t.r = [60, y, PW - 120, h]; y += h + 14; }
    }
    this.items = it;
    this.focus = Math.min(this.focus, it.length - 1);
  }

  // place the panel in front of where you're looking (yaw only), once per opening
  place() {
    const cam = this.xr.camera;
    const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion); fwd.y = 0;
    if (fwd.lengthSq() < 1e-3) fwd.set(0, 0, -1);
    fwd.normalize();
    // all in rig space (the rig rolls with the slide; the panel rolls with it)
    this.mesh.position.copy(cam.position).addScaledVector(fwd, 1.25); this.mesh.position.y += 0.02;
    this.mesh.rotation.set(-0.1, Math.atan2(-fwd.x, -fwd.z), 0, 'YXZ');
  }

  update(dt) {
    const S = this.xr.S;
    const want = S.mode === 'title' || S.mode === 'paused';
    if (!want) { if (this.mesh.visible) this.hide(); this.page = 'main'; return false; }
    // wait two frames after opening so the headset pose has reached the camera
    if (!this.mesh.visible) { this.mesh.visible = true; this.placeIn = 2; this.focus = 0; }
    if (this.placeIn > 0 && --this.placeIn === 0) this.place();
    const key = `${S.mode}|${this.page}|${JSON.stringify(this.xr.settings)}`;
    if (key !== this.key) { this.key = key; this.build(); this.dirty = true; }
    // laser hover
    this.cursor.visible = false;
    for (const h of this.xr.hands) {
      h.hover = null;
      if (!h.src) continue;
      const hit = this.cast(h);
      if (!hit) { h.laser.scale.z = 1; continue; }
      h.laser.scale.z = hit.distance;
      this.cursor.visible = true; this.cursor.position.set(hit.point.x, hit.point.y, 0.002);
      const i = this.at(hit.uv);
      h.hover = i;
      if (i >= 0 && i !== this.focus) { this.focus = i; this.dirty = true; pulse(h.src, 0.15, 15); }
    }
    this.moveT -= dt;
    if (this.dirty) this.draw();
    return true;
  }
  cast(h) {
    const ray = this.xr.ray, t = h.target;
    t.updateWorldMatrix(true, false);
    ray.ray.origin.setFromMatrixPosition(t.matrixWorld);
    ray.ray.direction.set(0, 0, -1).transformDirection(t.matrixWorld);
    const hit = ray.intersectObject(this.mesh, false)[0];
    if (!hit) return null;
    hit.point = this.mesh.worldToLocal(hit.point.clone());
    return hit;
  }
  at(uv) {
    const x = uv.x * PW, y = (1 - uv.y) * PH;
    return this.items.findIndex((t) => x >= t.r[0] && x <= t.r[0] + t.r[2] && y >= t.r[1] && y <= t.r[1] + t.r[3]);
  }
  click(h) {
    if (!this.mesh.visible) return;
    const i = h.hover ?? -1;
    if (i >= 0) this.choose(i, h.src);
  }
  choose(i, src) {
    const t = this.items[i]; if (!t) return;
    pulse(src, 0.4, 40);
    this.key = ''; // rebuild after the action
    t.fn();
  }
  pad(h, { sx, sy, a, b }) {
    if (a) this.choose(this.focus, h.src);
    if (b) { if (this.page !== 'main') { this.page = 'main'; this.key = ''; } else if (this.xr.S.mode === 'paused') this.xr.actions.resume(); }
    const d = Math.abs(sy) > 0.6 ? Math.sign(sy) : Math.abs(sx) > 0.6 ? Math.sign(sx) : 0;
    if (d && this.moveT <= 0) {
      this.focus = (this.focus + d + this.items.length) % this.items.length;
      this.moveT = 0.22; this.dirty = true; pulse(h.src, 0.12, 15);
    }
    if (!d) this.moveT = 0;
  }

  draw() {
    this.dirty = false;
    const c = this.cv.getContext('2d');
    c.clearRect(0, 0, PW, PH);
    const last = this.items[this.items.length - 1];
    const bottom = last ? last.r[1] + last.r[3] + 50 : PH;
    c.fillStyle = 'rgba(6,12,30,0.86)'; c.beginPath(); c.roundRect(10, 10, PW - 20, Math.min(PH - 20, bottom), 48); c.fill();
    c.strokeStyle = 'rgba(127,246,255,0.5)'; c.lineWidth = 4; c.stroke();
    c.textAlign = 'center'; c.fillStyle = '#7ff6ff'; c.font = '900 italic 96px system-ui';
    c.fillText(this.title, PW / 2, 150);
    c.fillStyle = '#dfe8ff'; c.font = '36px system-ui';
    this.lines.forEach((l, i) => c.fillText(l, PW / 2, 220 + i * 46));
    this.items.forEach((t, i) => {
      const [x, y, w, h] = t.r, on = i === this.focus;
      c.fillStyle = on ? (t.color || '#ffd05e') : 'rgba(255,255,255,0.1)';
      c.beginPath(); c.roundRect(x, y, w, h, 24); c.fill();
      if (t.color && !on) { c.fillStyle = t.color; c.fillRect(x, y + 14, 10, h - 28); }
      c.fillStyle = on ? '#071526' : '#fff';
      c.font = `${t.big ? '800 52px' : 'bold 38px'} system-ui`;
      c.fillText(t.label, x + w / 2, y + h / 2 + (t.big ? 18 : 13));
    });
    this.tex.needsUpdate = true;
  }
}

function makeStandIn() {
  const g = new THREE.Group();
  const m = new THREE.MeshBasicMaterial({ color: 0x1a2a44 });
  const glow = new THREE.MeshBasicMaterial({ color: 0x7ff6ff });
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.11, 12), m);
  body.rotation.x = Math.PI / 2 - 0.5; body.position.set(0, -0.01, 0.03);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.04, 0.006, 8, 24), glow);
  ring.rotation.x = Math.PI / 2 - 0.9; ring.position.set(0, 0.02, -0.02);
  g.add(body, ring); g.visible = false;
  return g;
}

function makeLaser() {
  const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -1)]);
  const l = new THREE.Line(g, new THREE.LineBasicMaterial({ color: 0x7ff6ff, transparent: true, opacity: 0.8, depthTest: false }));
  l.scale.z = 3; l.renderOrder = 1002; l.visible = false;
  return l;
}

function pulse(src, v, ms) {
  const act = src?.gamepad?.hapticActuators?.[0];
  if (act?.pulse) act.pulse(v, ms).catch?.(() => {});
  else if (act?.playEffect) act.playEffect('dual-rumble', { duration: ms, strongMagnitude: v, weakMagnitude: v }).catch?.(() => {});
}

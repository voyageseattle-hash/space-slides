// A creature that sweeps over the arc of a big launch.
// It shows up far off to one side while the launch swell builds, crosses
// high above the middle of the flight, and peels away before the catch, so
// it frames the jump without ever covering the hoops or the catch tube.
import * as THREE from 'three';
import { skinMaterial, mantaGeometry } from './livingsky.js';

const WD = 74, LEN = 66, LIFT = 36, SWEEP = 210, AHEAD = 85;
const ss = THREE.MathUtils.smoothstep;

export class Flyby {
  constructor(scene) {
    this.scene = scene; this.mesh = null; this.on = false;
    this.anchor = new THREE.Vector3(); this.goal = new THREE.Vector3();
    this.side = new THREE.Vector3(); this.up = new THREE.Vector3(0, 1, 0); this.fwd = new THREE.Vector3();
    this.w = 0; this.cueT = 0; this.sign = 1; this.fade = 0; this.t = 0;
    this._a = new THREE.Vector3(); this._b = new THREE.Vector3();
  }
  _ensure(pal) {
    if (!this.mesh) {
      const m = skinMaterial(pal.c3, pal.alt, { L: new THREE.Vector3(0.3, 1, 0.2).normalize(), mode: 2, amp: 9, k: 2.6, w: WD / 2, par: 0.01, key: 0.3, neb: 0.6, style: 2, vein: 0.12, rim: 0.8 });
      this.mesh = new THREE.Mesh(mantaGeometry(WD, LEN), m);
      this.mesh.frustumCulled = false; this.mesh.renderOrder = -2;
      this.scene.add(this.mesh);
    } else {
      this.mesh.material.uniforms.uA.value.set(pal.c3); this.mesh.material.uniforms.uB.value.set(pal.alt);
    }
  }
  // the swell has started: P0/P1 are the ends of the jump, U the tube's up there, tt seconds to liftoff
  cue(pal, P0, P1, U, tt) {
    this._ensure(pal);
    this.fwd.copy(P1).sub(P0); const chord = this.fwd.length(); this.fwd.normalize();
    this.up.copy(U).addScaledVector(this.fwd, -U.dot(this.fwd)).normalize();
    this.side.crossVectors(this.fwd, this.up).normalize();
    this.anchor.copy(P0).lerp(P1, 0.5).addScaledVector(this.up, chord * 0.18);
    this.goal.copy(this.anchor);
    this.sign = Math.random() < 0.5 ? -1 : 1;
    this.cueT = Math.max(0.5, tt); this.w = -1; this.on = true; this.fade = 0;
    this.mesh.visible = true;
  }
  // liftoff: aim at the real apex of the arc
  start(f, point) {
    if (!this.mesh) return;
    if (!this.on) { this.on = true; this.w = 0; this.fade = 0; this.mesh.visible = true; this.sign = Math.random() < 0.5 ? -1 : 1; }
    point(0.5, this.goal);
    const t = this._a; point(0.48, this._b); point(0.52, t); this.fwd.copy(t).sub(this._b).normalize();
    this.up.copy(f.U0).lerp(f.U1, 0.5); this.up.addScaledVector(this.fwd, -this.up.dot(this.fwd)).normalize();
    this.side.crossVectors(this.fwd, this.up).normalize();
  }
  release() { this.flying = false; }
  hide() { this.on = false; if (this.mesh) this.mesh.visible = false; }
  _pos(w, out) {
    // w: -1 (cue) .. 0 (liftoff) .. 1 (catch) .. 1.4 (gone)
    const x = w < 0 ? -1.6 + 0.6 * (w + 1) : w < 1 ? -1 + 2 * ss(w, 0.12, 0.88) : 1 + 1.5 * (w - 1);
    const lift = LIFT + (w < 0 ? -w * 40 : 0) + (w > 1 ? (w - 1) * 90 : 0) + 10 * Math.sin(w * Math.PI);
    const ahead = AHEAD + (w < 0 ? 140 * -w : (0.5 - Math.min(1, w)) * 30);   // crosses ahead of the rider, where the chase camera looks
    return out.copy(this.anchor).addScaledVector(this.side, x * SWEEP * this.sign).addScaledVector(this.up, lift).addScaledVector(this.fwd, ahead);
  }
  // u: flight progress while in the air, else null
  update(dt, t, u) {
    if (!this.on || !this.mesh) return;
    this.anchor.lerp(this.goal, Math.min(1, dt * 2));
    if (u != null) this.w = Math.max(this.w, u);
    else if (this.w < 0) this.w = Math.min(0, this.w + dt / this.cueT);
    else this.w += dt * 0.4;                                // after the catch it keeps going and climbs away
    if (this.w > 1.6) { this.hide(); return; }
    this._pos(this.w, this._a); this._pos(this.w + 0.02, this._b);
    this.mesh.position.copy(this._a);
    this.mesh.up.copy(this.up); this.mesh.lookAt(this._b);
    // bank into the turn of the sweep
    this.mesh.rotateZ(-0.35 * this.sign * Math.cos(Math.PI * Math.min(1, Math.max(0, this.w))));
    const k = this.w < 0 ? 0.5 + 0.5 * (this.w + 1) : this.w < 1 ? 1 : Math.max(0, 1 - (this.w - 1) / 0.6);
    this.mesh.scale.setScalar(0.25 + 0.75 * k);
    const U = this.mesh.material.uniforms;
    U.uTime.value = t; U.uSwim.value = t * 2.2;
    U.uNear.value = this.w >= 0 && this.w < 1 ? 0.5 + 0.5 * Math.sin(Math.PI * this.w) : 0.25 * k;
  }
}

// The Gauntlet: an obstacle course for one inflatable, part pinball table,
// part marble run. This file is where everything is and how it moves; it has
// no drawing in it. Obstacles run on the beat (`b` = beats since the track
// started), so their timing can be heard as well as seen.
//
// Three straight legs form a U. Each leg has its own frame: f metres forward,
// s metres to the right, y up.
import * as THREE from 'three';

export const RAD = 1.15;                            // riders are spheres to the physics
export const GRAV = 40, HOP = 15, SPEED = 14;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

class Leg {
  constructor(i, origin, fwd, dist) {
    this.i = i; this.fwd = fwd; this.right = V().crossVectors(fwd, V(0, 1, 0)); this.dist = dist;
    this.m = new THREE.Matrix4().makeBasis(this.right, V(0, 1, 0), fwd.clone().negate()).setPosition(origin);
    this.inv = this.m.clone().invert(); this.yaw = Math.atan2(-fwd.x, -fwd.z);
  }
  at(f, s = 0, y = 0, out = V()) { return out.set(s, y, -f).applyMatrix4(this.m); }
  local(p, out = V()) { out.copy(p).applyMatrix4(this.inv); return out.set(-out.z, out.x, out.y); }   // -> (f, s, y)
}
export const LEGS = [
  new Leg(0, V(0, 0, 0), V(0, 0, -1), 0),
  new Leg(1, V(0, 14, -231), V(1, 0, 0), 231),
  new Leg(2, V(97, -6, -231), V(0, 0, 1), 328),
];
export const FINISH = { leg: 2, f: 205, y: -17 };
export const TOTAL = LEGS[2].dist + FINISH.f;

// name, checkpoint (leg, f, y), height that counts as in the water, star time
export const SECTIONS = [
  { name: 'Stepping Stars', leg: 0, f: 3, y: 0, kill: -10, par: 9, hint: 'Hop from pad to pad. Hold to hop higher' },
  { name: 'The Spinner', leg: 0, f: 68, y: 0, kill: -10, par: 7, hint: 'Hop over the spinning bars' },
  { name: 'The Plunger', leg: 0, f: 109, y: 0, kill: -10, par: 5, hint: 'Sit on the spring plate and wait for the beat' },
  { name: 'Pinball Table', leg: 0, f: 145, y: 25, kill: 3, par: 11, hint: 'Pick a flipper at the bottom and let it throw you' },
  { name: 'Seesaws', leg: 1, f: 0, y: 14, kill: 3, par: 9, hint: 'They tip under you. Keep moving' },
  { name: 'The Funnel', leg: 1, f: 71, y: 14, kill: -17, par: 6, hint: 'Hop in, swirl round and drop through the middle' },
  { name: 'Rolling Drums', leg: 2, f: 0, y: -6, kill: -17, par: 7, hint: 'Drive against the roll to stay on top' },
  { name: 'Hammer Alley', leg: 2, f: 53, y: -6, kill: -17, par: 9, hint: 'Stop between the hammers and wait for a gap' },
  { name: 'The Last Chute', leg: 2, f: 107, y: -6, kill: -35, par: 8, hint: 'Ride it down and fly through the ring' },
];
for (const c of SECTIONS) c.dist = LEGS[c.leg].dist + c.f;

// ---------------------------------------------------------------- shapes
// Colliders carry a rigid matrix. query() gives the distance from a point to
// the surface and the way out; contact velocity comes from how the matrix
// moved this step, so belts, drums and tilting planks all carry riders.
const _q = V();
export function query(c, p, n) {
  _q.copy(p).applyMatrix4(c.inv);
  let d;
  if (c.type === 'box') {
    const ax = Math.abs(_q.x) - c.hx, ay = Math.abs(_q.y) - c.hy, az = Math.abs(_q.z) - c.hz;
    if (ax <= 0 && ay <= 0 && az <= 0) {
      d = Math.max(ax, ay, az);
      if (d === ay) n.set(0, Math.sign(_q.y) || 1, 0); else if (d === ax) n.set(Math.sign(_q.x) || 1, 0, 0); else n.set(0, 0, Math.sign(_q.z) || 1);
    } else {
      n.set(Math.max(ax, 0) * Math.sign(_q.x), Math.max(ay, 0) * Math.sign(_q.y), Math.max(az, 0) * Math.sign(_q.z)); d = n.length(); n.divideScalar(d);
    }
  } else if (c.type === 'cyl') {
    const r = Math.hypot(_q.x, _q.z) || 1e-6, dr = r - c.r, dy = Math.abs(_q.y) - c.h, sy = Math.sign(_q.y) || 1;
    if (dr <= 0 && dy <= 0) { d = Math.max(dr, dy); if (d === dy) n.set(0, sy, 0); else n.set(_q.x / r, 0, _q.z / r); }
    else { const a = Math.max(dr, 0), b = Math.max(dy, 0); d = Math.hypot(a, b); n.set(_q.x / r * a, sy * b, _q.z / r * a).divideScalar(d); }
  } else if (c.type === 'cap') {                    // a rounded bar along local x
    n.copy(_q); n.x -= Math.max(-c.hl, Math.min(c.hl, _q.x)); d = n.length() || 1e-6; n.divideScalar(d); d -= c.r;
  } else {                                          // funnel, inside face only
    const r = Math.hypot(_q.x, _q.z) || 1e-6;
    if (r < c.r0 || r > c.r1) return 1e3;
    const k = c.k, w = Math.sqrt(1 + k * k); d = (_q.y - (r - c.r0) * k) / w;
    if (d < -2.5) return 1e3;
    n.set(-k * _q.x / r, 1, -k * _q.z / r).divideScalar(w);
  }
  n.transformDirection(c.m);
  return d;
}
const _a = V(), _b = V();
export function surfaceVel(c, p, n, d, h, out) {
  if (!c.anim) return out.set(0, 0, 0);
  _a.copy(p).addScaledVector(n, -d); _b.copy(_a).applyMatrix4(c.inv).applyMatrix4(c.prev);
  return out.subVectors(_a, _b).divideScalar(h).clampLength(0, 26);
}
const E = new THREE.Euler(), M = new THREE.Matrix4();
export function place(c) {                          // local pose -> world matrix
  M.makeRotationFromEuler(E.set(c.rx, c.ry, c.rz, 'YXZ')).setPosition(c.s, c.y, -c.f);
  c.m.multiplyMatrices(LEGS[c.leg].m, M); c.inv.copy(c.m).invert();
}

// ---------------------------------------------------------------- the course
export function buildRun() {
  const cols = [];
  const add = (type, leg, f, s, y, o) => {
    const c = { type, leg, f, s, y, rx: 0, ry: 0, rz: 0, kind: 'floor', m: new THREE.Matrix4(), inv: new THREE.Matrix4(), prev: new THREE.Matrix4(), hitT: 0, ...o };
    c.br = type === 'box' ? Math.hypot(c.hx, c.hy, c.hz) : type === 'cyl' ? Math.hypot(c.r, c.h) : type === 'cap' ? c.hl + c.r : c.r1 + 10;
    place(c); c.prev.copy(c.m); cols.push(c); return c;
  };
  // boxes are given by their top surface
  const deck = (leg, f0, f1, w, y, o = {}) => add('box', leg, (f0 + f1) / 2, o.s || 0, y - 0.8, { hx: w / 2, hy: 0.8, hz: (f1 - f0) / 2, look: 'deck', ...o, s: o.s || 0 });
  const ramp = (leg, f0, y0, f1, y1, w, o = {}) => {
    const a = Math.atan2(y1 - y0, f1 - f0), L = Math.hypot(f1 - f0, y1 - y0);
    return add('box', leg, (f0 + f1) / 2 + Math.sin(a) * 0.8, o.s || 0, (y0 + y1) / 2 - Math.cos(a) * 0.8, { hx: w / 2, hy: 0.8, hz: L / 2, rx: a, look: 'deck', ...o });
  };
  const cap = (leg, f, s, y, hl, r, o) => add('cap', leg, f, s, y, { hl, r, ...o });
  const bumper = (leg, f, s, y, o = {}) => add('cyl', leg, f, s, y + 1.3, { r: 2.1, h: 1.4, kind: 'bumper', look: 'bumper', ...o });

  // 0: stepping stars
  deck(0, -10, 12, 18, 0, { cp: 0, col: '#ff4fa6' });
  deck(0, 16, 24, 8, 0, { col: '#7a4dff' });
  deck(0, 28, 36, 8, 0, { s: 4, col: '#1fa8ff', anim: (c, b) => { c.y = -0.8 + 0.7 * Math.sin(b * Math.PI / 4); } });
  deck(0, 40, 48, 8, 0, { s: 0, col: '#7a4dff', anim: (c, b) => { c.s = 5 * Math.sin(b * Math.PI / 8); } });
  deck(0, 52, 60, 8, 0, { s: -1, col: '#1fa8ff', anim: (c, b) => { c.s = -5 * Math.sin(b * Math.PI / 8 + 0.8); } });
  // 1: the spinner
  deck(0, 64, 74, 12, 0, { cp: 1, col: '#ff4fa6' });
  add('cyl', 0, 90, 0, -0.8, { r: 14, h: 0.8, look: 'disc', col: '#2b3fd6' });
  bumper(0, 90, 0, 0, { r: 2.5 });
  const spin = (turn, a0) => (c, b) => { c.ry = a0 + b * 2 * Math.PI / turn; };
  cap(0, 90, 0, 1.0, 13.4, 0.55, { kind: 'hazard', look: 'bar', turn: 20, a0: 0.4, anim: spin(20, 0.4) });
  cap(0, 90, 0, 1.0, 9.5, 0.55, { kind: 'hazard', look: 'bar', turn: -28, a0: 1.7, anim: spin(-28, 1.7) });
  // 2: the plunger
  deck(0, 107, 119, 12, 0, { cp: 2, col: '#ff4fa6' });
  const plunger = add('cyl', 0, 115, 0, 0.1, { r: 3.1, h: 0.25, kind: 'thrower', look: 'plunger', every: 8, off: 0, to: [0, 146, 0, 26], T: 1.95, keep: 0 });
  // 3: the pinball table, sloping away from you
  const ty = (f) => 26 - (f - 139) * 12 / 66;
  ramp(0, 139, 26, 205, 14, 34, { cp: 3, look: 'table', col: '#1c2fb8', grip: 0.45 });
  for (const k of [-1, 1]) {
    ramp(0, 139, 27.6, 205, 15.6, 1.2, { s: 17.4 * k, kind: 'wall', look: 'rail', col: '#ff4fa6' });
    // slingshots funnel you towards the flippers
    add('cap', 0, 191, 14.2 * k, ty(191) + 1, { hl: 6.5, r: 0.8, ry: Math.PI / 2 + 0.5 * k, kind: 'bumper', look: 'sling' });
    // flippers: rest flat over the drop, then throw you across
    add('box', 0, 209, 6.6 * k, 13.4, { hx: 3.4, hy: 0.5, hz: 4.2, kind: 'thrower', look: 'flipper', every: 4, off: k > 0 ? 2 : 0, to: [0, 231, 0, 14], T: 1.25, keep: 0.4, side: k });
  }
  for (const [f, s] of [[157, 0], [164, -8.5], [164, 8.5], [172, 0], [180, -7], [180, 7], [190, 0]]) bumper(0, f, s, ty(f));
  // 4: seesaws
  deck(1, -9, 9, 18, 0, { cp: 4, col: '#ff4fa6' });
  const tip = { anim: (c, b, h, rs) => tilt(c, h, rs), t: 0, tv: 0, load: 0, look: 'plank' };
  deck(1, 12.5, 27.5, 9, 0, { ...tip, axis: 'x', col: '#7a4dff' });
  deck(1, 31, 46, 9, 0, { ...tip, axis: 'x', col: '#1fa8ff' });
  deck(1, 49.5, 63.5, 11, 0, { ...tip, axis: 'z', col: '#7a4dff' });
  // 5: the funnel
  deck(1, 67, 77, 14, 0, { cp: 5, col: '#ff4fa6' });
  const cone = add('cone', 1, 97, 0, -12, { r0: 3.3, r1: 17, k: 10 / 13.7, look: 'funnel', slip: true, swirl: 11 });
  // 6: rolling drums
  deck(2, -9, 8, 18, 0, { cp: 6, col: '#ff4fa6' });
  add('cap', 2, 19, 0, -4, { hl: 4.4, r: 4, ry: Math.PI / 2, look: 'drum', anim: (c, b) => { c.rx = b * 0.62; } });
  add('cap', 2, 36.6, 0, -4, { hl: 4.4, r: 4, ry: Math.PI / 2, look: 'drum', anim: (c, b) => { c.rx = -b * 0.75; } });
  // 7: hammer alley
  deck(2, 48, 57, 12, 0, { cp: 7, col: '#ff4fa6' });
  deck(2, 57, 101, 6.4, 0, { col: '#2b3fd6', look: 'alley' });
  const hammers = [66, 75, 84, 93].map((f, i) => cap(2, f, 0, 2, 0.9, 1.45, { kind: 'hazard', look: 'hammer', hang: 11.6, i,
    anim: (c, b) => { const a = hammerA(b, i); c.s = Math.sin(a) * 10; c.y = 11.6 - Math.cos(a) * 10; c.rz = a; } }));
  // 8: the last chute
  deck(2, 101, 113, 12, 0, { cp: 8, col: '#ff4fa6' });
  ramp(2, 113, 0, 183, -20, 14, { look: 'chute', col: '#1fa8ff', slip: true });
  ramp(2, 183, -20, 194, -17, 14, { look: 'chute', col: '#ffb347', slip: true });
  for (const k of [-1, 1]) { ramp(2, 113, 1.4, 183, -18.6, 1, { s: 7.4 * k, kind: 'wall', look: 'rail', col: '#ff4fa6' }); ramp(2, 183, -18.6, 194, -15.6, 1, { s: 7.4 * k, kind: 'wall', look: 'rail', col: '#ff4fa6' }); }
  const cy = (f) => -(f - 113) * 20 / 70;
  for (const [f, s] of [[131, -3.2], [143, 3.4], [155, -0.4], [168, -4], [168, 4]]) bumper(2, f, s, cy(f), { r: 1.3 });

  // ---- things to collect and pass through: [leg, f, s, y]
  const gold = [];
  const line = (leg, f0, f1, n, s, y) => { for (let i = 0; i < n; i++) { const k = n > 1 ? i / (n - 1) : 0, f = f0 + (f1 - f0) * k; gold.push([leg, f, typeof s === 'function' ? s(k) : s, (typeof y === 'function' ? y(k, f) : y) + 1.3]); } };
  const arc = (h) => (k) => h * 4 * k * (1 - k);
  line(0, 12, 17, 4, 0, arc(2.4)); line(0, 24, 29, 4, (k) => 3 * k, arc(2.4)); line(0, 60, 65, 4, 0, arc(2.4));
  line(0, 80, 100, 9, (k) => 8.5 * Math.sin(k * Math.PI), 0);
  line(0, 150, 200, 11, (k) => -4.5 - 2 * k, (k, f) => ty(f)); line(0, 150, 200, 11, (k) => 4.5 + 2 * k, (k, f) => ty(f));
  line(1, 14, 26, 5, 0, 0.6); line(1, 33, 45, 5, 0, 0.6); line(1, 51, 62, 5, (k) => 3.5 * Math.cos(k * 6), 0.6);
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2; gold.push([1, 97 + Math.cos(a) * 11, Math.sin(a) * 11, -12 + 7.7 * 10 / 13.7 + 1.3]); }
  line(2, 13, 25, 5, 0, 0); line(2, 31, 43, 5, 0, 0); for (const f of [61.5, 70.5, 79.5, 88.5]) line(2, f, f, 1, 0, 0);
  line(2, 118, 180, 14, (k) => 4.4 * Math.sin(k * 11), (k, f) => cy(f));
  const orbs = [[0, 56, 0, 0], [0, 111, -4, 0], [0, 111, 4, 0], [0, 173, -13, ty(173)], [0, 173, 13, ty(173)], [1, 4, -6, 0], [1, 4, 6, 0], [2, 2, -5, 0], [2, 2, 5, 0], [2, 105, -4, 0], [2, 105, 4, 0]];
  const boosts = [[2, 124, 3, cy(124)], [2, 149, 4, cy(149)], [2, 161, 0, cy(161)], [2, 178, 0, cy(178)], [0, 153, -11, ty(153)], [0, 153, 11, ty(153)]];
  // rings stand on the arcs the throwers send you along
  const hoops = [{ thrower: plunger, k: 0.42 }, { thrower: plunger, k: 0.72 }, { leg: FINISH.leg, f: FINISH.f, y: FINISH.y, finish: true }];

  return { cols, cone, plunger, hammers, gold, orbs, boosts, hoops, bars: cols.filter((c) => c.look === 'bar'), throwers: cols.filter((c) => c.kind === 'thrower'), waypoints: route() };
}
const hammerA = (b, i) => 1.05 * Math.cos(Math.PI * b / 4 + i * 1.7);
// planks lean towards whoever is on them and spring back
function tilt(c, h) {
  c.tv += (c.load * 0.32 - c.t * 6 - c.tv * 2.6) * h; c.load = 0;
  c.t = Math.max(-0.3, Math.min(0.3, c.t + c.tv * h)); if (Math.abs(c.t) >= 0.3) c.tv = 0;
  if (c.axis === 'x') c.rx = c.t; else c.rz = -c.t;
}
// the throw that carries a rider from where they sit to a landing spot
export function throwVel(c, p, out, keepS = 0) {
  const [leg, f, s, y] = c.to, to = LEGS[leg].at(f, s + keepS * c.keep, y + RAD), T = c.T;
  out.subVectors(to, p).divideScalar(T); out.y = (to.y - p.y) / T + GRAV * T / 2; return out;
}

// ---------------------------------------------------------------- the line rivals take
// Each stop: where to go (leg, f, s), whether to hop from there and where that
// hop should land, and an optional check that it's safe to go.
function route() {
  const w = [], go = (sec, leg, f, s = 0, o = {}) => w.push({ sec, leg, f, s, ...o });
  const st = (i) => (b) => (i ? -5 * Math.sin(b * Math.PI / 8 + 0.8) : 5 * Math.sin(b * Math.PI / 8));
  go(0, 0, 10.8, 0, { hop: [20, 0] }); go(0, 0, 22.6, 1, { hop: [32, 4] }); go(0, 0, 34.6, 3, { hop: [44, st(0)] });
  go(0, 0, 46.6, st(0), { hop: [56, st(1)] }); go(0, 0, 58.6, st(1), { hop: [67.5, 0] });
  go(1, 0, 72.8, 0, { hop: [80, 0] }); go(1, 0, 90, 8, { wide: 4 }); go(1, 0, 102.4, 0, { hop: [109.5, 0] });
  go(2, 0, 115, 0, { thrown: true });
  go(3, 0, 158, (b, o) => 5 * o.lane, { wide: 3 }); go(3, 0, 172, (b, o) => 6.5 * o.lane, { wide: 3 }); go(3, 0, 184, (b, o) => 4 * o.lane, { wide: 3 }); go(3, 0, 200, (b, o) => 6.4 * o.lane, { wide: 3 });
  go(3, 0, 208.5, (b, o) => 6.6 * o.lane, { thrown: true });
  go(4, 1, 7.6, 0, { hop: [15.5, 0] }); go(4, 1, 26, 0, { hop: [34.5, 0] }); go(4, 1, 44.6, 0, { hop: [52.5, 0] }); go(4, 1, 62, 0, { hop: [70, 0] });
  go(5, 1, 75.7, 0, { hop: [84, 3] }); go(5, 1, 97, 0, { sink: true });
  go(6, 2, 6.8, 0, { hop: [14, 0] }); go(6, 2, 25.6, 0, { hop: [32, 0] }); go(6, 2, 43.4, 0, { hop: [51, 0] });
  for (let i = 0; i < 4; i++) {
    go(7, 2, 61.3 + i * 9, 0, { safe: (b, spb) => [0.14, 0.24, 0.34, 0.44, 0.52].every((t) => Math.abs(Math.sin(hammerA(b + t / spb, i)) * 10) > 4.2) });
  }
  go(8, 2, 110, 0, { wide: 4 });
  for (const [f, s] of [[124, 2], [137, 0], [149, 3.6], [161, 0], [178, 0], [220, 0]]) go(8, 2, f, s, { wide: 5, chute: true });
  return w;
}

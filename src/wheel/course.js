// The Hamster Works, Big Wheel test: where everything is.
// The wheel is one ring of the same 10 m water tube, 120 m across, standing
// upright in the x/y plane. Riders go clockwise (up the left side, over the
// top); the ring itself turns the other way. All routes are in metres.
import * as THREE from 'three';
import { buildPath, STEP } from '../track.js';

export const RING_R = 60;
export const RING_LEN = Math.PI * 2 * RING_R;
// ring angle (0 = right, counter-clockwise) at distance s; riders join at the left
export const ringAngle = (s) => Math.PI - s / RING_R;

// The ring turns once every 8 bars and has 4 doors, so a door passes each
// exit every 2 bars, always on the same beat of the music.
export const BEATS_PER_TURN = 32;
export const DOORS = 4;
export const DOOR_HALF = 0.17;                      // half width of a door, radians
export const doorBeat = BEATS_PER_TURN / DOORS;     // beats between doors at one spot
export const ringSpin = (beats) => (beats / BEATS_PER_TURN) * Math.PI * 2;

// Exits in the order you meet them after joining on the left. `win` is how
// far off the door you can be, in seconds.
export const EXITS = [
  { id: 'top', name: 'TOP EXIT', angle: Math.PI / 2, color: '#ffa45c', worth: 1, win: 0.42 },
  { id: 'low', name: 'LOW EXIT', angle: 0, color: '#6fe9ff', worth: 1, win: 0.55 },
  { id: 'secret', name: 'SECRET EXIT', angle: -Math.PI / 2, color: '#ff6fd0', worth: 2, win: 0.24 },
];
for (const e of EXITS) e.s = (((Math.PI - e.angle) + Math.PI * 2) % (Math.PI * 2)) * RING_R;

const M = [150, -60, 110];                          // where the ways back meet the feed slide
export const START = M;
const PTS = {
  feed: [M, [128, -76, 112], [98, -94, 110], [42, -114, 94], [-10, -113, 64], [-44, -94, 34], [-58, -68, 14], [-60, -48, 3], [-60, -34, 0], [-60, -22, 0], [-60, -11, 0], [-60, 0, 0]],
  top: [[0, 60, 0], [15, 60, 0], [30, 60, 0], [45, 60, 0], [82, 66, 8], [125, 60, 36], [168, 35, 74], [192, 2, 100], [180, -34, 112], M],
  low: [[60, 0, 0], [60, -15, 0], [60, -30, 0], [60, -45, 0], [64, -80, -10], [85, -115, -35], [130, -128, -45], [180, -112, -20], [222, -84, 30], [226, -58, 82], [194, -50, 110], M],
  secret: [[0, -60, 0], [-12, -60, 0], [-24, -60, 0], [-36, -60, 0], [-52, -61, -5], [-84, -64, -22], [-116, -46, -54], [-122, -4, -90], [-82, 40, -112], [-10, 62, -116], [70, 58, -102], [140, 50, -64], [206, 34, -4], [244, 4, 56], [252, -34, 102], [230, -58, 132], [190, -64, 130], M],
};

function ringPath() {
  const n = Math.ceil(RING_LEN / STEP), step = RING_LEN / n, N = n + 1;
  const A = () => new Float32Array(N * 3);
  const p = { len: RING_LEN, n, step, pos: A(), tan: A(), up: A(), right: A(), latK: new Float32Array(N), vertK: new Float32Array(N).fill(1 / RING_R) };
  const t = new THREE.Vector3(), u = new THREE.Vector3(), r = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const a = ringAngle(i * step), c = Math.cos(a), s = Math.sin(a);
    t.set(s, -c, 0);                                // clockwise
    u.set(-c, -s, 0);                               // floor on the outside, like a loop
    r.crossVectors(t, u);
    p.pos.set([c * RING_R, s * RING_R, 0], i * 3);
    t.toArray(p.tan, i * 3); u.toArray(p.up, i * 3); r.toArray(p.right, i * 3);
  }
  return p;
}

// Rotate a path's floor smoothly so it finishes at the wanted "up", so riders
// cross from one tube to the next without a jolt.
function twistTo(p, upEnd) {
  const T = new THREE.Vector3(), U = new THREE.Vector3(), Rt = new THREE.Vector3(), W = new THREE.Vector3();
  T.fromArray(p.tan, p.n * 3); U.fromArray(p.up, p.n * 3);
  W.copy(upEnd).addScaledVector(T, -upEnd.dot(T)).normalize();
  const ang = Math.atan2(Rt.crossVectors(U, W).dot(T), U.dot(W));
  const dT = new THREE.Vector3(), a = new THREE.Vector3();
  for (let i = 0; i <= p.n; i++) {
    const k = Math.min(1, Math.max(0, (i / p.n - 0.15) / 0.7)), e = k * k * (3 - 2 * k);
    T.fromArray(p.tan, i * 3); U.fromArray(p.up, i * 3).applyAxisAngle(T, ang * e);
    Rt.crossVectors(T, U).normalize();
    U.toArray(p.up, i * 3); Rt.toArray(p.right, i * 3);
    const i0 = Math.max(0, i - 2), i1 = Math.min(p.n, i + 2);
    dT.fromArray(p.tan, i1 * 3).sub(a.fromArray(p.tan, i0 * 3)).divideScalar((i1 - i0) * p.step);
    p.latK[i] = dT.dot(Rt); p.vertK[i] = dT.dot(U);
  }
  return p;
}

const seg = (id, path, next) => ({ id, path, next, len: path.len, hammers: [] });
export function buildCourse() {
  const ring = seg('ring', ringPath(), null);
  const feedPath = twistTo(buildPath(PTS.feed), new THREE.Vector3(1, 0, 0));
  const up0 = new THREE.Vector3().fromArray(feedPath.up, 0);
  const segs = { ring, feed: seg('feed', feedPath, 'ring') };
  for (const e of EXITS) {
    const startUp = new THREE.Vector3(-Math.cos(e.angle), -Math.sin(e.angle), 0);
    segs[e.id] = seg(e.id, twistTo(buildPath(PTS[e.id], { startUp }), up0), 'feed');
  }
  // swinging hammers on the slides back (distances along each slide)
  segs.top.hammers = [150, 236]; segs.low.hammers = [170, 290]; segs.secret.hammers = [230, 380, 530]; segs.feed.hammers = [95];
  // things fixed to the turning ring sit between the doors
  const q = Math.PI / 2;
  ring.pads = []; ring.posts = [];
  for (let i = 0; i < 4; i++) {
    const f = i % 2 ? 1 : -1;
    ring.pads.push({ a: i * q + q * 0.3, th: 0.55 * f });
    // one side of the tube is always open, and it swaps each quarter turn
    ring.posts.push({ a: i * q + q * 0.44, th: 0.95 * f }, { a: i * q + q * 0.53, th: 0.1 * f });
  }
  return segs;
}

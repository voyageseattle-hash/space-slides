// The view from outside the tubes: a drone that trails the rider beyond the
// wall. Two uses. Pick it with the camera button and ride in it, or leave it
// on "Outside shots" and it swings out by itself for loops, drops and spirals,
// and is back inside before the next spinner or fork.
// The slides peel open for it in tubes.js (PEEK).
import * as THREE from 'three';
import { sampleFrame, newFrame } from './track.js';
import { PEEK } from './tubes.js';

export const VIEWS = ['chase', 'outside', 'first'];
export const VIEW_NAME = { chase: 'Chase', outside: 'Outside', first: 'First person' };
export const nextView = (v) => VIEWS[(VIEWS.indexOf(v) + 1) % VIEWS.length];

// back / up / side in metres, lag = seconds to settle, fov
const RIDE = { back: 14.5, up: 8, side: 4.5, look: 8, lag: 0.16, fov: 62 };
const SHOTS = {
  loop: { back: 15, up: 5, side: 19, look: 3, lag: 0.45, fov: 60, max: 3.4 },
  corkscrew: { back: 13, up: 5, side: 15, look: 5, lag: 0.4, fov: 58, max: 2.4 },
  spiral: { back: 20, up: 17, side: 14, look: 5, lag: 0.55, fov: 60, max: 3.4 },
  drop: { back: 12, up: 8, side: 19, look: 6, lag: 0.4, fov: 60, max: 2.4 },
  vista: { back: 24, up: 11, side: 19, look: 6, lag: 0.6, fov: 56, max: 2.8 },
};
const MIN = 1.3, REST = 7, VISTA = 14;
const UP = new THREE.Vector3(0, 1, 0), ease = (k) => k * k * (3 - 2 * k);

export function newOutside() {
  return { k: 0, hot: false, pos: new THREE.Vector3(), look: new THREE.Vector3(), fwd: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), side: 1, sideT: 1, shot: null, end: 0, t: 0, rest: 4, seen: 0, fov: 62 };
}
const fr = newFrame(), want = new THREE.Vector3(), look = new THREE.Vector3(), rgt = new THREE.Vector3(), up = new THREE.Vector3(), a = new THREE.Vector3();

// Which way the slide bends over the next stretch: the drone rides on the
// outside of the curve so you see it sweep away in front of you.
function bend(S) {
  const p = S.edge.path; sampleFrame(p, Math.min(p.len, S.s + 5), fr); a.copy(fr.tan); rgt.copy(fr.right);
  sampleFrame(p, Math.min(p.len, S.s + 70), fr); return fr.tan.dot(rgt) - a.dot(rgt);
}
// Metres of slide ahead that need no quick reactions.
function clearRun(S) {
  const len = S.edge.path.len; let end = len - (S.level.nodes[S.edge.to]?.to ? 30 : 175);
  for (const g of S.edge.gates || []) if (g.s > S.s - 2) { end = Math.min(end, g.s - 48); break; }
  if (S.edge.air && S.s < S.edge.air[1] + 10) end = Math.min(end, S.edge.air[0] - 70);
  return end;
}
export function outsideShot(o, S, dt, allow) {
  o.rest -= dt; o.since = (o.since || 0) + dt;
  if (o.shot) {
    o.t += dt;
    if (!allow || o.edge !== S.edge || S.s > o.end || o.t > o.shot.max) { o.shot = null; o.rest = REST; o.since = 0; }
    return;
  }
  if (!allow || o.rest > 0 || S.edge.kind === 'entry') return;
  const v = Math.max(20, S.v + S.boost), end = clearRun(S);
  if ((end - S.s) / v < MIN) return;
  let kind = null, stop = end;
  for (const m of S.edge.data.moveAt || []) {
    const s0 = m.u0 * S.edge.path.len, s1 = m.u1 * S.edge.path.len;
    if (!SHOTS[m.name] || S.s < s0 - 12 || S.s > s0 + (s1 - s0) * 0.4) continue;
    kind = m.name; stop = Math.min(end, s1 + 6);
  }
  if (!kind && o.since > VISTA && S.s > 60 && (end - S.s) / v > 2.6) kind = 'vista';
  if (!kind || (stop - S.s) / v < MIN) return;
  Object.assign(o, { shot: SHOTS[kind], end: stop, edge: S.edge, t: 0, hot: false }); o.seen++;
  const b = bend(S); o.side = o.sideT = Math.abs(b) > 0.05 ? -Math.sign(b) : o.side > 0 ? -1 : 1;
}
// Moves the drone. riding = the player chose the outside view.
export function outsideStep(o, dt, S, riding, pos, headUp, tan) {
  const on = riding || !!o.shot;
  o.k = Math.max(0, Math.min(1, o.k + (on ? dt / (o.shot ? 0.5 : 0.35) : -dt / 0.45)));
  if (o.k <= 0) { o.hot = false; return 0; }
  const c = o.shot || (riding ? RIDE : o.last) || RIDE; o.last = c;
  if (!o.hot) { o.fwd.copy(tan); o.up.copy(headUp); }
  o.fwd.lerp(tan, 1 - Math.exp(-dt / 0.3)).normalize();
  // riding: up follows the tube so left stays left, even upside down.
  // shots: up is the sky, so a loop looks like a loop.
  up.copy(c === RIDE ? headUp : UP);
  o.up.lerp(up, 1 - Math.exp(-dt / (c === RIDE ? 0.35 : 0.12))); if (o.up.lengthSq() < 0.04) o.up.copy(headUp); o.up.normalize();
  if (c === RIDE) { const b = bend(S); if (Math.abs(b) > 0.12) o.sideT = -Math.sign(b); }
  o.side += (o.sideT - o.side) * (1 - Math.exp(-dt / 0.9));
  a.copy(o.fwd); if (c !== RIDE) { a.y *= 0.35; if (a.lengthSq() < 0.05) a.set(rgt.x, 0, rgt.z); a.normalize(); }
  rgt.crossVectors(a, o.up); if (rgt.lengthSq() < 1e-3) rgt.set(1, 0, 0); rgt.normalize();
  want.copy(pos).addScaledVector(a, -c.back).addScaledVector(o.up, c.up).addScaledVector(rgt, c.side * o.side);
  look.copy(pos).addScaledVector(o.fwd, c.look);
  if (!o.hot) { o.pos.copy(want); o.look.copy(look); o.at = (o.at || new THREE.Vector3()).copy(pos); o.hot = true; }
  // ride along with the rider, then ease the rest: lag never means falling behind
  a.subVectors(pos, o.at); o.at.copy(pos); if (a.length() < 30) { o.pos.addScaledVector(a, 0.9); o.look.add(a); } else { o.pos.copy(want); o.look.copy(look); }
  o.pos.lerp(want, 1 - Math.exp(-dt / c.lag)); o.look.lerp(look, 1 - Math.exp(-dt / 0.12)); o.fov += (c.fov - o.fov) * (1 - Math.exp(-dt / 0.3));
  return ease(o.k);
}
// Open the slides for whoever is about to be drawn.
export function peek(o, S, pos) {
  const k = Math.min(1, (o?.k || 0) * 1.6); PEEK.uPeek.value = k; PEEK.uPeekAt.value.copy(pos);
  const mine = new Set([S.edge, S.prevEdge, ...(S.options || []).map((q) => q.edge)]);
  for (const e of S.level.allEdges) e.mats[0].uniforms.uSelf.value = mine.has(e) ? 1 : 0;
}

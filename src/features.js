// Ride features: the atlas routes are the backbone, and this pass carves
// extra "moves" into the middle of each slide before it is built: standing
// loops, corkscrews, spiral drops (helixes), waterfall plunges, kicker jumps
// and launch-outs. Forks and nodes are never touched: features stay clear of
// the first stretch (until sibling branches have split apart) and the last
// 230 m (fork lanes and choice). Every carved point is checked against the
// other slides of the level so tubes never cut through each other.
import { AIR, LAUNCH } from './track.js';

const UP = [0, 0, 0];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
// distance between two points without allocating (the crossing search does this millions of times)
const dist = (a, b) => { const x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return Math.sqrt(x * x + y * y + z * z); };
const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const sm = (u) => u * u * (3 - 2 * u);
const clamp01 = (u) => Math.max(0, Math.min(1, u));
UP[1] = 1;

function rng(seed) {
  let s = (seed >>> 0) || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e6) / 1e6; };
}

// arc-length helpers on a polyline
function poly(points) {
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + len(sub(points[i], points[i - 1])));
  const L = cum[cum.length - 1];
  const at = (s) => {
    s = Math.max(0, Math.min(L, s));
    let lo = 0, hi = cum.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
    const t = (s - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
    return add(points[lo], sub(points[hi], points[lo]), t);
  };
  const tan = (s) => norm(sub(at(s + 6), at(s - 6)));
  return { cum, L, at, tan };
}

// Shapes: offsets from the original line in its local frame (fwd, up, lat)
// for u in 0..1 over a stretch of Lc meters. `end` is the offset left at u=1
// (faded out over the following stretch).
const SHAPES = {
  loop: (r, k = 1) => {
    const R0 = (20 + r() * 8) * k, W = 14 * (r() < 0.5 ? -1 : 1), Lc = 60;
    return { name: 'loop', Lc, needFlat: 0.55, f: (u) => { const a = 2 * Math.PI * u; return [R0 * Math.sin(a), R0 * (1 - Math.cos(a)), W * sm(u)]; }, end: [0, 0, W], fade: 110 };
  },
  corkscrew: (r, sc = 1) => {
    const k = r() < 0.6 || sc < 1 ? 1 : 2, R0 = (8 + r() * 3) * Math.max(0.8, sc), Lc = 95 * k * Math.max(0.8, sc), dir = r() < 0.5 ? -1 : 1;
    return { name: 'corkscrew', Lc, needFlat: 0.8, f: (u) => { const a = 2 * Math.PI * k * sm(u); return [0, R0 * (1 - Math.cos(a)), dir * R0 * Math.sin(a)]; }, end: [0, 0, 0], fade: 0 };
  },
  helix: (r, k = 1) => {
    const n = r() < 0.55 || k < 1 ? 1 : 2, rh = (26 + r() * 10) * k, pitch = 17, Lc = 50, side = r() < 0.5 ? -1 : 1;
    return { name: 'spiral', Lc, needFlat: 0.45, horiz: true, f: (u) => { const a = 2 * Math.PI * n * u; return [rh * Math.sin(a), -pitch * n * sm(u), side * rh * (1 - Math.cos(a))]; }, end: [0, -pitch * n, 0], fade: 150 + 40 * n };
  },
  plunge: (r, k = 1) => {
    const H = (40 + r() * 20) * k, Lc = (46 + r() * 10) * Math.max(0.8, k);
    return { name: 'drop', Lc, needFlat: 0.45, f: (u) => [0, -H * sm(sm(u)), 0], end: [0, -H, 0], fade: 200 * k };
  },
  hop: (r) => {
    const H = 14 + r() * 6, Lc = 120;
    return { name: 'jump', Lc, needFlat: 0.5, air: [0.34, 0.8], f: (u) => [0, H * Math.sin(Math.PI * u) ** 2, 0], end: [0, 0, 0], fade: 0 };
  },
};

// how far from the start the branch leaving the same node is still beside us
function clearFrom(P, siblings, fromEnd) {
  let s = 0;
  for (let k = 0; k < 120; k++) {
    s = k * 5;
    const p = fromEnd ? P.at(P.L - s) : P.at(s);
    let near = false;
    for (const q of siblings) { const Q = poly(q.points); for (let i = 0; i < q.points.length; i += 2) if (len(sub(q.points[i], p)) < 22) { near = true; break; } if (near) break; }
    if (!near) return s;
  }
  return s;
}

// room to leave at the end of a slide: a fork needs its lanes and choice
// (last ~215 m), a plain join or an exit only needs the junction itself
function endGuard(edges, e) { return edges.filter((x) => x.a === e.b).length >= 2 ? 215 : 50; }

export function addRideFeatures(data, opts = {}) {
  if (data._features) return data._features;
  const r = rng((data.endless ? data.endless * 977 : data.id * 7919) + 13);
  const report = [], used = {};
  const edges = data.edges;
  const CLEAR = 12.5;
  const launches = opts.launches ?? 1;
  let launchLeft = data.endless ? 0 : launches;
  const order = edges.map((e, i) => i).sort((a, b) => (edges[b].meters || 0) - (edges[a].meters || 0));
  for (const idx of order) {
    const e = edges[idx];
    const P = poly(e.points);
    const s0 = Math.max(60, clearFrom(P, edges.filter((x) => x !== e && x.a === e.a), false) + 15);
    const s1 = P.L - Math.max(endGuard(edges, e) - 3, clearFrom(P, edges.filter((x) => x !== e && x.b === e.b), true) + 25);
    if (s1 - s0 < 80) continue;
    const others = [];
    for (const x of edges) if (x !== e) for (const p of x.points) others.push(p);
    const hasAir = !!AIR[e.name];
    const airS = hasAir ? [AIR[e.name][0] * P.L, AIR[e.name][1] * P.L] : null;
    // reserve a launch-out on a long rush slide
    let reserve = airS ? [airS[0] - 40, airS[1] + 40] : null;
    let newAir = null;
    if (!hasAir && launchLeft > 0 && e.kind === 'rush' && s1 - s0 > 380 && !data.endless && !/loop|spiral|coil|helix/i.test(e.name)) {
      const a = s0 + 40 + r() * Math.max(1, (s1 - s0 - 340) * 0.5), b = a + 190 + r() * 60;
      if (b < s1 - 20) { newAir = { s: [a, b], launch: true }; reserve = [a - 40, b + 40]; launchLeft--; }
    }
    // pick and place features
    const placed = [];
    let pos = s0, tries = 0;
    const maxF = data.endless ? 2 : 3;
    const menu = e.kind === 'rush' ? ['loop', 'corkscrew', 'plunge', 'corkscrew', 'loop', 'hop'] : e.kind === 'flow' ? ['helix', 'corkscrew', 'plunge', 'hop', 'helix'] : ['corkscrew', 'loop', 'helix', 'plunge'];
    while (placed.length < maxF && pos < s1 - 60 && tries++ < 60) {
      // least-used move in this level first, so every level gets a mix
      const kinds = [...new Set(menu)].map((k) => [k, (used[k] || 0) + r() * 0.9]).sort((a, b) => a[1] - b[1]).map((x) => x[0]);
      let ok = false;
      for (const k of kinds) {
        if (k === 'hop' && (data.endless || hasAir || newAir || placed.some((p) => p.air))) continue;
        let sh = null, res = null, need = 0;
        for (const sc of [1, 0.7]) {
          sh = SHAPES[k](r, sc);
          need = sh.Lc + (sh.fade || 0);
          if (pos + need > s1) continue;
          if (reserve && pos < reserve[1] && pos + need > reserve[0]) continue;
          res = carve(P, pos, sh, others, s1, CLEAR);
          if (res) break;
        }
        if (!res) continue;
        placed.push({ ...sh, s: pos, pts: res }); used[k] = (used[k] || 0) + 1;
        pos += need + 50 + r() * 60;
        ok = true; break;
      }
      if (!ok) pos += 20;
    }
    if (!placed.length && !newAir) continue;
    // rebuild the point list: original points outside features, feature points inside,
    // faded end offsets carried over the following stretch
    const oldLen = P.L;
    const out = [];
    const offAt = (s) => {
      let o = [0, 0, 0];
      for (const f of placed) {
        const e0 = f.s + f.Lc;
        if (s > e0 && f.fade && s < e0 + f.fade) o = add(o, f.endW, 1 - sm((s - e0) / f.fade));
      }
      return o;
    };
    let airNew = null;
    const marks = [];
    for (let i = 0; i < e.points.length; i++) {
      const s = P.cum[i];
      const f = placed.find((x) => s >= x.s && s <= x.s + x.Lc);
      if (f) {
        if (!f.done) { f.done = true; marks.push([f, out.length]); out.push(...f.pts.points); marks.push([f, out.length - 1, true]); }
        continue;
      }
      out.push(add(e.points[i], offAt(s)));
      if (airS) { if (s >= airS[0] && marks.every((m) => m[0] !== 'airA')) marks.push(['airA', out.length - 1]); if (s >= airS[1] && marks.every((m) => m[0] !== 'airB')) marks.push(['airB', out.length - 1]); }
      if (newAir) { if (s >= newAir.s[0] && marks.every((m) => m[0] !== 'nA')) marks.push(['nA', out.length - 1]); if (s >= newAir.s[1] && marks.every((m) => m[0] !== 'nB')) marks.push(['nB', out.length - 1]); }
    }
    const Q = poly(out);
    const frac = (tag) => { const m = marks.find((x) => x[0] === tag); return m ? Q.cum[m[1]] / Q.L : null; };
    if (airS) { const a = frac('airA'), b = frac('airB'); if (a != null && b != null) AIR[e.name] = [a, b]; }
    if (newAir) { const a = frac('nA'), b = frac('nB'); if (a != null && b != null) { AIR[e.name] = [a, b]; LAUNCH.add(e.name); airNew = 'launch-out'; } }
    for (const f of placed) if (f.air) {
      const m0 = marks.find((x) => x[0] === f && !x[2]), m1 = marks.find((x) => x[0] === f && x[2]);
      const a = Q.cum[m0[1]], b = Q.cum[m1[1]];
      AIR[e.name] = [(a + (b - a) * f.air[0]) / Q.L, (a + (b - a) * f.air[1]) / Q.L];
    }
    e.points = out.map((p) => p.map((v) => Math.round(v * 100) / 100));
    e.meters = Math.round(Q.L);
    e.seconds = Math.round(e.seconds * (Q.L / oldLen) * 10) / 10;
    e.moves = placed.map((f) => f.name).concat(airNew ? [airNew] : []);
    e.moveAt = placed.map((f) => { const m0 = marks.find((x) => x[0] === f && !x[2]), m1 = marks.find((x) => x[0] === f && x[2]); return { name: f.name, u0: Q.cum[m0[1]] / Q.L, u1: Q.cum[m1[1]] / Q.L, fade: f.fade || 0 }; });
    report.push(`${e.name}: ${e.moves.join(', ')}`);
  }
  data._features = report;
  return report;
}

// carve one shape at arc position s; returns the feature points or null if it
// would hit another slide or run up a steep bit of the original
function carve(P, s, sh, others, s1, CLEAR) {
  const T0 = P.tan(s), T1 = P.tan(s + sh.Lc);
  if (dot(T0, T1) < 0.82) return null;                        // keep to fairly straight stretches
  for (let k = 0; k <= 4; k++) if (Math.abs(P.tan(s + sh.Lc * k / 4)[1]) > sh.needFlat) return null;
  const frame = (ss) => {
    let T = P.tan(ss);
    if (sh.horiz) T = norm([T[0], 0, T[2]]);
    let U = norm(sub(UP, T.map((v) => v * dot(UP, T))));
    if (sh.horiz) U = UP;
    const Rt = norm(cross(T, U));
    return [T, U, Rt];
  };
  // sample densely, then resample to ~2.5 m spacing
  const N = 500, raw = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, ss = s + sh.Lc * u;
    const [T, U, Rt] = sh.horiz ? frame(s) : frame(ss);
    const o = sh.f(u);
    // the horizontal spiral is built off the start frame, its forward run along the original
    const base = sh.horiz ? add(P.at(s), sub(P.at(ss), P.at(s))) : P.at(ss);
    raw.push(add(add(add(base, T, o[0]), U, o[1]), Rt, o[2]));
  }
  let curveLen = 0; for (let i = 1; i < raw.length; i++) curveLen += len(sub(raw[i], raw[i - 1]));
  const m = Math.max(8, Math.round(curveLen / 2.5));
  const pts = [];
  { let acc = 0, j = 1; const step = curveLen / m; pts.push(raw[0]);
    for (let i = 1; i < raw.length && pts.length < m; i++) { const d = len(sub(raw[i], raw[i - 1])); acc += d; while (acc >= step * j && pts.length < m) { pts.push(raw[i]); j++; } }
    pts.push(raw[raw.length - 1]); }
  // clearance against the other slides (feature + the faded stretch after it)
  const [Te, Ue, Re] = frame(s + sh.Lc);
  const endW = add(add(Te.map((v) => v * sh.end[0]), Ue, sh.end[1]), Re, sh.end[2]);
  const check = pts.slice();
  if (sh.fade) for (let d = 0; d <= sh.fade; d += 6) check.push(add(P.at(s + sh.Lc + d), endW, 1 - sm(d / sh.fade)));
  for (const p of check) for (const q of others) {
    const dx = p[0] - q[0]; if (dx > CLEAR || dx < -CLEAR) continue;
    if (Math.hypot(dx, p[1] - q[1], p[2] - q[2]) < CLEAR) return null;
  }
  // and against this slide away from the feature
  for (const p of pts) for (let ss = 0; ss < P.L; ss += 4) {
    if (ss > s - 80 && ss < s + sh.Lc + (sh.fade || 0) + 80) continue;
    if (len(sub(p, P.at(ss))) < CLEAR) return null;
  }
  sh.endW = endW;
  return { points: pts };
}


// High-five crossings: where two slides come within ~25-130 m of each other
// mid-ride, bend both towards each other with a smooth bulge so they pass
// 13 m apart (3 m of glass between the tubes). highfive.js finds the spot.
export function addCrossings(data, max = 3) {
  if (data._crossings) return data._crossings;
  const edges = data.edges, report = [];
  const info = edges.map((e) => {
    const P = poly(e.points);
    // the crossing itself should be on a plain stretch (not inside a loop or corkscrew)
    const busy = (e.moveAt || []).map((m) => [m.u0 * P.L - 15, m.u1 * P.L + 15]);
    const air = AIR[e.name]; if (air) busy.push([air[0] * P.L - 60, air[1] * P.L + 60]);
    return { e, P, busy, lo: 70, hi: P.L - endGuard(edges, e) - 25 };
  });
  const free = (I, s) => s > I.lo && s < I.hi && !I.busy.some((b) => s > b[0] && s < b[1]);
  const cands = [];
  for (let a = 0; a < info.length; a++) for (let b = a + 1; b < info.length; b++) {
    const A = info[a], B = info[b];
    // closest approach per stretch of A, so each pair offers a few spots
    const local = [];
    for (let i = 0; i < A.e.points.length; i += 2) {
      if (!free(A, A.P.cum[i])) continue;
      let best = null;
      for (let j = 0; j < B.e.points.length; j += 2) {
        if (!free(B, B.P.cum[j])) continue;
        const d = dist(A.e.points[i], B.e.points[j]);
        if (!best || d < best.d) best = { d, i, j };
      }
      if (best && best.d > 22 && best.d < 160) local.push(best);
    }
    local.sort((x, y) => x.d - y.d);
    const picked = [];
    for (const l of local) { if (picked.length >= 4) break; if (picked.every((p) => Math.abs(A.P.cum[p.i] - A.P.cum[l.i]) > 60)) picked.push(l); }
    for (const l of picked) cands.push({ A, B, ...l });
  }
  cands.sort((x, y) => x.d - y.d);
  const usedE = new Set();
  for (const c of cands) {
    if (report.length >= max) break;
    if (usedE.has(c.A.e) || usedE.has(c.B.e)) continue;
    const pa = c.A.e.points[c.i], pb = c.B.e.points[c.j];
    const sa = c.A.P.cum[c.i], sb = c.B.P.cum[c.j];
    // as wide as the room allows on each side (asymmetric), never too steep
    const Wd = 50 + c.d * 0.6;
    const wins = (I, s0) => [Math.min(Wd, s0 - 45), Math.min(Wd * 1.6, I.P.L - endGuard(edges, I.e) - s0)];
    const [a1, a2] = wins(c.A, sa), [b1, b2] = wins(c.B, sb);
    // share the bend by how much room each slide has (a slide can't bend
    // more sharply than ~1:1); one slide may take all of it
    const capA = Math.max(0, Math.min(a1, a2) * 1.25 - 8), capB = Math.max(0, Math.min(b1, b2) * 1.25 - 8);
    const need = c.d - 10.7; // tubes (radius 5) end up ~0.7 m apart: nearly touching
    if (capA + capB < need) { (data._why ||= []).push(`room ${c.A.e.name}x${c.B.e.name} d${c.d | 0}`); continue; }
    // end side by side (horizontal offset across the slide), so riders meet
    // on the walls like the key art, not through the floor
    const tA = c.A.P.tan(sa), tAh = norm([tA[0], 0, tA[2]]);
    let hh = sub(pb, pa); hh = [hh[0], 0, hh[2]];
    hh = add(hh, tAh, -dot(hh, tAh));
    if (len(hh) < 1) hh = cross(tAh, UP);
    const wA = capA / (capA + capB);
    const bell = (x, w1, w2) => { const w = x < 0 ? w1 : w2; return Math.abs(x) >= w ? 0 : Math.cos((x / w) * Math.PI / 2) ** 2; };
    // if the slides cross at an angle, pulling all the way would make them
    // clash beside the spot: back off (wider gap) until they keep clear
    let na = null, nb = null;
    // side by side first; if that can't fit, meet whichever way they face
    for (const Hn of [norm(hh), norm(sub(pb, pa))]) for (let k = 1; k > 0.2 && !na; k -= 0.025) {
      const sep = 10.7 + (1 - k) * 8;
      const D = add(sub(pb, pa), Hn, -sep);
      if (len(D) > (capA + capB) * 1.1) break;
      const ta = c.A.e.points.map((p, q) => add(p, D, wA * bell(c.A.P.cum[q] - sa, a1, a2)));
      const tb = c.B.e.points.map((p, q) => add(p, D, -(1 - wA) * bell(c.B.P.cum[q] - sb, b1, b2)));
      let md = Infinity;
      const mvB = tb.map((p, r) => dist(p, c.B.e.points[r]) > 0.5);
      // closest the two slides get anywhere the bend moved them
      for (let q = 0; q < ta.length; q++) {
        const qa = dist(ta[q], c.A.e.points[q]) > 0.5;
        for (let r = 0; r < tb.length; r += 1) {
          if (!qa && !mvB[r]) continue;
          const d = dist(ta[q], tb[r]); if (d < md) md = d;
        }
      }
      if (md >= 10.5 && md <= 13) { na = ta; nb = tb; break; }
    }
    if (!na) { (data._why ||= []).push('partner'); continue; }
    const W = Math.max(a1, a2, b1, b2);
    // clearance: moved points against every other slide (and each other)
    const others = [];
    for (const x of edges) if (x !== c.A.e && x !== c.B.e) for (const p of x.points) others.push(p);
    // only points that really moved, and only clashes the move created
    const moved = (arr, orig) => arr.map((p, k) => [p, orig[k]]).filter(([p, o]) => dist(p, o) > 0.5);
    const mA = moved(na, c.A.e.points), mB = moved(nb, c.B.e.points);
    let ok = true;
    for (const [p, o] of [...mA, ...mB]) { for (const q of others) if (Math.abs(p[0] - q[0]) < 12.5 && dist(p, q) < 12.5 && dist(o, q) >= 12.5) { ok = false; break; } if (!ok) break; }
    if (ok) for (const [p, o] of mA) { for (const q of nb) if (dist(p, q) < 10.4 && dist(o, q) >= 10.4) { ok = false; (data._why ||= []).push('partner'); break; } if (!ok) break; }
    if (!ok) { (data._why ||= []).push(`clear ${c.A.e.name}x${c.B.e.name}`); continue; }
    c.A.e.points = na.map((p) => p.map((v) => Math.round(v * 100) / 100));
    c.B.e.points = nb.map((p) => p.map((v) => Math.round(v * 100) / 100));
    usedE.add(c.A.e); usedE.add(c.B.e);
    report.push(`${c.A.e.name} x ${c.B.e.name} (was ${Math.round(c.d)} m apart)`);
  }
  data._crossings = report;
  return report;
}

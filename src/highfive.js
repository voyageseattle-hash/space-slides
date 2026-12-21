// High-five crossings. Wherever two slides pass close by each other (a hand's
// reach through the glass, 10.5 to 22 m between tube centres) the tube turns
// all glass for a stretch. If another rider is in the other tube as you pass,
// press HYPE (or reach out a hand in VR) for a high-five: score, hype and a
// boost for both. Zones are plain data ({ a: {edge, s}, b: {edge, s}, dir }),
// found from the built level, so an online rider only needs (edge id, s) to
// take part later.
const MIN_D = 10.2, MAX_D = 13.2, NODE_CLEAR = 45;

export function findFives(level, max = 6) {
  const edges = level.edges;
  // spatial hash of every slide's centreline, ~3 m apart
  const cell = MAX_D, grid = new Map();
  const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const samples = edges.map((e) => {
    const P = e.path, k = Math.max(1, Math.round(3 / P.step)), out = [];
    for (let i = 0; i <= P.n; i += k) out.push({ e, i, s: i * P.step, x: P.pos[i * 3], y: P.pos[i * 3 + 1], z: P.pos[i * 3 + 2] });
    return out;
  });
  for (const list of samples) for (const p of list) {
    const k = key(p.x, p.y, p.z); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(p);
  }
  const nodePos = Object.values(level.nodes).map((n) => n.pos);
  const nearNode = (p) => nodePos.some((q) => Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) < NODE_CLEAR);
  const inAir = (e, s) => e.air && s > e.air[0] - 20 && s < e.air[1] + 20;
  const runs = [];
  for (const list of samples) {
    let run = null;
    for (const p of list) {
      let best = null, bd = Infinity;
      if (!nearNode(p) && !inAir(p.e, p.s)) {
        const cx = Math.floor(p.x / cell), cy = Math.floor(p.y / cell), cz = Math.floor(p.z / cell);
        for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (let dz = -1; dz <= 1; dz++) {
          for (const q of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) || []) {
            if (q.e === p.e && Math.abs(q.s - p.s) < 160) continue;
            if (q.e.idx < p.e.idx || (q.e === p.e && q.s < p.s)) continue; // each pair once
            if (nearNode(q) || inAir(q.e, q.s)) continue;
            const d = Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
            if (d < bd) { bd = d; best = q; }
          }
        }
      }
      if (best && bd > MIN_D && bd < MAX_D && (!run || best.e === run.q.e)) {
        if (!run) run = { p, q: best, d: bd, n: 0, e2: best.e };
        if (bd < run.d) { run.p = p; run.q = best; run.d = bd; }
        run.n++;
      } else if (run) { if (run.n >= 3) runs.push(run); run = null; }
    }
    if (run && run.n >= 3) runs.push(run);
  }
  runs.sort((a, b) => a.d - b.d);
  const zones = [], used = new Map();
  const slots = (e) => used.get(e) || 0;
  for (const r of runs) {
    if (zones.length >= max) break;
    const A = r.p, B = r.q;
    if (slots(A.e) >= 2 || slots(B.e) >= 2) continue;
    if (zones.some((z) => (z.a.edge === A.e && Math.abs(z.a.s - A.s) < 120) || (z.b.edge === B.e && Math.abs(z.b.s - B.s) < 120))) continue;
    const ta = [A.e.path.tan[A.i * 3], A.e.path.tan[A.i * 3 + 1], A.e.path.tan[A.i * 3 + 2]];
    const tb = [B.e.path.tan[B.i * 3], B.e.path.tan[B.i * 3 + 1], B.e.path.tan[B.i * 3 + 2]];
    const dir = ta[0] * tb[0] + ta[1] * tb[1] + ta[2] * tb[2];
    // which way up the other rider is, seen from you (upside-down crossing?)
    const ua = [A.e.path.up[A.i * 3], A.e.path.up[A.i * 3 + 1], A.e.path.up[A.i * 3 + 2]];
    const ub = [B.e.path.up[B.i * 3], B.e.path.up[B.i * 3 + 1], B.e.path.up[B.i * 3 + 2]];
    const flip = ua[0] * ub[0] + ua[1] * ub[1] + ua[2] * ub[2] < -0.3;
    const z = { id: zones.length, a: { edge: A.e, s: A.s }, b: { edge: B.e, s: B.s }, d: r.d, dir, flip };
    zones.push(z);
    for (const side of [z.a, z.b]) {
      const u = side.edge.mats[0].uniforms.uFive.value, k = slots(side.edge);
      if (k === 0) { u.x = side.s - 28; u.y = side.s + 28; } else { u.z = side.s - 28; u.w = side.s + 28; }
      used.set(side.edge, k + 1);
    }
  }
  level.fives = zones;
  return zones;
}

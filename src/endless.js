// Endless mode: an infinite run of generated "zones". Each zone is a small
// level (in the same shape as park.json) that reuses one of the 5 level
// themes: an opener, a fork with a rush and a flow lane, a slide that launches
// you out of the tube into a freefall, and a closer. Its exit warps straight into
// the next zone, and each zone is a bit faster than the last.
import { AIR, LAUNCH } from './track.js';

const NAMES = ['Comet Chute', 'Starfall', 'Gravity Well', 'Halo Run', 'Ion Drift', 'Moonrise', 'Pulsar Pipe', 'Quasar Curl',
  'Nova Bend', 'Afterburn', 'Zero G', 'Orbit Slide', 'Supernova', 'Dark Matter', 'Meteor Lane', 'Eclipse', 'Ring Road',
  'Solar Wind', 'Nebula Dive', 'Light Year', 'Wormhole', 'Star Lane', 'Big Bounce', 'Moon Shot'];
const THEMES = [1, 2, 3, 4, 5];

function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 1e6) / 1e6; };
}

// a smooth slide from p0 to p1: wiggles and climbs that vanish at the ends,
// plus an optional corkscrew in the middle; points every ~4 m
function slide(p0, p1, r, o = {}) {
  const d = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
  const L = Math.hypot(...d);
  const f = d.map((v) => v / L);
  // side = horizontal perpendicular, up = perpendicular to both
  let side = [-f[2], 0, f[0]]; const sl = Math.hypot(...side) || 1; side = side.map((v) => v / sl);
  const up = [f[1] * side[2] - f[2] * side[1], f[2] * side[0] - f[0] * side[2], f[0] * side[1] - f[1] * side[0]];
  const k1 = 1 + Math.floor(r() * 3), k2 = 1 + Math.floor(r() * 2);
  const a1 = (o.side ?? 0) + (r() - 0.5) * 120, a2 = (r() - 0.3) * 90;
  const helix = o.helix ? 22 + r() * 18 : 0, turns = 1 + Math.floor(r() * 2);
  const pts = [], n = Math.max(30, Math.round(L * 1.6 / 4));
  for (let i = 0; i <= n; i++) {
    const u = i / n, w = Math.sin(Math.PI * u);
    let s = Math.sin(Math.PI * u * k1) * a1 * (k1 === 1 ? 1 : w) + (o.side ?? 0) * w;
    let v = Math.sin(Math.PI * u * k2) * a2 * w;
    if (helix) {
      const hw = Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, (u - 0.3) / 0.4)))) ** 2;
      const ang = Math.PI * 2 * turns * Math.min(1, Math.max(0, (u - 0.3) / 0.4));
      s += Math.sin(ang) * helix * hw; v += (1 - Math.cos(ang)) * helix * hw;
    }
    pts.push([0, 1, 2].map((k) => Math.round((p0[k] + d[k] * u + side[k] * s + up[k] * v) * 10) / 10));
  }
  // measured length
  let m = 0; for (let i = 1; i < pts.length; i++) m += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
  return { points: pts, meters: Math.round(m) };
}

export function endlessZone(k, seed = 1) {
  const r = rng(seed * 7919 + k * 104729);
  const theme = THEMES[(k - 1) % THEMES.length];
  const pace = Math.min(62, 36 + k * 3);             // m/s, rises every zone
  const jit = (a) => a + (r() - 0.5) * 120;
  const A = [52, 300, 0], B = [300, jit(330), jit(0)], C = [560, jit(260), jit(0)], D = [800, jit(320), jit(0)], X = [990, jit(300), jit(0)];
  const pick = () => NAMES.splice(Math.floor(r() * NAMES.length), 1)[0] || `Run ${k}`;
  const used = [];
  const name = () => { let n = pick(); used.push(n); return n; };
  const edges = [];
  const add = (id, a, b, pa, pb, kind, o) => {
    const s = slide(pa, pb, r, o);
    edges.push({ id, a, b, kind, name: o.name || name(), detail: '', seconds: Math.round(s.meters / (pace * (kind === 'rush' ? 1.12 : 0.92)) * 10) / 10, meters: s.meters, points: s.points });
  };
  add('E1', 'A', 'B', A, B, 'flow', { helix: r() < 0.5 });
  add('E2', 'B', 'C', B, C, 'rush', { side: -70 });
  add('E3', 'B', 'C', B, C, 'flow', { side: 70, helix: true });
  const launch = `Zone ${k} Launch`;
  AIR[launch] = [0.42, 0.68]; LAUNCH.add(launch);
  add('E4', 'C', 'D', C, D, 'rush', { name: launch });
  add('E5', 'D', 'X', D, X, 'flow', { helix: r() < 0.4 });
  NAMES.push(...used);
  return {
    id: theme, endless: k, name: `Zone ${k}`, color: ['#ff6a2a', '#ffb52e', '#39c8f0', '#7a4dff', '#ff6fc0'][theme - 1], tagline: '',
    nodes: [
      { id: 'A', p: A, name: 'Drop In', to: null }, { id: 'B', p: B, name: 'Split', to: null },
      { id: 'C', p: C, name: 'Merge', to: null }, { id: 'D', p: D, name: 'Launch Deck', to: null }, { id: 'X', p: X, name: `Zone ${k + 1}`, to: `E${k + 1}` },
    ],
    edges,
  };
}

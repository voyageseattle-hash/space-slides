// Track math: turns the designer's 4 m centerline samples into smooth,
// evenly sampled ride frames (position, forward, floor-up, right) plus
// curvature, which drives the slide-relative "gravity" physics.
import * as THREE from 'three';

export const R = 5;            // channel radius in game meters
export const STEP = 1.5;       // frame spacing in meters

// Airborne sections (fractions of the slide) for the two jump routes.
// The data samples include the flight path; we leave the channel open there.
export const AIR = {
  'Sunbow Jump': [0.62, 0.88],
  'Soft Splash': [0.2, 0.41],
  // launch-outs: the tube bursts open and you freefall into a catch tube
  'Peel Out': [0.50, 0.72],
  'Copper Loop': [0.54, 0.70],
  'Far Side': [0.30, 0.60],
  'Violet Coil': [0.61, 0.77],
  'Sky Return': [0.55, 0.84],
};
export const LAUNCH = new Set(['Peel Out', 'Copper Loop', 'Far Side', 'Violet Coil', 'Sky Return']);

const WORLD_UP = new THREE.Vector3(0, 1, 0);

export function buildPath(points, opts = {}) {
  const pts = points.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const len = curve.getLength();
  const n = Math.max(2, Math.ceil(len / STEP));
  const step = len / n;
  const N = n + 1;
  const pos = new Float32Array(N * 3), tan = new Float32Array(N * 3);
  const up = new Float32Array(N * 3), right = new Float32Array(N * 3);
  const latK = new Float32Array(N), vertK = new Float32Array(N);

  const P = new THREE.Vector3(), T = new THREE.Vector3();
  const U = new THREE.Vector3(), Rt = new THREE.Vector3();
  const proj = new THREE.Vector3(), q = new THREE.Quaternion();
  const tans = [];
  for (let i = 0; i < N; i++) {
    const u = i / n;
    curve.getPointAt(u, P);
    curve.getTangentAt(u, T).normalize();
    P.toArray(pos, i * 3);
    T.toArray(tan, i * 3);
    tans.push(T.clone());
  }

  // Floor frame: parallel transport (so loops invert you, as designed),
  // with a gentle pull back toward "world up" on non-inverted stretches so
  // long helixes don't leave the rider permanently on their side.
  if (opts.startUp) U.copy(opts.startUp);
  else U.copy(WORLD_UP);
  U.addScaledVector(tans[0], -U.dot(tans[0]));
  if (U.lengthSq() < 1e-4) U.set(0, 0, 1).addScaledVector(tans[0], -tans[0].z);
  U.normalize();
  for (let i = 0; i < N; i++) {
    const Ti = tans[i];
    if (i > 0) {
      // transport previous up onto this tangent's normal plane
      q.setFromUnitVectors(tans[i - 1], Ti);
      U.applyQuaternion(q);
      U.addScaledVector(Ti, -U.dot(Ti)).normalize();
      proj.copy(WORLD_UP).addScaledVector(Ti, -WORLD_UP.dot(Ti));
      const pl = proj.length();
      if (pl > 0.35) {
        proj.divideScalar(pl);
        const ang = U.angleTo(proj);
        if (ang < 1.6 && ang > 1e-4) {
          const maxRot = 0.012 * step * pl; // radians per step
          const a = Math.min(ang, maxRot);
          const axis = Rt.crossVectors(U, proj).normalize();
          U.applyAxisAngle(axis, a).normalize();
        }
      }
    }
    U.toArray(up, i * 3);
    Rt.crossVectors(Ti, U).normalize();
    Rt.toArray(right, i * 3);
  }
  // curvature components in the rider frame
  const dT = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    const a = tans[Math.max(0, i - 1)], b = tans[Math.min(N - 1, i + 1)];
    const ds = step * (Math.min(N - 1, i + 1) - Math.max(0, i - 1));
    dT.subVectors(b, a).divideScalar(ds);
    U.fromArray(up, i * 3); Rt.fromArray(right, i * 3);
    latK[i] = dT.dot(Rt);
    vertK[i] = dT.dot(U);
  }
  // light smoothing of curvature to avoid physics jitter
  smooth(latK, 3); smooth(vertK, 3);
  return { curve, len, n, step, pos, tan, up, right, latK, vertK };
}

function smooth(a, passes) {
  const t = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let i = 0; i < a.length; i++) {
      const l = a[Math.max(0, i - 1)], r = a[Math.min(a.length - 1, i + 1)];
      t[i] = (l + 2 * a[i] + r) / 4;
    }
    a.set(t);
  }
}

// Sample a frame at distance s (meters) along the path.
export function sampleFrame(path, s, out) {
  const f = Math.min(Math.max(s / path.step, 0), path.n - 1e-6);
  const i = Math.floor(f), t = f - i;
  const lerp3 = (arr, v) => {
    const a = i * 3, b = a + 3;
    v.set(
      arr[a] + (arr[b] - arr[a]) * t,
      arr[a + 1] + (arr[b + 1] - arr[a + 1]) * t,
      arr[a + 2] + (arr[b + 2] - arr[a + 2]) * t,
    );
    return v;
  };
  lerp3(path.pos, out.pos);
  lerp3(path.tan, out.tan).normalize();
  lerp3(path.up, out.up);
  out.up.addScaledVector(out.tan, -out.up.dot(out.tan)).normalize();
  out.right.crossVectors(out.tan, out.up).normalize();
  out.latK = path.latK[i] + (path.latK[i + 1] - path.latK[i]) * t;
  out.vertK = path.vertK[i] + (path.vertK[i + 1] - path.vertK[i]) * t;
  return out;
}

export function newFrame() {
  return {
    pos: new THREE.Vector3(), tan: new THREE.Vector3(),
    up: new THREE.Vector3(), right: new THREE.Vector3(), latK: 0, vertK: 0,
  };
}

// Offset from the channel axis to the surface at lateral angle th.
export function surfaceOffset(fr, th, radius, out) {
  return out.copy(fr.right).multiplyScalar(Math.sin(th) * radius)
    .addScaledVector(fr.up, -Math.cos(th) * radius);
}

// Build a channel surface (ring strip) between angles a0..a1.
// air: optional [s0,s1] in meters to leave open.
export function buildChannelGeometry(path, a0, a1, segs, radius, air) {
  const N = path.n + 1;
  const verts = [], norms = [], uvs = [], idx = [];
  const fr = newFrame(), off = new THREE.Vector3();
  const rows = [];
  for (let i = 0; i < N; i++) {
    const s = i * path.step;
    sampleFrame(path, s, fr);
    const row = verts.length / 3;
    rows.push(row);
    for (let j = 0; j <= segs; j++) {
      const th = a0 + (a1 - a0) * (j / segs);
      surfaceOffset(fr, th, radius, off);
      verts.push(fr.pos.x + off.x, fr.pos.y + off.y, fr.pos.z + off.z);
      norms.push(-off.x / radius, -off.y / radius, -off.z / radius);
      uvs.push(j / segs, s);
    }
  }
  for (let i = 0; i < N - 1; i++) {
    const s = i * path.step;
    if (air && s + path.step > air[0] && s < air[1]) continue;
    for (let j = 0; j < segs; j++) {
      const a = rows[i] + j, b = rows[i + 1] + j;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(norms, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

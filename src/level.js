// Builds one level of the park from the route data: slides, forks,
// exit portals, collectibles, set pieces and other riders.
import * as THREE from 'three';
import { buildPath, buildChannelGeometry, sampleFrame, newFrame, surfaceOffset, R, AIR, LAUNCH } from './track.js';
import { makeCatchFunnel, makeBurstCrown } from './freefall.js';
import { swirlMaterial, rimMaterial } from './shaders.js';
import { tubeMaterials, ENV } from './tubes.js';
import { bakeSky, makeSky } from './sky.js';
import { addSetPieces, SUN_POS } from './scenery.js';
import { addLivingSky } from './livingsky.js';
import { makeRider } from './rider.js';
import { MU } from './music.js';

export const KIND_COLORS = { flow: '#59eafa', rush: '#ff8a4c', secret: '#ff6fd0', entry: '#ffffff' };
export const LIP = 1.75; // half-pipe wall limit (radians from floor)

// Per-level palette: wall colour, neon accent, second accent, water, sky.
export const PALETTES = {
  1: { color: '#ff6a2a', alt: '#ffc23a', c3: '#c04dff', water: '#33d6ff', sky: ['#ff6a3a', '#7a4dff', '#ffd2a0'] },
  2: { color: '#ffb52e', alt: '#ffe08a', c3: '#ff4a1a', water: '#4fe0ff', sky: ['#ff8a2c', '#ff4a2a', '#ffe08a'] },
  3: { color: '#39c8f0', alt: '#7fefff', c3: '#6a7bff', water: '#5fe8ff', sky: ['#2a6dff', '#4fe3ff', '#b8f7ff'] },
  4: { color: '#7a4dff', alt: '#5ad8ff', c3: '#ff5ad8', water: '#3f8dff', sky: ['#4a2bd6', '#b04dff', '#6ad0ff'] },
  5: { color: '#ff6fc0', alt: '#ffd84a', c3: '#4fc8ff', water: '#59e0ff', sky: ['#ff6fb8', '#7a6bff', '#ffd36f'] },
};
export const HUB = 10;  // meters of open "junction bubble" either side of a fork

export function labelSprite(text, color = '#ffffff', size = 1) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 160;
  const x = c.getContext('2d', { willReadFrequently: true }); // a CPU canvas: GPU ones sometimes upload as a black box
  x.font = '900 italic 92px "Segoe UI", system-ui, sans-serif';
  x.textAlign = 'center'; x.textBaseline = 'middle';
  x.lineWidth = 14; x.strokeStyle = 'rgba(5,10,30,0.85)';
  x.strokeText(text, 256, 84);
  x.fillStyle = '#ffffff'; x.fillText(text, 256, 84);
  const t = new THREE.CanvasTexture(c);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, color, transparent: true, depthWrite: false }));
  s.scale.set(32 * size, 10 * size, 1);
  return s;
}

function chevronTexture() {
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const x = c.getContext('2d');
  x.strokeStyle = '#fff'; x.lineWidth = 18; x.lineCap = 'round'; x.lineJoin = 'round';
  for (const y of [40, 88]) { x.beginPath(); x.moveTo(24, y + 22); x.lineTo(64, y - 14); x.lineTo(104, y + 22); x.stroke(); }
  return new THREE.CanvasTexture(c);
}
let CHEVRON;

// Seeded RNG so a level always gets the same collectible layout.
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function buildLevel(L) {
  const group = new THREE.Group();
  const level = { data: L, group, edges: [], nodes: {}, out: {}, updaters: [], npcs: [], mats: [] };
  const color = new THREE.Color(L.color);
  for (const n of L.nodes) {
    level.nodes[n.id] = { ...n, pos: new THREE.Vector3(...n.p) };
    level.out[n.id] = [];
  }

  // --- sky: baked nebula cube (also the reflection map) + live stars
  const pal = PALETTES[L.id];
  level.pal = pal;
  level.skyTex = bakeSky(pal.sky, L.id * 3.7, SUN_POS[L.id]);
  ENV.value = level.skyTex;
  const sky = makeSky(level.skyTex);
  group.add(sky);
  level.sky = sky;
  level.mats.push(...sky.userData.mats);

  // --- slides: every slide is a full 360° tube. A light-show wall and a
  // glass pass share one geometry; the canopy opens and closes along the ride.
  const tube = (path, kind, air, seed, pace = 34) => {
    const o = {
      color: kind === 'secret' ? '#ff6fc8' : pal.color,
      alt: kind === 'flow' ? '#4fe8ff' : kind === 'secret' ? '#ffd36f' : kind === 'entry' ? L.color : pal.alt,
      c3: pal.c3, water: pal.water, kind: { rush: 0, flow: 1, secret: 2, entry: 3 }[kind], level: L.id, seed, len: path.len,
    };
    const [wm, gm, wam] = tubeMaterials(o);
    const geo = buildChannelGeometry(path, -Math.PI, Math.PI, 40, R, air);
    const wall = new THREE.Mesh(geo, wm), glass = new THREE.Mesh(geo, gm);
    glass.renderOrder = 2;
    const wat = new THREE.Mesh(waterGeometry(path, pace, air), wam);
    wat.renderOrder = 1;
    group.add(wall, glass, wat);
    level.mats.push(wm, gm, wam);
    return [wm, gm, wam];
  };
  L.edges.forEach((e, idx) => {
    const path = buildPath(e.points);
    const airF = AIR[e.name];
    const air = airF ? [airF[0] * path.len, airF[1] * path.len] : null;
    const edge = { data: e, idx, path, air, kind: e.kind, from: e.a, to: e.b };
    edge.mats = tube(path, e.kind, air, (idx + 1) * 0.137 + L.id, path.len / e.seconds);
    if (air && LAUNCH.has(e.name)) {
      // launch-out: a crown of broken glass at the open end, a flared funnel at the catch
      const f0 = newFrame();
      sampleFrame(path, air[0], f0);
      const crown = makeBurstCrown(pal);
      crown.position.copy(f0.pos);
      crown.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(f0.right, f0.up, f0.tan));
      sampleFrame(path, air[1], f0);
      const funnel = makeCatchFunnel(pal);
      funnel.position.copy(f0.pos);
      funnel.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), f0.tan);
      group.add(crown, funnel);
      level.mats.push(funnel.material);
      edge.funnel = funnel;
    } else if (air) addJumpLips(group, path, air, edge.mats[0]);
    level.edges.push(edge);
    level.out[e.a].push(idx);
  });

  // --- junction cuts. Slides that share a fork overlap for a while after
  // it; work out where each one is clear of its siblings so the game can
  // show only the slide you're taking through that stretch.
  const clearAt = (edge, sibs, fromStart) => {
    const p = edge.path, cap = Math.min(p.len * 0.45, 150), a = new THREE.Vector3(), b = new THREE.Vector3();
    for (let s = HUB; s < cap; s += 3) {
      a.fromArray(p.pos, Math.round((fromStart ? s : p.len - s) / p.step) * 3);
      let ok = true;
      for (const o of sibs) {
        if (o === edge) continue;
        const q = o.path, m = Math.min(q.n, Math.round(220 / q.step));
        for (let i = 0; i <= m && ok; i += 2) { b.fromArray(q.pos, (fromStart ? i : q.n - i) * 3); if (a.distanceToSquared(b) < (2 * R + 1.5) ** 2) ok = false; }
        if (!ok) break;
      }
      if (ok) return s;
    }
    return cap;
  };
  for (const n of Object.values(level.nodes)) {
    const outs = level.out[n.id].map((i) => level.edges[i]);
    const ins = level.edges.filter((e) => e.to === n.id);
    for (const e of outs) { e.cutOut = HUB; e.overlapOut = clearAt(e, outs, true); }
    for (const e of ins) { e.cutIn = n.to ? 0 : HUB; e.overlapIn = n.to ? 0 : clearAt(e, ins, false); }
  }
  for (const e of level.edges) { e.mats[0].uniforms.uCutA.value = e.cutOut; e.mats[0].uniforms.uCutB.value = e.cutIn; }
  for (const e of level.edges) e.mats[0].uniforms.uOpen.value.set(Math.max(e.overlapOut || 0, e.cutOut), Math.max(e.overlapIn || 0, e.cutIn));

  // --- branch gates: a lit arch with the slide's name a little way into
  // every branch, so each fork reads as "pick one of these doors".
  const fr0 = newFrame();
  for (const edge of level.edges) {
    const s0 = edge.overlapOut + 4;   // the door sits where this slide is clear of its siblings
    sampleFrame(edge.path, s0, fr0);
    const g = new THREE.Group();
    const col = KIND_COLORS[edge.kind];
    const arch = new THREE.Mesh(new THREE.TorusGeometry(R + 0.7, 0.3, 10, 64), rimMaterial(col, col, { emit: 1 }));
    g.add(arch);
    const secret = edge.kind === 'secret';
    const lab = labelSprite(secret ? '? ? ?' : edge.data.name, col, 0.75);
    lab.position.set(0, R + 6, 0); g.add(lab);
    g.position.copy(fr0.pos);
    g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fr0.right, fr0.up, fr0.tan.clone().negate()));
    group.add(g);
    edge.gate = { group: g, arch, label: lab };
    level.mats.push(arch.material);
  }
  // name signs: sit outboard of each door so siblings never overlap, and only show on the approach
  {
    const c = new THREE.Vector3(), d = new THREE.Vector3(), wp = new THREE.Vector3();
    for (const n of Object.values(level.nodes)) {
      const outs = level.out[n.id].map((i) => level.edges[i]);
      c.set(0, 0, 0); for (const e of outs) c.add(e.gate.group.position); c.multiplyScalar(1 / Math.max(1, outs.length));
      for (const e of outs) {
        const g = e.gate.group, lab = e.gate.label;
        d.copy(g.position).sub(c);
        if (d.lengthSq() < 1) d.set(0, 1, 0);
        d.normalize().multiplyScalar(R + 3.2); d.y += 1.5;
        g.updateMatrixWorld(true);
        lab.position.copy(g.worldToLocal(wp.copy(g.position).add(d)));
        lab.scale.multiplyScalar(0.62);
        lab.material.opacity = 0;
      }
    }
    level.updaters.push((t, cw) => {
      if (!cw) return;
      for (const e of level.edges) {
        const dist = e.gate.group.position.distanceTo(cw.position);
        e.gate.label.material.opacity = Math.min(1, Math.max(0, (dist - 14) / 12)) * Math.min(1, Math.max(0, (130 - dist) / 40));
      }
    });
  }

  // --- junction hubs and exit portals
  for (const n of Object.values(level.nodes)) {
    if (n.to) {
      const portal = new THREE.Group();
      const ring = new THREE.Mesh(new THREE.TorusGeometry(9, 1.1, 12, 48), rimMaterial('#ffffff', KIND_COLORS.flow, { emit: 1 }));
      const disc = new THREE.Mesh(new THREE.CircleGeometry(9, 48), swirlMaterial('#ffffff', n.id === 'X' ? '#59eafa' : '#ffd05e', { inner: 0.05, speed: 2, alpha: 0.85 }));
      level.mats.push(disc.material, ring.material);
      portal.add(ring, disc);
      const lab = labelSprite(`${n.id === 'X' ? 'NEXT' : 'SKIP'} → ${n.name}`, n.id === 'X' ? '#9ff4ff' : '#ffe08a', 0.9);
      lab.position.y = 16; portal.add(lab);
      portal.position.copy(n.pos);
      portal.lookAt(n.pos.clone().add(portalDir(level, n.id)));
      group.add(portal);
      n.portal = portal;
    } else {
      // three spinning neon rings mark a junction
      const hub = new THREE.Group();
      const m = rimMaterial(pal.alt, pal.c3, { emit: 1 });
      level.mats.push(m);
      for (let i = 0; i < 2; i++) {
        const r = new THREE.Mesh(new THREE.TorusGeometry(R * 3.2 + i * 2.5, 0.1, 8, 64), m);
        r.rotation.set(i * 1.1, i * 0.7, 0);
        hub.add(r);
        level.updaters.push((t) => { r.rotation.y = t * (0.4 + i * 0.25); r.rotation.x = i * 1.1 + t * 0.2; });
      }
      // the junction bubble itself
      const bm = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        uniforms: { uC: { value: new THREE.Color(pal.alt) }, uTime: { value: 0 }, ...MU },
        vertexShader: 'varying vec3 vN; varying vec3 vW; varying vec3 vP; void main(){ vP=position; vN=normalize(mat3(modelMatrix)*normal); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
        fragmentShader: 'uniform vec3 uC; uniform float uTime, uBeat; varying vec3 vN; varying vec3 vW; varying vec3 vP; void main(){ vec3 V=normalize(cameraPosition-vW); float f=pow(max(1. - abs(dot(normalize(vN),V)), 0.),2.5); float sw=0.5+0.5*sin(atan(vP.z,vP.x)*6.+vP.y*0.6-uTime*3.); gl_FragColor=vec4(uC*(f*(0.5+0.6*uBeat)+pow(sw,8.)*0.12),1.); }',
      });
      level.mats.push(bm);
      hub.add(new THREE.Mesh(new THREE.SphereGeometry(HUB + 1.5, 32, 16), bm));
      hub.position.copy(n.pos);
      group.add(hub);
    }
  }

  // --- entry chute into fork A, starting at an arrival portal
  {
    const A = level.nodes.A.pos;
    const d = new THREE.Vector3();
    for (const i of level.out.A) {
      const p = level.edges[i].path;
      const k = Math.min(p.n, Math.round(30 / p.step));
      d.add(new THREE.Vector3().fromArray(p.pos, k * 3).sub(A).normalize());
    }
    d.y = Math.min(d.y, 0.05); d.normalize();
    const pts = [];
    for (let i = 0; i <= 40; i++) {
      const f = i / 40, dist = (1 - f) * 150;
      pts.push(A.clone().addScaledVector(d, -dist).add(new THREE.Vector3(0, 30 * (1 - f) * (1 - f), 0)).toArray());
    }
    const path = buildPath(pts);
    const mats = tube(path, 'entry', null, 0.71);
    mats[0].uniforms.uCutB.value = HUB;
    level.entry = { cutOut: 0, cutIn: HUB, overlapOut: 0, overlapIn: HUB, data: { id: '00', name: 'Arrival', detail: 'Lean to choose your first slide.', kind: 'entry', seconds: 0 }, idx: -1, path, kind: 'entry', from: null, to: 'A', bubbles: [], pads: [], gates: [], hoops: [], mats };
    const ap = new THREE.Mesh(new THREE.CircleGeometry(9, 48), swirlMaterial('#ffffff', L.color, { inner: 0.0, speed: -2, alpha: 0.7 }));
    ap.position.fromArray(path.pos, 0);
    ap.lookAt(ap.position.clone().add(d));
    level.mats.push(ap.material);
    group.add(ap);
  }

  addCollectibles(level, group);
  addSetPieces(level, group);
  addLivingSky(level, group);
  addNPCs(level, group);
  return level;
}

// Water surface for one slide. The stream banks up the outside of each turn
// by the same balance of slide pull and centrifugal force the riders feel,
// so it sits where a rider at pace sits.
function waterGeometry(path, pace, air) {
  const N = path.n + 1, SEG = 18, HALF = 0.64, G = 26;
  const bank = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const eff = Math.max(G + pace * pace * path.vertK[i], 0.3 * G);
    bank[i] = Math.max(-1.0, Math.min(1.0, Math.atan2(-pace * pace * path.latK[i], eff))) * 0.85;
  }
  for (let k = 0; k < 6; k++) for (let i = 1; i < N - 1; i++) bank[i] = (bank[i - 1] + 2 * bank[i] + bank[i + 1]) / 4;
  const pos = [], nor = [], uv = [], ath = [], tan = [], idx = [];
  const fr = newFrame(), off = new THREE.Vector3(), rad = R - 0.13;
  for (let i = 0; i < N; i++) {
    const s = i * path.step;
    sampleFrame(path, s, fr);
    for (let j = 0; j <= SEG; j++) {
      const th = bank[i] + (j / SEG - 0.5) * 2 * HALF;
      surfaceOffset(fr, th, rad, off);
      pos.push(fr.pos.x + off.x, fr.pos.y + off.y, fr.pos.z + off.z);
      nor.push(-off.x / rad, -off.y / rad, -off.z / rad);
      uv.push(j / SEG, s); ath.push(th); tan.push(fr.tan.x, fr.tan.y, fr.tan.z);
    }
  }
  for (let i = 0; i < N - 1; i++) {
    const s = i * path.step;
    if (air && s + path.step > air[0] && s < air[1]) continue;
    for (let j = 0; j < SEG; j++) { const a = i * (SEG + 1) + j, b = a + SEG + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aTh', new THREE.Float32BufferAttribute(ath, 1));
  g.setAttribute('aTan', new THREE.Float32BufferAttribute(tan, 3));
  g.setIndex(idx);
  g.computeBoundingSphere();
  return g;
}

function portalDir(level, id) {
  const inc = level.edges.find((e) => e.to === id);
  if (!inc) return new THREE.Vector3(1, 0, 0);
  return new THREE.Vector3().fromArray(inc.path.tan, inc.path.n * 3);
}

function addJumpLips(group, path, air, mat) {
  // A flared kicker at takeoff and a wide catch funnel at landing.
  const fr = newFrame();
  for (const [s, flare] of [[air[0], 1], [air[1], -1]]) {
    sampleFrame(path, s, fr);
    const g = new THREE.TorusGeometry(R + 0.6, 0.6, 8, 32, Math.PI * 1.2);
    const m = new THREE.Mesh(g, mat);
    m.position.copy(fr.pos);
    const basis = new THREE.Matrix4().makeBasis(fr.right, fr.up, fr.tan.clone().negate());
    m.quaternion.setFromRotationMatrix(basis);
    m.rotateZ(Math.PI + Math.PI * -0.1);
    if (flare < 0) m.scale.setScalar(1.6);
    group.add(m);
  }
}

function addCollectibles(level, group) {
  const rand = rng(level.data.id * 977);
  const bubbles = [], pads = [];
  const fr = newFrame(), off = new THREE.Vector3();
  level.edges.forEach((edge) => {
    const len = edge.path.len;
    edge.bubbles = []; edge.pads = [];
    let s = 40;
    while (s < len - 40) {
      if (edge.air && s > edge.air[0] - 10 && s < edge.air[1] + 10) { s += 20; continue; }
      // a run of bubbles weaving across the channel
      const spiral = rand() < 0.22; // a corkscrew line that takes you over the top
      const count = spiral ? 14 : 5 + Math.floor(rand() * 5);
      const th0 = (rand() - 0.5) * 2.2, amp = 0.3 + rand() * 0.6, ph = rand() * 6, dir = rand() < 0.5 ? -1 : 1;
      for (let k = 0; k < count && s < len - 30; k++) {
        let th = spiral ? th0 * 0.3 + dir * k * 0.48 : Math.max(-2.2, Math.min(2.2, th0 + Math.sin(ph + k * 0.6) * amp));
        th = Math.atan2(Math.sin(th), Math.cos(th));
        edge.bubbles.push({ s, th, i: bubbles.length });
        bubbles.push({ edge, s, th });
        s += 7;
      }
      s += edge.kind === 'flow' ? 25 + rand() * 30 : 50 + rand() * 50;
    }
    if (edge.kind !== 'flow') {
      for (let ps = 90; ps < len - 60; ps += 110 + rand() * 80) {
        if (edge.air && ps > edge.air[0] - 30 && ps < edge.air[1] + 10) continue;
        const th = [-0.55, 0, 0.55][Math.floor(rand() * 3)];
        edge.pads.push({ s: ps, th, i: pads.length });
        pads.push({ edge, s: ps, th });
      }
    }
  });
  // bubbles: gold core + additive halo
  // star gems: a faceted gold crystal that turns on its own axis inside a soft glow
  const coreMat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, ...MU },
    vertexShader: /* glsl */`
      uniform float uTime; varying vec3 vW; varying float vH;
      void main(){
        vec3 c = instanceMatrix[3].xyz;
        float ph = c.x*0.37 + c.z*0.23, a = uTime*2.2 + ph, ca = cos(a), sa = sin(a);
        vec3 p = position;
        p.xz = mat2(ca, -sa, sa, ca) * p.xz;
        p.y += 0.12 * sin(uTime*2.6 + ph);
        vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.);
        vW = w.xyz; vH = position.y;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */`
      uniform float uBeat; varying vec3 vW; varying float vH;
      void main(){
        vec3 n = normalize(cross(dFdx(vW), dFdy(vW)));            // true facets
        vec3 V = normalize(cameraPosition - vW);
        if (dot(n, V) < 0.) n = -n;
        float d = max(dot(n, V), 0.);
        vec3 R = reflect(-V, n);
        float k1 = pow(max(dot(R, normalize(vec3(0.3, 0.9, 0.3))), 0.), 12.);
        float k2 = pow(max(dot(R, normalize(vec3(-0.6, 0.2, -0.7))), 0.), 6.);
        vec3 deep = vec3(0.95, 0.42, 0.04), gold = vec3(1.0, 0.76, 0.2), hot = vec3(1.0, 0.97, 0.8);
        vec3 c = mix(deep, gold, 0.25 + 0.75*d) * (0.7 + 0.25*vH);
        c += hot * (k1*1.6 + k2*0.5) + gold * pow(1. - d, 3.) * 0.8;
        gl_FragColor = vec4(c * (1.05 + 0.6*uBeat), 1.);
      }`,
  });
  level.mats.push(coreMat);
  const gemGeo = new THREE.OctahedronGeometry(0.62, 0); gemGeo.scale(0.78, 1.15, 0.78);
  const core = new THREE.InstancedMesh(gemGeo, coreMat, bubbles.length);
  const haloMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { ...MU },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.,0.,0.,1.); float sc = length(instanceMatrix[0].xyz); mv.xy += position.xy * sc; gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float uBeat; varying vec2 vUv; void main(){ vec2 p = vUv*2.-1.; float r = length(p); float g = exp(-r*r*5.)*0.3 + exp(-abs(p.x)*26.)*exp(-abs(p.y)*3.5)*0.3 + exp(-abs(p.y)*26.)*exp(-abs(p.x)*3.5)*0.3; gl_FragColor = vec4(vec3(1.,0.72,0.25) * g * (0.8 + 0.6*uBeat) * smoothstep(1., 0.7, r), 1.); }',
  });
  const halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.4, 3.4), haloMat, bubbles.length);
  halo.frustumCulled = false; core.frustumCulled = false;
  const m = new THREE.Matrix4();
  bubbles.forEach((b, i) => {
    sampleFrame(b.edge.path, b.s, fr);
    surfaceOffset(fr, b.th, R - 1.5, off);
    b.pos = fr.pos.clone().add(off);
    m.makeTranslation(b.pos.x, b.pos.y, b.pos.z);
    core.setMatrixAt(i, m); halo.setMatrixAt(i, m);
  });
  group.add(core, halo);
  level.bubbleMeshes = [core, halo];
  level.bubbles = bubbles;

  if (!CHEVRON) CHEVRON = chevronTexture();
  const padMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.2, 4.2),
    new THREE.MeshBasicMaterial({ map: CHEVRON, color: 0x7ff6ff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }), Math.max(1, pads.length));
  pads.forEach((p, i) => {
    sampleFrame(p.edge.path, p.s, fr);
    surfaceOffset(fr, p.th, R - 0.22, off);
    const pos = fr.pos.clone().add(off);
    const n = off.clone().normalize().negate(); // surface normal (toward axis)
    const fwd = fr.tan.clone();
    const x = new THREE.Vector3().crossVectors(fwd, n).normalize();
    // plane: +Y of the chevron texture points downstream, normal = n
    m.makeBasis(x, fwd, n).setPosition(pos);
    padMesh.setMatrixAt(i, m);
  });
  padMesh.count = pads.length;
  group.add(padMesh);

  // spinners: rotating walls with one gap; line up with the gap or splash out
  const spinMat = new THREE.MeshBasicMaterial({ color: 0xff2d55, transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false });
  const spinEdge = new THREE.MeshBasicMaterial({ color: 0xffd05e });
  const spinBack = new THREE.MeshBasicMaterial({ color: 0x14020a, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false });
  const gapMat = new THREE.MeshBasicMaterial({ color: 0x5dff9b, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
  const GAP = 0.85;
  const ringG = new THREE.RingGeometry(0.6, R - 0.05, 48, 1, GAP, Math.PI * 2 - 2 * GAP);
  const rimG = new THREE.TorusGeometry(R - 0.2, 0.35, 6, 48, Math.PI * 2 - 2 * GAP);
  const gapG = new THREE.TorusGeometry(R - 0.2, 0.3, 6, 16, 2 * GAP);
  // hoops: fly through for boost, on the beat for PERFECT
  const hoopMat = new THREE.MeshBasicMaterial({ color: 0x7ff6ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false });
  const hoopG = new THREE.TorusGeometry(1.7, 0.18, 8, 32);
  level.spinners = []; level.hoops = [];
  level.edges.forEach((edge) => {
    const len = edge.path.len;
    edge.gates = []; edge.hoops = [];
    const avoid = (x) => x < 60 || x > len - 130 || (edge.air && x > edge.air[0] - 30 && x < edge.air[1] + 20);
    if (edge.kind !== 'flow') {
      for (let x = 140 + rand() * 60; x < len; x += 170 + rand() * 120) {
        if (avoid(x)) continue;
        sampleFrame(edge.path, x, fr);
        const g = new THREE.Group();
        g.position.copy(fr.pos);
        g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fr.right, fr.up, fr.tan.clone().negate()));
        const rot = new THREE.Group();
        const back = new THREE.Mesh(ringG, spinBack); back.position.z = -0.25; back.renderOrder = -1; rot.add(back);   // silhouette behind the wall
        rot.add(new THREE.Mesh(ringG, spinMat));
        const rim = new THREE.Mesh(rimG, spinEdge); rim.rotation.z = GAP; rot.add(rim);
        const gl = new THREE.Mesh(gapG, gapMat); gl.rotation.z = -GAP; rot.add(gl);
        g.add(rot); group.add(g);
        const sp = { s: x, th0: (rand() - 0.5) * 2.4, w: (rand() < 0.5 ? -1 : 1) * (0.35 + rand() * 0.5), rot, gap: GAP };
        edge.gates.push(sp); level.spinners.push(sp);
      }
    }
    for (let x = 90 + rand() * 60; x < len; x += (edge.kind === 'flow' ? 70 : 150) + rand() * 80) {
      if (avoid(x)) continue;
      const th = (rand() - 0.5) * 3.4;
      sampleFrame(edge.path, x, fr);
      surfaceOffset(fr, th, R - 2.0, off);
      const h = new THREE.Mesh(hoopG, hoopMat);
      h.position.copy(fr.pos).add(off);
      h.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(fr.right, fr.up, fr.tan.clone().negate()));
      group.add(h);
      const hp = { s: x, th, mesh: h };
      edge.hoops.push(hp); level.hoops.push(hp);
    }
  });
  level.hoopMat = hoopMat;
}

export function resetEdgeBubbles(level, edge) {
  const [core, halo] = level.bubbleMeshes;
  const m = new THREE.Matrix4();
  for (const b of edge.bubbles) {
    if (!b.taken) continue;
    b.taken = false;
    const p = level.bubbles[b.i].pos;
    m.makeTranslation(p.x, p.y, p.z);
    core.setMatrixAt(b.i, m); halo.setMatrixAt(b.i, m);
  }
  core.instanceMatrix.needsUpdate = true; halo.instanceMatrix.needsUpdate = true;
  for (const h of edge.hoops || []) { h.taken = false; h.mesh.visible = true; }
  for (const g of edge.gates || []) g.passed = false;
}

export function hideBubble(level, i) {
  const m = new THREE.Matrix4().makeScale(0, 0, 0);
  for (const im of level.bubbleMeshes) { im.setMatrixAt(i, m); im.instanceMatrix.needsUpdate = true; }
}

// ---------- other riders
function addNPCs(level, group) {
  const rand = rng(level.data.id * 7 + 3);
  const tubeColors = [0xffc928, 0xff6fb8, 0x59eafa, 0xff8a4c, 0xb48cff];
  for (let i = 0; i < 6; i++) {
    const mesh = makeRider({ tubeColor: tubeColors[i % tubeColors.length] });
    mesh.scale.setScalar(1.15);
    group.add(mesh);
    const edge = level.edges[Math.floor(rand() * level.edges.length)];
    level.npcs.push({ mesh, edge, s: rand() * edge.path.len, th: (rand() - 0.5) * 0.6, ph: rand() * 6, rand });
  }
}

const _f = newFrame(), _o = new THREE.Vector3(), _m = new THREE.Matrix4(), _u = new THREE.Vector3(), _r = new THREE.Vector3(), _b = new THREE.Vector3();
export function updateNPCs(level, dt, t) {
  for (const n of level.npcs) {
    const v = n.edge.path.len / Math.max(4, n.edge.data.seconds) * 0.95;
    n.s += v * dt;
    if (n.s >= n.edge.path.len) {
      const node = n.edge.to;
      let opts = level.out[node];
      if (!opts || !opts.length) opts = level.out.A;
      n.edge = level.edges[opts[Math.floor(n.rand() * opts.length)]];
      n.s = 0;
    }
    sampleFrame(n.edge.path, n.s, _f);
    let th = Math.max(-1.4, Math.min(1.4, n.th + Math.sin(t * 0.7 + n.ph) * 0.5 - _f.latK * 40));
    // high-five: main.js asks the rider to climb toward the other tube
    if (n.faceK > 0.01) {
      n.faceA = (n.faceA ?? th) + Math.atan2(Math.sin(n.faceTh - (n.faceA ?? th)), Math.cos(n.faceTh - (n.faceA ?? th))) * Math.min(1, dt * 5);
      const k = Math.min(1, n.faceK * 1.5);
      th = th + Math.atan2(Math.sin(n.faceA - th), Math.cos(n.faceA - th)) * k;
      n.faceK = Math.max(0, n.faceK - dt * 1.2);
    } else n.faceA = null;
    surfaceOffset(_f, th, R - 0.1, _o);
    _u.copy(_o).normalize().negate();
    _r.crossVectors(_f.tan, _u).normalize();
    _b.copy(_f.tan).negate();
    _m.makeBasis(_r, _u, _b);
    n.mesh.quaternion.setFromRotationMatrix(_m);
    n.mesh.position.copy(_f.pos).add(_o);
  }
}

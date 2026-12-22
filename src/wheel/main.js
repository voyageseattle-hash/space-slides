// The Hamster Works: a playable test of the Big Wheel, separate from the main
// game. Ride into the spinning ring, line your tube up with a door as it
// passes an exit, and shoot out. First to three escapes wins.
import * as THREE from 'three';
import { R, sampleFrame, newFrame, surfaceOffset } from '../track.js';
import { ENV, RIDER } from '../tubes.js';
import { initSky, bakeSky, makeSky } from '../sky.js';
import { makeRider, riderReady, riderCheer, riderBump, riderSplash, riderBrace } from '../rider.js';
import { Audio } from '../audio.js';
import { Music, BEAT } from '../music.js';
import { Post, Particles, Fireworks, makeDust } from '../fx.js';
import { Input } from '../input.js';
import { Pads } from '../pad.js';
import { TouchControls } from '../touch.js';
import { buildCourse, EXITS, RING_R, RING_LEN, DOORS, DOOR_HALF, BEATS_PER_TURN, doorBeat, ringSpin, ringAngle } from './course.js';
import { mats, SPIN, HOLE, clearTube, waterFor, clamps, ringParts, makeHammer, hammerAngle, HAMMER_ARM, exitMarks, cage, planet, bubble } from './look.js';

const $ = (id) => document.getElementById(id);
const TAU = Math.PI * 2, GOAL = 3;
const wrap = (a, p = TAU) => a - Math.round(a / p) * p;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------- scene
THREE.ColorManagement.enabled = false;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
const coarse = matchMedia('(pointer: coarse)').matches;
let pr = Math.min(devicePixelRatio, coarse ? 1.5 : 2); const prMax = pr;
renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight);
$('view').append(renderer.domElement);
initSky(renderer);
const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.2, 9000);
const post = new Post(renderer, scene, camera); post.strength = 0.5;
ENV.value = bakeSky(['#0a1a52', '#3a2fd0', '#7a3cff'], 8.4, new THREE.Vector3(-0.3, 0.8, 0.5));
const sky = makeSky(ENV.value); scene.add(sky, planet(), cage(290, new THREE.Vector3(62, -25, 0)));

const segs = buildCourse();
for (const g of Object.values(segs)) {
  const ring = g.id === 'ring';
  g.glass = clearTube(g.path, ring); scene.add(g.glass);
  g.water = waterFor(g.path, 46, g.id === 'feed' || ring ? 0 : 16, ring); scene.add(g.water);
  if (!ring) scene.add(clamps(g.path, g.id === 'feed' ? 16 : 40, g.len - (g.id === 'feed' ? 44 : 32), 16));
  g.hammerMesh = g.hammers.map((s) => { const h = makeHammer(g.path, s); scene.add(h); return h; });
}
const ringGroup = ringParts(segs.ring); scene.add(ringGroup, exitMarks(), bubble());
const dust = makeDust(420, 80); scene.add(dust);
const particles = new Particles(scene, 1300), fireworks = new Fireworks(scene, 6, 220);

// food pellets on every slide back and on the feed, collected by the player
const pellets = [];
for (const g of Object.values(segs)) if (g.id !== 'ring') {
  for (let s = g.id === 'feed' ? 30 : 62, i = 0; s < g.len - 45; s += 5, i++) {
    if (Math.floor(i / 7) % 2 || g.hammers.some((h) => Math.abs(h - s) < 12)) continue;
    pellets.push({ seg: g, s, th: 0.75 * Math.sin(i * 0.33 + g.len), taken: false });
  }
}
const fr = newFrame(), off = new THREE.Vector3(), M4 = new THREE.Matrix4(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const pelMesh = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.3, 0.45, 4, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.15, 0.8, 0.25) }), pellets.length);
pelMesh.frustumCulled = false; scene.add(pelMesh);
pellets.forEach((p) => {
  sampleFrame(p.seg.path, p.s, fr); surfaceOffset(fr, p.th, R - 1.3, off);
  p.m = new THREE.Matrix4().makeRotationZ(0.6).setPosition(fr.pos.clone().add(off));
});
function resetPellets(seg) { pellets.forEach((p, i) => { if (!seg || p.seg === seg) { p.taken = false; pelMesh.setMatrixAt(i, p.m); } }); pelMesh.instanceMatrix.needsUpdate = true; }
resetPellets();

// ---------------------------------------------------------------- state
const settings = { touchSteer: 'drag', rumble: true };
const audio = new Audio(), music = new Music(audio), pads = new Pads(settings), touch = new TouchControls(settings), input = new Input(pads, touch);
const mkRider = (name, css, color) => ({ name, css, mesh: makeRider(color == null ? {} : { tubeColor: color }) });
const you = mkRider('You', '#ff5fb0', null);
const riders = [you, mkRider('Nova', '#6fe9ff', 0x2fd8f5), mkRider('Blitz', '#ffa45c', 0xff8a2a), mkRider('Mochi', '#b684ff', 0x9a5cff)];
riders.forEach((r) => scene.add(r.mesh));
let mode = 'title', T = 0, clock = 0, slow = 0, shake = 0, flash = 0, order = 0, best = null;
try { best = JSON.parse(localStorage.getItem('hamsterworks.best')); } catch {}

function resetRider(r, i) {
  Object.assign(r, { seg: segs.feed, prev: segs.top, prevEnd: segs.top.len, s: 34 + (i ? 9 * i : 0) - (r === you ? 12 : 0), v: 30, boost: 0, th: r === you ? 0 : [0, -0.7, 0.7, 0][i], om: 0, steer: 0,
    escapes: 0, laps: 0, hitT: 0, done: 0, wob: 0, score: 0, combo: 0, perfects: 0, misses: 0, aim: 0, off: 0, thGoal: 0, passed: null, snap: true });
}
function start() {
  riders.forEach(resetRider); resetPellets();
  mode = 'ride'; T = 0; order = 0; slow = 0;
  document.body.className = 'ride' + (lastDev === 'touch' ? ' dev-touch' : '');
  audio.start(); music.play('l2'); music.setIntensity(0.1);
  $('title').hidden = true; $('over').hidden = true; $('pause').hidden = true;
  drawEscapes(); pop('RIDE!', '#7dffb0');
  tip(lastDev === 'touch' ? 'Drag left thumb to steer. TUCK is faster, BRAKE is slower.' : 'Steer with the arrow keys. Up is faster, down is slower.', 6);
}

// ---------------------------------------------------------------- doors
// Seconds until a door is at this exit, measured from the nearest pass:
// negative = one has just gone by.
const spb = () => 60 / BEAT.bpm;
const omega = () => TAU / (BEATS_PER_TURN * spb());
const doorGap = (angle, spin = SPIN.value) => wrap(angle - spin, TAU / DOORS);
const period = () => doorBeat * spb();
// how well timed a rider is for the exit ahead: 0 = spot on, + = late, - = early
function timing(r, e) {
  const d = (((e.s - r.s) % RING_LEN) + RING_LEN) % RING_LEN;
  const pre = r.seg.id === 'feed' ? r.seg.len - r.s + e.s : d;
  const arrive = pre / Math.max(12, r.v + r.boost * 0.6);
  return { dist: pre, err: wrap(arrive - doorGap(e.angle) / omega(), period()) };
}
function nextExit(r) {
  if (r.seg.id === 'feed') return EXITS[0];
  if (r.seg.id !== 'ring') return null;
  return EXITS.find((e) => e.s > r.s) || EXITS[0];
}

// ---------------------------------------------------------------- riding
const G = 26;
function think(r) {                                 // rivals
  const e = nextExit(r); let tuck = 0, brake = 0, goal = 0;
  if (e) {
    if (r.aimFor !== e.id + r.laps) { r.aimFor = e.id + r.laps; r.off = (Math.random() + Math.random() + Math.random() - 1.5) * (r.escapes > you.escapes ? 2.9 : 2); }
    const { err, dist } = timing(r, e), x = err + r.off;
    if (dist < 230) { if (x > 0.08) tuck = 1; else if (x < -0.08) brake = 1; }
    if (dist > 45) goal = r.thGoal;
  } else {
    const lead = r.escapes - you.escapes;           // keep the pack together
    tuck = lead > 0 ? 0 : 0.5; goal = r.thGoal;
  }
  if (Math.random() < 0.006) r.thGoal = (Math.random() - 0.5) * 1.5;
  if (r.seg.id === 'ring') for (const p of segs.ring.posts) {
    const ahead = wrap(ringAngle(r.s) - p.a - SPIN.value) * RING_R;
    if (ahead > 0 && ahead < 55 && Math.abs(p.th - r.th) < 0.5) goal = r.th + (r.th >= p.th ? 0.6 : -0.6);
  }
  return { steer: clamp((goal - r.th) * 3 - r.om * 0.8, -1, 1), tuck, brake };
}

function hit(r, side, onBeat, what) {
  if (r.hitT > 0) return;
  r.hitT = 1.1; r.om += side * 3.2; r.wob = 0.4;
  riderBump(r.mesh, 1, side);
  if (onBeat && r === you) {
    r.boost = Math.min(26, r.boost + 14); r.score += 150; audio.pad(); pop('BEAT BOUNCE!', '#ffe27a'); burst(r, ['#ffe27a', '#ffffff'], 50, 10);
  } else {
    r.v *= 0.55; r.boost = 0; riderSplash(r.mesh);
    if (r === you) { r.combo = 0; audio.crash(); shake = 0.5; pads.rumble(0.8, 0.5, 220); touch.buzz(60); pop(what, '#ff8a7a'); }
    burst(r, ['#bff6ff', '#ffffff'], 40, 8);
  }
}

function escape(r, e, err) {
  const perfect = Math.abs(err) < 0.12;
  r.prev = r.seg; r.prevEnd = e.s; r.s -= e.s; r.seg = segs[e.id];
  r.escapes += e.worth; r.laps = 0; r.boost = Math.min(30, r.boost + (perfect ? 24 : 13)); r.passed = null;
  riderCheer(r.mesh, 1.6);
  if (r === you) {
    resetPellets(r.seg); resetPellets(segs.feed); tipT = 0;
    r.score += (perfect ? 1000 : 500) * e.worth; r.combo++;
    audio.launch(0.9); if (perfect) { audio.trick(2); r.perfects++; slow = 0.55; flash = 0.14; }
    pads.rumble(0.9, 0.9, 350); touch.buzz(80);
    pop(perfect ? 'PERFECT ESCAPE!' : e.worth > 1 ? 'SECRET ESCAPE!' : 'ESCAPED!', e.color, e.worth > 1 ? 'Counts as two' : '');
    burst(r, ['#ff9bd4', '#ffe27a', '#7ff6ff', '#b684ff'], perfect ? 150 : 90, 16);
    const p = r.mesh.position; for (let i = 0; i < (perfect ? 4 : 2); i++) fireworks.launch(new THREE.Vector3(p.x + (Math.random() - .5) * 90, p.y + (Math.random() - .5) * 90, p.z + (Math.random() - .5) * 70), e.color, '#ffffff', 45);
    music.setIntensity(Math.min(1, 0.15 + r.escapes * 0.3)); drawEscapes();
  } else toast(`${r.name} escaped`, r.css);
  if (r.escapes >= GOAL && !r.done) { r.done = ++order; r.time = T; if (r === you) finish(); else toast(`${r.name} finished!`, r.css); }
}

function ride(r, inp, dt) {
  const ring = r.seg.id === 'ring';
  r.steer = inp.steer; r.hitT = Math.max(0, r.hitT - dt);
  const want = (ring ? 46 : 48) + 20 * inp.tuck - 20 * inp.brake;
  r.v += (want - r.v) * (1 - Math.exp(-dt * 2.2)); r.boost *= Math.exp(-dt * 0.9);
  const vel = r.v + r.boost, s0 = r.s; r.s += vel * dt;
  // sideways: pinned to the floor by speed, carved up the walls by steering
  sampleFrame(r.seg.path, Math.min(r.s, r.seg.len), fr);
  const eff = Math.max(G + vel * vel * fr.vertK, 0.3 * G);
  r.om += ((-eff * Math.sin(r.th) - vel * vel * fr.latK * Math.cos(r.th) + inp.steer * (16 + 0.8 * eff)) / R - 3 * r.om) * dt;
  r.th += r.om * dt;
  if (Math.abs(r.th) > Math.PI) { r.th = wrap(r.th); if (r === you) { r.score += 200; pop('BARREL ROLL!', '#7ff6ff'); audio.trick(1); } }

  if (ring) {
    const a = ringAngle(r.s);
    for (const p of segs.ring.posts) {
      if (Math.abs(wrap(a - p.a - SPIN.value)) * RING_R > 1.8) continue;
      const side = wrap(r.th - p.th);
      if (Math.abs(side) * R < 1.75) hit(r, Math.sign(side) || 1, music.beatError() < 0.13, 'BONK!');
    }
    for (const p of segs.ring.pads) if (Math.abs(wrap(a - p.a - SPIN.value)) * RING_R < 3.6 && Math.abs(wrap(r.th - p.th)) * R < 2.3 && r.boost < 12) {
      r.boost += 13; if (r === you) { audio.pad(); r.score += 50; pop('BOOST', '#ffd05e'); burst(r, ['#ffd05e', '#ffffff'], 30, 7); }
    }
    for (const e of EXITS) {
      if (!(s0 < e.s && r.s >= e.s)) continue;
      const err = doorGap(e.angle) / omega();       // + = the door is still on its way, so you're early
      const lined = Math.abs(r.th) < 0.95;
      if (Math.abs(err) < e.win && lined) { escape(r, e, err); return; }
      if (r === you) {
        r.misses++;
        if (Math.abs(err) < e.win) pop('TOO HIGH ON THE WALL', '#ffb0a0', 'Drop to the floor to go through a door');
        else pop(err > 0 ? 'TOO EARLY' : 'TOO LATE', '#ffb0a0', `${Math.abs(err).toFixed(1)} seconds off the ${e.id} door`);
        audio.bump();
      }
    }
    if (r.s >= RING_LEN) { r.s -= RING_LEN; r.laps++; r.prev = segs.ring; r.prevEnd = RING_LEN; }
  } else {
    r.seg.hammers.forEach((hs, i) => {
      if (Math.abs(r.s - hs) > 1.7) return;
      const ph = hammerAngle(BEAT.t, i), hx = Math.sin(ph) * HAMMER_ARM, hy = 4.8 - Math.cos(ph) * HAMMER_ARM;
      const x = Math.sin(r.th) * 3.9, y = -Math.cos(r.th) * 3.9;
      if (Math.hypot(x - hx, y - hy) < 1.95) hit(r, Math.sign(x - hx) || 1, false, 'HAMMERED!');
    });
    if (r === you) pellets.forEach((p, i) => {
      if (p.taken || p.seg !== r.seg || Math.abs(p.s - r.s) > 2 || Math.abs(wrap(p.th - r.th)) * R > 2.1) return;
      p.taken = true; pelMesh.setMatrixAt(i, ZERO); pelMesh.instanceMatrix.needsUpdate = true;
      r.streak = (r.streak || 0) + 1; r.score += 10; r.boost = Math.min(18, r.boost + 1); audio.pickup(r.streak % 8);
    });
    if (r.s >= r.seg.len) {
      const was = r.seg; r.s -= was.len; r.prev = was; r.prevEnd = was.len; r.seg = segs[was.next];
      if (r === you && r.seg.id === 'ring') { audio.warp(); if (!r.told) { r.told = true; tip('Get the marker into the green zone before the door: speed up if you’re late, brake if you’re early.', 8); } }
    }
  }
}

function bumps() {
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
    const a = riders[i], b = riders[j]; if (a.seg !== b.seg) continue;
    const ds = a.s - b.s, side = wrap(a.th - b.th) * R;
    if (Math.abs(ds) > 2.2 || Math.abs(side) > 2.2 || (a.bumpT || 0) > clock) continue;
    a.bumpT = b.bumpT = clock + 0.35;
    const k = Math.sign(side) || (Math.random() < 0.5 ? 1 : -1), dv = a.v - b.v;
    a.om += k * 1.9; b.om -= k * 1.9; a.v -= dv * 0.6; b.v += dv * 0.6;
    if (Math.abs(ds) > 1) { const f = ds > 0 ? a : b; f.boost = Math.min(20, f.boost + 5); }
    riderBump(a.mesh, 0.7, k); riderBump(b.mesh, 0.7, -k);
    if (a === you) { audio.bump(); shake = Math.max(shake, 0.2); pads.rumble(0.4, 0.3, 110); burst(a, ['#bff6ff', '#ffffff'], 22, 6); }
  }
}

// ---------------------------------------------------------------- placing things
const basis = new THREE.Matrix4(), up = new THREE.Vector3(), rt = new THREE.Vector3(), back = new THREE.Vector3(), qT = new THREE.Quaternion(), vF = new THREE.Vector3();
// frame at a distance ahead of (or behind) a rider, across tube joins
function frameAt(r, d, out) {
  let g = r.seg, s = r.s + d;
  if (s < 0) { g = r.prev; s += r.prevEnd; } else if (s > g.len) { s -= g.len; g = g.id === 'ring' ? g : segs[g.next]; }
  return sampleFrame(g.path, clamp(s, 0, g.len), out);
}
function pose(r, dt) {
  frameAt(r, 0, fr); surfaceOffset(fr, r.th, R - 0.15, off);
  up.copy(off).normalize().negate(); rt.crossVectors(fr.tan, up).normalize(); back.copy(fr.tan).negate();
  qT.setFromRotationMatrix(basis.makeBasis(rt, up, back));
  const m = r.mesh; m.position.copy(fr.pos).add(off);
  if (r.snap) { m.quaternion.copy(qT); r.snap = false; } else m.quaternion.slerp(qT, 1 - Math.exp(-dt * 22));
  if (r.wob > 0.01) { m.rotateZ(r.wob * Math.sin(clock * 24)); r.wob *= Math.exp(-dt * 3.5); }
  const b = m.userData.body; b.rotation.z += (-r.steer * 0.35 - b.rotation.z) * Math.min(1, dt * 8);
  m.visible = r === you || mode === 'title' || m.position.distanceToSquared(camera.position) > 20;   // don't let a rival fill the screen
  riderBrace(m, Math.min(1, r.boost / 22));
  const w = r.seg.water.material.uniforms.uWake.value[riders.indexOf(r)];
  for (const g of Object.values(segs)) g.water.material.uniforms.uWake.value[riders.indexOf(r)].set(-1e9, 0);
  w.set(r.s, r.th);
}
const cf = newFrame(), look = new THREE.Vector3(), cPos = new THREE.Vector3(), cUp = new THREE.Vector3(0, 1, 0), camS = { up: new THREE.Vector3(0, 1, 0), look: new THREE.Vector3(), hot: false };
function chase(dt) {
  frameAt(you, -8.6, cf); surfaceOffset(cf, you.th * 0.75, 0.55, off); cPos.copy(cf.pos).add(off);
  frameAt(you, 9, cf); surfaceOffset(cf, you.th * 0.45, 1.9, off); look.copy(cf.pos).add(off);
  cUp.copy(you.mesh.position).sub(frameAt(you, 0, cf).pos).negate().normalize().lerp(cf.up, 0.55).normalize();
  if (!camS.hot) { camS.up.copy(cUp); camS.look.copy(look); camS.hot = true; }
  camS.up.lerp(cUp, 1 - Math.exp(-dt * 9)).normalize(); camS.look.lerp(look, 1 - Math.exp(-dt * 26));
  camera.position.copy(cPos); camera.up.copy(camS.up);
  if (shake > 0.01) { camera.position.x += (Math.random() - .5) * shake; camera.position.y += (Math.random() - .5) * shake; shake *= Math.exp(-dt * 6); }
  camera.lookAt(camS.look);
  setFov(70 + clamp((you.v + you.boost - 40) * 0.42, 0, 20), dt);
}
function orbit(dt) {
  const a = 1.15 + Math.sin(clock * 0.09) * 0.75;
  camera.position.set(Math.cos(a) * 165, 34 + Math.sin(clock * 0.13) * 26, Math.sin(a) * 165); camera.up.set(0, 1, 0); camera.lookAt(camera.aspect > 1 ? -22 : 0, camera.aspect > 1 ? 0 : -30, 0); setFov(58, dt); camS.hot = false;
}
function setFov(f, dt) {
  if (camera.aspect < 1.2) f = Math.min(112, 2 * Math.atan(Math.tan(f * Math.PI / 360) * 1.2 / camera.aspect) * 180 / Math.PI);
  camera.fov += (f - camera.fov) * Math.min(1, dt * 4); camera.updateProjectionMatrix();
}
const col = new THREE.Color();
function burst(r, colors, n, speed) {
  const m = r.mesh; back.set(0, 0, -1).applyQuaternion(m.quaternion); up.set(0, 1, 0).applyQuaternion(m.quaternion); rt.set(1, 0, 0).applyQuaternion(m.quaternion);
  const p = m.position.clone().addScaledVector(up, 1);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * TAU, sp = speed * (0.4 + Math.random());
    vF.copy(rt).multiplyScalar(Math.cos(a) * sp).addScaledVector(up, Math.sin(a) * sp * 0.8).addScaledVector(back, (r.v + r.boost) * (0.75 + Math.random() * 0.35));
    particles.emit(p, vF, col.set(colors[i % colors.length]).multiplyScalar(1.4), 0.2 + Math.random() * 0.3, 0.4 + Math.random() * 0.6);
  }
}
function spray(dt) {
  for (const r of riders) {
    const n = (r === you ? 80 : 30) * dt * (0.4 + Math.abs(r.steer) + r.boost / 14);
    back.set(0, 0, 1).applyQuaternion(r.mesh.quaternion); up.set(0, 1, 0).applyQuaternion(r.mesh.quaternion); rt.set(1, 0, 0).applyQuaternion(r.mesh.quaternion);
    for (let i = 0; i < n || Math.random() < n - i; i++) {
      const x = Math.random() - .5, p = off.copy(r.mesh.position).addScaledVector(rt, x * 2).addScaledVector(back, 0.9).addScaledVector(up, 0.2);
      vF.copy(back).multiplyScalar(-(r.v + r.boost) * 0.72).addScaledVector(up, 2 + Math.random() * 3).addScaledVector(rt, x * 5 - r.steer * 4);
      particles.emit(p, vF, col.setRGB(0.4, 0.75, 1), 0.1 + Math.random() * 0.14, 0.25 + Math.random() * 0.3, up.multiplyScalar(-14)); up.multiplyScalar(-1 / 14);
      if (i > 12) break;
    }
  }
}

// ---------------------------------------------------------------- HUD
let popT = 0, tipT = 0;
function pop(t, c = '#fff', sub = '') { const p = $('pop'); p.innerHTML = ''; const b = document.createElement('b'); b.textContent = t; b.style.color = c; p.append(b); if (sub) { const s = document.createElement('span'); s.textContent = sub; p.append(s); } p.classList.remove('go'); void p.offsetWidth; p.classList.add('go'); popT = sub ? 2.2 : 1.3; }
function tip(t, secs) { $('tip').textContent = t; $('tip').classList.add('on'); tipT = secs; }
function toast(t, c) { const d = document.createElement('div'); d.textContent = t; d.style.color = c; $('toasts').append(d); while ($('toasts').children.length > 3) $('toasts').firstChild.remove(); setTimeout(() => d.remove(), 2600); }
function drawEscapes() { $('esc').innerHTML = Array.from({ length: GOAL }, (_, i) => `<i class="${i < you.escapes ? 'on' : ''}"></i>`).join(''); }
// how far round the whole circuit, for places
function along(r) {
  if (r.done) return 1e6 - r.done;
  const f = r.seg.id === 'feed' ? 0.5 + 0.3 * r.s / r.seg.len : r.seg.id === 'ring' ? 0.8 + 0.19 * (r.s / RING_LEN) : 0.5 * (1 - (r.seg.len - r.s) / segs.secret.len);
  return r.escapes + f;
}
const place = () => 1 + riders.filter((r) => r !== you && along(r) > along(you)).length;
const dial = $('dial').getContext('2d');
function drawDial() {
  const c = $('dial'), k = c.width / 180, x = dial; x.setTransform(k, 0, 0, k, 0, 0); x.clearRect(0, 0, 180, 180); x.translate(90, 90);
  x.lineWidth = 15; x.strokeStyle = '#0a1c48cc'; x.beginPath(); x.arc(0, 0, 62, 0, TAU); x.stroke();
  x.lineWidth = 1.5; x.strokeStyle = '#bfe0ff88'; for (const q of [54.5, 69.5]) { x.beginPath(); x.arc(0, 0, q, 0, TAU); x.stroke(); }
  for (const e of EXITS) { x.lineWidth = 6; x.strokeStyle = e.color; x.beginPath(); x.arc(0, 0, 77, -e.angle - 0.2, -e.angle + 0.2); x.stroke(); }
  x.lineWidth = 13; x.strokeStyle = '#7dffb0'; for (let i = 0; i < DOORS; i++) { const a = -(SPIN.value + i * TAU / DOORS); x.beginPath(); x.arc(0, 0, 62, a - DOOR_HALF, a + DOOR_HALF); x.stroke(); }
  for (const r of [...riders].reverse()) {
    let a, q = 62;
    if (r.seg.id === 'ring') a = ringAngle(r.s); else if (r.seg.id === 'feed' && r.seg.len - r.s < 120) { a = Math.PI; q = 62; } else continue;
    const y0 = r.seg.id === 'feed' ? (r.seg.len - r.s) * 0.5 : 0;
    x.fillStyle = r.css; x.strokeStyle = '#fff'; x.lineWidth = r === you ? 2.5 : 0; x.beginPath(); x.arc(Math.cos(a) * q, -Math.sin(a) * q + y0, r === you ? 7.5 : 5, 0, TAU); x.fill(); if (r === you) x.stroke();
  }
}
let hudT = 0;
function hudTick(dt) {
  popT -= dt; if (popT <= 0) $('pop').classList.remove('go');
  tipT -= dt; if (tipT <= 0) $('tip').classList.remove('on');
  hudT += dt; if (hudT < 1 / 40) return; hudT = 0;
  drawDial();
  const p = place(); $('place').innerHTML = `${p}<small>${['st', 'nd', 'rd', 'th'][p - 1]}</small>`;
  $('time').textContent = fmt(T); $('score').textContent = you.score.toLocaleString();
  const e = nextExit(you), show = e && (you.seg.id === 'ring' || you.seg.len - you.s < 190);
  $('sync').classList.toggle('on', !!show);
  if (show) {
    const { err, dist } = timing(you, e), half = period() / 2, x = clamp(err / half, -1, 1), ok = Math.abs(err) < e.win * 0.9;
    $('mark').style.left = 50 + x * 50 + '%'; $('zone').style.width = (e.win / half) * 100 + '%';
    $('exname').textContent = e.name + (e.worth > 1 ? ' (counts as 2)' : ''); $('exname').style.color = e.color; $('exdist').textContent = Math.round(dist) + ' m';
    const cmd = ok ? 'HOLD IT' : err > 0 ? 'SPEED UP' : 'BRAKE'; $('cmd').textContent = cmd; $('sync').dataset.c = ok ? 'ok' : err > 0 ? 'up' : 'down';
  }
}
const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;
function finish() {
  mode = 'over'; const p = you.done, t = T, rec = !best || t < best.t;
  if (rec) { best = { t, p }; try { localStorage.setItem('hamsterworks.best', JSON.stringify(best)); } catch {} }
  setTimeout(() => {
    if (mode !== 'over') return;
    $('oplace').textContent = ['1st place!', '2nd place', '3rd place', '4th place'][p - 1];
    $('ostats').innerHTML = [['Time', fmt(t)], ['Best time', fmt(best.t)], ['Score', you.score.toLocaleString()], ['Perfect doors', you.perfects], ['Missed doors', you.misses]].map(([a, b]) => `<div><dt>${a}</dt><dd>${b}</dd></div>`).join('');
    $('over').hidden = false; document.body.className = 'menu'; $('again').focus(); audio.star();
  }, 2600);
}

// ---------------------------------------------------------------- loop
function sim(dt) {
  if (mode === 'pause') return;
  if (slow > 0) slow -= dt;
  const rate = slow > 0 ? 0.42 : 1; music.setRate(rate); music.update(dt); audio.setSlow(slow > 0 ? 1 : 0);
  dt *= rate; clock += dt; SPIN.value = ringSpin(BEAT.t) % TAU;
  const auto = mode !== 'ride'; if (!auto) T += dt;
  const inp = auto ? null : input.read();
  const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, spin1 = SPIN.value;
  for (let i = 0; i < n; i++) { SPIN.value = spin1 - omega() * h * (n - 1 - i); for (const r of riders) ride(r, r === you && !auto ? inp : think(r), h); bumps(); }
  SPIN.value = spin1;
  riders.forEach((r) => pose(r, dt));
  ringGroup.rotation.z = SPIN.value;
  ringGroup.userData.hatches.forEach((m, i) => { const a = SPIN.value + i * TAU / DOORS; let o = 0; for (const e of EXITS) o = Math.max(o, 1 - Math.abs(wrap(a - e.angle)) / (e.win * omega())); m.uniforms.uOpen.value = clamp(o * 2.5, 0, 1); m.uniforms.uTime.value = clock; });
  for (const g of Object.values(segs)) g.hammerMesh.forEach((m, i) => { m.userData.arm.rotation.z = hammerAngle(BEAT.t, i); });
  for (const m of mats) if (m.uniforms.uTime) m.uniforms.uTime.value = clock;
  RIDER.uRider.value.copy(you.mesh.position); RIDER.uSpeed.value = you.v;
  spray(dt); particles.update(dt); audio.setSpeed(mode === 'title' ? 10 : you.v + you.boost, false);
  if (mode === 'title') orbit(dt); else chase(dt);
  openExit();
  const px = renderer.getDrawingBufferSize(new THREE.Vector2()).y / (2 * Math.tan(camera.fov * Math.PI / 360));
  particles.mat.uniforms.uPx.value = px; dust.material.uniforms.uPx.value = px; dust.material.uniforms.uTime.value = clock; fireworks.update(dt, px);
  for (const m of sky.userData.mats) m.uniforms.uTime.value = clock; sky.userData.stars.material.uniforms.uPx.value = Math.max(1, pr);
  flash *= Math.exp(-dt * 5);
  if (mode === 'ride') hudTick(dt);
}
// while you're leaving through an exit, open that tube up and cut the ring away
function openExit() {
  const e = mode !== 'title' && EXITS.find((x) => x.id === you.seg.id && you.s < 70);
  if (e) HOLE.value.set(Math.cos(e.angle) * RING_R, Math.sin(e.angle) * RING_R, Math.sin(e.angle), -Math.cos(e.angle)); else HOLE.value.set(0, 0, 0, 0);
  for (const x of EXITS) { segs[x.id].glass.material.uniforms.uFull.value = x === e ? 1 : 0; segs[x.id].water.userData.cutA.value = x === e ? 0 : 16; }
}
const draw = () => post.render(mode === 'title' ? 0 : clamp(you.boost / 26, 0, 1), flash);

// ---------------------------------------------------------------- menus and input
let lastDev = coarse ? 'touch' : 'keys';
const setPause = (on) => { if (on && mode === 'ride') { mode = 'pause'; $('pause').hidden = false; $('resume').focus(); audio.ctx?.suspend(); document.body.className = 'menu'; } else if (!on && mode === 'pause') { mode = 'ride'; $('pause').hidden = true; audio.ctx?.resume(); document.body.className = 'ride' + (lastDev === 'touch' ? ' dev-touch' : ''); } };
const mute = () => { const m = !audio.muted; audio.setMuted(m); music.setMuted(m); $('mute').textContent = m ? 'Sound on' : 'Sound off'; };
for (const id of ['go', 'again', 'restart']) $(id).addEventListener('click', () => { audio.ctx?.resume(); start(); });
$('resume').addEventListener('click', () => setPause(false)); $('pausebtn').addEventListener('click', () => setPause(true)); $('mute').addEventListener('click', mute);
addEventListener('pointerdown', (e) => { lastDev = e.pointerType === 'touch' ? 'touch' : lastDev === 'touch' ? 'keys' : lastDev; if (mode === 'ride') document.body.classList.toggle('dev-touch', lastDev === 'touch'); });
addEventListener('keydown', (e) => { if (e.repeat) return; lastDev = 'keys'; document.body.classList.remove('dev-touch'); if (e.code === 'KeyP' || e.code === 'Escape') setPause(mode === 'ride'); if (e.code === 'KeyM') mute(); });
addEventListener('blur', () => setPause(true)); document.addEventListener('visibilitychange', () => document.hidden && setPause(true));
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; renderer.setSize(innerWidth, innerHeight); post.setSize(); });
function padMenus() {
  pads.poll();
  if (pads.hit(9)) { if (mode === 'ride') return setPause(true); if (mode === 'pause') return setPause(false); }
  if (pads.hit(0)) { if (mode === 'title') $('go').click(); else if (mode === 'pause') setPause(false); else if (mode === 'over' && !$('over').hidden) $('again').click(); }
}
let last = 0, slowT = 0, live = true;
function perf(raw) { // keep it smooth on slower machines
  if (raw > 1 / 45) slowT += raw; else slowT = Math.max(slowT - raw * 0.3, -6);
  const set = (v) => { pr = v; renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight); post.setSize(); slowT = 0; };
  if (slowT > 1.5) { if (pr > 0.8) set(Math.max(0.8, pr * 0.82)); else { post.enabled = false; slowT = 0; } } else if (slowT < -5.5 && pr < prMax && post.enabled) set(Math.min(prMax, pr * 1.1));
}
function loop(now) {
  if (!live) return; requestAnimationFrame(loop);
  const raw = Math.min(0.25, (now - last) / 1000); last = now; if (raw > 0 && raw < 0.2) perf(raw);
  padMenus(); sim(Math.min(raw, 0.05)); input.endFrame(); draw();
}
riders.forEach(resetRider); riders.forEach((r, i) => { r.s = 40 + i * 60; });
document.body.className = 'menu';
if (best) $('best').textContent = `Your best: ${fmt(best.t)}`;
riderReady.finally(() => { $('loading').hidden = true; $('title').hidden = false; $('go').focus(); requestAnimationFrame((t) => { last = t; loop(t); }); });
// test hook, like window.__SS in the main game
window.__HW = { riders, you, segs, EXITS, SPIN, BEAT, input, music, timing, nextExit, start, sim, draw, camera, scene, renderer, stop: () => { live = false; }, get mode() { return mode; }, get T() { return T; }, finishAll: () => order };

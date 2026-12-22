// The Gauntlet: a playable obstacle course on the same inflatable, separate
// from the main game. Instead of being carried down a tube you drive, stop,
// hop and get knocked into the water. The controls, HUD, menus, start, beat
// taps, power orbs, hype, slow motion, cannon and tricks are the main game's
// own modules.
import * as THREE from 'three';
import { ENV, RIDER } from '../tubes.js';
import { initSky, bakeSky, makeSky } from '../sky.js';
import { makeRider, riderReady, riderCheer, riderBump, riderBrace, riderSplash } from '../rider.js';
import { Audio } from '../audio.js';
import { Music, BEAT, MU, CREDITS } from '../music.js';
import { Post, Particles, Fireworks, makeDust } from '../fx.js';
import { Input } from '../input.js';
import { Pads, ACTION_NAMES, glyph } from '../pad.js';
import { TouchControls } from '../touch.js';
import { Menus } from '../menus.js';
import { HUD } from '../hud.js';
import { Recap, newStats } from '../recap.js';
import { createArcade, DIFFS, POWERS, rollPower } from '../arcade.js';
import { airBegin, airLand, grab, FLIP_RATE, SPIN_RATE, TRICK_LIST } from '../tricks.js';
import { planet } from '../wheel/look.js';
import { RAD, GRAV, HOP, SPEED, LEGS, SECTIONS, FINISH, TOTAL, buildRun, query, surfaceVel, place, throwVel } from './course.js';
import { makeMeshes, scenery, hoopMesh, arcPoint, mats } from './look.js';
import { dress } from './dress.js';

const $ = (id) => document.getElementById(id), TAU = Math.PI * 2;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const wrap = (a) => a - TAU * Math.floor((a + Math.PI) / TAU), hexCol = (c) => '#' + c.toString(16).padStart(6, '0');
const PARTY = ['#ff6fd0', '#59eafa', '#ffd05e', '#9dff6a', '#b48cff', '#ffffff'];

// ---------------------------------------------------------------- scene
THREE.ColorManagement.enabled = false;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
const COARSE = matchMedia('(pointer:coarse)').matches;
const perf = { max: Math.min(devicePixelRatio, COARSE ? 1.5 : 2), min: 0.6, ema: 1 / 60, t: 0, good: 0, slow: 0 }; perf.pr = perf.max;
renderer.setPixelRatio(perf.pr); renderer.setSize(innerWidth, innerHeight); renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
initSky(renderer); $('app').appendChild(renderer.domElement);
const scene = new THREE.Scene(), rig = new THREE.Group(), camera = new THREE.PerspectiveCamera(66, innerWidth / innerHeight, 0.2, 9000);
rig.add(camera); scene.add(rig);
const post = new Post(renderer, scene, camera); post.strength = 0.45;
ENV.value = bakeSky(['#0a1a52', '#3a2fd0', '#c23aff'], 5.2, V3(-0.3, 0.8, 0.5));
const sky = makeSky(ENV.value); scene.add(sky, planet());
const run = buildRun(), decor = scenery(run); scene.add(makeMeshes(run), decor);
const signs = []; decor.traverse((o) => { if (o.isSprite) signs.push(o); });
const particles = new Particles(scene, 1600), fireworks = new Fireworks(scene), dust = makeDust(420, 90); scene.add(dust);

const gold = run.gold.map(([l, f, s, y]) => ({ p: LEGS[l].at(f, s, y), got: false }));
const M4 = new THREE.Matrix4(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const goldMesh = new THREE.InstancedMesh(new THREE.TorusGeometry(0.42, 0.17, 10, 24), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 0.86, 0.28) }), gold.length); goldMesh.frustumCulled = false; scene.add(goldMesh);
const orbShell = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } },
  vertexShader: 'varying vec3 vN, vV; void main(){ vec4 m=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-m.xyz); gl_Position=projectionMatrix*m; }',
  fragmentShader: 'uniform float uT; varying vec3 vN, vV; void main(){ float f=pow(max(1. - abs(dot(normalize(vN),vV)), 0.),1.6); vec3 c=.55+.45*cos(6.283*(vec3(0.,.33,.67)+f*.9+uT*.35)); gl_FragColor=vec4(c*(f*1.5+.18),1.); }' });
const orbs = run.orbs.map(([l, f, s, y]) => { const m = new THREE.Group(); m.add(new THREE.Mesh(new THREE.IcosahedronGeometry(1.05, 1), orbShell), new THREE.Mesh(new THREE.OctahedronGeometry(0.5, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.4, 1.1) }))); LEGS[l].at(f, s, y + 1.6, m.position); scene.add(m); return { mesh: m, cool: 0 }; });
const boosts = run.boosts.map(([l, f, s, y]) => {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4, 5), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: { value: 0 }, ...MU }, vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'uniform float uTime,uBeat; varying vec2 vUv; void main(){ float c=smoothstep(.2,.08,abs(fract(vUv.y*3.+abs(vUv.x-.5)*1.6-uTime*2.5)-.5)); vec2 e=min(vUv,1.-vUv); gl_FragColor=vec4(vec3(1.,.78,.2)*(c+smoothstep(.06,.02,min(e.x,e.y)))*(.8+.5*uBeat),1.); }' }));
  mats.push(m.material); const p = LEGS[l].at(f, s, y); m.rotation.set(l === 2 ? -Math.PI / 2 - 0.278 : -Math.PI / 2 - 0.18, LEGS[l].yaw, 0, 'YXZ'); m.position.copy(p); m.position.y += 0.12; scene.add(m); return { p, fwd: LEGS[l].fwd };
});
const hoops = run.hoops.map((h) => {
  const m = hoopMesh(h.finish), dir = V3(0, 0, -1);
  if (h.thrower) arcPoint(h.thrower, h.k, m.position, dir); else { LEGS[h.leg].at(h.f, 0, h.y, m.position); dir.copy(LEGS[h.leg].fwd); }
  m.quaternion.setFromUnitVectors(V3(0, 0, 1), dir.normalize()); scene.add(m); return { mesh: m, finish: h.finish, r: h.finish ? 9 : 5, used: false };
});

// ---------------------------------------------------------------- systems shared with the main game
const audio = new Audio(), music = new Music(audio);
const save = Object.assign({ settings: {}, best: null, coach: {} }, (() => { try { return JSON.parse(localStorage.getItem('spaceslides.gauntlet') || '{}'); } catch { return {}; } })());
save.settings = Object.assign({ view: 'chase', comfort: false, roll: 'gentle', muted: false }, save.settings);
const persist = () => { try { localStorage.setItem('spaceslides.gauntlet', JSON.stringify(save)); } catch {} };
const hud = new HUD(rig), recap = new Recap(), pads = new Pads(save.settings);
// the main game's thumb stick only reads left and right; here it needs up and down too
class Stick extends TouchControls {
  move(e) { super.move(e); const r = 70 * { low: 1.3, normal: 1, high: 0.75 }[this.settings.touchSens || 'normal']; this.dragUp = clamp((this.oy - e.clientY) / r, -1, 1); this.knob.style.transform = `translate(${clamp(e.clientX - this.ox, -r, r)}px, ${clamp(e.clientY - this.oy, -r, r)}px)`; }
  get up() { return this.stickId === null ? 0 : this.dragUp || 0; }
}
const touch = new Stick(save.settings, hud), input = new Input(pads, touch);
const menus = new Menus({ pads, touch, settings: save.settings, persist, onToast: (t, warn) => { const e = $('toast'); e.textContent = t; e.classList.remove('on'); void e.offsetWidth; e.classList.add('on'); if (warn && S.mode === 'ride') pause(true); } });
const rumble = (a, b, ms) => { pads.rumble(a, b, ms); if (menus.device === 'touch' && a > 0.3) touch.buzz(Math.round(ms * 0.4)); };
dress({ menus, pads, glyph, ACTION_NAMES, TRICK_LIST, CREDITS });

// S is the player and the race together, as in the main game, so its HUD and
// race layer can read it. Rivals carry the same rider fields.
const RIVALS = [{ name: 'NOVA', color: 0xff6fb8, skill: 1.0, style: 'speed' }, { name: 'BLITZ', color: 0x59eafa, skill: 0.95, style: 'trouble' }, { name: 'MOCHI', color: 0xb48cff, skill: 0.9, style: 'steady' }];
const S = { mode: 'title', auto: true, level: { data: { id: 'G', name: 'The Gauntlet', color: '#ff4fa6' } }, t: 0, count: 0, levelTime: 0, place: 4, draft: 0, options: null, isYou: true, name: 'YOU', color: 0xff4fa6, css: '#ffc928' };
S.mesh = makeRider(); scene.add(S.mesh);
const rivals = RIVALS.map((r) => { const mesh = makeRider({ tubeColor: r.color }); scene.add(mesh); return { ...r, css: hexCol(r.color), mesh }; });
const all = [S, ...rivals], shots = [];
let flash = 0, slowHit = 0;

function addScore(n, cat = 'skill') { const v = Math.round(n * Math.floor(S.combo)); S.score += v; S.stats.pts[cat] = (S.stats.pts[cat] || 0) + v; }
function bumpCombo(n, hype) { S.combo = Math.min(8, S.combo + n); S.comboT = 0; S.hype = Math.min(1, S.hype + hype * 0.6); if (S.hype >= 1 && !S._hypeReady) { S._hypeReady = true; hud.pop('HYPE READY', '#ff9bd4'); } }
const stat = (k, n = 1) => { S.stats[k] = (S.stats[k] || 0) + n; };
const _v = V3(), _w = V3(), _col = new THREE.Color();
function burst(colors, count = 70, speed = 9, o = S) {
  for (let i = 0; i < count; i++) { _v.set(Math.random() - .5, Math.random() * 0.9, Math.random() - .5).normalize().multiplyScalar(speed * (0.5 + Math.random())).addScaledVector(o.vel, 0.5); particles.emit(o.p, _v, _col.set(colors[i % colors.length]).multiplyScalar(1.25), 0.16 + Math.random() * 0.26, 0.4 + Math.random() * 0.6, _w.set(0, -12, 0)); }
}
function celebrate(n) { for (let i = 0; i < n; i++) { _v.copy(S.p).addScaledVector(LEGS[S.leg].fwd, 60 + Math.random() * 70); _v.x += (Math.random() - .5) * 90; _v.z += (Math.random() - .5) * 90; _v.y += 15 + Math.random() * 40; fireworks.launch(_v, PARTY[Math.random() * 6 | 0], PARTY[Math.random() * 6 | 0], 35 + Math.random() * 35); } }
const arcade = createArcade({ S, players: [{ st: S, mesh: S.mesh }], rivals, scene, audio, music, BEAT, save, persist, withPlayer: (i, f) => f(), humans: () => [S], addScore, stat, rumble, burst, celebrate, shots,
  cur: () => 0, hud: () => hud, split: () => 1, key: (k) => menus.key(k) ?? '', hex: hexCol, coachEl: null, inVR: () => false, setFlash: (v) => { flash = Math.max(flash, v); }, each: (f) => f(hud, 0),
  bumpHype: (n) => bumpCombo(0, n), keepCombo: bumpCombo, trail: () => { _v.copy(S.vel).multiplyScalar(-0.3); particles.emit(S.p, _v, _col.setRGB(1.4, 0.7, 0.2), 0.5, 0.45); } });

// a blob under every rider: it's how you judge a landing
const blobGeo = new THREE.CircleGeometry(1.5, 40);
for (const o of all) { o.blob = new THREE.Mesh(blobGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, uniforms: { uC: { value: new THREE.Color(o.isYou ? '#ffffff' : o.css) }, uA: { value: 0 } }, vertexShader: 'varying vec2 u; void main(){ u=uv*2.-1.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: 'uniform vec3 uC; uniform float uA; varying vec2 u; void main(){ float r=length(u); float ring=smoothstep(.12,.04,abs(r-.86))*uA; gl_FragColor=vec4(uC*ring*1.1, ring+smoothstep(1.,.2,r)*.5); }' })); o.blob.renderOrder = 1; scene.add(o.blob); }

function fresh(o, i) {
  Object.assign(o, { p: LEGS[0].at(4, [-2.2, 2.2, -6.4, 6.4][i], RAD + 0.02), vel: V3(), v: 0, gnd: null, gv: V3(), gn: V3(0, 1, 0), coy: 0, air: 0, hopT: 0, hopped: false, dived: false, flip: 0, flipGo: 0, spin: 0, stun: 0, fly: 0, skip: null, skipT: 0, out: 0, immune: 0, face: 0, leg: 0, cp: 0, dist: 4, best: 4, done: false, time: 0,
    boost: 0, power: null, shieldT: 0, magnetT: 0, rocketT: 0, wi: 0, lane: Math.random() < 0.5 ? -1 : 1, stuck: 0, err: 0, waitT: 0, shotT: 6 + Math.random() * 6, squash: 0, tumble: 0, useT: 0, tk: null, ko: 0, upV: V3(0, 1, 0), bounces: 0 });
}
function reset() {
  all.forEach(fresh);
  Object.assign(S, { score: 0, combo: 1, comboT: 0, hype: 0, hypeOn: 0, _hypeReady: false, heat: 0, ammo: 3, slowM: 1, ts: 1, pumpN: 0, pumpT: 9, pumpPeak: false, tuckWas: false, goT: 0, levelTime: 0, edgeTime: 0, sec: -1, stats: newStats(), falls: 0, secFalls: 0, place: 4, shake: 0, fade: 0, over: false, feedCd: 0, lastOrder: null, hintT: 0 });
  gold.forEach((g, i) => { g.got = false; goldMesh.setMatrixAt(i, M4.makeTranslation(g.p.x, g.p.y, g.p.z)); }); goldMesh.instanceMatrix.needsUpdate = true;
  orbs.forEach((o) => { o.cool = 0; o.mesh.visible = true; }); hoops.forEach((h) => { h.used = false; }); shots.length = 0; cam.hot = false; section(0);
}
// the HUD shows the part you're on and its star time, like a slide in the main game
function section(i) {
  if (S.sec >= 0 && i > S.sec) {
    const c = SECTIONS[S.sec], star = S.edgeTime <= c.par && !S.secFalls;
    stat('slides'); S.stats.route.push({ name: c.name, star });
    addScore(star ? 400 : 150, 'route'); bumpCombo(0.5, 0.1);
    if (star) { stat('stars'); hud.pop(`★ ${S.edgeTime.toFixed(1)}s`, '#ffd05e'); audio.star(); }
    hud.course(SECTIONS[i].name.toUpperCase(), '#7ff6ff');
  }
  S.sec = i; S.edgeTime = 0; S.secFalls = 0; S.hintT = 5; S.edge = { kind: 'rush', data: { name: SECTIONS[i].name, seconds: SECTIONS[i].par } }; hud.slideName(S.edge);
}

// ---------------------------------------------------------------- rider physics
const n0 = V3(), sv = V3(), tmp = V3(), dir = V3();
const safe = (o) => o.hypeOn > 0 || o.rocketT > 0 || o.immune > 0;
function knock(o, vx, vy, vz, text) {
  if (safe(o) || o.done) return false;
  if (arcade.blocks(o)) { o.immune = 1.2; if (o === S) { hud.pop('SHIELD!', POWERS.shield.color); audio.splashHit(); stat('blocks'); } return false; }
  o.vel.set(vx, vy, vz); o.stun = 0.95; o.immune = 1.5; o.gnd = null; o.coy = 0; o.fly = 0; o.tk = null; o.flip = 0; o.flipGo = 0; o.spin = 0; o.boost = 0; riderSplash(o.mesh);
  if (o === S) { S.combo = 1; S.pumpN = 0; S.shake = 0.8; stat('knocked'); hud.pop(text, '#ff9a5a'); hud.flash('#ff7a3d'); audio.crash(); rumble(1, 0.9, 380); burst(['#ffb27a', '#ffffff', '#ff6a2a'], 90, 13); slowHit = 0.16; }
  else if (o.p.distanceTo(S.p) < 45) audio.bump();
  return true;
}
function hopNow(o, k = 1) { o.vel.y = Math.max(0, o.gv.y * 0.5) + HOP * k; o.coy = 0; o.hopT = 0; o.hopped = true; o.gnd = null; o.squash = -0.25; if (o === S) { audio.bump(); rumble(0.1, 0.25, 50); } }
function contact(o, c, n, d, h) {
  surfaceVel(c, o.p, n, d, h, sv);
  const rel = tmp.subVectors(o.vel, sv), dn = rel.dot(n);
  if (c.kind === 'hazard') {
    if (safe(o)) { if (o === S && S.hypeOn > 0 && dn < -2) hud.tick('SMASH!', '#ff9bd4'); } else { const f = Math.hypot(n.x, n.z) || 1; if (knock(o, sv.x * 0.75 + n.x / f * 11, 13, sv.z * 0.75 + n.z / f * 11, c.look === 'hammer' ? 'HAMMERED!' : 'WIPEOUT!')) return; }
  }
  o.p.addScaledVector(n, RAD - d);
  if (c.kind === 'bumper' && n.y < 0.8) {
    const f = Math.hypot(n.x, n.z) || 1, kick = c.look === 'sling' ? 17 : 21;
    if (o.fly <= 0) { o.vel.x = n.x / f * kick + o.vel.x * 0.15; o.vel.z = n.z / f * kick + o.vel.z * 0.15; o.vel.y = Math.max(o.vel.y, 5.5); o.stun = Math.max(o.stun, 0.28); c.hitT = 1; o.squash = 0.35; riderBump(o.mesh, 1, 0); }
    if (o === S && S.t - (S.bumpAt || -9) > 0.15) { S.bounces = S.t - (S.bumpAt || -9) < 2.2 ? S.bounces + 1 : 1; S.bumpAt = S.t; addScore(60 * Math.min(6, S.bounces), 'course'); bumpCombo(0.2, 0.04); audio.pickup(Math.min(7, S.bounces + 2)); audio.pad(); hud.tick(S.bounces > 1 ? `BUMPER ×${S.bounces}` : 'BUMPER!', '#ff9bd4'); rumble(0.5, 0.6, 90); S.shake = Math.max(S.shake, 0.25); burst(['#ff9bd4', '#ffe27a'], 24, 9); }
    return;
  }
  if (dn < 0) o.vel.addScaledVector(n, -dn * (dn < -20 && n.y > 0.6 && !c.slip ? 1.22 : 1));
  if (n.y > 0.55) {
    if (o.air > 0.12) land(o, c, dn);
    o.gnd = c; o.gv.copy(sv); o.gn.copy(n); o.coy = 0.1; o.air = 0; if (dn < 1) o.fly = 0;
    if (c.load !== undefined) { tmp.copy(o.p).applyMatrix4(c.inv); c.load += c.axis === 'x' ? tmp.z : tmp.x; }
    if (c.cp > o.cp) { o.cp = c.cp; o.leg = SECTIONS[c.cp].leg; o.wi = Math.max(o.wi, run.waypoints.findIndex((w) => w.sec === c.cp)); if (o === S && !S.auto) section(o.cp); }
  }
}
function land(o, c, dn) {
  o.squash = clamp(-dn / 40, 0.08, 0.45); o.hopped = false; o.dived = false; o.fly = 0;
  if (o !== S || S.auto) { o.tk = null; o.flip = 0; o.flipGo = 0; return; }
  if (dn < -8) { audio.bump(); rumble(0.3, 0.3, 70); burst(['#bff6ff', '#ffffff'], 16, 6); }
  if (o.flipGo > 0 && o.tk) o.tk.flip = 0;          // touched down mid-flip: no trick, no penalty
  const t = o.tk && o.tk.t > 0.3 ? airLand(o, o.spin, music.beatError()) : null; o.tk = null; o.flip = 0; o.flipGo = 0; o.spin = 0;
  if (!t) return;
  if (t.sketchy && !t.pts) { S.combo = 1; hud.trick(t, 0); return; }
  const seen = S.stats.names[t.name] || 0, pts = t.pts / (1 + seen * 0.35);  // the same trick over and over is worth less
  S.stats.names[t.name] = seen + 1; S.stats.tricks++; const got = Math.round(pts * Math.floor(S.combo)); if (!S.stats.best || got > S.stats.best.pts) S.stats.best = { name: t.name, pts: got };
  addScore(pts, 'trick'); bumpCombo(t.big ? 1.2 : 0.5, t.big ? 0.2 : 0.08);
  if (t.big || !seen) { hud.trick(t, got); riderCheer(o.mesh, 1); } else hud.tick(`${t.name} +${got}`, t.color);
  audio.trick(t.big ? 1 : 0);
}
function throwRider(o, c) {
  const loc = LEGS[c.leg].local(o.p, tmp); throwVel(c, o.p, o.vel, loc.y); o.fly = c.T + 0.1; o.gnd = null; o.coy = 0; o.air = 0.01; o.dived = true; o.skip = c; o.skipT = 0.5; o.stun = 0; o.squash = -0.4; o.wi++;
  if (o === S) { airBegin(o); audio.launch(1); hud.pop(c.look === 'plunger' ? 'LAUNCH!' : 'FLIPPED!', '#ffd05e'); rumble(0.9, 0.9, 350); S.shake = 0.4; addScore(250, 'course'); bumpCombo(0.5, 0.1); burst(PARTY, 110, 15); riderCheer(o.mesh, 1.2); if (music.beatError() < 0.5) flash = 0.12; }
}
function stepRider(o, inp, h, b) {
  o.immune = Math.max(0, o.immune - h); o.stun = Math.max(0, o.stun - h); o.coy = Math.max(0, o.coy - h); o.skipT -= h; o.air += h; o.hopT = Math.max(0, o.hopT - h);
  if (o.out > 0) { o.out -= h; if (o.out <= 0) respawn(o); return; }
  o.boost *= Math.exp(-h * 0.8);
  if (o !== S) { o.rocketT = Math.max(0, o.rocketT - h); o.shieldT = Math.max(0, o.shieldT - h); }
  const gr = o.coy > 0 && o.air < 0.1, v = o.vel, c = o.gnd, fast = (o.rocketT > 0 ? 9 : 0) + (o.hypeOn > 0 ? 6 : 0);
  const spd = SPEED * (o.pace || 1) + Math.min(24, o.boost) * 0.35 + fast;
  if (inp.hop) { o.hopT = 0.13; }
  if (o.hopT > 0 && o.coy > 0 && o.stun < 0.3) hopNow(o, inp.hopK || 1);
  else if (inp.hop && !o.dived && o.air > 0.14 && o.fly <= 0 && o.stun <= 0) {   // flip dive: one push in mid-air
    o.dived = true; v.y = Math.max(v.y, 7.5); const l = Math.hypot(inp.x, inp.z); if (l > 0.2) { v.x += inp.x / l * 5; v.z += inp.z / l * 5; }
    o.tk || airBegin(o); o.flipGo = TAU; if (o === S) { audio.choose(); burst(['#bff6ff', '#ff9bd4'], 18, 6); }
  }
  if (o.fly > 0) { o.fly -= h; if (o === S && Math.abs(inp.steer) > 0.3) o.spin += inp.steer * SPIN_RATE * h; }
  else {
    const slip = gr && c?.slip, acc = o.stun > 0 ? 5 : slip ? 19 : gr ? 75 * (c?.grip ?? 1) : 36, idle = Math.hypot(inp.x, inp.z) < 0.1;
    if (slip) { v.x += inp.x * acc * h; v.z += inp.z * acc * h; if (inp.brake) { v.x *= 1 - h * 0.8; v.z *= 1 - h * 0.8; } }
    else {
      const wx = inp.x * spd + (gr ? o.gv.x : idle ? v.x * 0.5 : 0), wz = inp.z * spd + (gr ? o.gv.z : idle ? v.z * 0.5 : 0);
      const dx = wx - v.x, dz = wz - v.z, l = Math.hypot(dx, dz), k = l > 0 ? Math.min(1, (idle && !gr ? 0.35 : 1) * acc * h / l) : 0; v.x += dx * k; v.z += dz * k;
    }
    if (slip && c.swirl) { LEGS[c.leg].at(c.f, c.s, 0, tmp); dir.set(tmp.z - o.p.z, 0, o.p.x - tmp.x).normalize(); v.addScaledVector(dir, c.swirl * h); }
    if (slip) { const l = Math.hypot(v.x, v.z); if (l > 40) { v.x *= 40 / l; v.z *= 40 / l; } }
  }
  if (o === S && o.air > 0.12) {
    if (!o.tk) airBegin(o); o.tk.t += h; o.tk.grabT = Math.max(0, o.tk.grabT - h);
    if (o.flipGo > 0) { const a = Math.min(o.flipGo, FLIP_RATE * 2.4 * h); o.flipGo -= a; o.tk.flip += a; } else if (inp.flipBack) o.tk.flip -= FLIP_RATE * 1.45 * h; else if (o.fly > 0 && inp.held) o.tk.flip += FLIP_RATE * 1.2 * h;
    o.flip = o.tk.flip;
  } else if (o.flipGo > 0) { const a = Math.min(o.flipGo, FLIP_RATE * 1.9 * h); o.flipGo -= a; o.flip += a; if (o.flipGo <= 0) o.flip = 0; }
  // short hop if you let go; stick to slopes when you're just driving
  let g = GRAV; if (o.rocketT > 0) g *= 0.4; else if (o.hopped && v.y > 0 && !inp.held && o.fly <= 0) g *= 2.1; else if (gr && !o.hopped) g *= 1.8;
  v.y -= g * h; o.p.addScaledVector(v, h);
  for (const k of run.cols) {
    if (k === o.skip && o.skipT > 0) continue;
    const e = k.m.elements, x = o.p.x - e[12], y = o.p.y - e[13], z = o.p.z - e[14], r = k.br + RAD; if (x * x + y * y + z * z > r * r) continue;
    const d = query(k, o.p, n0); if (d < RAD) contact(o, k, n0, d, h);
  }
  // progress along the course
  const L = LEGS[o.leg], loc = L.local(o.p, tmp), i = o.cp; o.dist = clamp(L.dist + loc.x, SECTIONS[i].dist - 20, i + 1 < SECTIONS.length ? SECTIONS[i + 1].dist : TOTAL); o.best = Math.max(o.best, o.dist); o.v = Math.hypot(v.x, v.z);
  if (!o.done && i === 8 && loc.x > FINISH.f) { finish(o); return; }
  if (o.p.y < SECTIONS[i].kill) splash(o);
}
function splash(o) {
  if (o.done) { o.vel.set(0, 0, 0); return; }
  const near = o === S || o.p.distanceTo(S.p) < 70;
  if (near) for (let i = 0; i < 110; i++) { const a = Math.random() * TAU, r = Math.random(); _v.set(Math.cos(a) * r * 9, 9 + Math.random() * 17, Math.sin(a) * r * 9); particles.emit(o.p, _v, _col.setRGB(0.55, 0.9, 1.1), 0.25 + Math.random() * 0.45, 0.6 + Math.random() * 0.6, _w.set(0, -26, 0)); }
  o.out = o === S ? 0.85 : 1.1; o.vel.set(0, 0, 0); o.mesh.visible = false; o.falls = (o.falls || 0) + 1;
  if (o === S) { S.secFalls++; stat('crashes'); S.combo = 1; S.pumpN = 0; audio.splashHit(); rumble(0.8, 0.6, 300); hud.pop('SPLASHDOWN!', '#7fd8ff'); hud.flash('#59eafa'); }
  else if (S.mode === 'ride' && near) hud.feed(`${o.name} SPLASHED`, o.css), S.feedCd = 1.4;
}
function respawn(o) {
  const c = SECTIONS[o.cp], L = LEGS[c.leg]; L.at(c.f, o === S ? 0 : (Math.random() - .5) * 6, 0, o.p); o.p.y = c.y + RAD + 5; o.vel.set(0, 0, 0); o.stun = 0; o.immune = 1.6; o.fly = 0; o.flip = o.flipGo = o.spin = 0; o.tk = null; o.dived = false; o.hopped = false; o.air = 0.2; o.gnd = null; o.power = o.power || null;
  o.wi = run.waypoints.findIndex((w) => w.sec === o.cp); o.stuck = 0; o.lane = Math.random() < 0.5 ? -1 : 1; o.mesh.visible = true; o.snap = true; if (o === S) { cam.hot = false; S.fade = 1; }
}
function bumpRiders() {
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) {
    const a = all[i], b = all[j]; if (a.out > 0 || b.out > 0 || a.done || b.done) continue;
    dir.subVectors(a.p, b.p); const d = dir.length(); if (d > 2.3 || d < 1e-3) continue; dir.divideScalar(d);
    const push = (2.3 - d) / 2; a.p.addScaledVector(dir, push * (a.fly > 0 ? 0 : 1)); b.p.addScaledVector(dir, -push * (b.fly > 0 ? 0 : 1));
    const rel = tmp.subVectors(a.vel, b.vel).dot(dir); if (rel > -1.5) continue;
    if (a.fly <= 0) a.vel.addScaledVector(dir, -rel * 0.85); if (b.fly <= 0) b.vel.addScaledVector(dir, rel * 0.85);
    if (S.t < (a.bumpT || 0)) continue; a.bumpT = S.t + 0.3; riderBump(a.mesh, 0.7, 1); riderBump(b.mesh, 0.7, -1);
    if (a === S && !S.auto) { audio.bump(); rumble(0.5, 0.35, 110); S.shake = Math.max(S.shake, 0.2); if (rel < -7) { hud.tick('BUMP!', '#ff9a5a'); addScore(60, 'rivals'); stat('bumps'); } }
  }
}

// ---------------------------------------------------------------- rivals
const val = (x, b, o) => (typeof x === 'function' ? x(b, o) : x);
function think(o, b) {
  const W = run.waypoints, out = o.cmd || (o.cmd = {}); out.x = out.z = 0; out.hop = false; out.held = true; out.brake = 0; out.steer = 0; out.hopK = 1;
  const w = W[Math.min(o.wi, W.length - 1)], L = LEGS[w.leg], loc = L.local(o.p, V3()), gr = o.coy > 0;
  if (o.fly > 0 || o.out > 0) return out;
  let f = w.f, s = val(w.s, b, o) + (o.isYou ? 0 : o.err), df, ds; const spb = 60 / BEAT.bpm;
  if (!gr && o.air > 0.05 && o.target) {           // in the air: arrive on the landing spot as you come down
    const T = LEGS[o.target.leg], t = T.local(o.p, V3()), q = o.vel.y, drop = Math.max(0, o.p.y - (o.target.y + RAD)), time = Math.max(0.12, (q + Math.sqrt(Math.max(0, q * q + 2 * GRAV * drop))) / GRAV);
    df = o.target.f - t.x; ds = val(o.target.s, b + time / spb, o) - t.y;
    if (!o.dived && q < -3 && (df / time > SPEED * 1.15 || o.p.y < o.target.y + 0.5) && df > 2.5) out.hop = true;
    const vx = df / time, vs = ds / time, k = SPEED; out.x = clamp(vx / k, -1, 1) * T.fwd.x + clamp(vs / k, -1, 1) * T.right.x; out.z = clamp(vx / k, -1, 1) * T.fwd.z + clamp(vs / k, -1, 1) * T.right.z; return out;
  }
  df = f - loc.x; ds = s - loc.y; const tol = w.wide || 1.1;
  if (!w.thrown && !w.sink && gr && df < (w.wide ? 1 : 0.7) && Math.abs(ds) < Math.max(tol, w.hop ? 2.2 : 1.6) || (w.wide && df < 0)) {
    if (!w.safe || w.safe(b, spb) || o.waitT > 6) {
      if (w.hop) { out.hop = true; o.target = { leg: w.leg, f: w.hop[0], s: w.hop[1], y: SECTIONS[Math.min(8, w.sec)].y }; if (w.sec === 4 || w.sec === 5) o.target.y = 14 - (w.sec === 5 ? 6 : 0); }
      o.wi++; o.waitT = 0; o.err = (Math.random() + Math.random() - 1) * 1.5 * (1.4 - arcade.diff().aim);
    } else o.waitT += 1 / 60;
  }
  // bars coming round the spinner
  if (w.sec === 1 && gr && loc.x > 75.5) for (const c of run.bars) {
    const x = loc.x - 90, y = loc.y, r = Math.hypot(x, y); if (r > c.hl + 1.5) continue;
    const w0 = TAU / c.turn / spb, ang = Math.atan2(x, y), now = c.a0 + b * TAU / c.turn;       // bar direction as an angle from +s towards +f
    let gap = (ang - now) * Math.sign(w0); gap = ((gap % Math.PI) + Math.PI) % Math.PI; const t = (gap - 1.7 / r) / Math.abs(w0);
    if (t < 0.17 + (o.jit || 0) && t > -0.05) { out.hop = true; o.target = null; o.jit = o.isYou ? 0 : (Math.random() - 0.5) * 0.3 * (1.3 - arcade.diff().aim); }
  }
  const k = w.chute ? 0.3 : 0.42, stop = w.thrown || w.safe || (w.hop && Math.abs(ds) > 1.5);
  let a = stop ? clamp(df * k, -1, 1) : clamp(df, -1, 1), z = clamp(ds * k, -1, 1); if (!stop && w.hop) a = clamp(df * 0.6 + 0.25, -1, 1);
  const l = Math.hypot(a, z); if (l > 1) { a /= l; z /= l; }
  out.x = a * L.fwd.x + z * L.right.x - (gr && !w.thrown ? o.gv.x / SPEED * 0.9 : 0); out.z = a * L.fwd.z + z * L.right.z - (gr && !w.thrown ? o.gv.z / SPEED * 0.9 : 0);
  return out;
}
function driveRivals(dt) {
  const d = arcade.diff();
  for (const r of rivals) {
    const gap = S.dist - r.dist; r.pace = clamp(r.skill * (0.8 + 0.2 * d.pace) * (gap > 60 ? 1.08 : gap < -90 ? 0.62 : gap < -40 ? 0.76 : 0.96), 0.55, 1.12);
    if (r.dist > (r.mark || 0) + 0.5) { r.mark = r.dist; r.stuck = 0; } else if (r.dist < r.mark - 60) r.mark = r.dist; else if ((r.stuck += dt) > 13) { r.stuck = 0; splash(r); }
    if (r.power && (r.useT -= dt) <= 0) { const k = r.power; r.power = null; if (k === 'shield') r.shieldT = 8; else if (k === 'wave') wave(r); else r.rocketT = 1.6; }
    r.shotT -= dt * (r.style === 'trouble' ? 1.5 : 1);
    if (r.shotT <= 0 && r.coy > 0) { r.shotT = 8 + Math.random() * 8; for (const t of all) if (t !== r && t.leg === r.leg && t.dist > r.dist + 4 && t.dist < r.dist + 26 && !t.done) { fire(r, tmp.subVectors(t.p, r.p)); break; } }
  }
}

// ---------------------------------------------------------------- cannon and powers
function fire(o, d) { const v = d.clone(); v.y = 0; v.normalize(); shots.push({ o, p: o.p.clone().addScaledVector(v, 2), v: v.multiplyScalar(46 + o.v * 0.5), life: 0.8 }); if (o === S || o.p.distanceTo(S.p) < 50) audio.cannon(); }
function wave(o) { const f = LEGS[o.leg].fwd; audio.wave(); for (let i = 0; i < 160; i++) { const a = Math.random() * TAU; _v.set(Math.cos(a) * 26, 2 + Math.random() * 7, Math.sin(a) * 26).addScaledVector(f, 14); particles.emit(o.p, _v, _col.setRGB(0.4, 0.85, 1.1), 0.5, 0.9, _w.set(0, -8, 0)); }
  for (const t of all) if (t !== o && !t.done && t.out <= 0 && t.p.distanceTo(o.p) < 24) { dir.subVectors(t.p, o.p).setY(0).normalize(); const was = t.stun; if (knock(t, dir.x * 13, 11, dir.z * 13, 'SOAKED!') && o === S && !was) soak(t); } }
function soak(t) { addScore(300, 'rivals'); stat('soaks'); bumpCombo(0.75, 0.12); hud.pop(`SOAKED ${t.name}!`, '#7ff6ff'); }
function cannon() {
  if (S.out > 0 || S.stun > 0.3) return;
  if (S.tk && S.air > 0.12 && !S.power) { if (grab(S)) { audio.pad(); rumble(0.2, 0.3, 80); } return; }
  if (S.power) { const k = S.power; S.power = null; if (k === 'shield' || k === 'magnet' || k === 'rocket') S[k + 'T'] = POWERS[k].secs; else wave(S); hud.pop(`${POWERS[k].name}!`, POWERS[k].color); stat('powersUsed'); if (k !== 'wave') audio.power(true); rumble(0.6, 0.6, 180); return; }
  if (S.ammo < 1) return; S.ammo--; let best = null, bd = 34; dir.set(-Math.sin(S.face), 0, -Math.cos(S.face));
  for (const r of rivals) { tmp.subVectors(r.p, S.p).setY(0); const d = tmp.length(); if (d < bd && tmp.dot(dir) / d > 0.75 && r.out <= 0) { bd = d; best = tmp.clone(); } } fire(S, best || dir);
}
function stepShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const q = shots[i]; q.life -= dt; q.p.addScaledVector(q.v, dt); let gone = q.life <= 0;
    for (let k = 0; k < 5; k++) { _v.copy(q.v).multiplyScalar(0.5).add(_w.set(Math.random() - .5, Math.random(), Math.random() - .5).multiplyScalar(4)); particles.emit(q.p, _v, _col.setRGB(0.55, 0.9, 1), 0.35 + Math.random() * 0.25, 0.25); }
    for (const t of all) if (!gone && t !== q.o && t.out <= 0 && !t.done && t.p.distanceTo(q.p) < 2.5) { gone = true; dir.copy(q.v).normalize(); if (knock(t, dir.x * 12, 10, dir.z * 12, `${q.o.name} GOT YOU!`) && q.o === S) soak(t); }
    if (gone) shots.splice(i, 1);
  }
}

// ---------------------------------------------------------------- things you pick up
let goldRun = 0;
function pickups(dt) {
  const mag = S.magnetT > 0 ? 11 : 0; let dirty = false;
  if (S.out <= 0) gold.forEach((g, i) => {
    if (g.got) return; const d = g.p.distanceTo(S.p);
    if (d < Math.max(2.1, mag)) { g.got = true; goldMesh.setMatrixAt(i, ZERO); dirty = true; goldRun = S.t - (S.goldAt || -9) < 1.2 ? goldRun + 1 : 0; S.goldAt = S.t; addScore(20, 'skill'); bumpCombo(0.06, 0.03); stat('bubbles'); audio.pickup(goldRun % 8); }
  }); if (dirty) goldMesh.instanceMatrix.needsUpdate = true;
  orbShell.uniforms.uT.value = S.t;
  for (const o of orbs) {
    if (o.cool > 0) { o.cool -= dt; o.mesh.visible = o.cool <= 0; continue; } o.mesh.rotation.y = S.t * 1.7; o.mesh.rotation.x = S.t; o.mesh.scale.setScalar(1 + 0.16 * (BEAT.pulse || 0));
    for (const r of all) if (!r.power && r.out <= 0 && r.p.distanceTo(o.mesh.position) < 2.4) { o.cool = 5; o.mesh.visible = false; r.power = rollPower(r.isYou ? S.place : 3); r.useT = 1.5 + Math.random() * 4; if (r === S) { stat('powers'); hud.feed(`${POWERS[S.power].name} READY`, POWERS[S.power].color); S.feedCd = 1.6; audio.power(); rumble(0.3, 0.5, 90); burst([POWERS[S.power].color, '#ffffff'], 50, 9); } break; }
  }
  for (const z of boosts) for (const r of all) if (r.out <= 0 && r.p.distanceTo(z.p) < 2.9 && (r.boostT || 0) < S.t) { r.boostT = S.t + 0.5; r.vel.addScaledVector(z.fwd, 11); if (r === S) { audio.pad(); hud.tick('BOOST!', '#ffd05e'); addScore(50, 'course'); rumble(0.4, 0.6, 120); burst(['#ffd05e', '#ffffff'], 30, 8); } }
  for (const h of hoops) if (!h.used && !h.finish && S.p.distanceTo(h.mesh.position) < h.r) { h.used = true; const on = music.beatError() < 0.2; stat(on ? 'perfect' : 'hoops'); addScore(on ? 300 : 150, 'skill'); hud.pop(on ? 'PERFECT!' : 'HOOP', on ? '#9fffb0' : '#7ff6ff'); audio.star(); burst(PARTY, 90, 13); }
}

// ---------------------------------------------------------------- the race
const order = () => 1 + rivals.filter((r) => (r.done ? !S.done || r.time < S.time : !S.done && r.dist > S.dist)).length;
function finish(o) {
  o.done = true; o.time = S.levelTime; o.vel.multiplyScalar(0.9);
  if (o !== S) { if (!S.done && !S.auto) hud.feed(`${o.name} FINISHED`, o.css), S.feedCd = 2; return; }
  if (S.auto) return;
  const place = order(), bonus = [0, 1000, 500, 250, 0][place], c = SECTIONS[8], star = S.finalT <= c.par; stat('slides'); S.stats.route.push({ name: c.name, star }); if (star) { stat('stars'); addScore(400, 'route'); }
  addScore(bonus, 'finish'); S.place = place; S.over = true; celebrate(6); burst(PARTY, 260, 20); riderCheer(S.mesh, 4); audio.catch(); audio.lap(true); rumble(1, 1, 600); flash = 0.4;
  hud.clearCallouts(); hud.results({ level: S.level.data, place, time: S.levelTime, bonus, next: 'results' });
  const med = medals(place), was = save.medals || {}, nb = !save.best || S.levelTime < save.best; if (nb) save.best = S.levelTime; save.medals = { win: was.win || med.win, stunt: was.stunt || med.stunt, route: was.route || med.route }; persist(); refresh();
  setTimeout(() => { if (S.over) results(place, med, was, nb); }, 1900);
}
const STUNT = 4000, STARS = 5;
const medals = (place) => ({ win: place === 1, stunt: (S.stats.pts.trick || 0) >= STUNT, route: S.stats.stars >= STARS });
function results(place, m, was, nb) {
  const md = (k, t) => `<div class="medal ${m[k] ? 'got' : ''} ${m[k] && !was[k] ? 'new' : ''}">${t}${m[k] && !was[k] ? ' · NEW' : ''}</div>`;
  const cards = recap.cards(S.stats).replace(/(\d+) slides?/, '$1 parts').replace('Straight through', '').replace(/\d+ high-fives?/, `${S.stats.soaks} soaked`).replace(/\d+ soaked · (?=\d+ bump)/, '').replace(/\d+ gates threaded · /, '').replace(' bubbles', ' gold rings');
  recap.show(`<h2>${['', '1st', '2nd', '3rd', '4th'][place]} · The Gauntlet</h2><div class="sub">OBSTACLE RUN · ${S.levelTime.toFixed(1)} s${nb ? ' · NEW BEST!' : ` · BEST ${save.best.toFixed(1)} s`} · SCORE ${S.score.toLocaleString()}</div>${cards}${recap.breakdown(S.stats)}
    <div class="medals">${md('win', '🏆 Win the run')}${md('stunt', `✦ Stunts ${STUNT.toLocaleString()}+ (${(S.stats.pts.trick || 0).toLocaleString()})`)}${md('route', `★ ${STARS} star times (${S.stats.stars})`)}</div>`, '#ff4fa6', [['Run it again ▶', () => startRide()], ['Title', toTitle]]);
}
function raceFeed(dt) {
  if ((S.feedCd -= dt) > 0 || S.over) return; S.feedCd = 0.35;
  const on = rivals.filter((r) => !r.done).sort((a, b) => a.dist - b.dist), up = on.find((r) => r.dist > S.dist), near = up || on[on.length - 1]; if (!near) return hud.feed('', '');
  hud.feed(`${near.name} ${up ? '+' : '−'}${Math.abs(near.dist - S.dist).toFixed(0)} m`, near.css, true);
}
const hintEl = () => $('coach');
function hints(dt) {                                // one line of help the first times you meet each part
  const el = hintEl(), seen = save.coach, id = `s${S.sec}`; S.hintT -= dt; let t = '';
  if (!S.auto && S.mode === 'ride' && !S.over && !(S.count > 0)) {
    if (!seen.move) { t = `Drive with ${menus.key('steer')}`; if (S.best > 9) seen.move = 1; }
    else if (!seen.dive && S.sec === 0) { t = `Hop with ${menus.key('tuck')}. Press again in the air to flip further`; if (S.dived && S.air > 0.1) { seen.dive = 1; persist(); } }
    else if (S.power && !seen.power) { t = `${POWERS[S.power].name}: press ${menus.key('cannon')} to use it`; if (S.stats.powersUsed) seen.power = 1; }
    else if (S.hype >= 1 && !(S.hypeOn > 0) && !seen.hype && (S.hypeHint = (S.hypeHint || 0) + dt) < 7) t = `Hype is full. Press ${menus.key('hype')}`;
    else if ((seen[id] || 0) < 2 && S.hintT > 0) { t = SECTIONS[S.sec].hint; if (S.hintT < 0.2) { seen[id] = (seen[id] || 0) + 1; persist(); } }
  }
  if (el._t !== t) { el._t = t; el.innerHTML = t; el.classList.toggle('on', !!t); }
}
// mini map in the corner: the whole course from above
const map = $('minimap'), mapBg = document.createElement('canvas'); mapBg.width = map.width = 260; mapBg.height = map.height = 400;
const mp = (p) => [44 + (p.x + 14) * 1.42, 366 + (p.z - 4) * 1.42];
{ const x = mapBg.getContext('2d'); x.lineCap = 'round'; for (const c of run.cols) if (c.kind === 'floor' && c.type !== 'cap') { const a = LEGS[c.leg].at(c.f - (c.hz || c.r1 || c.r), c.s, 0), b = LEGS[c.leg].at(c.f + (c.hz || c.r1 || c.r), c.s, 0), w = (c.hx || c.r1 || c.r) * 2 * 1.42; x.lineCap = 'butt'; x.lineWidth = w; x.strokeStyle = c.col || '#6a4dff'; x.globalAlpha = 0.85; x.beginPath(); x.moveTo(...mp(a)); x.lineTo(...mp(b)); x.stroke(); } }
function drawMap() { const x = map.getContext('2d'); x.clearRect(0, 0, 260, 400); x.drawImage(mapBg, 0, 0); const f = mp(LEGS[2].at(FINISH.f)); x.fillStyle = '#ffd05e'; x.font = '900 22px sans-serif'; x.textAlign = 'center'; x.fillText('★', f[0], f[1]); for (const o of [...all].reverse()) if (o.out <= 0) { const [a, b] = mp(o.p); x.fillStyle = o.css; x.strokeStyle = '#04102e'; x.lineWidth = 3; x.beginPath(); x.arc(a, b, o === S ? 11 : 8, 0, 7); x.fill(); x.stroke(); } }

// ---------------------------------------------------------------- posing and camera
const qA = new THREE.Quaternion(), qB = new THREE.Quaternion(), UP = V3(0, 1, 0), X = V3(1, 0, 0), Z = V3(0, 0, 1), fwd = V3(), rgt = V3();
function pose(o, dt, inp) {
  const m = o.mesh, sp = Math.hypot(o.vel.x - o.gv.x, o.vel.z - o.gv.z); if (o.snap) { o.face = LEGS[o.leg].yaw; o.snap = false; }
  if (sp > 1.5 && o.stun <= 0 && !(o.fly > 0)) o.face += wrap(Math.atan2(-(o.vel.x - (o.coy > 0 ? o.gv.x : 0)), -(o.vel.z - (o.coy > 0 ? o.gv.z : 0))) - o.face) * Math.min(1, dt * 9); else if (o.fly > 0) o.face += wrap(Math.atan2(-o.vel.x, -o.vel.z) - o.face) * Math.min(1, dt * 6);
  o.upV.lerp(o.coy > 0 ? o.gn : UP, Math.min(1, dt * 12)).normalize();
  qA.setFromUnitVectors(UP, o.upV); qB.setFromAxisAngle(UP, o.face - (o.spin || 0)); qA.multiply(qB); if (o.flip) qA.multiply(qB.setFromAxisAngle(X, -o.flip));
  if (o.stun > 0.3) { o.tumble += dt * 11; qA.multiply(qB.setFromAxisAngle(Z, o.tumble)).multiply(qB.setFromAxisAngle(X, o.tumble * 0.7)); } else o.tumble = 0;
  m.quaternion.copy(qA); o.squash *= Math.exp(-dt * 9); const q = o.squash * Math.cos(o.squash * 3); m.scale.set(1 + q * 0.35, 1 - q * 0.5, 1 + q * 0.35);
  m.position.copy(o.p).add(tmp.set(0, -RAD, 0).applyQuaternion(qA));
  const bd = m.userData.body; bd.rotation.z += (-(inp?.steer || 0) * 0.35 - bd.rotation.z) * Math.min(1, dt * 8); riderBrace(m, clamp((o.v - 18) / 14, 0, 1));
  m.userData.trick = o.air > 0.15 && o.out <= 0 && o.stun <= 0 ? (o.tk?.grabT > 0 ? 'grab' : Math.abs(o.flip) > 0.3 ? 'flip' : Math.abs(o.spin || 0) > 0.3 ? 'spin' : 'air') : null;
  arcade.shieldMesh(o, m);
  // landing blob: walk down until something solid
  const g = o.blob; let y = o.p.y, hit = 1e3; tmp.copy(o.p); for (let i = 0; i < 16 && o.p.y - y < 34; i++) { let d0 = 34; for (const k of run.cols) { if (k.kind === 'hazard') continue; const e = k.m.elements, x = tmp.x - e[12], z = tmp.z - e[14]; if (x * x + z * z > (k.br + 1) ** 2) continue; const d = query(k, tmp, n0); if (d < d0) { d0 = d; rgt.copy(n0); } } if (d0 < 0.06) { hit = y; break; } y -= Math.max(0.05, d0); tmp.y = y; }
  g.visible = o.out <= 0 && hit < 1e3 && !o.done; if (g.visible) { g.position.set(o.p.x, hit + 0.06, o.p.z); g.quaternion.setFromUnitVectors(Z, rgt); g.material.uniforms.uA.value = clamp((o.p.y - RAD - hit) / 1.2, 0, 1); }
}
const cam = { hot: false, yaw: 0, pos: V3(), look: V3(), fov: 66, over: 0 };
function moveCam(dt) {
  if (S.auto) { const a = S.t * 0.07 + 2.6; camera.position.set(50 + Math.cos(a) * 168, 74 + Math.sin(S.t * 0.13) * 14, -112 + Math.sin(a) * 178); camera.up.set(0, 1, 0); tmp.set(48, 4, -112); fwd.subVectors(tmp, camera.position).normalize(); if (camera.aspect > 1) tmp.addScaledVector(rgt.crossVectors(fwd, UP), -46); camera.lookAt(tmp); setFov(56, 1); cam.hot = false; return; }
  const L = LEGS[S.leg], first = save.settings.view === 'first'; let yaw = L.yaw; if (S.fly > 0.05) yaw = Math.atan2(-S.vel.x, -S.vel.z);
  if (!cam.hot) cam.yaw = yaw; cam.yaw += wrap(yaw - cam.yaw) * (1 - Math.exp(-dt * 3.2));
  fwd.set(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)); const slide = clamp((S.v - 18) / 20, 0, 1), back = first ? 0.2 : 12.5 + slide * 2 + (S.fly > 0 ? 3 : 0), h = first ? 1.9 : 7.2 - slide * 1.6;
  // hops shouldn't bob the view: follow the ground height, then catch up
  const ty = S.p.y; if (!cam.hot) cam.y = ty; cam.y += (ty - cam.y) * (1 - Math.exp(-dt * (S.air > 0.1 && S.fly <= 0 && Math.abs(ty - cam.y) < 4 ? 3 : 10)));
  _v.set(S.p.x, cam.y, S.p.z); _w.copy(_v).addScaledVector(fwd, -back); _w.y += h; tmp.copy(_v).addScaledVector(fwd, first ? 12 : 6.5 + slide * 6); tmp.y += first ? 0.6 : -0.4 + slide * -1.5;
  if (S.over) { cam.over += dt; const a = cam.yaw + cam.over * 0.35; _w.set(S.p.x + Math.sin(a) * 13, S.p.y + 5, S.p.z + Math.cos(a) * 13); tmp.copy(S.p); } else cam.over = 0;
  if (!cam.hot) { cam.pos.copy(_w); cam.look.copy(tmp); cam.hot = true; } const k = first ? 1 : 1 - Math.exp(-dt * 13); cam.pos.lerp(_w, k); cam.look.lerp(tmp, k);
  // the map button lifts you above the course while the run holds still
  mapK += ((mapOn ? 1 : 0) - mapK) * Math.min(1, dt * 7); camera.position.copy(cam.pos); _w.copy(cam.look);
  if (mapK > 0.01) { camera.position.lerp(tmp.set(48, 235, -60), mapK); _w.lerp(tmp.set(48, 0, -112), mapK); }
  if (S.shake > 0.01) { camera.position.x += (Math.random() - .5) * S.shake; camera.position.y += (Math.random() - .5) * S.shake; S.shake *= Math.exp(-dt * 6); }
  camera.up.set(0, 1, 0); camera.lookAt(_w); setFov(64 + clamp((S.v - 14) * 0.7, 0, 20) + (S.hypeOn > 0 ? 5 : 0), dt); S.mesh.visible = S.out <= 0 && !(first && mapK < 0.1 && !S.over);
}
function setFov(f, dt) { if (camera.aspect < 1.2) f = Math.min(100, 2 * Math.atan(Math.tan(f * Math.PI / 360) * 1.2 / camera.aspect) * 180 / Math.PI); cam.fov += (f - cam.fov) * Math.min(1, dt * 4); camera.fov = cam.fov; camera.updateProjectionMatrix(); }
let mapOn = false, mapK = 0;

// ---------------------------------------------------------------- menus
function refresh() {
  const m = save.medals || {}; document.querySelectorAll('.stats').forEach((e) => { e.textContent = save.best ? `Best run ${save.best.toFixed(1)} s · ${m.win ? '🏆' : '○'} Win ${m.stunt ? '✦' : '○'} Stunts ${m.route ? '★' : '○'} Star times` : ''; });
  document.querySelectorAll('[data-setting]').forEach((b) => { const k = b.dataset.setting, v = save.settings[k], r = { view: ['🎥', 'Camera', v === 'first' ? 'First person' : 'Chase', true], muted: ['🔊', 'Sound', v ? 'Off' : 'On', !v], difficulty: ['🏁', 'Rivals', (DIFFS[v] || DIFFS.race).label, v !== 'chill'] }[k]; b.hidden = !r; if (r) b.innerHTML = `<span class="ic">${r[0]}</span><span class="nm">${r[1]}</span><b class="${r[3] ? 'on' : ''}">${r[2]}</b>`; });
  $('pause-sub').innerHTML = `<span class="lv" style="--c:#ff4fa6">${SECTIONS[Math.max(0, S.sec)].name}</span><span class="st"><b>${['', '1st', '2nd', '3rd', '4th'][S.place]}</b><small>place</small></span><span class="st"><b>${(S.score || 0).toLocaleString()}</b><small>score</small></span><span class="st"><b>×${Math.floor(S.combo || 1)}</b><small>combo</small></span>`;
  $('pause-goal').innerHTML = `<b>OBSTACLE RUN · FIRST TO THE RING</b>${SECTIONS[Math.max(0, S.sec)].hint}.<br>★ ${S.stats?.stars || 0} star times · ✦ Stunts ${(S.stats?.pts.trick || 0).toLocaleString()} / ${STUNT.toLocaleString()}`;
  const pm = $('pause-map').getContext('2d'); pm.clearRect(0, 0, 220, 110); drawMap(); pm.save(); pm.translate(0, 110); pm.rotate(-Math.PI / 2); pm.drawImage(map, 0, 0, 110, 220 * 0.77); pm.restore();
}
function show(id) { for (const s of ['title', 'pause', 'help', 'credits', 'controls']) $(s).hidden = s !== id; if (id === 'controls') menus.render(); menus.prompts(); if (id && menus.device === 'pad') requestAnimationFrame(() => menus.list()[0]?.focus({ preventScroll: true })); }
function startRide() {
  audio.start(); touch.recenter(); recap.hide(); S.auto = false; reset(); S.mode = 'ride'; mapOn = false; show(null); hud.show(true); map.hidden = false; music.play('l2'); hud.levelCard(S.level.data); arcade.startCount(); document.body.classList.add('running'); document.activeElement?.blur();
  if (COARSE && !document.fullscreenElement) document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
}
function toTitle() { recap.hide(); S.auto = true; reset(); S.count = 0; S.mode = 'title'; show('title'); hud.show(false); music.play('title'); document.body.classList.remove('running'); refresh(); }
function pause(p) { if (S.mode === 'title' || S.over) return; S.mode = p ? 'paused' : 'ride'; show(p ? 'pause' : null); if (!p) { touch.recenter(); document.activeElement?.blur(); } refresh(); }
$('play').onclick = startRide; $('resume').onclick = () => pause(false); $('quit').onclick = toTitle; $('pausebtn').onclick = () => pause(true);
document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => { audio.start(); if (S.mode === 'title') music.play('title'); show(b.dataset.open); }; });
document.querySelectorAll('[data-back]').forEach((b) => { b.onclick = () => show(S.mode === 'title' ? 'title' : 'pause'); });
document.querySelectorAll('[data-setting]').forEach((b) => { b.onclick = () => { const k = b.dataset.setting, st = save.settings; if (k === 'view') st.view = st.view === 'first' ? 'chase' : 'first'; if (k === 'difficulty') { const d = Object.keys(DIFFS); st.difficulty = d[(d.indexOf(st.difficulty || 'race') + 1) % d.length]; } if (k === 'muted') { st.muted = !st.muted; audio.setMuted(st.muted); music.setMuted(st.muted); } persist(); refresh(); }; });
document.addEventListener('visibilitychange', () => { if (document.hidden && S.mode === 'ride') pause(true); });
map.style.pointerEvents = 'auto'; map.onclick = () => { if (S.mode === 'ride') mapOn = !mapOn; };
addEventListener('pointerdown', () => { if (S.mode === 'title' && !music.key) { audio.start(); music.play('title'); } }, { once: true });
addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); post.setSize(); });
audio.setMuted(save.settings.muted); music.setMuted(save.settings.muted);

// ---------------------------------------------------------------- one frame
const me = {}; let hopWas = false, lastB = 0, pilot = null;
function readRide() {
  const r = input.read(), k = input.keys, binds = pads.binds(), on = (...c) => c.some((q) => k.has(q)) ? 1 : 0; let up = on('ArrowUp', 'KeyW') - on('ArrowDown', 'KeyS'), stop = touch.brake;
  if (pads.connected) { if (Math.abs(pads.ly) > Math.abs(up)) up = -pads.ly; if (pads.down(12)) up = 1; if (pads.down(13)) up = -1; const g = pads.value(7) - pads.value(6); if (Math.abs(g) > Math.abs(up)) up = g; stop = Math.max(stop, pads.value(binds.brake)); }
  if (Math.abs(touch.up) > Math.abs(up)) up = touch.up;
  const hold = on('Space') || touch.tuck || (pads.connected && pads.down(binds.tuck)) ? 1 : 0; let x = r.steer, l = Math.hypot(x, up); if (l > 1) { x /= l; up /= l; } if (stop > 0.5) { x *= 0.15; up *= 0.15; }
  fwd.set(-Math.sin(cam.yaw), 0, -Math.cos(cam.yaw)); rgt.crossVectors(fwd, UP);
  me.x = fwd.x * up + rgt.x * x; me.z = fwd.z * up + rgt.z * x; me.steer = x; me.up = up; me.held = hold; me.hop = !!hold && !hopWas; hopWas = !!hold; me.brake = stop > 0.5; me.flipBack = stop > 0.5 || (up < -0.5 && S.fly > 0); me.hype = r.hype; me.slow = r.slow; me.tuck = hold; return me;
}
function sim(rdt, draw) {
  let dt = rdt; pads.poll(); const inMenu = menus.update(dt);
  if (pads.hit(9) || pads.hit(16)) { if (S.mode === 'ride') pause(true); else if (S.mode === 'paused' && !$('pause').hidden) pause(false); else if (S.mode === 'title' && !$('title').hidden) startRide(); }
  if (input.take('Escape') || input.take('KeyP')) { if (mapOn) mapOn = false; else if (!$('controls').hidden || !$('help').hidden || !$('credits').hidden) menus.back(); else pause(S.mode === 'ride'); }
  if (S.mode === 'title' && !$('title').hidden && input.take('Enter') && document.activeElement?.tagName !== 'BUTTON') startRide();
  const riding = S.mode === 'ride' && !S.over;
  if (riding && (input.take('KeyC') || (!inMenu && pads.actHit('camera')))) { save.settings.view = save.settings.view === 'first' ? 'chase' : 'first'; persist(); }
  if (riding && (input.take('KeyM') || input.take('Tab') || (!inMenu && pads.actHit('map')))) { mapOn = !mapOn; audio.choose(); }
  const inp = riding ? (pilot ? Object.assign(me, think(S, BEAT.t), { tuck: 0, hype: 0, slow: 0 }) : readRide()) : Object.assign(me, { x: 0, z: 0, steer: 0, held: 0, hop: false, brake: 0, tuck: 0, hype: 0, slow: 0, flipBack: false });
  // slow motion, as in the main game: hold it, the meter refills
  const slow = !!(riding && inp.slow && S.slowM > 0.03 && !mapOn); S.slowM = clamp((S.slowM ?? 1) + (slow ? -rdt / 3.5 : riding ? rdt / 25 : 0), 0, 1); slowHit = Math.max(0, slowHit - rdt);
  const want = slow ? 0.4 : slowHit > 0 ? 0.35 : 1; S.ts = (S.ts ?? 1) + (want - (S.ts ?? 1)) * Math.min(1, rdt * 14); if (Math.abs(S.ts - want) < 0.01) S.ts = want; if (slow !== !!S.slowWas) { S.slowWas = slow; slow ? audio.slowIn() : audio.slowOut(); }
  const hold = S.mode === 'paused' || mapOn; music.setRate(S.mode === 'ride' ? Math.round(S.ts * 50) / 50 : 1); if (audio.ctx) audio.setSlow((1 - S.ts) / 0.6); dt *= S.ts; music.update(dt);
  if (S.mode === 'ride') { S.heat = Math.max((S.combo - 1) / 7, (S.heat || 0) - dt * 0.035, S.sec / 12); music.setIntensity(S.heat, S.hypeOn > 0); } else music.setIntensity(1);
  MU.uHype.value += ((S.hypeOn > 0 ? 1 : 0) - MU.uHype.value) * Math.min(1, dt * 4);
  if (!hold) {
    S.t += dt; let b = BEAT.t; const spb = 60 / (BEAT.bpm || 128); if (b < lastB || b - lastB > 0.5) lastB = b - dt / spb;
    const count = S.mode === 'ride' && arcade.tickCount(dt, [inp.tuck]);
    if (S.mode === 'ride' && !count && !S.over) { S.levelTime += dt; S.edgeTime += dt; S.finalT = S.edgeTime; arcade.lateStart(inp, dt); }
    if (riding && !count) {
      if (S.goT <= 0) arcade.pump(inp, dt); inp.hopK = S.pumpT === 0 && S.pumpN > 0 ? 1.16 : 1; if (inp.hop) S.hopK = inp.hopK; inp.hopK = S.hopK || 1; arcade.powerStep(dt);
      if (inp.hype && S.hype >= 1 && !(S.hypeOn > 0)) { S.hypeOn = 5; S.hype = 0; S._hypeReady = false; save.coach.hype = 1; hud.pop('HYPE!', '#ff9bd4'); audio.warp(); celebrate(5); flash = 0.25; rumble(0.8, 0.8, 400); riderCheer(S.mesh, 2); }
      S.hypeOn = Math.max(0, S.hypeOn - dt); S.comboT += dt; if (S.comboT > 6) S.combo = Math.max(1, S.combo - dt * 0.35);
      S.ammo = Math.min(3, S.ammo + dt / 4); if (input.take('KeyF') || (!inMenu && pads.actHit('cannon')) || touch.fire) cannon();
    } touch.fire = false;
    const n = Math.max(1, Math.ceil(dt * 120)), h = dt / n, b0 = lastB; lastB = b;
    for (let i = 1; i <= n; i++) {
      const bb = b0 + (b - b0) * i / n;
      for (const c of run.cols) if (c.anim) { c.prev.copy(c.m); c.anim(c, bb, h); place(c); }
      for (const c of run.throwers) { const ph = (bb - c.off) / c.every, k = Math.floor(ph); if (c.last !== undefined && k > c.last) { c.fired = S.t; for (const o of all) if (o.gnd === c && o.coy > 0 && o.out <= 0) throwRider(o, c); } c.last = k; c.ph = ph - k; }
      if (!count) { all.forEach((o) => { if (o.done && o !== S) return; if (o === S && S.over) { o.p.addScaledVector(o.vel, h); o.vel.multiplyScalar(1 - h * 1.5); o.vel.y += h * 6; return; } stepRider(o, o === S && !S.auto ? inp : think(o, bb), h, bb); }); inp.hop = false; bumpRiders(); }
    }
    if (!count) { if (!S.auto) { driveRivals(dt); pickups(dt); S.place = S.over ? S.place : order(); raceFeed(dt); } else { rivals.forEach((r) => { r.pace = 0.95; if (r.done) fresh(r, 1); }); if (S.done) fresh(S, 0); } stepShots(dt); }
  }
  // looks
  for (const c of run.cols) { if (c.anim) c.mesh.matrix.copy(c.m); const u = c.mesh.userData; if (u.hit) { c.hitT = Math.max(0, c.hitT - dt * 4); u.hit.uniforms.uHit.value = c.hitT; c.mesh.matrix.copy(c.m).scale(tmp.setScalar(1 + c.hitT * 0.18)); }
    if (u.charge) { u.charge.uniforms.uCharge.value = c.ph || 0; const t = S.t - (c.fired ?? -9); if (u.move) u.move.position.y = t < 0.5 ? 1.6 * Math.exp(-t * 7) * Math.cos(t * 22) : -0.12 * (c.ph || 0); if (u.arm) u.arm.rotation.x = t < 0.07 ? t / 0.07 * 0.95 : 0.95 * Math.exp(-(t - 0.07) * 9); } }
  for (const m of mats) if (m.uniforms.uTime) m.uniforms.uTime.value = S.t;
  if (!hold) all.forEach((o) => pose(o, dt, o === S ? inp : null)); arcade.pumpRing(S, S.mesh, dt, riding && S.coy > 0 && !(S.count > 0)); moveCam(rdt); rivals.forEach((r) => { r.mesh.visible = r.out <= 0 && !r.done && r.p.distanceToSquared(camera.position) > 9; });
  for (const q of signs) q.material.opacity = clamp((q.position.distanceTo(camera.position) - 20 - q.scale.x * 0.3) / 12, 0, 1);
  for (const h of hoops) h.mesh.scale.setScalar(1 + (BEAT.pulse || 0) * 0.05);
  if (!hold && !S.auto) wake(dt);
  const px = renderer.getDrawingBufferSize(SZ).y / (2 * Math.tan(camera.fov * Math.PI / 360)); particles.mat.uniforms.uPx.value = px; particles.update(hold ? 0 : dt); fireworks.update(dt, px); dust.material.uniforms.uPx.value = px; dust.material.uniforms.uTime.value = S.t;
  for (const m of sky.userData.mats) m.uniforms.uTime.value = S.t; sky.userData.stars.material.uniforms.uPx.value = Math.max(1, renderer.getPixelRatio()); RIDER.uRider.value.copy(S.p); flash = Math.max(0, flash - dt * 1.4);
  if (BEAT.bar !== lastBar) { lastBar = BEAT.bar; if (!hold && BEAT.energy > 0.5) celebrate(S.hypeOn > 0 ? 2 : 1); }
  if (S.mode !== 'title') { hud.update(S, dt, rivals); drawMap(); hud.set('timer', `${(S.edgeTime || 0).toFixed(1)} / ${S.edge.data.seconds}s`); hints(rdt); meters(); audio.setSpeed(S.coy > 0 ? S.v * 1.4 : 8, false);
    recap.objective(S, S.over ? null : { mode: 'race', levelId: 'G', goal: 'FIRST THROUGH THE FINISH RING', me: S.dist / TOTAL, rivals: rivals.map((r) => [r.done ? 1 : r.dist / TOTAL, r.css]), medals: medals(S.over ? S.place : 9), stunt: S.stats.pts.trick || 0, stuntTarget: STUNT, route: `${S.stats.stars}/${STARS}` }); }
  S.fade = Math.max(0, S.fade - rdt * 3); $('splitfade').style.cssText = `position:fixed;inset:0;pointer-events:none;background:#bfefff;opacity:${S.fade * 0.8}`;
  input.endFrame(); if (draw) { post.render(clamp((S.v - 24) / 26, 0, 0.6) + (S.hypeOn > 0 ? 0.12 : 0), flash); if (S.mode === 'ride' && !window.__GT.still) perfTick(rdt); }
}
const SZ = new THREE.Vector2(); let lastBar = -1;
function wake(dt) {                                  // spray off the tube, as on the slides
  for (const o of all) { if (o.out > 0 || o.done || !(o.coy > 0) || o.v < 5) continue; const n = o.v * dt * (o === S ? 2.2 : 0.8); for (let i = 0; i < n || Math.random() < n - i; i++) { if (i > 6) break; tmp.copy(o.p); tmp.x += (Math.random() - .5) * 2; tmp.z += (Math.random() - .5) * 2; tmp.y -= 0.9; _v.copy(o.vel).multiplyScalar(0.35); _v.y += 2 + Math.random() * 3; particles.emit(tmp, _v, _col.setRGB(0.4, 0.75, 1), 0.1 + Math.random() * 0.16, 0.25 + Math.random() * 0.3, _w.set(0, -14, 0)); } }
}
const mEl = {};
function meters() { const a = Math.floor(S.ammo), q = Math.round(S.slowM * 50) / 50; if (mEl.a !== a) { mEl.a = a; $('ammo').innerHTML = '<i></i>'.repeat(a) + '<i class="e"></i>'.repeat(3 - a); $('tb-ammo').textContent = a; } if (mEl.s !== q) { mEl.s = q; $('slowfill').style.width = `${q * 100}%`; $('hud').style.setProperty('--slow', q); } $('hud').classList.toggle('slowing', S.ts < 0.8 && slowHit <= 0); }
function perfTick(dt) { perf.ema += (dt - perf.ema) * 0.05; if ((perf.t += dt) < 1.2) return; perf.t = 0; let pr = perf.pr; if (perf.ema > 1 / 48 && pr > perf.min) { pr = Math.max(perf.min, pr - 0.15); perf.good = 0; } else if (perf.ema > 1 / 48 && (perf.slow += 1.2) > 6) post.enabled = false; else if (perf.ema < 1 / 57 && (perf.good += 1.2) > 9 && pr < perf.max) { pr = Math.min(perf.max, pr + 0.1); perf.good = 0; } if (pr !== perf.pr) { perf.pr = pr; renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight); post.setSize(); } }
let last = 0, live = true; function loop(now) { if (!live) return; requestAnimationFrame(loop); const dt = Math.min(0.05, (now - last) / 1000); last = now; if (dt > 0) sim(dt, true); }
window.__GT = { ai: (o) => think(o, BEAT.t), S, rivals, all, run, SECTIONS, BEAT, input, audio, music, cam, camera, scene, renderer, save, orbs, startRide, sim, stop: () => { live = false; }, draw: () => post.render(0, 0), pilot: (v) => { pilot = v; }, set map(v) { mapOn = v; }, respawn, still: false };
reset(); S.mode = 'title'; show('title'); hud.show(false); refresh();
riderReady.finally(() => { window.__boot?.ready(); requestAnimationFrame((t) => { last = t; loop(t); }); });

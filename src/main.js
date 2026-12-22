import * as THREE from 'three';
import { createGauntlet } from './gauntlet/main.js';
import park from './park.json';
import titleArt from './title.jpg';
import { sampleFrame, newFrame, surfaceOffset, R, LAUNCH } from './track.js';
import { buildLevel, updateNPCs, resetEdgeBubbles, hideBubble, labelSprite, KIND_COLORS } from './level.js';
import { ENV, RIDER } from './tubes.js';
import { initSky, warmSky } from './sky.js';
import { FreefallFX } from './freefall.js';
import { Flyby } from './flyby.js';
import { CALM, setCalm, wantsCalm } from './calm.js';
import { VIEW_NAME, nextView, newOutside, outsideShot, outsideStep, peek } from './outside.js';
import { Post, Particles, Fireworks, ringBurst, makeDust } from './fx.js';
import { makeRider, riderReady, riderCheer, riderBump, riderBrace } from './rider.js';
import { Audio } from './audio.js';
import { Music, BEAT, MU, CREDITS } from './music.js';
import { Input } from './input.js';
import { Pads } from './pad.js';
import { TouchControls } from './touch.js';
import { Menus } from './menus.js';
import { PlayerHUD, layout, P_COLORS, P_TUBES } from './split.js';
import { HUD } from './hud.js';
import { HoloMap } from './holomap.js';
import { XRPlay } from './xr.js';
import { endlessZone } from './endless.js';
import { addRideFeatures, addCrossings } from './features.js';
import { findFives } from './highfive.js';
import { airBegin, airStep, airLand, grab, tubeStep, liveText, SPIN_RATE } from './tricks.js';
import { createArcade, LAPS, MAX_PACE, DIFFS, POWERS } from './arcade.js';
import { drawCourse, courseFacts } from './preview.js';
import { Recap, newStats, stuntTarget, medalCount, rankOf } from './recap.js';

// ---------------------------------------------------------------- setup
// All shaders here write display-referred colour directly, so colour
// management is off: flat canvas, bloom buffer and VR all match.
THREE.ColorManagement.enabled = false;
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
// dynamic resolution: phones start lower; perfTick() trades pixels for frame rate
const COARSE = matchMedia('(pointer:coarse)').matches;
const perf = { max: Math.min(devicePixelRatio, COARSE ? 1.5 : 2), min: 0.6, ema: 1 / 60, t: 0, good: 0, hold: 0, slowAtMin: 0 };
perf.pr = perf.max;
renderer.setPixelRatio(perf.pr);
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
initSky(renderer);
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType('local');
document.getElementById('app').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.add(new THREE.AmbientLight(0xffffff, 1.6));
const sunLight = new THREE.DirectionalLight(0xffffff, 2.6);
sunLight.position.set(0.45, 0.8, 0.4);
scene.add(sunLight);

let camera = new THREE.PerspectiveCamera(74, innerWidth / innerHeight, 0.1, 14000);
let rig = new THREE.Group();
rig.add(camera);
scene.add(rig);

let player = makeRider();
scene.add(player);

// comfort vignette + warp fade live on the camera so they work in VR too
const vignette = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 1.6), new THREE.ShaderMaterial({
  transparent: true, depthTest: false, depthWrite: false,
  uniforms: { uS: { value: 0 }, uC: { value: new THREE.Color(0, 0, 0) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);} ',
  fragmentShader: 'uniform float uS; uniform vec3 uC; varying vec2 vUv; void main(){ float r=length(vUv*2.-1.); float a=smoothstep(0.75-uS*0.45,1.0-uS*0.3,r)*min(uS*1.6,0.95); gl_FragColor=vec4(uC,a);} ',
}));
vignette.position.z = -0.2; vignette.renderOrder = 999;
camera.add(vignette);
const fade = new THREE.Mesh(new THREE.SphereGeometry(0.5, 16, 8), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, side: THREE.BackSide, depthTest: false, depthWrite: false }));
fade.renderOrder = 1000;
camera.add(fade);

// speed streaks around the rider (also sell speed in VR)
const STREAKS = 160;
const streakGeo = new THREE.BufferGeometry();
streakGeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(STREAKS * 6), 3));
const streaks = new THREE.LineSegments(streakGeo, new THREE.LineBasicMaterial({ color: 0xbff6ff, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
streaks.frustumCulled = false;
scene.add(streaks);
const streakSeed = Array.from({ length: STREAKS }, () => ({ s: Math.random() * 80, th: Math.random() * Math.PI * 2, r: 1 + Math.random() * 3.6 }));

// v3 effects
const post = new Post(renderer, scene, camera);
const particles = new Particles(scene);
const fireworks = new Fireworks(scene);
const ffx = new FreefallFX(scene);
const flyby = new Flyby(scene);
const dust = makeDust();
scene.add(dust);
let flash = 0, lastBar = -1;
const FWD = new THREE.Vector3(), UPV = new THREE.Vector3(), RGT = new THREE.Vector3();
const SPRAY = new THREE.Color(0.75, 0.95, 1.0), _pv = new THREE.Vector3(), _pp = new THREE.Vector3(), _pg = new THREE.Vector3();
const PARTY = ['#ff6fd0', '#59eafa', '#ffd05e', '#9dff6a', '#b48cff', '#ffffff'];
// celebratory burst around the rider, in the plane across the slide
function burst(colors, count = 70, speed = 9) {
  if (S.auto) return;
  ringBurst(particles, player.position, FWD, UPV, RGT, S.v + S.boost, colors, count, speed);
}

const audio = new Audio();
const music = new Music(audio);
let hud = new HUD(rig);
const mainHud = hud;
// rumble the current player's pad (split screen: each player has their own)
const rumble = (a, b, ms) => (players[cur]?.pad || pads).rumble(a, b, ms);

// ---------------------------------------------------------------- save data
const SAVE_KEY = 'spaceslides.v1';
const save = Object.assign({ ridden: {}, best: {}, secrets: {}, stars: {}, wins: {}, settings: {} },
  (() => { try { return JSON.parse(localStorage.getItem(SAVE_KEY) || '{}'); } catch { return {}; } })());
save.settings = Object.assign({ view: 'chase', comfort: false, roll: 'full', muted: false }, save.settings);
save.wins = save.wins || {};
// v3.11: gentle camera roll is the default (full roll spun the horizon on every
// bank and corkscrew and made hoops/gates harder to read). A choice made in the
// pause menu is kept.
if (!save.settings.rollChosen) save.settings.roll = 'gentle';
setCalm(wantsCalm(save.settings));
const persist = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch {} };
const holo = new HoloMap(park, save);
const recap = new Recap();
save.medals = save.medals || {};
// ---------------------------------------------------------------- devices
const pads = new Pads(save.settings);
const touch = new TouchControls(save.settings, hud);
const input = new Input(pads, touch);
const menus = new Menus({ pads, touch, settings: save.settings, persist, onToast: (t, warn) => toast(t, warn) });
function toast(text, warn) {
  const t = $('toast'); t.textContent = text; t.classList.toggle('warn', !!warn);
  t.classList.remove('on'); void t.offsetWidth; t.classList.add('on');
  if (warn && gauntlet?.on) gauntlet.pause(true);
  else if (warn && S.mode === 'ride' && !S.auto) pause(true);
}
// haptics: every big sound also lands in your hands (pad rumble / phone buzz)
const HAPTIC = { pickup: [0, 0.12, 35], pad: [0.35, 0.6, 140], bump: [0.6, 0.35, 160], crash: [1, 0.8, 380], star: [0.15, 0.45, 110],
  warp: [0.4, 0.5, 450], launch: [0.55, 0.8, 500], catch: [1, 1, 320], choose: [0, 0.18, 30] };
for (const [k, [st, wk, ms]] of Object.entries(HAPTIC)) {
  const f = audio[k]?.bind(audio); if (!f) continue;
  audio[k] = (...a) => { f(...a); if (!S.auto) { (players[cur]?.pad || pads).rumble(st, wk, ms); if (menus.device === 'touch' && st > 0.3) touch.buzz(Math.round(ms * 0.4)); } };
}
music.setMuted(save.settings.muted); audio.setMuted(save.settings.muted);
// when a layer drops in on the bar, the sky answers
music.onLayer = (name, wait) => setTimeout(() => { if (S.mode === 'ride' && !S.auto) { celebrate(name === 'top' ? 3 : 2); flash = Math.max(flash, 0.18); } }, Math.max(0, wait * 1000));

// ---------------------------------------------------------------- levels
const levels = {};
const isZone = (id) => typeof id === 'string' && id[0] === 'E';
function getLevel(id) {
  if (!levels[id]) {
    const data = isZone(id) ? endlessZone(+id.slice(1), S.endlessSeed) : park.levels.find((l) => l.id === id);
    addRideFeatures(data); // loops, corkscrews, spirals, drops and jumps carved into the atlas routes
    addCrossings(data);   // bend slides together where they nearly meet, for high-fives
    const L = buildLevel(data);
    findFives(L); // high-five crossings where two slides pass close by
    if (!isZone(id)) for (const e of L.edges) e.data.seconds = Math.max(e.data.seconds, Math.round(e.path.len / MAX_PACE * 10) / 10);
    L.exitDist = exitDistances(L);
    L.lapLen = L.entry.path.len + (L.exitDist[L.entry.to] ?? 0);
    decorateForks(L);
    levels[id] = L;
  }
  return levels[id];
}
// shortest distance from each node to any exit portal (for race positions)
function exitDistances(L) {
  const d = {};
  for (const id of Object.keys(L.nodes)) d[id] = L.nodes[id].to ? 0 : Infinity;
  for (let k = 0; k < 8; k++) for (const e of L.edges) d[e.from] = Math.min(d[e.from], e.path.len + d[e.to]);
  return d;
}

// Paint the fork lanes: the last stretch of every slide gets one coloured
// floor lane per branch, in the same left-to-right order the branches leave,
// with the branch name floating over its lane.
function decorateForks(L) {
  L.allEdges = [...L.edges, L.entry];
  for (const e of L.allEdges) {
    const opts = forkOptions(L, e);
    if (!opts || opts.length < 2) continue;
    const n = opts.length, u = e.mats[0].uniforms;
    const from = Math.max(e.path.len * 0.35, e.path.len - 170);
    u.uLaneN.value = n; u.uLaneFrom.value = from;
    opts.forEach((o, i) => {
      if (i < 4) u.uLaneCol.value[i].set(o.color);
      const th = ((i + 0.5) / n * 2 - 1) * 1.1;
      for (const back of [70, 28]) {
        sampleFrame(e.path, e.path.len - back, fr);
        surfaceOffset(fr, th, R - 2.3, off);
        const lab = labelSprite(o.edge.kind === 'secret' ? '? ? ?' : o.edge.data.name, o.color, 0.2);
        lab.position.copy(fr.pos).add(off);
        L.group.add(lab);
      }
    });
  }
}

const RIVALS = [
  { name: 'NOVA', color: 0xff6fb8, skill: 1.03, style: 'speed' },     // surges often, sprints the last lap
  { name: 'BLITZ', color: 0x59eafa, skill: 1.0, style: 'trouble' },   // shoots first, spends powers fast
  { name: 'MOCHI', color: 0xb48cff, skill: 0.965, style: 'steady' },  // clean lines, hangs around the pack
];
const rivals = RIVALS.map((r) => {
  const mesh = makeRider({ tubeColor: r.color });
  scene.add(mesh);
  return { ...r, mesh, edge: null, s: 0, v: 30, th: 0, om: 0, done: false, time: 0 };
});

const S = {
  mode: 'title', auto: true,
  level: null, edge: null, s: 0, v: 30, boost: 0, th: 0, om: 0,
  edgeTime: 0, levelTime: 0, score: 0, combo: 1, comboT: 0, hype: 0, hypeOn: 0,
  choice: 0, options: null, warp: null, q: new THREE.Quaternion(), qInit: false, t: 0, air: false, steer: 0,
  usedPads: new Set(), headX0: null, shake: 0, spin: 0, wasAir: false, place: 4, draft: 0,
};

// ---------------------------------------------------------------- local players
// Player 1 lives in S (with the original rig/camera/HUD). In split screen,
// players 2-4 keep their own copy of the per-rider fields; to run gameplay
// for one of them we swap their fields into S and the rider/camera/HUD
// globals, run the same code, and swap back. Everything level-wide stays in S.
const PKEYS = ['edge', 's', 'v', 'boost', 'th', 'om', 'edgeTime', 'score', 'combo', 'comboT', 'hype', 'hypeOn', 'choice', 'options', 'q', 'qInit',
  'air', 'steer', 'usedPads', 'shake', 'spin', 'wasAir', 'place', 'draft', 'heat', 'prevEdge', 'autoPick', 'ff', 'freefall', 'ammo', 'ko', 'koT',
  'koImmune', 'backT', 'backing', 'fiveHeld', 'faceTh', 'faceK', 'wobA', 'slowM', 'done', 'finishT', 'lastBump', 'headX0', '_hypeReady', 'camClamp', 'time', 'mesh',
  'forkInit', 'forkDir', 'forkLock', 'swellEdge', 'steerAcc', 'lap', 'pumpN', 'pumpT', 'pumpFx', 'pumpMiss', 'pumpPeak', 'tuckWas', 'tuckHeld', 'launchTap', 'goT', 'power', 'shieldT', 'magnetT', 'rocketT', 'tk', 'tt', 'flip', 'flipRes', 'spinRes', 'stats', 'flow', 'trickLive'];
const players = [{ st: {}, mesh: player, rig, camera, hud, pad: null, kind: 'all' }];
let cur = 0, split = 1;
function swapTo(i) {
  if (i === cur) return;
  const a = players[cur], b = players[i];
  for (const k of PKEYS) a.st[k] = S[k];
  for (const k of PKEYS) S[k] = b.st[k];
  player = b.mesh; rig = b.rig; camera = b.camera; hud = b.hud;
  cur = i;
  FWD.set(0, 0, -1).applyQuaternion(player.quaternion);
  UPV.set(0, 1, 0).applyQuaternion(player.quaternion);
  RGT.set(1, 0, 0).applyQuaternion(player.quaternion);
}
function withPlayer(i, fn) { const was = cur; swapTo(i); try { return fn(); } finally { swapTo(was); } }
// every human rider as a plain object (current one = S)
function humans() { return players.map((p, i) => (i === cur ? S : p.st)); }
function freshRider(i, L) {
  return { edge: L.entry, s: 4 + i * 5, v: 30, boost: 0, th: [0, -0.7, 0.7, 0][i], om: 0, edgeTime: 0, score: players[i]?.st.score || 0, combo: 1, comboT: 0,
    hype: 0, hypeOn: 0, choice: 0, options: null, q: new THREE.Quaternion(), qInit: false, air: false, steer: 0, usedPads: new Set(), shake: 0, spin: 0,
    wasAir: false, place: 4, draft: 0, heat: 0, prevEdge: null, autoPick: null, ff: null, freefall: null, ammo: 3, ko: 0, koT: 0, koImmune: 0, backT: 2.5,
    backing: false, wobA: 0, slowM: 1, stats: newStats(), flow: 1, lap: 1, pumpN: 0, pumpT: 9, power: null, shieldT: 0, magnetT: 0, rocketT: 0, tk: null, tt: null, done: false, finishT: 0, lastBump: -9, headX0: null, _hypeReady: false, camClamp: 0, time: 0, mesh: players[i].mesh };
}
S.mesh = player;

function enterLevel(id) {
  if (S.level) scene.remove(S.level.group);
  const L = getLevel(id);
  scene.add(L.group);
  S.level = L;
  ENV.value = L.skyTex;
  dust.material.uniforms.uColor.value.set(L.pal.alt);
  if (S.ff?.hoops) clearHoops(S.ff);
  flyby.hide();
  S.edge = L.entry; S.s = 0; S.th = 0; S.om = 0; S.qInit = false; S.ff = null; S.freefall = null;
  S.options = null; S.levelTime = 0; shots.length = 0; S.ko = 0; fiveRec.clear();
  L.edges.forEach((e) => resetEdgeBubbles(L, e));
  rivals.forEach((r, i) => { r.edge = L.entry; r.lane = [-0.75, 0.75, 0][i]; r.s = 18.5 + [2.5, 0, 6][i]; r.th = r.lane; r.om = 0; r.v = 31 + i; r.done = false; r.mesh.visible = true; r.ko = 0; });
  S.lap = 1; S.pumpN = 0; S.power = null; S.shieldT = S.magnetT = S.rocketT = 0; S.boost = S.warp ? S.boost : 0; arcade.resetRivals();
  if (split > 1) {
    // fewer AI rivals the more humans there are (7 riders max)
    rivals.forEach((r, i) => { if (i >= Math.max(1, 4 - split)) { r.done = true; r.off = true; r.mesh.visible = false; } else r.off = false; r.s += 14; });
    for (let i = 1; i < players.length; i++) { const sc = players[i].st.score || 0; players[i].st = freshRider(i, L); players[i].st.score = sc; players[i].mesh.visible = true; players[i].hud.clearResults(); players[i].hud.buildMinimap(L); }
    players[0].hud.clearResults?.(); S.done = false; S.finishT = 0; player.visible = true;
    S.th = 0; S.s = 4; S.ammo = 3; S.slowM = 1;
    if (players[0].hud.buildMinimap && players[0].hud !== mainHud) players[0].hud.buildMinimap(L);
    S.partyEnd = null;
    if (!S.auto) setTimeout(() => players.forEach((p) => p.hud.pop(S.zone ? 'ENDLESS PARTY · MOST POINTS WINS' : `ROUND ${(S.round || 0) + 1} · MOST POINTS WINS`, '#ffd05e')), 2600);
  } else rivals.forEach((r) => { r.off = false; });
  if (isZone(id)) {
    // endless: free the zone before last, preload the next zone's track
    const k = +id.slice(1), old = levels[`E${k - 2}`];
    if (old) { old.group.traverse((o) => o.geometry?.dispose()); old.skyTex?.dispose?.(); delete levels[`E${k - 2}`]; }
    S.zone = k; holo.setZone(L.data);
    if (!S.auto) { hud.levelCard(L.data); music.play(`l${L.data.id}`); music.preload([`l${(k % 5) + 1}`]); }
  } else {
    S.zone = 0; holo.setZone(null);
    S.stats = newStats(); S.tt = null; S.tk = null;
    if (!S.auto) { save.visited = save.visited || {}; save.visited[id] = true; persist(); holo.refresh(); }
    if (!S.auto) { hud.levelCard(L.data); music.play(`l${id}`); const nx = L.data.nodes.filter((n) => n.to).map((n) => `l${n.to}`); music.preload(nx); }
  }
  hud.buildMinimap(L);
  S.count = 0;
  if (!S.auto && (!isZone(id) || id === 'E1')) {
    arcade.startCount(); S.s = 17; S.place = 4;
    // a fair party grid: everyone abreast
    if (split > 1) { const n = players.length, hs = humans(); hs.forEach((h, i) => { h.s = 17; h.th = (i - (n - 1) / 2) * 0.72; }); }
  }
}

function startEdge(edge) {
  S.edge = edge; S.edgeTime = 0; S.options = null; S.usedPads.clear(); S.forkInit = false; S.forkLock = false; S.swellEdge = null;
  resetEdgeBubbles(S.level, edge);
  for (const e of S.level.edges) for (const m of e.mats) { m.uniforms.uHi.value = 0; m.uniforms.uDim.value = 0; }
  const key = `${S.level.data.id}-${edge.data.id}`;
  if (edge.kind === 'secret' && !save.secrets[key] && !S.auto && !S.zone) {
    save.secrets[key] = true; persist();
    courseTag('SECRET FOUND', '#ff6fd0', true); addScore(500, 'route'); stat('secrets');
    audio.star();
  }
  if (!S.auto) hud.slideName(edge);
}

function finishEdge(edge) {
  if (edge.kind === 'entry' || S.auto) return;
  if (S.zone) { stat('slides'); S.stats?.route.push({ name: edge.data.name, kind: edge.kind, star: false }); return; }
  const key = `${S.level.data.id}-${edge.data.id}`;
  const t = S.edgeTime, target = edge.data.seconds;
  save.ridden[key] = true;
  if (save.best[key] == null || t < save.best[key]) save.best[key] = t;
  stat('slides'); S.stats?.route.push({ name: edge.data.name, kind: edge.kind, star: t <= target });
  if (t <= target) { save.stars[key] = true; addScore(250, 'route'); stat('stars'); hud.pop(`★ ${t.toFixed(1)}s`, '#ffd05e'); audio.star(); }
  persist(); holo.refresh();
}

// ---------------------------------------------------------------- scoring
function addScore(n, cat = 'skill') {
  const v = Math.round(n * Math.floor(S.combo));
  S.score += v;
  if (S.stats) S.stats.pts[cat] = (S.stats.pts[cat] || 0) + v;
}
function bumpCombo(n, hype) {
  S.combo = Math.min(8, S.combo + n); S.comboT = 0;
  S.hype = Math.min(1, S.hype + hype * 0.6);
  if (S.hype >= 1 && !S._hypeReady) { S._hypeReady = true; hud.pop('HYPE READY', '#ff9bd4'); }
}
// ---------------------------------------------------------------- tricks
function scoreTrick(t) {
  const st = S.stats;
  if (t.pts) {
    addScore(t.pts, 'trick'); bumpCombo(t.big ? 1.5 : 0.8, t.big ? 0.25 : 0.12);
    if (st) { st.tricks++; if (!st.best || t.pts > st.best.pts) st.best = { name: t.name, pts: Math.round(t.pts * Math.floor(S.combo)) }; st.names[t.name] = (st.names[t.name] || 0) + 1; }
    S.flow = Math.min(1, (S.flow ?? 1) + Math.min(0.3, t.pts / 2200));
  }
  hud.trick(t, Math.round(t.pts * Math.floor(S.combo)));
  if (t.sketchy && !t.pts) { S.wobA = 0.5; S.combo = 1; audio.crash?.(); return; }
  if (audio.trick) audio.trick(t.big ? (t.pts >= 1500 ? 2 : 1) : 0); else audio.star();
  burst(t.big ? PARTY : [t.color, '#ffffff'], t.big ? 180 : 90, t.big ? 15 : 11);
  if (t.big) { flash = 0.2; celebrate(2); rumble(0.6, 0.6, 220); riderCheer(player, 1.1); } else rumble(0.25, 0.4, 90);
}
function landTrick() {
  const t = airLand(S, S.spin, music.beatError());
  S.spin = 0;
  if (t) scoreTrick(t);
}
function courseTag(text, color, big) { hud.course(text, color, big); }
function stat(k, n = 1) { if (S.stats) S.stats[k] = (S.stats[k] || 0) + n; }

function crash() {
  if (S.hypeOn > 0 || S.rocketT > 0) { hud.pop('SMASH!', '#ff9bd4'); addScore(150, 'skill'); return; }
  if (arcade.blocks(S)) { hud.pop('SHIELD!', POWERS.shield.color); audio.splashHit(); S.koImmune = 1; return; }
  S.pumpN = 0;
  S.v *= 0.55; S.boost = 0; S.combo = 1; S.shake = 0.5; stat('crashes'); S.flow = Math.max(0, (S.flow ?? 1) - 0.15);
  hud.pop('SPLASH!', '#ff6b6b'); hud.flash('#ff4d6d'); audio.crash(); riderBump(player, 1);
  burst(['#bff6ff', '#ffffff', '#7fd8ff'], 200, 14);
}

// ---------------------------------------------------------------- ride sim
const fr = newFrame(), off = new THREE.Vector3(), rUp = new THREE.Vector3(), rRight = new THREE.Vector3();
const basis = new THREE.Matrix4(), qT = new THREE.Quaternion(), qL = new THREE.Quaternion();
const negT = new THREE.Vector3(), tmp = new THREE.Vector3();
const G = 26, STEER = 32;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function forkOptions(level, edge) {
  const node = level.nodes[edge.to];
  if (!node || node.to) return null;
  const ids = level.out[edge.to];
  sampleFrame(edge.path, edge.path.len, fr);
  const right = fr.right.clone();
  const opts = ids.map((i) => {
    const e = level.edges[i];
    const k = Math.min(e.path.n, Math.round(35 / e.path.step));
    const d = new THREE.Vector3().fromArray(e.path.pos, k * 3).sub(node.pos);
    return { edge: e, lat: d.dot(right) };
  });
  // what each branch means for the race: quickest way out, or the scenic one
  const cost = (o) => o.edge.path.len + (level.exitDist?.[o.edge.to] ?? 0), best = Math.min(...opts.map(cost));
  if (opts.length > 1 && !level.data.endless) for (const o of opts) { const d = cost(o) - best; o.tag = d < 1 ? 'FASTEST' : d > 120 ? `+${Math.round(d / 10) * 10} M` : ''; }
  opts.sort((a, b) => a.lat - b.lat);
  // each branch keeps its kind colour; a second branch of the same kind gets a sister shade
  const seen = {};
  for (const o of opts) { const k = o.edge.kind; o.color = seen[k] ? { flow: '#6a9bff', rush: '#ffd05e', secret: '#c58cff' }[k] : KIND_COLORS[k]; seen[k] = true; }
  return opts;
}
function chooseIndex(n, th) {
  const x = Math.max(-0.999, Math.min(0.999, th / 1.1));
  return Math.min(n - 1, Math.floor((x + 1) / 2 * n));
}
function lateral(o, vel, steer, dt) {
  const eff = Math.max(G + vel * vel * fr.vertK, 0.3 * G);
  const acc = (-eff * Math.sin(o.th) - vel * vel * fr.latK * Math.cos(o.th) + steer * STEER) / R - 2.4 * o.om;
  o.om += acc * dt; o.th += o.om * dt;
}
const progress = (r) => (r.done ? -1e6 + r.time : (r.edge.path.len - r.s) + (S.level.exitDist[r.edge.to] ?? 0) + (arcade.laps() - (r.lap || 1)) * S.level.lapLen);

const MOVE_CALL = { loop: ['LOOP THE LOOP!', '#ffd05e', 150], corkscrew: ['CORKSCREW!', '#7ff6ff', 100], spiral: ['SPIRAL DROP!', '#ff9bd4', 150], drop: ['WATERFALL DROP!', '#9fffb0', 100] };
function step(dt, inp) {
  // recap on screen: coast to a stop past the exit
  if (S.recap) { S.v *= Math.exp(-dt * 1.5); S.boost = 0; S.s += S.v * dt; return; }
  const L = S.level, e = S.edge, path = e.path;
  const pace = e.kind === 'entry' ? 34 : path.len / e.data.seconds;
  S.air = !!(e.air && S.s > e.air[0] && S.s < e.air[1]);
  // big launch telegraph: a musical swell that peaks at liftoff
  if (!S.auto && e.air && LAUNCH.has(e.data.name) && S.swellEdge !== e && S.s < e.air[0]) {
    const tt = (e.air[0] - S.s) / Math.max(10, S.v + S.boost);
    if (tt < 2.2) {
      S.swellEdge = e; audio.swell?.(tt); courseTag('BIG LAUNCH! STEER THROUGH THE HOOPS', '#7ff6ff', true);
      sampleFrame(path, e.air[0], ffA); sampleFrame(path, e.air[1], ffB);
      flyby.cue(L.pal, ffA.pos, ffB.pos, ffA.up, tt);
    }
  }
  if (S.air && !S.ff && LAUNCH.has(e.data.name) && S.s - e.air[0] < 20) startFreefall(e);
  if (S.ff) { stepFreefall(dt, inp); return; }
  // knocked off your tube: no control for a moment while you scramble back on
  if (S.ko > 0) { S.ko -= dt; inp = { steer: 0, tuck: 0, brake: 0, hype: 0 }; }
  S.koImmune = Math.max(0, (S.koImmune || 0) - dt);
  // hold brake once you've stopped to paddle backwards (limited stamina)
  const wantBack = inp.brake > 0.5 && S.v < 12 && (S.backT ?? 2.5) > 0 && !S.air && S.s > 2;
  S.backing = wantBack;
  if (wantBack) S.backT = (S.backT ?? 2.5) - dt; else S.backT = Math.min(2.5, (S.backT ?? 2.5) + dt * 0.5);
  const target = wantBack ? -9 : pace * (S.ko > 0 ? 0.3 : 0.92 + 0.15 * inp.tuck - 0.35 * inp.brake);
  if (!S.air) S.v += (target - S.v) * (1 - Math.exp(-dt * (wantBack || S.v < 0 ? 3 : 0.9)));
  arcade.lateStart(inp, dt);
  if (!S.air) arcade.pump(inp, dt);
  arcade.powerStep(dt);
  S.boost *= Math.exp(-dt * 0.6);
  if (S.hypeOn > 0) { S.hypeOn -= dt; S.boost = Math.max(S.boost, 16); }
  if (!S.auto && fiveStep(inp, dt)) inp = { ...inp, hype: 0 }; // the hype button high-fives at a crossing
  if (inp.hype && S.hype >= 1 && S.hypeOn <= 0) { S.hypeOn = 5; S.hype = 0; S._hypeReady = false; hud.pop('HYPE!', '#ff9bd4'); audio.warp(); burst(PARTY, 90, 16); flash = 0.15; }
  const vel = S.v + S.boost + S.draft;
  const sPrev = S.s;
  S.s += vel * dt;
  if (S.s < 0) { S.s = 0; S.v = Math.max(0, S.v); }
  // endless: the flow meter drains a little faster every zone
  if (S.zone && split === 1 && !S.auto) {
    S.runDist = (S.runDist || 0) + Math.max(0, vel * dt);
    S.flow = (S.flow ?? 1) - dt * (0.02 + 0.003 * Math.min(10, S.zone));
    if (S.flow <= 0) { S.flow = 0; endlessOver('FLOW RAN OUT'); }
  }
  S.edgeTime += dt; if (split === 1) S.levelTime += dt;
  S.comboT += dt;
  if (S.comboT > 3.5) S.combo = Math.max(1, S.combo - dt * 1.5);

  sampleFrame(path, Math.min(S.s, path.len), fr);
  if (!S.air) {
    lateral(S, vel, inp.steer, dt);
    facePull(S, dt);
    // over the top of the tube. It's only your barrel roll if you steered
    // that way: banked turns, corkscrews and bumps can also sweep you over
    // (that's the course, so it gets a quiet course tag and no trick points)
    S.steerAcc = (S.steerAcc || 0) * Math.exp(-dt / 1.2) + inp.steer * dt;
    let rolled = false;
    if (Math.abs(S.th) > Math.PI) {
      const dir = Math.sign(S.th);
      S.th = wrap(S.th);
      if (!S.auto) {
        if (S.steerAcc * dir > 0.3) rolled = true;
        else courseTag('SWEPT OVER', '#bff6ff');
      }
    }
    if (S.wasAir) {
      if (!S.auto) landTrick(); else { S.tk = null; S.spin = 0; }
    } else if (!S.auto) {
      const t = tubeStep(S, dt, rolled);
      if (t) scoreTrick(t);
    }
  } else {
    S.om *= Math.exp(-dt * 2);
    S.spin += inp.steer * dt * SPIN_RATE;
    if (!S.wasAir) airBegin(S);
    airStep(S, inp, dt);
  }
  S.wasAir = S.air;

  if (!S.auto) {
    // bubbles (double value on the beat)
    for (const b of e.bubbles || []) {
      if (b.taken || Math.abs(b.s - S.s) > 2.6) continue;
      const d = Math.abs(wrap(b.th - S.th));
      if (d * R < 2.4 || S.magnetT > 0) {
        b.taken = true; hideBubble(L, b.i);
        const onBeat = music.beatError() < 0.15;
        addScore(onBeat ? 20 : 10, 'skill'); stat('bubbles'); S.flow = Math.min(1, (S.flow ?? 1) + 0.005); bumpCombo(onBeat ? 0.25 : 0.1, 0.025);
        S.boost = Math.min(S.boost + 1.2, 18);
        audio.pickup(Math.floor(S.combo * 2));
        burst(['#ffe27a', '#fff6c8'], onBeat ? 16 : 8, 5);
      }
    }
    for (const p of e.pads || []) {
      if (S.usedPads.has(p.i) || Math.abs(p.s - S.s) > 2.8) continue;
      if (Math.abs(wrap(p.th - S.th)) * R < 2.2) { S.usedPads.add(p.i); S.boost = Math.min(S.boost + 9, 24); audio.pad(); hud.flash('#7ff6ff'); burst(['#7ff6ff', '#ffffff'], 50, 8); }
    }
    for (const h of e.hoops || []) {
      if (h.taken || !(sPrev < h.s && S.s >= h.s)) continue;
      if (Math.abs(wrap(h.th - S.th)) * R < 2.2 || S.magnetT > 0) {
        h.taken = true; h.mesh.visible = false;
        const perfect = music.beatError() < 0.14;
        S.boost = Math.min(S.boost + (perfect ? 12 : 6), 26);
        addScore(perfect ? 120 : 50, 'skill'); stat(perfect ? 'perfect' : 'hoops'); S.flow = Math.min(1, (S.flow ?? 1) + (perfect ? 0.14 : 0.08)); bumpCombo(perfect ? 1 : 0.5, perfect ? 0.15 : 0.08);
        hud.pop(perfect ? 'PERFECT!' : 'HOOP', perfect ? '#ffd05e' : '#7ff6ff');
        audio.pad();
        burst(perfect ? PARTY : ['#7ff6ff', '#ffffff'], perfect ? 130 : 60, perfect ? 13 : 9);
        if (perfect) { flash = 0.18; celebrate(1); }
      }
    }
    for (const g of e.gates || []) {
      if (S.usedPads.has(g) || !(sPrev < g.s && S.s >= g.s)) continue;
      S.usedPads.add(g); // per rider, so everyone in split screen gets tested
      g.passed = true;
      const gapTh = g.th0 + g.w * S.t;
      if (Math.abs(wrap(gapTh - S.th)) > g.gap - 0.12) crash();
      else { addScore(80, 'skill'); stat('gates'); S.flow = Math.min(1, (S.flow ?? 1) + 0.05); bumpCombo(0.5, 0.06); hud.pop('THREADED', '#9fffb0'); burst(['#9fffb0', '#ffffff'], 60, 10); }
    }
    // rivals: drafting and bumps
    S.draft *= Math.exp(-dt * 1.5);
    for (const r of rivals) {
      if (r.done || r.edge !== e) continue;
      const ds = r.s - S.s, dth = Math.abs(wrap(r.th - S.th));
      if (ds > 4 && ds < 28 && dth < 0.5) S.draft = Math.min(8, S.draft + dt * 6);
    }
    if (!S.air) bumpRiders(dt);
    // carved ride moves: a cheer and a little score each time you clear one
    for (const m of e.data.moveAt || []) {
      const sEnd = m.u1 * path.len;
      if (!(sPrev < sEnd && S.s >= sEnd) || m.name === 'jump') continue;
      const [txt, col, pts] = MOVE_CALL[m.name] || ['NICE', '#fff', 50];
      addScore(pts, 'course'); bumpCombo(0.35, 0.05); courseTag(txt, col);
    }
  }

  // fork choice
  if (!S.options && S.s > path.len - 200) S.options = forkOptions(L, e);
  if (S.options) {
    let idx;
    if (S.auto) { if (S.autoPick == null) S.autoPick = Math.floor(Math.random() * S.options.length); idx = S.autoPick; }
    else {
      // fork intent comes from the stick, not from where you sit on the wall:
      // barrel rolls wrap the tube angle and used to flip the pick mid-hold.
      // First look takes the quickest way out, or
      // the side you are leaning to; then each push left/right steps one
      // branch (holding keeps it there), and the last 45 m are locked in.
      const n = S.options.length, locked = S.s > path.len - 45;
      if (!S.forkInit) { S.forkInit = true; S.forkDir = null; const quick = S.options.findIndex((o) => o.tag === 'FASTEST'); idx = quick >= 0 && Math.abs(inp.steer) < 0.45 ? quick : chooseIndex(n, wrap(S.th)); }
      else idx = S.choice;
      const dir = inp.steer < -0.45 ? -1 : inp.steer > 0.45 ? 1 : 0;
      if (S.forkDir == null) S.forkDir = dir;
      else if (!locked && dir && dir !== S.forkDir) idx = Math.max(0, Math.min(n - 1, idx + dir));
      S.forkDir = dir;
      if (locked && !S.forkLock) { S.forkLock = true; audio.choose(); }
    }
    if (idx !== S.choice) { S.choice = Math.min(idx, S.options.length - 1); if (!S.auto) audio.choose(); }
    if (split === 1) S.options.forEach((o, i) => {
      for (const m of o.edge.mats) { m.uniforms.uHi.value = i === S.choice ? 1 : 0; m.uniforms.uDim.value = i === S.choice ? 0 : 1; }
      const g = o.edge.gate;
      if (g) { g.arch.material.uniforms.uC.value.set(o.color); g.label.material.color.set(o.color); g.group.scale.setScalar(i === S.choice ? 1.15 : 0.9); }
    });
    if (split === 1) e.mats[0].uniforms.uLaneSel.value = S.choice;
  }

  if (S.s >= path.len) {
    const node = L.nodes[e.to];
    finishEdge(e);
    if (node.to) { finishLevel(node); return; }
    const opts = S.options || forkOptions(L, e);
    const next = opts[Math.min(S.choice, opts.length - 1)].edge;
    S.s -= path.len; S.autoPick = null;
    S.prevEdge = e;
    startEdge(next);
  }
}

// ---------------------------------------------------------------- bumping
// Riders are discs on the tube surface (along the slide x around the wall).
// Contacts trade momentum with some bounce, and the sideways part is boosted
// so a bump sends you riding up the wall. Hits from behind score.
const BUMP_D = 2.4, BUMP_E = 0.7, BUMP_SIDE = 1.7;
const bodies = [];
function riderBody(o, isPlayer) { return { o, isPlayer, v: isPlayer ? S.v + S.boost + S.draft : o.v }; }
function collidePair(A, B, dt) {
  const a = A.o, b = B.o;
  const ds = b.s - a.s, dl = R * wrap(b.th - a.th), d = Math.hypot(ds, dl);
  if (d >= BUMP_D || d < 1e-4) return;
  const nx = ds / d, ny = dl / d;
  // separate
  const ov = (BUMP_D - d) * 0.5;
  a.s -= nx * ov; b.s += nx * ov; a.th -= ny * ov / R; b.th += ny * ov / R;
  const rel = (B.v - A.v) * nx + R * (b.om - a.om) * ny;
  if (rel >= 0) return;
  const J = -(1 + BUMP_E) * rel / 2;
  const dvA = -J * nx, dvB = J * nx;
  if (A.isPlayer) S.v = Math.max(8, S.v + dvA); else a.v = Math.max(8, a.v + dvA);
  if (B.isPlayer) S.v = Math.max(8, S.v + dvB); else b.v = Math.max(8, b.v + dvB);
  const side = (J * ny * BUMP_SIDE + Math.sign(ny || 1) * Math.min(1.2, J * 0.15)) / R;
  a.om -= side; b.om += side;
  bumpFX(A, B, J, nx);
}
const _bp = new THREE.Vector3();
function bumpFX(A, B, J, nx) {
  const k = Math.min(1, J / 10);
  for (const X of [A, B]) X.o.wobA = Math.max(X.o.wobA || 0, 0.12 + 0.35 * k);
  if (!A.isPlayer && !B.isPlayer) return;
  const me = A.isPlayer ? A : B, them = A.isPlayer ? B : A;
  if (S.t - (them.o.lastBump || -9) < 0.25 || S.auto) { them.o.lastBump = S.t; return; }
  them.o.lastBump = S.t;
  // splash where you meet
  const tm = them.o.mesh || null;
  _bp.copy(player.position); if (tm) _bp.lerp(tm.position, 0.5);
  const n = Math.round(24 + 70 * k);
  for (let i = 0; i < n; i++) {
    _pv.set(Math.random() - 0.5, Math.random() * 0.8 + 0.2, Math.random() - 0.5).normalize().multiplyScalar(4 + 10 * k * Math.random()).addScaledVector(UPV, 3);
    particles.emit(_bp, _pv.add(FWD.clone().multiplyScalar(S.v * 0.8)), SPRAY, 0.18 + Math.random() * 0.3, 0.4 + Math.random() * 0.5, _pg.copy(UPV).multiplyScalar(-14));
  }
  S.shake = Math.max(S.shake, 0.2 + 0.45 * k);
  const side = Math.sign(_pv.copy(tm ? tm.position : player.position).sub(player.position).dot(RGT)) || 0;
  riderBump(player, 0.35 + 0.6 * k, -side); if (tm) riderBump(tm, 0.35 + 0.6 * k, side);
  audio.bump();
  if (k > 0.45) { audio.tone?.(70, 0.25, 'sine', 0.18 * k, 0.6); rumble(0.9 * k, 0.6, 220); }
  // you hit them from behind: reward it
  const hitter = (me === A ? nx > 0 : nx < 0);
  if (hitter && k > 0.2) { const pts = Math.round(40 + 120 * k); addScore(pts, 'rivals'); stat('bumps'); bumpCombo(0.25 + 0.25 * k, 0.04); hud.pop(k > 0.6 ? 'SLAM!' : 'BUMP!', '#ff9a5a'); }
  else if (k > 0.5) hud.pop('OOF!', '#bff6ff');
}
const _npcP = new THREE.Vector3();
// ---------------------------------------------------------------- high-fives
// At a crossing (level.fives, see highfive.js) another rider passing in the
// other tube can be high-fived with the hype button (or a hand reached out in
// VR). If nobody is due to pass, a park rider is sent round to meet you.
const FIVE_WIN = 16;
const fiveRec = new Map(), fiveFX = [], fiveLook = { mesh: null, k: 0, who: 0 };
let fiveSlow = 0; // real seconds of slow-mo left for the slap
// slide a rider round their tube toward the other tube (the hand side)
function facePull(o, dt) {
  if (!(o.faceK > 0.01)) return;
  o.th += wrap(o.faceTh - o.th) * Math.min(1, dt * 6 * o.faceK);
  o.om *= 1 - Math.min(1, dt * 5 * o.faceK);
  o.faceK = Math.max(0, o.faceK - dt * 1.2);
}
const _fa = newFrame(), _fb = newFrame(), _fv = new THREE.Vector3();
// lateral angle on edge e at s that points at world point p
function faceAngle(e, s, p, f) {
  sampleFrame(e.path, Math.min(Math.max(0, s), e.path.len), f);
  _fv.copy(p).sub(f.pos);
  return Math.atan2(_fv.dot(f.right), -_fv.dot(f.up));
}
function fivePartners(other) {
  const list = [];
  players.forEach((p, i) => { const h = i === cur ? null : p.st; if (h && !h.done && h.edge === other.edge) list.push({ o: h, v: h.v + (h.boost || 0), mesh: p.mesh, kind: 'human', i }); });
  for (const r of rivals) if (!r.done && !r.off && r.edge === other.edge) list.push({ o: r, v: r.v, mesh: r.mesh, kind: 'rival' });
  for (const n of S.level.npcs || []) if (n.edge === other.edge) list.push({ o: n, v: n.edge.path.len / Math.max(4, n.edge.data.seconds) * 0.95, mesh: n.mesh, kind: 'npc' });
  return list;
}
function fiveStep(inp, dt) {
  const L = S.level, e = S.edge;
  if (!L.fives || S.air || S.ff) { S.fiveHeld = !!(inp.hype || inp.reach); return false; }
  const want = !!(inp.hype || inp.reach), pressed = want && !S.fiveHeld;
  S.fiveHeld = want;
  const vel = Math.max(5, S.v + S.boost + S.draft);
  let used = false;
  for (const z of L.fives) for (const [me, other] of [[z.a, z.b], [z.b, z.a]]) {
    if (me.edge !== e) continue;
    const ds = me.s - S.s, key = `five${z.id}${me === z.a ? 'a' : 'b'}`;
    if (ds > 260 || ds < -FIVE_WIN - 2 || S.usedPads.has(key)) continue;
    const tm = ds / vel;
    // who will be in the other tube when we pass?
    let best = null, bt = 0.9;
    for (const c of fivePartners(other)) {
      const tc = (other.s - c.o.s) / Math.max(5, c.v);
      if (tc > -1 && Math.abs(tc - tm) < bt) { bt = Math.abs(tc - tm); best = c; }
    }
    if ((!best || bt > 0.35) && ds > 30 && !S.usedPads.has(key + 'r')) {
      // send a park rider round so there's someone to slap hands with (as
      // soon as they can start far enough up the other slide to arrive with you)
      const v = other.edge.path.len / Math.max(4, other.edge.data.seconds) * 0.95, s0 = other.s - v * tm;
      if (s0 > 4) {
        S.usedPads.add(key + 'r');
        const npcs = (L.npcs || []).filter((n) => n.edge !== e && n.mesh.position.distanceTo(player.position) > 90);
        const n = npcs[Math.floor(Math.random() * npcs.length)];
        if (n) { n.edge = other.edge; n.s = s0; n.th = 0; fiveRec.set(key + cur, n); }
      }
    }
    // keep the park rider we sent on time as your speed changes
    const rec = fiveRec.get(key + cur);
    if (rec && rec.edge === other.edge && ds > 0) {
      const v = other.edge.path.len / Math.max(4, other.edge.data.seconds) * 0.95;
      rec.s += (other.s - v * tm - rec.s) * Math.min(1, dt * 3);
    }
    if (!best) continue;
    const gap = Math.abs(other.s - best.o.s);
    // turn the chase camera a little toward them as you close in
    if (ds < 70 && ds > -FIVE_WIN) {
      const k = Math.min(1, (70 - Math.max(0, ds)) / 50);
      fiveLook.mesh = best.mesh; fiveLook.k = Math.max(fiveLook.k, Math.min(1, (40 - Math.abs(ds)) / 25)); fiveLook.who = cur;
      // both riders climb the wall toward each other so the hands can meet
      sampleFrame(other.edge.path, other.s, _fb);
      S.faceTh = faceAngle(e, S.s, _fb.pos, _fa); S.faceK = k;
      sampleFrame(e.path, me.s, _fb);
      best.o.faceTh = faceAngle(other.edge, best.o.s, _fb.pos, _fa); best.o.faceK = k;
    }
    if (Math.abs(ds) < FIVE_WIN && gap < 24) {
      if (!S.usedPads.has(key + 'p')) {
        S.usedPads.add(key + 'p');
        // point at them: which side of you is the other tube?
        const side = _pv.copy(best.mesh.position).sub(player.position).dot(RGT) < 0 ? '◀ ' : '';
        const side2 = side ? '' : ' ▶';
        hud.pop(`${side}${z.flip ? '🙃' : '✋'} HIGH FIVE!${side2}`, '#ffd05e'); audio.choose?.();
        if (split === 1 && !renderer.xr.isPresenting) { fiveSlow = 1.1; audio.slowIn?.(); }
      }
      if (pressed) { S.usedPads.add(key); highFive(z, best, Math.abs(ds) < 5 && gap < 9); used = true; fiveSlow = Math.min(fiveSlow, 0.45); }
    } else if (ds < -FIVE_WIN + 1 && S.usedPads.has(key + 'p')) { S.usedPads.add(key); hud.pop('MISSED IT!', '#bff6ff'); }
  }
  return used;
}
function highFive(z, c, perfect) {
  const pts = (perfect ? 700 : 400) + (z.flip ? 200 : 0);
  addScore(pts, 'rivals'); stat('fives'); S.flow = Math.min(1, (S.flow ?? 1) + 0.2); bumpCombo(1, 0.3);
  S.hype = Math.min(1, S.hype + 0.3); S.boost = Math.min(S.boost + 10, 26);
  if (S.hype >= 1 && !S._hypeReady) { S._hypeReady = true; }
  hud.pop(perfect ? 'PERFECT HIGH FIVE!' : z.flip ? 'UPSIDE-DOWN HIGH FIVE!' : 'HIGH FIVE!', '#ffd05e');
  hud.flash('#ffd05e'); riderCheer(player, 0.9); if (c.mesh) riderCheer(c.mesh, 0.9);
  // the other rider gets a boost too
  if (c.kind === 'rival') c.o.v += 8;
  else if (c.kind === 'human') { c.o.boost = Math.min((c.o.boost || 0) + 10, 26); c.o.hype = Math.min(1, (c.o.hype || 0) + 0.3); c.o.score = (c.o.score || 0) + 200; players[c.i]?.hud.pop('HIGH FIVE!', '#ffd05e'); }
  c.o.wobA = 0.5;
  // light burst where your hands meet, plus a floating badge
  _pp.copy(player.position).lerp(c.mesh.position, 0.5);
  for (let k = 0; k < 70; k++) {
    _pv.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(3 + Math.random() * 7);
    particles.emit(_pp, _pv, PARTY_C[k % PARTY_C.length], 0.08 + Math.random() * 0.12, 0.5 + Math.random() * 0.5);
  }
  audio.star(); audio.pad?.(); celebrate(2); flash = Math.max(flash, 0.12); S.shake = Math.max(S.shake, 0.3);
  rumble(0.8, 1, 260);
}
const PARTY_C = PARTY.map((c) => new THREE.Color(c));
function updateFiveFX(dt) {
  fiveLook.k = Math.max(0, fiveLook.k - dt * 1.5);
  for (let i = fiveFX.length - 1; i >= 0; i--) {
    const f = fiveFX[i]; f.t += dt;
    f.b.position.y += dt * 3; f.b.material.opacity = Math.max(0, 1 - f.t / 1.6);
    f.b.scale.multiplyScalar(1 + dt * 0.4);
    if (f.t > 1.6) { scene.remove(f.b); f.b.material.map?.dispose(); f.b.material.dispose(); fiveFX.splice(i, 1); }
  }
}

// ---------------------------------------------------------------- water cannons
// A jet of water fired down the tube. It travels in tube coordinates, so it
// follows the slide round bends. Hitting a rider knocks them off their tube
// for a moment. Ammo refills over time; rivals shoot too.
const shots = [];
const arcade = createArcade({
  S, players, rivals, scene, audio, music, BEAT, save, persist, withPlayer, humans, addScore, stat, rumble, burst, celebrate,
  shots, cur: () => cur, hud: () => hud, split: () => split, device: () => menus.device, key: (k) => menus.key(k) ?? '', hex: (c) => hexCol(c), coachEl: document.getElementById('coach'),
  inVR: () => !!renderer.xr.isPresenting, setFlash: (v) => { flash = Math.max(flash, v); },
  each: (f) => players.forEach((p, i) => f(p.hud, i)),
  bumpHype: (n) => bumpCombo(0, n),
  keepCombo: (n, h) => bumpCombo(n, h),
  trail: () => { _pv.copy(FWD).multiplyScalar(-6).addScaledVector(RGT, (Math.random() - 0.5) * 3); particles.emit(player.position, _pv, ROCKET, 0.5 + Math.random() * 0.4, 0.45, _pg.set(0, 0, 0)); },
});
const ROCKET = new THREE.Color(1.4, 0.7, 0.2);
const AMMO_MAX = 3, AMMO_REFILL = 4;
function fireCannon(owner) {
  const isP = owner === S;
  // in the air the cannon button is a grab instead
  if (isP && (S.air || S.ff) && S.tk) { if (!S.auto && grab(S)) { audio.pad(); rumble(0.2, 0.3, 80); } return; }
  if (isP && !S.auto && arcade.usePower()) return;
  if (isP) { if ((S.ammo ?? AMMO_MAX) < 1 || S.ko > 0 || S.air || S.ff) return; S.ammo = (S.ammo ?? AMMO_MAX) - 1; }
  const e = owner.edge, v0 = isP ? S.v + S.boost + S.draft : owner.v;
  // humans are tracked by player index (S is swapped between players)
  shots.push({ edge: e, s: owner.s + 2.5, th: owner.th, v: Math.max(10, v0) + 42, life: 1.25, owner: isP ? null : owner, hp: isP ? cur : -1 });
  if (isP || (owner.mesh && owner.mesh.position.distanceTo(player.position) < 60)) audio.cannon();
}
const _sf = newFrame(), _so = new THREE.Vector3(), JET = new THREE.Color(0.55, 0.9, 1.0);
function stepShots(dt) {
  for (let i = shots.length - 1; i >= 0; i--) {
    const sh = shots[i];
    sh.life -= dt; sh.s += sh.v * dt;
    if (sh.life <= 0 || sh.s > sh.edge.path.len) { shots.splice(i, 1); continue; }
    if (sh.wave) { stepWave(sh, dt); continue; }
    // the jet: a stream of droplets along the tube
    sampleFrame(sh.edge.path, Math.min(sh.s, sh.edge.path.len), _sf);
    surfaceOffset(_sf, sh.th, R - 1.0, _so);
    _pp.copy(_sf.pos).add(_so);
    if (sh.edge === S.edge || sh.edge.to === S.edge.from) for (let k = 0; k < 5; k++) {
      _pv.copy(_sf.tan).multiplyScalar(sh.v * 0.6).add(_pg.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(3));
      particles.emit(_pp.clone().addScaledVector(_sf.tan, -k * 0.8), _pv, JET, 0.35 + Math.random() * 0.25, 0.25, _pg.set(0, -6, 0));
    }
    // hits
    let hit = false;
    for (let h = 0; h < players.length && !hit; h++) {
      const t = h === cur ? S : players[h].st;
      if (h === sh.hp || t.done || t.edge !== sh.edge) continue;
      if (Math.abs(t.s - sh.s) > 2.6 || R * Math.abs(wrap(t.th - sh.th)) > 2.0) continue;
      shots.splice(i, 1); hit = true;
      withPlayer(h, () => knockOff(S, sh));
    }
    if (hit) continue;
    for (const t of rivals) {
      if (t === sh.owner || t.done || t.off || t.edge !== sh.edge) continue;
      if (Math.abs(t.s - sh.s) > 2.6 || R * Math.abs(wrap(t.th - sh.th)) > 2.0) continue;
      shots.splice(i, 1);
      knockOff(t, sh);
      break;
    }
  }
}
// a WAVE rolls down the whole tube and soaks everyone it passes
function stepWave(sh, dt) {
  sampleFrame(sh.edge.path, Math.min(sh.s, sh.edge.path.len), _sf);
  if (sh.edge === S.edge) for (let k = 0; k < 16; k++) {
    surfaceOffset(_sf, Math.random() * Math.PI * 2, R - 0.5 - Math.random() * 1.6, _so);
    _pp.copy(_sf.pos).add(_so);
    _pv.copy(_sf.tan).multiplyScalar(sh.v * 0.75).addScaledVector(_so, -0.5);
    particles.emit(_pp, _pv, JET, 0.4 + Math.random() * 0.4, 0.4, _pg.set(0, -5, 0));
  }
  const reach = (t) => t.edge === sh.edge && !sh.hits.has(t) && Math.abs(t.s - sh.s) < 3.5;
  for (let h = 0; h < players.length; h++) {
    const t = h === cur ? S : players[h].st, id = `p${h}`;
    if (h === sh.hp || t.done || sh.hits.has(id) || !reach(t)) continue;
    sh.hits.add(id); withPlayer(h, () => knockOff(S, sh));
  }
  for (const t of rivals) if (t !== sh.owner && !t.done && !t.off && reach(t)) { sh.hits.add(t); knockOff(t, sh); }
}
function knockOff(t, sh) {
  const isP = t === S;
  if (!(isP && (S.koImmune > 0 || S.air || S.ff)) && arcade.blocks(t)) {
    if (isP) { hud.pop('SHIELD!', POWERS.shield.color); S.koImmune = 1.2; stat('blocks'); audio.splashHit(); }
    else if (sh.hp >= 0 && players[sh.hp]) withPlayer(sh.hp, () => hud.feed(`${t.name} BLOCKED IT`, hexCol(t.color)));
    return;
  }
  if (isP && (S.hypeOn > 0 || S.rocketT > 0 || S.koImmune > 0 || S.air || S.ff)) { if (S.hypeOn > 0) hud.pop('BLOCKED!', '#ff9bd4'); return; }
  if (!isP && (t.ko > 0)) return;
  t.ko = 1.4; t.koT = 0;
  if (isP) {
    S.pumpN = 0;
    S.koImmune = 3; S.v *= 0.45; S.boost = 0; S.combo = 1; S.shake = 0.7;
    stat('knocked'); S.flow = Math.max(0, (S.flow ?? 1) - 0.1);
    hud.pop('KNOCKED OFF!', '#7fd8ff'); hud.flash('#59eafa'); audio.splashHit(); rumble(1, 0.9, 420);
    burst(['#bff6ff', '#ffffff', '#7fd8ff'], 220, 16);
  } else {
    t.v *= 0.4; t.om += (Math.random() - 0.5) * 3;
    const near = t.mesh.position.distanceTo(player.position) < 80;
    if (near) {
      audio.splashHit();
      for (let k = 0; k < 90; k++) { _pv.set(Math.random() - 0.5, Math.random() * 0.9, Math.random() - 0.5).normalize().multiplyScalar(5 + Math.random() * 9); particles.emit(t.mesh.position, _pv, SPRAY, 0.2 + Math.random() * 0.3, 0.6, _pg.set(0, -14, 0)); }
    }
    if (sh.hp >= 0 && players[sh.hp]) withPlayer(sh.hp, () => { addScore(300, 'rivals'); stat('soaks'); bumpCombo(0.75, 0.12); hud.pop(`SOAKED ${t.name || ''}!`.replace(' !', '!'), '#7ff6ff'); rumble(0.3, 0.5, 120); });
  }
  // a human soaked by another human: the shooter scores too
  if (isP && sh.hp >= 0 && sh.hp !== cur && players[sh.hp]) { const victim = cur + 1; withPlayer(sh.hp, () => { addScore(300, 'rivals'); stat('soaks'); bumpCombo(0.75, 0.12); hud.pop(`SOAKED P${victim}!`, '#7ff6ff'); }); }
}
// rivals: take a shot at whoever is just ahead in their lane
function rivalCannons(dt) {
  const marks = [...humans(), ...rivals];
  for (const r of rivals) {
    if (r.done || r.off || r.ko > 0) continue;
    r.cd = (r.cd ?? 4 + Math.random() * 6) - dt * (r.style === 'trouble' ? 1.6 : 0.8) * (0.4 + arcade.diff().aim);
    if (r.cd > 0) continue;
    const e = r.edge;
    if (e.air && r.s > e.air[0] - 10 && r.s < e.air[1]) continue;
    for (const t of marks) {
      if (t === r || t.done || t.off || t.edge !== e) continue;
      const ds = t.s - r.s;
      if (ds > 6 && ds < 45 && R * Math.abs(wrap(t.th - r.th)) < 2.2) { fireCannon(r); r.cd = 5 + Math.random() * 7; break; }
    }
  }
}

function bumpRiders(dt) {
  const e = S.edge;
  bodies.length = 0;
  bodies.push(riderBody(S, true));
  for (const r of rivals) if (!r.done && r.edge === e && !(e.air && r.s > e.air[0] && r.s < e.air[1])) bodies.push(riderBody(r, false));
  for (let i = 0; i < players.length; i++) { const h = players[i].st; if (i !== cur && !h.done && !h.ff && h.edge === e) bodies.push(riderBody(h, false)); }
  for (let i = 0; i < bodies.length; i++) for (let j = i + 1; j < bodies.length; j++) collidePair(bodies[i], bodies[j], dt);
  // park riders: kinematic, so they get shoved aside and you bounce off
  for (const n of S.level.npcs || []) {
    if (n.edge !== e || Math.abs(n.s - S.s) > 4) continue;
    if (player.position.distanceTo(n.mesh.position) > BUMP_D) continue;
    const side = Math.sign(n.mesh.position.clone().sub(player.position).dot(RGT)) || 1;
    n.th = Math.max(-1.3, Math.min(1.3, n.th + side * 0.5));
    if (n.s > S.s) n.s += 3;
    n.wobA = 0.5;
    S.om -= side * 1.2 / R * 4; S.v = Math.max(8, S.v * 0.93);
    bumpFX({ o: S, isPlayer: true, v: S.v }, { o: n, isPlayer: false, v: 0 }, 9, n.s > S.s ? 1 : -1);
  }
}

function stepRivals(dt) {
  const L = S.level;
  // rubber band against the leading human still racing
  const hs = humans();
  let myProg = progress({ edge: S.edge, s: S.s, lap: S.lap, done: false });
  if (split > 1) { myProg = Infinity; for (const h of hs) if (!h.done) myProg = Math.min(myProg, progress({ edge: h.edge, s: h.s, lap: h.lap, done: false })); if (!isFinite(myProg)) myProg = 0; }
  for (const r of rivals) {
    if (r.done) continue;
    const e = r.edge;
    const pace = e.kind === 'entry' ? 34 : e.path.len / e.data.seconds;
    const gap = progress(r) - myProg; // + means rival is behind
    r.v += (pace * (S.auto ? 1 : arcade.rivalPace(r, gap)) - r.v) * (1 - Math.exp(-dt * 0.8));
    r.s += (r.v + (S.auto ? 0 : arcade.rivalDrive(r, dt))) * dt;
    sampleFrame(e.path, Math.min(r.s, e.path.len), fr);
    // steer for the gap of the next spinner, else hold the floor
    let tgt = r.lane ?? 0;
    for (const g of e.gates || []) if (g.s > r.s && g.s - r.s < 80) { tgt = wrap(g.th0 + g.w * (S.t + (g.s - r.s) / r.v)); break; }
    let steer = Math.max(-1, Math.min(1, wrap(tgt - r.th) * 1.5 - r.om * 0.3));
    if (r.ko > 0) { r.ko -= dt; r.v = Math.min(r.v, pace * 0.35); steer = 0; }
    if (!(e.air && r.s > e.air[0] && r.s < e.air[1])) { lateral(r, r.v, steer, dt); facePull(r, dt); }
    r.th = wrap(r.th);
    if (r.s >= e.path.len) {
      const node = L.nodes[e.to];
      if (node.to && !S.auto && r.lap < arcade.laps()) { r.lap++; r.s -= e.path.len; r.edge = L.entry; r.checked = null; continue; }
      if (node.to) { r.done = true; r.time = S.levelTime; r.mesh.visible = false; continue; }
      const opts = L.out[e.to];
      r.edge = L.edges[S.auto ? opts[Math.floor(Math.random() * opts.length)] : arcade.rivalRoute(L, opts, r)];
      r.s -= e.path.len;
    }
  }
  for (let i = 0; i < rivals.length; i++) for (let j = i + 1; j < rivals.length; j++) {
    const a = rivals[i], b = rivals[j];
    if (a.done || b.done || a.edge !== b.edge) continue;
    collidePair({ o: a, v: a.v }, { o: b, v: b.v }, dt);
  }
  if (split > 1) {
    // everyone's place among all riders (finished humans keep theirs)
    const pr = hs.map((h) => (h.done ? -1e6 + h.time : progress({ edge: h.edge, s: h.s, lap: h.lap, done: false })));
    hs.forEach((h, i) => {
      if (h.done) return;
      let place = 1;
      for (const r of rivals) if (!r.off && progress(r) < pr[i]) place++;
      pr.forEach((q, j) => { if (j !== i && q < pr[i]) place++; });
      h.place = place;
    });
    return;
  }
  let place = 1;
  for (const r of rivals) if (progress(r) < myProg) place++;
  S.place = place;
  for (const r of rivals) r.lastPlace = 1 + rivals.filter((q) => q !== r && progress(q) < progress(r)).length + (myProg < progress(r) ? 1 : 0);
  arcade.feedTick(dt, (r) => (r ? progress(r) : myProg));
}

// knocked off: the rider flies up out of the tube, flips and drops back in
function koPose(o, mesh, dt) {
  const b = mesh.userData.body; if (!b) return;
  if (b.userData.y0 == null) { b.userData.y0 = b.position.y; b.userData.z0 = b.position.z; }
  if (o.ko > 0) {
    o.koT = (o.koT || 0) + dt;
    const u = Math.min(1, o.koT / 1.4), h = Math.sin(Math.PI * u);
    b.position.y = b.userData.y0 + 2.2 * h; b.position.z = b.userData.z0 + 1.5 * h;
    b.rotation.x = -Math.PI * 2 * u;
  } else if (b.rotation.x !== 0 || b.position.y !== b.userData.y0) {
    b.position.y = b.userData.y0; b.position.z = b.userData.z0; b.rotation.x = 0; o.koT = 0;
  }
}

function poseRival(r) {
  if (r.done || !r.edge) return;
  sampleFrame(r.edge.path, Math.min(r.s, r.edge.path.len), fr);
  surfaceOffset(fr, r.th, R - 0.15, off);
  rUp.copy(off).normalize().negate();
  rRight.crossVectors(fr.tan, rUp).normalize();
  negT.copy(fr.tan).negate();
  basis.makeBasis(rRight, rUp, negT);
  r.mesh.quaternion.setFromRotationMatrix(basis);
  r.mesh.position.copy(fr.pos).add(off);
  if (r.wobA > 0.01) { r.mesh.rotateZ(r.wobA * Math.sin(S.t * 20 + r.s)); r.wobA *= 0.93; }
  koPose(r, r.mesh, 1 / 60);
  arcade.shieldMesh(r, r.mesh);
}

// through the exit portal and back to the top: same park, your pick of a new route
let lapFade = 0;
function nextLap() {
  S.lap = (S.lap || 1) + 1;
  S.s = 0; S.th *= 0.4; S.om = 0; S.qInit = false; S.prevEdge = null; S.autoPick = null; S.choice = 0;
  S.boost = Math.max(S.boost, 10);
  startEdge(S.level.entry);
  const last = S.lap >= arcade.laps();
  hud.pop(last ? 'FINAL LAP!' : `LAP ${S.lap}`, '#ffd05e'); addScore(250, 'finish');
  audio.lap(last); rumble(0.5, 0.7, 250); celebrate(3);
  if (split === 1) { lapFade = 1; S.heat = Math.max(S.heat || 0, 0.7); }
}
function finishLevel(node) {
  if (!S.auto && !S.zone && (S.lap || 1) < arcade.laps()) { nextLap(); return; }
  if (!S.auto) { celebrate(4); riderCheer(player, 2.5); }
  if (split > 1) { partyFinish(node); return; }
  if (S.zone) {
    if (!S.auto) {
      const place = 1 + rivals.filter((r) => r.done).length;
      addScore(250 * S.zone + [0, 500, 250, 100, 0][place], 'finish'); S.flow = Math.min(1, (S.flow ?? 1) + 0.25); stat('zones');
      if (S.score > (save.endlessBest || 0)) { save.endlessBest = S.score; save.endlessZone = S.zone + 1; persist(); }
      hud.pop(`ZONE ${S.zone + 1}`, '#7ff6ff');
    }
    startWarp(node.to); return;
  }
  if (!S.auto) {
    const place = 1 + rivals.filter((r) => r.done).length;
    const bonus = [0, 1000, 500, 250, 0][place];
    addScore(bonus, 'finish');
    if (place === 1) { save.wins[S.level.data.id] = true; persist(); }
    const next = park.levels.find((l) => l.id === node.to).name;
    hud.results({ level: S.level.data, place, time: S.levelTime, bonus, next });
    if (!renderer.xr.isPresenting) { raceRecap(place, node, next); return; }
  }
  startWarp(node.to);
}

// ---------------------------------------------------------------- objectives + recap
function levelIndex() { return Math.max(0, park.levels.findIndex((l) => l.id === S.level.data.id)); }
function liveMedals() {
  const st = S.stats || newStats();
  return { win: S.place === 1 && !!S.recap, stunt: (st.pts.trick || 0) >= stuntTarget(levelIndex()), route: st.stars >= 3 || st.secrets > 0 };
}
function raceRecap(place, node, next) {
  const id = S.level.data.id, st = S.stats;
  const was = { ...(save.medals[id] || {}) }, before = medalCount(save);
  const stunt = st.pts.trick || 0, tgt = stuntTarget(levelIndex());
  const got = { win: place === 1, stunt: stunt >= tgt, route: st.stars >= 3 || st.secrets > 0 };
  save.medals[id] = { win: was.win || got.win, stunt: was.stunt || got.stunt, route: was.route || got.route };
  persist();
  const total = medalCount(save);
  S.recap = { kind: 'race' };
  const data = { level: S.level.data, place, time: S.levelTime, score: S.score, st, medals: got, was, stunt, stuntTarget: tgt,
    medalsTotal: total, wins: Object.keys(save.wins).length, rank: rankOf(total), rankUp: rankOf(total) !== rankOf(before), next };
  setTimeout(() => {
    if (!S.recap || S.mode === 'title') return;
    recap.race(data, [[`Next park: ${next} ▶`, () => { S.recap = null; startWarp(node.to); }], ['Title', () => $('quit').onclick()]]);
  }, 1500);
}
function endlessOver(reason) {
  if (S.recap) return;
  S.recap = { kind: 'endless' };
  const newBest = S.score > (save.endlessBest || 0);
  if (newBest) { save.endlessBest = S.score; save.endlessZone = S.zone; persist(); }
  hud.pop(reason, '#ff6b6b'); audio.crash?.();
  const data = { reason, zone: S.zone, dist: S.runDist || 0, score: S.score, st: S.stats, newBest, best: save.endlessBest || 0 };
  setTimeout(() => {
    if (!S.recap || S.mode === 'title') return;
    recap.endless(data, [['Ride again ▶', () => { $('quit').onclick(); $('endless').onclick(); }], ['Title', () => $('quit').onclick()]]);
  }, 1300);
}
function objectiveInfo() {
  if (S.auto || split > 1 || S.mode === 'title' || !S.level) return null;
  if (S.zone) return { mode: 'endless', levelId: 'E', goal: 'KEEP YOUR FLOW ALIVE: TRICKS, HOOPS & GATES REFILL IT', zone: S.zone, best: save.endlessBest || 0, bestZone: save.endlessZone || 0 };
  const L = S.level, total = L.lapLen * arcade.laps();
  const f = (r) => r.done ? 1 : 1 - progress(r) / total;
  const st = S.stats || newStats();
  return { mode: 'race', levelId: L.data.id, goal: `LAP ${Math.min(S.lap || 1, arcade.laps())} OF ${arcade.laps()}: BEAT NOVA, BLITZ AND MOCHI`, me: f({ edge: S.edge, s: S.s, lap: S.lap, done: false }), lap: S.lap || 1, laps: arcade.laps(),
    rivals: rivals.filter((r) => !r.off && r.edge).map((r) => [f(r), '#' + r.color.toString(16).padStart(6, '0')]),
    medals: liveMedals(), stunt: st.pts.trick || 0, stuntTarget: stuntTarget(levelIndex()), route: st.secrets ? 'SECRET ✓' : `${st.stars}/3★` };
}

// split screen: each human finishes on their own; the warp waits for everyone
// (or 25 s after the first one home)
function partyFinish(node) {
  if (S.done) return;
  const place = 1 + rivals.filter((r) => r.done && !r.off).length + humans().filter((h) => h !== S && h.done).length;
  S.done = true; S.time = S.levelTime; S.place = place; S.v = 0; S.boost = 0; S.options = null;
  player.visible = false;
  const bonus = S.zone ? 250 * S.zone + [0, 500, 250, 100, 0, 0, 0, 0][place] : [0, 1000, 500, 250, 100, 0, 0, 0][place];
  addScore(bonus, 'finish');
  if (place === 1 && !S.zone) { save.wins[S.level.data.id] = true; persist(); }
  hud.results({ place, time: S.levelTime, bonus });
  S.partyNext = node.to;
  if (S.partyEnd == null) S.partyEnd = S.levelTime + 25;
}
function partyCheck() {
  if (S.warp || S.partyEnd == null) return;
  const hs = humans();
  if (hs.every((h) => h.done) || S.levelTime > S.partyEnd) {
    S.partyEnd = null;
    if (S.zone) { hud.pop(`ZONE ${S.zone + 1}`, '#7ff6ff'); startWarp(S.partyNext); return; }
    // round recap: most points this round wins the round
    const rp = (st) => Object.values(st?.pts || {}).reduce((a, v) => a + v, 0);
    const ps = hs.map((h, i) => ({ i, st: h.stats || newStats(), round: rp(h.stats), total: h.score, place: h.place, color: P_COLORS[i] }));
    const win = ps.reduce((a, p) => (p.round > a.round ? p : a), ps[0]);
    S.round = (S.round || 0) + 1; S.roundWins = S.roundWins || [0, 0, 0, 0]; S.roundWins[win.i]++;
    ps.forEach((p) => { p.wins = S.roundWins[p.i]; p.score = p.round; });
    const next = S.partyNext, lvl = S.level.data.name;
    recap.party({ round: S.round, level: lvl, players: ps }, [['Next course ▶', () => startWarp(next)], ['Title', () => $('quit').onclick()]]);
  }
}
function startWarp(to) { S.warp = { t: 0, to, switched: false }; audio.warp(); }
function updateWarp(dt) {
  const w = S.warp;
  w.t += dt;
  if (!(w.switched && S.count > 0)) S.s += (S.v + S.boost) * dt;
  const o = w.t < 0.7 ? w.t / 0.7 : Math.max(0, 1 - (w.t - 0.9) / 0.8);
  fade.material.opacity = split > 1 ? 0 : o;
  if (split > 1) splitFade.style.opacity = o;
  if (!w.switched && w.t > 0.8) { w.switched = true; enterLevel(w.to); startEdge(S.level.entry); }
  if (w.t > 1.7) { S.warp = null; fade.material.opacity = 0; splitFade.style.opacity = 0; }
}

// ---------------------------------------------------------------- freefall
// On a launch slide the tube bursts open: you fly free on a big arc through
// space and drop into the catch tube exactly on a downbeat, where the music
// slams back in. S.freefall = { phase: 'burst' | 'fall' | 'catch', t, u } is
// the hook for the visuals.
const ffA = newFrame(), ffB = newFrame();
let ffOwner = 0;
function startFreefall(e) {
  const s0 = S.s, s1 = e.air[1];
  sampleFrame(e.path, s0, ffA); sampleFrame(e.path, s1, ffB);
  // land on a bar line at least ~2.8 s away
  let D = 3.2;
  if (!S.auto && BEAT.bpm) {
    const spb = 60 / BEAT.bpm, minB = 2.8 / spb;
    D = (Math.ceil((BEAT.t + minB) / 4) * 4 - BEAT.t) * spb;
  }
  const chord = ffA.pos.distanceTo(ffB.pos);
  S.ff = {
    t: 0, D, s0, s1, x: 0, xv: 0,
    P0: ffA.pos.clone(), T0: ffA.tan.clone(), U0: ffA.up.clone(),
    P1: ffB.pos.clone(), T1: ffB.tan.clone(), U1: ffB.up.clone(),
    hump: 30 + chord * 0.22, L: chord * 1.1,
  };
  S.freefall = { phase: 'burst', t: 0, u: 0, D };
  if (!S.auto) S.ff.hoops = stuntHoops(S.ff);
  S.spin = 0; ffOwner = cur;
  { const f = S.ff; ffx.start(f, (u, out, tan) => ffPoint(f, u, out, tan), S.level.pal, S.v + S.boost); if (!S.auto) flyby.start(f, (u, out) => ffPoint(f, u, out)); }
  if (!S.auto) {
    music.freefall(true); audio.launch(D); riderCheer(player, 1.0);
    hud.pop('LAUNCH!', '#7ff6ff');
    burst(['#bff6ff', '#ffffff', '#7ff6ff'], 220, 22); flash = 0.3; S.shake = 0.6;
  }
}
const _h = new THREE.Vector3(), _ht = new THREE.Vector3();
// optional stunt-hoop route along a launch arc: steer through all three for a bonus
const HOOP_U = [0.3, 0.52, 0.74];
const hoopGeo = new THREE.TorusGeometry(3.4, 0.32, 8, 40);
function stuntHoops(f) {
  const side = Math.random() < 0.5 ? -1 : 1, lat = [11 * side, -11 * side, 0];
  return HOOP_U.map((u, i) => {
    const p = new THREE.Vector3(), tan = new THREE.Vector3();
    ffPoint(f, u, p, tan);
    const up = f.U0.clone().lerp(f.U1, u * u * (3 - 2 * u)); up.addScaledVector(tan, -up.dot(tan)).normalize();
    const right = new THREE.Vector3().crossVectors(tan, up).normalize();
    p.addScaledVector(right, lat[i]).addScaledVector(up, -(R - 1.3)); // the rider rides the bottom of the arc
    const m = new THREE.Mesh(hoopGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.7, 0.5), transparent: true, opacity: 0.95, depthWrite: false }));
    m.position.copy(p); m.lookAt(p.clone().add(tan));
    scene.add(m);
    return { u, lat: lat[i], mesh: m, hit: false, done: false };
  });
}
function checkHoops(f, u) {
  for (const h of f.hoops) {
    h.mesh.rotation.z += 0.02;
    if (h.done || u < h.u) continue;
    h.done = true;
    const x = f.x * Math.sin(Math.PI * u);
    if (Math.abs(x - h.lat) < 4.6) {
      h.hit = true; h.mesh.material.color.setRGB(3, 3, 3); h.mesh.scale.setScalar(1.4);
      addScore(300, 'course'); bumpCombo(0.5, 0.1); stat('hoops');
      const n = f.hoops.filter((k) => k.hit).length;
      courseTag(n === 3 ? 'HOOP RUN! ×3' : `STUNT HOOP ${n}/3`, '#ffd05e', n === 3);
      if (n === 3) { addScore(1000, 'course'); celebrate(2); }
      audio.pad(); burst(['#ffd05e', '#ffffff'], 60, 10);
    } else h.mesh.material.opacity = 0.25;
  }
}
function clearHoops(f) { for (const h of f.hoops) { scene.remove(h.mesh); h.mesh.material.dispose(); } f.hoops = null; }
// cubic Hermite from launch to catch, lifted by a hump
function ffPoint(f, u, out, tan) {
  const u2 = u * u, u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1, h10 = u3 - 2 * u2 + u, h01 = -2 * u3 + 3 * u2, h11 = u3 - u2;
  out.copy(f.P0).multiplyScalar(h00).addScaledVector(f.T0, h10 * f.L).addScaledVector(f.P1, h01).addScaledVector(f.T1, h11 * f.L);
  out.y += f.hump * 4 * u * (1 - u);
  if (tan) {
    const d00 = 6 * u2 - 6 * u, d10 = 3 * u2 - 4 * u + 1, d01 = -6 * u2 + 6 * u, d11 = 3 * u2 - 2 * u;
    tan.copy(f.P0).multiplyScalar(d00).addScaledVector(f.T0, d10 * f.L).addScaledVector(f.P1, d01).addScaledVector(f.T1, d11 * f.L);
    tan.y += f.hump * 4 * (1 - 2 * u);
    tan.normalize();
  }
  return out;
}
function stepFreefall(dt, inp) {
  const f = S.ff;
  f.t += dt;
  const u = Math.min(1, f.t / f.D);
  S.s = f.s0 + (f.s1 - f.s0) * u;
  S.edgeTime += dt; if (split === 1) S.levelTime += dt;
  S.boost *= Math.exp(-dt * 0.6);
  if (S.hypeOn > 0) S.hypeOn -= dt;
  // steer drifts you sideways (eased back in for the catch) and spins you
  f.xv += (inp.steer * 26 - f.xv) * Math.min(1, dt * 3);
  f.x = (f.x + f.xv * dt) * (1 - u * u * 0.08);
  S.spin += inp.steer * dt * 5;
  if (!S.tk) airBegin(S);
  airStep(S, inp, dt);
  S.om *= Math.exp(-dt * 2); S.th *= Math.exp(-dt * 1.5);
  if (f.hoops) checkHoops(f, u);
  S.freefall.t = f.t; S.freefall.u = u;
  S.freefall.phase = f.t < 0.45 ? 'burst' : 'fall';
  if (u >= 1) endFreefall();
}
function endFreefall() {
  const f = S.ff; S.ff = null;
  if (f.hoops) clearHoops(f);
  S.s = f.s1 + 0.5; S.th = 0; S.om = 0;
  S.freefall = { phase: 'catch', t: 0, u: 1, D: f.D };
  ffx.catch(f);
  const ffo = S.freefall, who = cur;
  setTimeout(() => {
    if (who === cur || !players[who]) { if (S.freefall === ffo) S.freefall = null; }
    else if (players[who].st.freefall === ffo) players[who].st.freefall = null;
  }, 600);
  if (S.auto) return;
  music.freefall(false); audio.catch();
  S.heat = Math.max(S.heat || 0, 0.65);
  addScore(500, 'course'); bumpCombo(2, 0.35);
  courseTag('CAUGHT IT!', '#ffd05e', true);
  landTrick();
  burst(PARTY, 260, 20); flash = 0.25; S.shake = 0.8; celebrate(4);
  riderBump(player, 0.8); riderCheer(player, 1.6);
}

function poseRider(dt) {
  const e = S.edge;
  const s = S.s;
  sampleFrame(e.path, Math.min(s, e.path.len), fr);
  if (s > e.path.len) fr.pos.addScaledVector(fr.tan, s - e.path.len); // warp coast
  if (S.ff) {
    // flying free: ride the arc, up blends from the launch tube's to the catch tube's
    const f = S.ff, u = Math.min(1, f.t / f.D);
    ffPoint(f, u, fr.pos, fr.tan);
    fr.up.copy(f.U0).lerp(f.U1, u * u * (3 - 2 * u));
    fr.up.addScaledVector(fr.tan, -fr.up.dot(fr.tan)).normalize();
    fr.right.crossVectors(fr.tan, fr.up).normalize();
    fr.pos.addScaledVector(fr.right, f.x * Math.sin(Math.PI * u));
  }
  surfaceOffset(fr, S.th, R - 0.15, off);
  rUp.copy(off).normalize().negate();
  rRight.crossVectors(fr.tan, rUp).normalize();
  negT.copy(fr.tan).negate();
  basis.makeBasis(rRight, rUp, negT);
  qT.setFromRotationMatrix(basis);
  const pos = tmp.copy(fr.pos).add(off);
  player.position.copy(pos);
  player.quaternion.copy(qT);
  // tricks: spin about the seat, flips about the rider's middle, a grab
  // tucks forward. Leftover rotation after landing settles instead of snapping.
  if (!S.tk) {
    if (S.spinRes) { S.spinRes *= Math.exp(-dt * 10); if (Math.abs(S.spinRes) < 0.01) S.spinRes = 0; }
    if (S.flipRes) { S.flipRes *= Math.exp(-dt * 10); if (Math.abs(S.flipRes) < 0.01) S.flipRes = 0; }
  }
  const yaw = S.tk ? S.spin : S.spinRes || 0, pitch = S.tk ? S.tk.flip : S.flipRes || 0;
  const gk = S.tk ? Math.min(1, S.tk.grabT / 0.25, 1) : 0;
  if (yaw) player.rotateY(yaw);
  if (pitch || gk) { player.translateY(0.9); player.rotateX(-pitch - 0.45 * gk); player.translateY(-0.9); }
  const ud = player.userData;
  ud.trick = S.tk ? (gk > 0 ? 'grab' : Math.abs(S.tk.flip) > 0.3 ? 'flip' : Math.abs(S.spin) > 0.3 ? 'spin' : 'air') : null;
  ud.trickT = S.tk ? S.tk.t : 0;
  if (S.tk && Math.abs(S.spin) > 0.05) ud.spinDir = Math.sign(S.spin);
  // brace: grip and hunch as a big launch winds up, on steep drops and under heavy boost
  let brace = 0;
  if (!S.ff && S.swellEdge === e && e.air && s < e.air[0]) brace = Math.min(1, 1.15 - (e.air[0] - s) / Math.max(10, S.v + S.boost) / 2.2);
  if (!S.ff) brace = Math.max(brace, Math.min(1, (-fr.tan.y - 0.45) * 2.2), Math.min(0.6, (S.boost || 0) / 40));
  riderBrace(player, Math.max(0, brace));
  if (S.wobA > 0.01) { player.rotateZ(S.wobA * Math.sin(S.t * 22)); S.wobA *= Math.exp(-dt * 4); }
  koPose(S, player, dt);
  arcade.pumpRing(S, player, dt, !S.auto && !S.air && !S.ff && !S.warp && !S.done && !(S.count > 0) && S.mode !== 'title');
  arcade.shieldMesh(S, player); arcade.bubMat.uniforms.uT.value = S.t;
  const body = player.userData.body;
  body.rotation.z += ((-S.steer * 0.35) - body.rotation.z) * Math.min(1, dt * 8);

  if (!S.qInit) { S.q.copy(qT); S.qInit = true; }
  const prev = S.q.clone();
  S.q.slerp(qT, 1 - Math.exp(-dt * 9));
  let qCam = S.q;
  // blend out smoothly as you go over the top, so there's no snap at the switch
  const gW = 0.65 * Math.min(1, Math.max(0, (rUp.y + 0.1) / 0.45));
  if (save.settings.roll === 'gentle' && gW > 0) {
    const fwd = fr.tan, wu = new THREE.Vector3(0, 1, 0).addScaledVector(fwd, -fwd.y);
    if (wu.lengthSq() > 0.05) {
      wu.normalize();
      const rr = new THREE.Vector3().crossVectors(fwd, wu).normalize();
      qL.setFromRotationMatrix(new THREE.Matrix4().makeBasis(rr, wu, negT));
      qCam = S.q.clone().slerp(qL, gW);
    }
  }
  const turnRate = prev.angleTo(S.q) / Math.max(dt, 1e-3);
  const vr = renderer.xr.isPresenting;
  const wantVig = vr ? save.settings.vrVignette !== false : save.settings.comfort;
  let vs = wantVig ? Math.min(1, Math.max(0, (turnRate - 0.5) / 2.0)) : 0;
  vs = Math.max(vs, S.hypeOn > 0 ? 0.2 : 0, (1 - (S.ts ?? 1)) * (vr ? 0.6 : 1.1));
  if (split > 1) vs = 0; // the vignette lives on player 1's camera only
  if (cur === 0) {
    vignette.material.uniforms.uC.value.set(S.hypeOn > 0 ? 0x5a1060 : (S.ts ?? 1) < 0.95 ? 0x06284a : 0x000000);
    vignette.material.uniforms.uS.value += (vs - vignette.material.uniforms.uS.value) * Math.min(1, dt * 6);
  }

  if (window.__SS?.freeCam) { const c = window.__SS._look; if (c) { rig.position.set(c[0], c[1], c[2]); rig.quaternion.setFromRotationMatrix(new THREE.Matrix4().lookAt(rig.position, new THREE.Vector3(c[3], c[4], c[5]), new THREE.Vector3(0, 1, 0))); } return; }
  const headUp = new THREE.Vector3(0, 1, 0).applyQuaternion(qCam);
  rig.position.copy(pos).addScaledVector(headUp, 1.55);
  rig.quaternion.copy(qCam);
  const first = vr || (split === 1 && save.settings.view === 'first');
  body.visible = !first;
  if (!vr) {
    S.shake = Math.max(0, S.shake - dt);
    const sh = S.shake * (CALM.on ? 0.1 : 0.6);
    if (first) camera.position.set((Math.random() - 0.5) * sh, (Math.random() - 0.5) * sh, 0.15);
    else if (split > 1) camera.position.set((Math.random() - 0.5) * sh, 2.1 + (Math.random() - 0.5) * sh, 6.6); // smaller views: sit closer
    else camera.position.set((Math.random() - 0.5) * sh, 2.7 + (Math.random() - 0.5) * sh, 9.5);
    camera.rotation.set(first ? 0 : -0.19, 0, 0);
    if (!first) chaseCam(headUp);
    const out = outsideCam(dt, headUp, first);
    const vel = S.v + S.boost + S.draft;
    let fov = (first ? 78 : 70) + Math.max(0, Math.min(24, (vel - 25) * 0.45)) + (S.ff ? 14 * Math.sin(Math.PI * Math.min(1, S.ff.t / S.ff.D)) : 0) - (1 - (S.ts ?? 1)) * 12;
    // portrait phones: keep the horizontal view wide enough to read the tube
    fov += (outs[cur].fov - fov) * out;
    if (camera.aspect > 2.4) fov -= 16; // letterbox-wide split views: keep the rider big
    const fovT = camera.aspect < 1.2 ? Math.min(118, 2 * Math.atan(Math.tan(fov * Math.PI / 360) * 1.2 / camera.aspect) * 180 / Math.PI) : fov;
    camera.fov += (fovT - camera.fov) * Math.min(1, dt * 3);
    camera.updateProjectionMatrix();
  }
}

// Outside view: blend from the chase camera out through the wall and back.
const outs = Array.from({ length: 4 }, newOutside), _om = new THREE.Matrix4(), _oq = new THREE.Quaternion(), _op = new THREE.Vector3();
function outsideCam(dt, headUp, first) {
  const o = outs[cur], live = S.mode === 'ride' && !S.auto && !S.warp && !S.recap && !(S.count > 0) && !S.done;
  const five = fiveLook.mesh && fiveLook.k > 0.01;
  outsideShot(o, S, S.mode === 'ride' ? dt : 0, live && split === 1 && !first && save.settings.shots !== false && save.settings.view !== 'outside' && !S.ff && !S.air && !(S.ko > 0) && !five);
  const k = outsideStep(o, dt, S, live && save.settings.view === 'outside' && !five, player.position, headUp, fr.tan);
  if (k <= 0) return 0;
  rig.updateMatrixWorld(); rig.worldToLocal(_op.copy(o.pos));
  _om.lookAt(o.pos, o.look, o.up); _oq.setFromRotationMatrix(_om).premultiply(rig.quaternion.clone().invert());
  camera.position.lerp(_op, k); camera.quaternion.slerp(_oq, k);
  return k;
}

// Chase camera: 9.5 m back in the rider's frame cuts through the wall on tight
// bends and loops, so pull it back inside the tube (nearest point on the
// slide's axis, max radius R - 1.3) and aim it at the same spot ahead of the
// rider. Identical to the plain offset when nothing is clipping.
const _cw2 = new THREE.Vector3(), _ct = new THREE.Vector3(), _cv = new THREE.Vector3(), _cf = newFrame();
function chaseCam(headUp) {
  rig.updateMatrixWorld();
  _ct.set(0, 0.43, -2.3).applyMatrix4(rig.matrixWorld);           // what the camera looks at
  _cw2.copy(camera.position).applyMatrix4(rig.matrixWorld);       // where it wants to be
  // on the grid: swing round from the front of the pack to your back
  if (S.count > 0 && split === 1 && !S.auto) {
    const t = Math.min(1, (1 - S.count / 3.4) / 0.7), k = 1 - t * t * (3 - 2 * t), a = k * Math.PI * 0.92, w = Math.min(1, k * 5);
    _cw2.lerp(_pp.copy(player.position).addScaledVector(FWD, -Math.cos(a) * (Math.cos(a) < 0 ? 11 : 6.5)).addScaledVector(RGT, Math.sin(a) * 4.5).addScaledVector(UPV, 2.1), w);
    _ct.lerp(_pp.copy(player.position).addScaledVector(FWD, 2.5 * k).addScaledVector(UPV, 1), w);
  }
  // high-five: swing round to a two-shot from behind your shoulder, across
  // to the other tube, aimed at where the hands meet
  const fk = fiveLook.mesh && fiveLook.who === cur ? fiveLook.k : 0;
  if (fk > 0.01 && fiveLook.mesh.position.distanceTo(player.position) < 30) {
    // stay behind you the whole time (you never leave the frame): slide a
    // little away from the other tube and turn your eyes toward the meeting
    const across = _cv.copy(fiveLook.mesh.position).sub(player.position);
    const ahead = Math.max(-2, Math.min(9, across.dot(FWD)));
    across.addScaledVector(FWD, -across.dot(FWD));
    const gap = Math.min(4.5, across.length() * 0.5);
    if (across.lengthSq() > 1e-4) across.normalize();
    const e2 = fk * fk * (3 - 2 * fk);
    _ct.lerp(_fv.copy(player.position).addScaledVector(FWD, 1.5 + ahead * 0.5).addScaledVector(across, gap).addScaledVector(UPV, 0.7), e2 * 0.85);
    _cw2.lerp(_pp.copy(player.position).addScaledVector(FWD, -6.2).addScaledVector(UPV, 2.2).addScaledVector(across, -1.4), e2 * 0.9);
  }
  if (!S.ff && !S.warp && !(S.edge.air && S.s > S.edge.air[0] - 12 && S.s < S.edge.air[1] + 4)) {
    let best = Infinity, bs = 0, be = S.edge;
    const pe = S.prevEdge;
    for (let d = -18; d <= 3; d += 1.5) {
      let e = S.edge, s = S.s + d;
      if (s < 0) { if (pe && pe.to === S.edge.from && S.level.edges.includes(pe)) { e = pe; s = pe.path.len + s; if (s < 0) continue; } else s = 0; }
      sampleFrame(e.path, Math.min(s, e.path.len), _cf);
      const dd = _cf.pos.distanceToSquared(_cw2);
      if (dd < best) { best = dd; bs = s; be = e; }
    }
    sampleFrame(be.path, Math.min(bs, be.path.len), _cf);
    _cv.copy(_cw2).sub(_cf.pos);
    const along = _cv.dot(_cf.tan);
    _cv.addScaledVector(_cf.tan, -along);
    const r = _cv.length(), rMax = R - 1.3;
    if (r > rMax) {
      _cw2.copy(_cf.pos).addScaledVector(_cf.tan, along).addScaledVector(_cv, rMax / r);
      S.camClamp = (S.camClamp || 0) + 1;
    }
  }
  camera.position.copy(rig.worldToLocal(_cw2));
  camera.up.copy(headUp);
  camera.lookAt(_ct);
}

function updateStreaks(dt) {
  const vel = S.v + S.boost + S.draft;
  const a = streakGeo.attributes.position.array;
  const e = S.edge, len = vel * 0.05 + 0.5;
  const showIt = !S.warp && vel > 30 && outs[0].k < 0.3;
  streaks.material.opacity = showIt ? Math.min(0.6, (vel - 30) / 40) + (S.hypeOn > 0 ? 0.1 : 0) : 0;
  streaks.material.color.set(S.hypeOn > 0 ? 0xff9bd4 : 0xbff6ff);
  for (let i = 0; i < STREAKS; i++) {
    const p = streakSeed[i];
    p.s -= vel * dt * 0.6;
    if (p.s < -10) { p.s += 90; p.th = Math.random() * Math.PI * 2; }
    const sAt = Math.min(Math.max(S.s + p.s, 0), e.path.len);
    sampleFrame(e.path, sAt, fr);
    surfaceOffset(fr, p.th, p.r, off);
    const x = fr.pos.x + off.x, y = fr.pos.y + off.y, z = fr.pos.z + off.z;
    a[i * 6] = x; a[i * 6 + 1] = y; a[i * 6 + 2] = z;
    a[i * 6 + 3] = x - fr.tan.x * len; a[i * 6 + 4] = y - fr.tan.y * len; a[i * 6 + 5] = z - fr.tan.z * len;
  }
  streakGeo.attributes.position.needsUpdate = true;
}

// ---------------------------------------------------------------- XR
// session, controllers, hands, in-headset menu and haptics live in xr.js
let xr = null; // created after the menus below exist
async function enterVR() {
  // split screen is a flat-screen mode: a headset rides solo
  if (split > 1) endParty();
  $('party').hidden = true;
  try {
    if (!(await xr.enter())) return;
    hud.setVR(true);
    show(null);
    if (S.mode === 'ride') pause(true); // continue from the in-headset pause menu
  } catch (err) { hud.pop('VR unavailable', '#ff8a8a'); }
}
function readXR(dt) { xr.update(dt); }

// ---------------------------------------------------------------- menus
const $ = (id) => document.getElementById(id);
$('title-art').style.backgroundImage = `url(${titleArt})`;

const esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function refreshMenus() {
  const ridden = Object.keys(save.ridden).length, stars = Object.keys(save.stars).length;
  const eb = save.endlessBest ? ` · endless best ${save.endlessBest.toLocaleString()} (zone ${save.endlessZone})` : '';
  const md = medalCount(save), tour = md ? `Tour rank ${rankOf(md)} · ${md}/15 medals · ` : '';
  document.querySelectorAll('.stats').forEach((el) => { el.textContent = tour + (ridden ? `${ridden} of 45 slides ridden · ${stars} ★${eb}` : eb.slice(3)); });
  document.querySelectorAll('[data-setting]').forEach((b) => {
    const k = b.dataset.setting, v = save.settings[k];
    const [ic, name, val, on] = { calm: ['⚡', 'Reduce flashing', CALM.on ? 'On' : 'Off', CALM.on], view: ['🎥', 'Camera', VIEW_NAME[v] || 'Chase', true], shots: ['🛰', 'Outside shots', v === false ? 'Off' : 'On', v !== false], comfort: ['🌀', 'Comfort vignette', v ? 'On' : 'Off', !!v],
      roll: ['↻', 'Camera roll', v === 'full' ? 'Full' : 'Gentle', v === 'full'], muted: ['🔊', 'Sound', v ? 'Off' : 'On', !v],
      difficulty: ['🏁', 'Rivals', (DIFFS[v] || DIFFS.race).label, v !== 'chill'] }[k];
    b.innerHTML = `<span class="ic">${ic}</span><span class="nm">${name}</span><b class="${on ? 'on' : ''}">${val}</b>`;
  });
  // pause header: where you are and how it's going
  if (S.level && $('pause-sub')) {
    const L = S.level.data, ord = ['', '1st', '2nd', '3rd', '4th'][S.place] || '';
    $('pause-sub').innerHTML = `<span class="lv" style="--c:${L.color}">${S.zone ? `Endless · Zone ${S.zone}` : esc(L.name)}</span>`
      + `<span class="st"><b>${ord}</b><small>place</small></span><span class="st"><b>${(S.score || 0).toLocaleString()}</b><small>score</small></span>`
      + `<span class="st"><b>×${Math.floor(S.combo || 1)}</b><small>combo</small></span>`;
    const ed = S.edge?.data, pts = ed?.points, me = pts && S.edge.path ? pts[Math.min(pts.length - 1, Math.round((S.s / S.edge.path.len) * (pts.length - 1)))] : null;
    drawCourse($('pause-map'), S.zone ? null : park.levels.find((l) => l.id === L.id), { secrets: save.secrets, me });
    const o = objectiveInfo();
    $('pause-goal').innerHTML = split > 1 ? '<b>PARTY</b>Most points wins the round. Tricks, soaks, high-fives and finish order all score.'
      : S.zone ? `<b>ENDLESS · KEEP YOUR FLOW ALIVE</b>Flow ${Math.round((S.flow ?? 1) * 100)}%. Tricks, hoops, gates and high-fives refill it. Best: ${(save.endlessBest || 0).toLocaleString()}`
      : o ? `<b>RACE · WIN THE HEAT</b>${o.medals.win ? '🏆' : '○'} Win · ${o.medals.stunt ? '✦' : '○'} Stunts ${o.stunt.toLocaleString()} / ${o.stuntTarget.toLocaleString()} · ${o.medals.route ? '★' : '○'} Route ${o.route}<br>Tour: ${medalCount(save)} / 15 medals · rank ${rankOf(medalCount(save))}` : '';
  }
}
function show(id) {
  for (const s of ['title', 'warn', 'pause', 'help', 'credits', 'controls']) $(s).hidden = s !== id;
  if (id === 'controls') menus.render();
  menus.prompts();
  // pads get a focused button on every screen
  if (id && menus.device === 'pad') requestAnimationFrame(() => menus.list()[0]?.focus({ preventScroll: true }));
}

function startRide(levelId) {
  audio.start();
  touch.recenter();
  // phones: go full screen and hold landscape when the browser allows it
  if (!xr?.active && matchMedia('(pointer:coarse)').matches && !document.fullscreenElement) {
    document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  }
  S.auto = false; S.mode = 'ride';
  S.score = 0; S.combo = 1; S.hype = 0; S.hypeOn = 0; S.heat = 0;
  S.stats = newStats(); S.flow = 1; S.recap = null; S.tk = null; S.tt = null; S.runDist = 0; S.round = 0; S.roundWins = [0, 0, 0, 0];
  recap.hide();
  show(null);
  hud.show(true);
  if (levelId) { enterLevel(levelId); startEdge(S.level.entry); S.v = 30; S.boost = 0; }
  else music.play(`l${S.level.data.id}`);
}
function pause(p) {
  if (S.mode === 'title') return;
  S.mode = p ? 'paused' : 'ride';
  show(p ? 'pause' : null);
  if (!p) touch.recenter();
  refreshMenus();
}

park.levels.forEach((L) => {
  const b = document.createElement('button');
  b.className = 'lvl'; b.style.setProperty('--c', L.color);
  b.innerHTML = `<b>${L.id}</b><span>${L.name}</span>`;
  b.onclick = () => startRide(L.id);
  $('level-pick').appendChild(b);
});
$('credit-list').innerHTML = CREDITS.map((c) => `<li><b>${c.title}</b> · ${c.bpm} BPM<br><small>${c.where}</small></li>`).join('') + '<li><small>Original Space Slides soundtrack, made for this game. All rights owned by the project.</small></li>';
$('play').onclick = () => startRide((park.levels.find((l) => !save.wins[l.id]) || park.levels[0]).id);
$('endless').onclick = () => { S.endlessSeed = (Math.random() * 1e9) | 0; for (const k of Object.keys(levels)) if (isZone(k)) delete levels[k]; startRide('E1'); };
$('resume').onclick = () => pause(false);
// The Gauntlet is its own scene and rules on this page; built the first time
// someone picks it, then kept.
let gauntlet = null;
$('gauntlet').onclick = () => {
  audio.start(); music.preload(['l2']);
  const go = () => {
    gauntlet ??= createGauntlet({ renderer, audio, music, pads, touch, input, menus, recap, save, persist, perfTick, bloom: () => post.enabled,
      onLeave: () => { renderer.setSize(innerWidth, innerHeight); post.setSize(); show('title'); music.play('title'); refreshMenus(); } });
    window.__GT = gauntlet.test;
    show(null); gauntlet.enter(); $('gauntlet').classList.remove('busy');
  };
  if (gauntlet) go(); else { $('gauntlet').classList.add('busy'); setTimeout(go, 60); }
};
$('quit').onclick = () => { recap.hide(); S.recap = null; endParty(); S.mode = 'title'; S.auto = true; show('title'); hud.show(false); music.play('title'); refreshMenus(); };
document.querySelectorAll('[data-open]').forEach((b) => b.onclick = () => { audio.start(); if (S.mode === 'title') music.play('title'); show(b.dataset.open); });
document.querySelectorAll('[data-back]').forEach((b) => b.onclick = () => show(S.mode === 'title' ? 'title' : 'pause'));
document.querySelectorAll('[data-setting]').forEach((b) => b.onclick = () => {
  const k = b.dataset.setting;
  if (k === 'view') save.settings.view = nextView(save.settings.view);
  if (k === 'calm') { save.settings.calm = !CALM.on; setCalm(save.settings.calm); }
  if (k === 'shots') save.settings.shots = save.settings.shots === false;
  if (k === 'comfort') save.settings.comfort = !save.settings.comfort;
  if (k === 'difficulty') { const d = Object.keys(DIFFS); save.settings.difficulty = d[(d.indexOf(save.settings.difficulty || 'race') + 1) % d.length]; }
  if (k === 'roll') { save.settings.roll = save.settings.roll === 'full' ? 'gentle' : 'full'; save.settings.rollChosen = true; }
  if (k === 'muted') { save.settings.muted = !save.settings.muted; audio.setMuted(save.settings.muted); music.setMuted(save.settings.muted); }
  persist(); refreshMenus();
});
// leaving the tab / app pauses the ride
document.addEventListener('visibilitychange', () => { if (document.hidden && S.mode === 'ride' && !S.auto) pause(true); });
$('pausebtn').onclick = () => pause(true);
function toggleMap() { const on = holo.toggle(); audio.choose?.(); if (on) audio.duck?.(0.35, 0.2); }
const mapHint = $('maphint');
// drag to spin the open globe; tap the little globe to open it
let mapDrag = null;
addEventListener('pointerdown', (e) => {
  if (S.mode !== 'ride' || S.auto) return;
  const sc = holo.screen;
  if (!holo.expanded && sc && Math.hypot(e.clientX - sc.x, e.clientY - sc.y) < sc.r + 12) { toggleMap(); e.stopPropagation(); return; }
  if (holo.expanded) mapDrag = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
}, { capture: true });
addEventListener('pointermove', (e) => {
  if (!mapDrag) return;
  const dx = e.clientX - mapDrag.x, dy = e.clientY - mapDrag.y;
  mapDrag.moved += Math.abs(dx) + Math.abs(dy); mapDrag.x = e.clientX; mapDrag.y = e.clientY;
  holo.rotate(dx * 0.008, dy * 0.006);
});
addEventListener('pointerup', () => { if (mapDrag && mapDrag.moved < 8 && performance.now() - mapDrag.t < 300) toggleMap(); mapDrag = null; });
// first interaction anywhere starts the title music
addEventListener('pointerdown', () => { if (S.mode === 'title' && !music.key) { audio.start(); music.play('title'); } }, { once: true });
xr = new XRPlay({
  renderer, rig, camera, S, input, hud, settings: save.settings, persist,
  actions: {
    startRide, pause: () => pause(true), resume: () => pause(false), blur: () => { if (S.mode === 'ride' && !S.auto) pause(true); },
    levels: () => park.levels, endless: () => $('endless').onclick(), quit: () => $('quit').onclick(),
    toggleMap: () => { if (!holo.expanded) toggleMap(); },
    toggleMute: () => document.querySelector('[data-setting="muted"]').onclick(),
    onExit: () => { hud.setVR(false); camera.position.set(0, 0, 0); show(S.mode === 'title' ? 'title' : S.mode === 'paused' ? 'pause' : null); },
  },
});
{ // gameplay rumble also buzzes the VR controllers
  const padRumble = pads.rumble.bind(pads);
  pads.rumble = (st, wk, ms) => { padRumble(st, wk, ms); xr.rumble(st, wk, ms); };
}
const vrButtons = document.querySelectorAll('.vr-btn');
xr.supported().then((ok) => vrButtons.forEach((b) => { b.hidden = !ok; b.onclick = enterVR; }));
refreshMenus();


// ---------------------------------------------------------------- party (local split screen)
// Join screen: every pad presses A to join, the keyboard presses Enter/Space.
// Up to 4 players, each with their own view, HUD, minimap and rumble.
const pvroot = $('pvroot'), splitFade = $('splitfade');
const PARTY_LEVELS = [...park.levels.map((l) => ({ id: l.id, name: l.name, color: l.color })), { id: 'E1', name: 'Endless ∞', color: '#7ff6ff' }];
const lobby = { slots: [], prev: {}, lvl: 0 };
let soloMesh = null;
function openParty() {
  audio.start(); if (!music.key) music.play('title');
  lobby.slots = []; lobby.prev = {};
  for (const g of navigator.getGamepads?.() || []) if (g) lobby.prev[g.index] = g.buttons.map((b) => b.pressed); // no instant join from the click
  $('title').hidden = true; $('party').hidden = false;
  renderLobby();
}
function closeParty() { $('party').hidden = true; show('title'); }
function padName(g) { const id = (g?.id || '').toLowerCase(); return /dualsense|dualshock|playstation|054c/.test(id) ? 'PlayStation pad' : /switch|057e/.test(id) ? 'Switch pad' : /xbox|xinput|045e/.test(id) ? 'Xbox pad' : 'Gamepad'; }
function renderLobby() {
  const L = PARTY_LEVELS[lobby.lvl];
  $('party-slots').innerHTML = [0, 1, 2, 3].map((i) => {
    const sl = lobby.slots[i];
    if (!sl) return `<div class="pslot empty"><b>P${i + 1}</b><span>${i === lobby.slots.length ? 'Press <kbd>A</kbd> on a pad,<br><kbd>Space</kbd> for keyboard WASD<br>or <kbd>Enter</kbd> for keyboard arrows' : 'Open'}</span><small class="pjoin">${i === lobby.slots.length ? 'WAITING TO JOIN' : ''}</small></div>`;
    const nm = sl.kind === 'keys' ? 'Keyboard · WASD' : sl.kind === 'keys2' ? 'Keyboard · Arrows' : esc(sl.name);
    const how = sl.kind === 'keys' ? 'F cannon · Shift hype · Esc leave' : sl.kind === 'keys2' ? ', cannon · RShift hype · Backspace leave' : 'B to leave';
    return `<div class="pslot in" style="--pc:${P_COLORS[i]}"><b>P${i + 1}</b><span>${nm}</span><small class="pready">✓ READY</small><small>${how}</small></div>`;
  }).join('');
  $('party-level').innerHTML = `<span style="--c:${L.color}">${esc(L.name)}</span>`;
  const PL = park.levels.find((l) => l.id === L.id);
  drawCourse($('party-map'), PL, { secrets: save.secrets });
  $('party-tag').textContent = PL ? PL.tagline : 'Endless zones that speed up as you go. Party rules: most points wins.';
  $('party-facts').textContent = PL ? courseFacts(PL, save) : 'Generated fresh every ride';
  const ok = lobby.slots.length >= 2;
  $('party-go').disabled = !ok;
  $('party-go').textContent = ok ? `Ride with ${lobby.slots.length} ▶` : 'Need 2 players';
}
function lobbyLevel(d) { lobby.lvl = (lobby.lvl + d + PARTY_LEVELS.length) % PARTY_LEVELS.length; audio.choose?.(); renderLobby(); }
function lobbyJoin(sl) {
  if (lobby.slots.length >= 4) return;
  lobby.slots.push(sl); audio.pickup?.(4); renderLobby();
  if (sl.kind === 'pad') { const r = new Pads(save.settings, sl.index); r.pick(); r.rumble(0.5, 0.5, 160); }
}
function lobbyTick() {
  const has = (f) => lobby.slots.findIndex(f);
  for (const g of navigator.getGamepads?.() || []) {
    if (!g || !g.connected) continue;
    const prev = lobby.prev[g.index] || [], now = g.buttons.map((b) => b.pressed);
    lobby.prev[g.index] = now;
    const hit = (i) => now[i] && !prev[i];
    const at = has((x) => x.kind === 'pad' && x.index === g.index);
    if (hit(0)) { if (at < 0) lobbyJoin({ kind: 'pad', index: g.index, name: padName(g) }); else if (at === 0 && lobby.slots.length >= 2) return partyGo(); }
    if (hit(9) && at >= 0 && lobby.slots.length >= 2) return partyGo();
    if (hit(1)) { if (at >= 0) { lobby.slots.splice(at, 1); renderLobby(); } else if (!lobby.slots.length) return closeParty(); }
    if (hit(14)) lobbyLevel(-1); if (hit(15)) lobbyLevel(1);
    const ax = g.axes[0] || 0, fl = Math.abs(ax) > 0.6;
    if (fl && !lobby['fx' + g.index]) lobbyLevel(Math.sign(ax));
    lobby['fx' + g.index] = fl;
  }
  const kAt = has((x) => x.kind === 'keys'), k2At = has((x) => x.kind === 'keys2');
  // two riders can share one keyboard: WASD joins with Space, arrows with Enter.
  // Press your join key again to start once 2+ have joined.
  if (input.take('Space')) { if (kAt < 0) lobbyJoin({ kind: 'keys' }); else if (lobby.slots.length >= 2) return partyGo(); }
  if (input.take('Enter')) { if (k2At < 0) lobbyJoin({ kind: 'keys2' }); else if (lobby.slots.length >= 2) return partyGo(); }
  if (input.take('Backspace') && k2At >= 0) { lobby.slots.splice(k2At, 1); renderLobby(); }
  if (input.take('ArrowLeft') || input.take('KeyA')) lobbyLevel(-1);
  if (input.take('ArrowRight') || input.take('KeyD')) lobbyLevel(1);
  if (input.take('Escape')) { if (kAt >= 0) { lobby.slots.splice(kAt, 1); renderLobby(); } else closeParty(); }
}
function partyGo() {
  if (lobby.slots.length < 2) return;
  $('party').hidden = true;
  startParty(lobby.slots.slice(), PARTY_LEVELS[lobby.lvl].id);
}
function startParty(slots, levelId) {
  endParty();
  swapTo(0);
  const n = Math.min(4, slots.length);
  split = n;
  const reader = (sl) => { if (sl.kind !== 'pad') return null; const r = new Pads(save.settings, sl.index); r.pick(); r.poll(); return r; };
  Object.assign(players[0], { kind: slots[0].kind, pad: reader(slots[0]), hud: new PlayerHUD(0, pvroot) });
  hud = players[0].hud;
  // player 1 gets a tube in their party colour; the solo rider waits off stage
  soloMesh = player; soloMesh.visible = false;
  player = makeRider({ tubeColor: P_TUBES[0] }); scene.add(player);
  players[0].mesh = player; S.mesh = player;
  for (let i = 1; i < n; i++) {
    const mesh = makeRider({ tubeColor: P_TUBES[i] });
    scene.add(mesh);
    const cam = new THREE.PerspectiveCamera(74, 1, 0.1, 14000), rg = new THREE.Group();
    rg.add(cam); scene.add(rg);
    players.push({ st: {}, mesh, rig: rg, camera: cam, hud: new PlayerHUD(i, pvroot), pad: reader(slots[i]), kind: slots[i].kind });
  }
  mainHud.show(false);
  pvroot.hidden = false; document.body.classList.add('split');
  pvroot.classList.toggle('p3', n === 3);
  // 4 views: fewer pixels per view, so cap the resolution to keep it smooth
  perf.maxSolo = perf.maxSolo ?? perf.max;
  perf.max = Math.min(perf.maxSolo, n > 2 ? 1 : 1.25);
  perf.pr = Math.min(perf.pr, perf.max); renderer.setPixelRatio(perf.pr); renderer.setSize(innerWidth, innerHeight);
  if (levelId === 'E1') { S.endlessSeed = (Math.random() * 1e9) | 0; for (const k of Object.keys(levels)) if (isZone(k)) delete levels[k]; }
  startRide(levelId);
  mainHud.show(false);
}
function endParty() {
  if (players.length === 1 && split === 1) return;
  swapTo(0);
  for (let i = 1; i < players.length; i++) { scene.remove(players[i].mesh); scene.remove(players[i].rig); players[i].hud.remove(); }
  if (players[0].hud !== mainHud) players[0].hud.remove();
  if (soloMesh) { scene.remove(player); player = soloMesh; soloMesh = null; players[0].mesh = player; S.mesh = player; }
  Object.assign(players[0], { hud: mainHud, pad: null, kind: 'all' });
  hud = mainHud; players.length = 1; split = 1;
  rivals.forEach((r) => { if (r.off) { r.off = false; r.done = false; r.mesh.visible = true; } });
  player.visible = true; S.done = false; S.partyEnd = null;
  pvroot.hidden = true; pvroot.classList.remove('p3'); document.body.classList.remove('split');
  splitFade.style.opacity = 0; ovLabel.hidden = true;
  if (perf.maxSolo != null) { perf.max = perf.maxSolo; perf.maxSolo = null; }
  renderer.setScissorTest(false); renderer.setViewport(0, 0, innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  streaks.visible = true;
}
$('party-open').onclick = openParty;
$('party-back').onclick = closeParty;
$('party-go').onclick = partyGo;
$('party-prev').onclick = () => lobbyLevel(-1);
$('party-next').onclick = () => lobbyLevel(1);

const ZERO_IN = { steer: 0, tuck: 0, brake: 0, hype: 0, slow: 0 };
const ovCam = new THREE.PerspectiveCamera(60, 1, 0.5, 14000), ovLabel = $('ovlabel');
const _ovT = new THREE.Vector3();
const hexCol = (c) => `#${new THREE.Color(c).getHexString()}`;
function splitFrame(dt, rdt, draw) {
  lapFade = 0; fade.material.opacity = 0; // single-screen white-outs must not linger on player 1
  const n = players.length;
  for (const p of players) p.pad?.poll();
  const startHit = players.some((p) => p.pad && p.pad.index !== pads.index && (p.pad.hit(9) || p.pad.hit(16)));
  if (startHit) { if (S.mode === 'ride') pause(true); else if (S.mode === 'paused' && !$('pause').hidden) pause(false); }
  const riding = S.mode === 'ride' && !S.auto;
  const twoKeys = players.some((p) => p.kind === 'keys2');
  const inps = players.map((p) => (!riding ? ZERO_IN : p.kind === 'keys' ? input.readKeys(twoKeys ? 'wasd' : 'all') : p.kind === 'keys2' ? input.readKeys('arrows') : (p.pad?.read() || ZERO_IN)));
  const fires = players.map((p) => riding && (p.kind === 'keys' ? input.take('KeyF') : p.kind === 'keys2' ? (input.take('Comma') || input.take('ControlRight')) : !!p.pad?.actHit('cannon')));
  players.forEach((p, i) => { if (i === 0) S.steer = inps[0].steer; else p.st.steer = inps[i].steer; });
  // slow-mo: anyone can hold it (their own meter); the whole world slows for everyone
  const hs = humans();
  let wantSlow = false;
  hs.forEach((h, i) => {
    const w = riding && inps[i].slow && (h.slowM ?? 1) > 0.03 && !S.warp && !h.done;
    h.slowM = Math.max(0, Math.min(1, (h.slowM ?? 1) + (w ? -rdt / 3.5 : riding ? rdt / 25 : 0)));
    if (w) wantSlow = true;
  });
  const tsT = wantSlow ? 0.4 : 1;
  S.ts = (S.ts ?? 1) + (tsT - (S.ts ?? 1)) * Math.min(1, rdt * 8);
  if (Math.abs(S.ts - tsT) < 0.01) S.ts = tsT;
  if (wantSlow !== !!S.slowWas) { S.slowWas = wantSlow; if (wantSlow) audio.slowIn?.(); else audio.slowOut?.(); }
  music.setRate(S.mode === 'ride' ? Math.round(S.ts * 50) / 50 : 1);
  if (audio.ctx) audio.setSlow((1 - S.ts) / 0.6);
  dt *= S.ts;
  S.t += dt;
  if (riding) players.forEach((p, i) => withPlayer(i, () => { S.ammo = Math.min(AMMO_MAX, (S.ammo ?? AMMO_MAX) + dt / AMMO_REFILL); if (fires[i] && !S.done) fireCannon(S); }));
  touch.fire = false;
  music.update(dt);
  if (riding) {
    // the music follows whoever is on the hottest streak
    const c = Math.max(...hs.map((h) => h.combo || 1));
    S.heat = Math.max((c - 1) / 7, (S.heat || 0) - dt * 0.035, S.zone ? Math.min(0.5, 0.1 * S.zone) : 0);
    music.setIntensity(S.heat, hs.some((h) => h.hypeOn > 0));
  } else music.setIntensity(1);
  MU.uHype.value += ((hs.some((h) => h.hypeOn > 0) ? 1 : 0) - MU.uHype.value) * Math.min(1, dt * 4);
  if (S.mode !== 'paused') {
    if (S.warp) { for (let i = 1; i < n; i++) withPlayer(i, () => { if (!(S.count > 0)) S.s += (S.v + S.boost) * dt; }); updateWarp(dt); }
    else if (arcade.tickCount(dt, inps.map((x) => x.tuck))) { /* held on the grid */ }
    else {
      S.levelTime += dt;
      for (let k = 0; k < 3 && !S.warp; k++) for (let i = 0; i < n; i++) withPlayer(i, () => { if (!S.done) step(dt / 3, inps[i]); });
      if (!S.warp) { stepRivals(dt); rivalCannons(dt); stepShots(dt); partyCheck(); }
    }
    arcade.orbStep(dt);
    updateNPCs(S.level, dt, S.t);
    if (riding) { const lead = hs.reduce((a, h) => ((h.v + h.boost) > (a.v + a.boost) && !h.done ? h : a), hs[0]); audio.setSpeed(lead.v + lead.boost, lead.air); }
  }
  const W = innerWidth, H = innerHeight, rects = layout(n, W, H);
  players.forEach((p, i) => { p.camera.aspect = rects[i].w / rects[i].h; });
  for (let i = n - 1; i >= 0; i--) withPlayer(i, () => poseRider(dt));
  rivals.forEach(poseRival);
  streaks.visible = false;
  const L = S.level;
  for (const m of L.mats) if (m.uniforms?.uTime) m.uniforms.uTime.value = S.t;
  for (const g of L.spinners) g.rot.rotation.z = g.th0 + g.w * S.t - Math.PI / 2;
  const pulse = 1 + BEAT.pulse * 0.35;
  for (const h of hs) for (const hp of h.edge?.hoops || []) hp.mesh.scale.setScalar(pulse);
  L.hoopMat.color.setHSL(0.5 + BEAT.pulse * 0.1, 1, 0.6 + BEAT.pulse * 0.3);
  updateCuts(dt);
  updateFX(dt);
  updateFiveFX(dt);
  // HUDs + minimaps
  const dots = [...hs.map((h, j) => ({ edge: h.edge, s: h.s, done: h.done, mapColor: P_COLORS[j], j })),
    ...rivals.filter((r) => !r.off).map((r) => ({ edge: r.edge, s: r.s, done: r.done, mapColor: hexCol(r.color) }))];
  players.forEach((p, i) => {
    p.hud.place(rects[i], H);
    for (const d of dots) d.me = d.j === i;
    p.hud.update(i === 0 ? S : p.st, dt, dots);
  });
  holo.root.visible = false;
  if (holo.expanded) holo.toggle(false);
  mapHint.hidden = true;
  input.endFrame();
  if (!draw) return;
  // the 4th quarter in a 3-player game: a slow orbit around the leader
  const ov = n === 3 ? rects[3] : null;
  ovLabel.hidden = !ov;
  const pr = renderer.getPixelRatio();
  const views = players.map((p, i) => ({ i, r: rects[i] }));
  if (ov) views.push({ i: -1, r: ov });
  for (const v of views) {
    const { r } = v;
    post.view(r, pr);
    const draw1 = () => {
      const px = r.h * pr / (2 * Math.tan(camera.fov * Math.PI / 360));
      particles.mat.uniforms.uPx.value = px; dust.material.uniforms.uPx.value = px;
      const cw = camWorld();
      for (const u of L.updaters) u(S.t, cw);
      peek(v.i >= 0 ? outs[v.i] : null, S, player.position);
      renderer.render(scene, camera);
    };
    if (v.i >= 0) withPlayer(v.i, draw1);
    else {
      let li = 0; hs.forEach((h, j) => { if (h.place < hs[li].place) li = j; });
      const lm = players[li].mesh;
      _ovT.set(Math.sin(S.t * 0.12) * 70, 45, Math.cos(S.t * 0.12) * 70);
      ovCam.position.copy(lm.position).add(_ovT); ovCam.lookAt(lm.position);
      ovCam.aspect = r.w / r.h; ovCam.updateProjectionMatrix();
      const was = camera; camera = ovCam; try { draw1(); } finally { camera = was; }
      ovLabel.textContent = `P${li + 1} LEADS`; ovLabel.style.color = P_COLORS[li];
    }
  }
  post.view(null, pr); post.damp = 0.97; post.final.uniforms.uVig.value = 0.2; post.finish(0, 0, S.t, false);
  if (S.mode === 'ride' && !window.__SS.noAdapt) perfTick(rdt);
}

// ---------------------------------------------------------------- loop
// The warning waits under the intro and comes before the start menu, every launch.
let warnGone = 0;
$('warn-ok').onclick = () => { if ($('warn').hidden) return; warnGone = performance.now(); audio.start(); if (!music.key) music.play('title'); show('title'); };

// Start-up runs in short slices with frames in between, so the studio intro keeps
// moving on top: build park 1, compile every shader in the background, wait for
// the rider model (or ~4 s), then start drawing. __SS.ready resolves at the end.
const clock = new THREE.Clock();
const breathe = () => new Promise((r) => { requestAnimationFrame(() => setTimeout(r, 0)); setTimeout(r, 120); });
const atMost = (p, ms) => Promise.race([Promise.resolve(p).catch((e) => console.warn('start-up step skipped', e)), new Promise((r) => setTimeout(r, ms))]);
// A program's first use blocks the page until the graphics driver has compiled it
// (seconds in total on Windows), so ask for all of them up front and wait politely.
function compileAll() {
  const extra = new THREE.Scene();
  for (const m of [post.bright, post.blur, post.final, post.lum]) extra.add(new THREE.Mesh(post.quad._mesh.geometry, m));   // same geometry the passes draw with, or three compiles them again
  return atMost(Promise.all([renderer.compileAsync(scene, camera), renderer.compileAsync(holo.root, camera), renderer.compileAsync(extra, camera)]), 9000);
}
// Then draw everything once, a few objects at a time into a tiny buffer, so no
// single frame has to hand the whole park to the graphics card.
async function drawInSlices() {
  const rt = new THREE.WebGLRenderTarget(32, 32, { type: THREE.HalfFloatType }), objs = [];
  scene.traverseVisible((o) => { if (o.isMesh || o.isPoints || o.isLine || o.isSprite) objs.push([o, o.layers.mask, o.frustumCulled]); });
  for (const [o] of objs) o.layers.mask = 0;
  try {
    for (let i = 0; i < objs.length;) {
      const from = i, t0 = performance.now();
      while (i < objs.length && i - from < 60 && performance.now() - t0 < 10) {
        const batch = objs.slice(i, i += 6);
        for (const [o, m] of batch) { o.layers.mask = m; o.frustumCulled = false; }
        renderer.setRenderTarget(rt); renderer.render(scene, camera);
        for (const [o, , f] of batch) { o.layers.mask = 0; o.frustumCulled = f; }
      }
      renderer.setRenderTarget(null);
      await breathe();
    }
  } finally {
    for (const [o, m, f] of objs) { o.layers.mask = m; o.frustumCulled = f; }
    renderer.setRenderTarget(null); rt.dispose();
  }
}
async function begin() {
  const sky = warmSky();
  window.__boot?.set(0.4); await breathe();
  const first = park.levels.find((l) => l.id === 1);
  addRideFeatures(first); await breathe();
  addCrossings(first); await breathe();
  await atMost(sky, 3000);
  getLevel(1); window.__boot?.set(0.55); await breathe();
  enterLevel(1);
  startEdge(S.level.edges[0]);
  show('warn'); $('warn-ok').focus({ preventScroll: true });
  window.__boot?.set(0.65); await breathe();
  await compileAll();
  window.__boot?.set(0.85);
  await atMost(riderReady, 4000);
  await compileAll();                  // the rider brings a few materials of its own
  window.__boot?.set(0.92);
  await drawInSlices().catch((e) => console.warn('start-up step skipped', e));
  window.__boot?.set(0.97);
  clock.getDelta();
  // while the intro still covers the page, leave the graphics card to it: a few frames to settle, then none
  let under = 0;
  renderer.setAnimationLoop(() => {
    const covered = !!window.__boot && !window.__boot.done;
    if (!covered && under) { under = 0; perf.ema = 1 / 60; perf.t = 0; }
    frame(Math.min(clock.getDelta(), 1 / 20), !covered || under++ < 3);
  });
  await breathe(); await breathe();
  window.__boot?.ready();
}
const ready = begin();
function frame(dt, draw) {
  if (gauntlet?.on) { gauntlet.frame(dt, draw); return; }
  const rdt = dt;
  pads.poll();
  readXR(dt);
  const inMenu = menus.update(dt);
  if (pads.hit(9) || pads.hit(16)) {
    if (S.mode === 'ride' && !holo.expanded) pause(true);
    else if (S.mode === 'paused' && !$('pause').hidden) pause(false);
    else if (!$('warn').hidden) $('warn-ok').click();
    else if (S.mode === 'title' && !$('title').hidden) startRide(1);
  }
  if ($('party').hidden && (input.take('Escape') || input.take('KeyP'))) { if (holo.expanded) holo.toggle(false); else if (!$('warn').hidden) $('warn-ok').click(); else if (!$('controls').hidden || !$('help').hidden || !$('credits').hidden) menus.back(); else pause(S.mode === 'ride'); }
  if (S.mode === 'ride' && !inMenu && pads.actHit('camera')) { save.settings.view = nextView(save.settings.view); persist(); }
  if (S.mode === 'ride' && holo.expanded && pads.hit(1)) holo.toggle(false);
  if (input.take('KeyC') && S.mode !== 'title') { save.settings.view = nextView(save.settings.view); persist(); }
  const mapOK = S.mode === 'ride' && !S.auto && split === 1;
  if (!mapOK && holo.expanded) holo.toggle(false);
  if ((input.take('KeyM') || input.take('Tab') || (input.xr.map && !S.xrMapWas) || (!inMenu && pads.actHit('map'))) && mapOK) toggleMap();
  S.xrMapWas = input.xr.map;
  if (!$('party').hidden) lobbyTick();
  else if (input.take('Enter') && $('warn').hidden && performance.now() - warnGone > 400 && S.mode === 'title') startRide(1);   // the Enter that closed the warning must not also start a ride
  if (split > 1) { splitFrame(dt, rdt, draw); return; }

  let inp = S.auto ? { steer: Math.sin(S.t * 0.6) * 0.5, tuck: 0, brake: 0, hype: 0 } : input.read();
  if (holo.expanded) {
    // map open: the ride holds still and steering spins the globe
    holo.rotate(-inp.steer * dt * 2.2, (inp.brake - inp.tuck + (input.xr.tilt || 0)) * dt * 1.2);
    inp = { steer: 0, tuck: 0, brake: 0, hype: 0 };
  }
  S.steer = inp.steer;
  // ---- slow motion: hold to slow the world (and the music) down; the meter
  // drains in ~3.5 s and refills slowly, and everyone slows, so races stay fair
  const riding = S.mode === 'ride' && !S.auto && !holo.expanded;
  const wantSlow = !!(riding && inp.slow && (S.slowM ?? 1) > 0.03 && !S.warp);
  S.slowM = Math.max(0, Math.min(1, (S.slowM ?? 1) + (wantSlow ? -rdt / 3.5 : riding ? rdt / 25 : 0)));
  const vrNow = renderer.xr.isPresenting;
  fiveSlow = Math.max(0, fiveSlow - rdt);
  const tsT = fiveSlow > 0 && riding ? 0.3 : wantSlow ? (vrNow ? 0.6 : 0.4) : 1;
  if (fiveSlow <= 0 && S.fiveSlowWas) audio.slowOut?.();
  S.fiveSlowWas = fiveSlow > 0;
  S.ts = (S.ts ?? 1) + (tsT - (S.ts ?? 1)) * Math.min(1, rdt * (vrNow ? 4 : 8));
  if (Math.abs(S.ts - tsT) < 0.01) S.ts = tsT;
  if (wantSlow !== !!S.slowWas) { S.slowWas = wantSlow; if (wantSlow) audio.slowIn?.(); else audio.slowOut?.(); }
  music.setRate(S.mode === 'ride' ? Math.round(S.ts * 50) / 50 : 1);
  if (audio.ctx) audio.setSlow((1 - S.ts) / 0.6);
  dt *= S.ts;
  S.t += dt;
  // ---- water cannon
  if (riding) {
    S.ammo = Math.min(AMMO_MAX, (S.ammo ?? AMMO_MAX) + dt / AMMO_REFILL);
    if (input.take('KeyF') || (!inMenu && pads.actHit('cannon')) || touch.fire || (input.xr.cannon && !S.xrCannonWas)) fireCannon(S);
  }
  touch.fire = false;
  music.update(dt);
  // music heat: follows the combo up at once, cools off slowly, so layers
  // don't drop out on a quiet stretch
  if (S.mode === 'ride' && !S.auto) {
    S.heat = Math.max((S.combo - 1) / 7, (S.heat || 0) - dt * 0.035, S.zone ? Math.min(0.5, 0.1 * S.zone) : 0);
    music.setIntensity(S.heat, S.hypeOn > 0);
  } else music.setIntensity(1);
  MU.uHype.value += ((S.hypeOn > 0 ? 1 : 0) - MU.uHype.value) * Math.min(1, dt * 4);
  if (S.mode !== 'paused' && !holo.expanded) {
    if (S.warp) updateWarp(dt);
    else if (arcade.tickCount(dt, [inp.tuck])) { /* held on the grid */ }
    else {
      const n = 3;
      for (let i = 0; i < n; i++) { step(dt / n, inp); if (S.warp) break; }
      if (!S.warp) { stepRivals(dt); if (!S.auto) { rivalCannons(dt); stepShots(dt); } }
    }
    arcade.orbStep(dt);
    updateNPCs(S.level, dt, S.t);
    if (!S.auto) audio.setSpeed(S.v + S.boost, S.air);
  }
  poseRider(dt);
  rivals.forEach(poseRival);
  updateStreaks(dt);
  const L = S.level;
  for (const m of L.mats) if (m.uniforms?.uTime) m.uniforms.uTime.value = S.t;
  for (const g of L.spinners) g.rot.rotation.z = g.th0 + g.w * S.t - Math.PI / 2;
  const pulse = 1 + BEAT.pulse * 0.35;
  for (const h of S.edge.hoops || []) h.mesh.scale.setScalar(pulse);
  L.hoopMat.color.setHSL(0.5 + BEAT.pulse * 0.1, 1, 0.6 + BEAT.pulse * 0.3);
  const cw = camWorld();
  for (const u of L.updaters) u(S.t, cw);
  updateCuts(dt);
  updateFX(dt);
  updateFiveFX(dt);
  hud.update(S, dt, rivals);
  arcade.coachTick(rdt);
  if (lapFade > 0 && !S.warp) { lapFade = Math.max(0, lapFade - rdt * 1.8); fade.material.opacity = lapFade * 0.9; }
  recap.objective(S, objectiveInfo());
  hud.live(!S.auto ? liveText(S) : '');
  holo.root.visible = !S.auto && S.mode !== 'title';
  holo.compact = menus.device === 'touch';
  holo.attach(camera, rig, renderer.xr.isPresenting);
  holo.update(dt, S, rivals, camera);
  meters();
  mapHint.hidden = !holo.expanded;
  $('hud').classList.toggle('mapopen', holo.expanded);
  input.endFrame();
  if (draw) {
    const vel = S.v + S.boost + S.draft;
    peek(renderer.xr.isPresenting ? null : outs[0], S, player.position);
    post.damp = save.settings.view === 'first' ? 0.97 : null; post.final.uniforms.uVig.value = post.damp || CALM.on ? 1.1 : 0.4;   // first person: walls are closest, so the rim is calmed the most
    post.render((1 - 0.8 * Math.min(1, outs[0].k)) * Math.min(0.85, Math.max(0, (vel - 45) / 40) + (S.hypeOn > 0 ? 0.15 : 0)), flash, S.t);
    holo.render(renderer);
    if ((S.mode === 'ride' || S.mode === 'title') && !(window.__boot && !window.__boot.done) && !window.__SS.noAdapt) perfTick(rdt);
  }
}

// ammo pips + slow-mo meter (DOM, touch buttons)
const meterEl = { ammo: null, slow: null };
function meters() {
  if (!meterEl.ammo) { meterEl.ammo = $('ammo'); meterEl.slow = $('slowfill'); }
  const a = Math.floor(S.ammo ?? AMMO_MAX), sm = S.slowM ?? 1;
  if (meterEl.a !== a) { meterEl.a = a; meterEl.ammo.innerHTML = '<i></i>'.repeat(a) + '<i class="e"></i>'.repeat(AMMO_MAX - a); const t = $('tb-ammo'); if (t) t.textContent = a; }
  const sq = Math.round(sm * 50) / 50;
  if (meterEl.s !== sq) { meterEl.s = sq; meterEl.slow.style.width = `${sq * 100}%`; $('hud').style.setProperty('--slow', sq); }
  $('hud').classList.toggle('slowing', (S.ts ?? 1) < 0.95);
}

function perfTick(dt, fx = post) {
  if (renderer.xr.isPresenting) return;
  perf.ema += (dt - perf.ema) * 0.05;
  perf.t += dt; perf.hold = Math.max(0, perf.hold - dt);
  if (perf.t < 1.2) return;
  perf.t = 0;
  let pr = perf.pr;
  // cheapest first: smoother edges cost the most and show the least, so 4x drops to 2x, then resolution, then edges off, then bloom
  if (perf.ema > 1 / 48 && fx.rtScene.samples > 2) { fx.setSamples(2); perf.hold = 20; perf.good = 0; }
  else if (perf.ema > 1 / 48 && pr > perf.min) { pr = Math.max(perf.min, pr - 0.15); perf.hold = 20; perf.good = 0; }
  else if (perf.ema > 1 / 48 && fx.rtScene.samples) fx.setSamples(0);
  else if (perf.ema > 1 / 48 && (perf.slowAtMin += 1.2) > 6 && fx.enabled) fx.enabled = false; // last resort: bloom off
  else if (perf.ema < 1 / 57) { perf.good += 1.2; if (perf.good > 6 && !perf.hold && pr < perf.max) { pr = Math.min(perf.max, pr + 0.1); perf.good = 0; } }
  if (pr !== perf.pr) { perf.pr = pr; renderer.setPixelRatio(pr); renderer.setSize(innerWidth, innerHeight); fx.setSize(); }
}

// Through a fork, slides overlap each other for a while. Only the one you're
// taking is drawn across that stretch; the others start at their doors.
function updateCuts(dt) {
  const L = S.level, e = S.edge, k = Math.min(1, dt * 7);
  for (const x of L.allEdges) { x._ca = x.cutOut; x._cb = x.cutIn; }
  const ahead = L.nodes[e.to];
  if (split === 1 && ahead && !ahead.to && S.options) {
    for (const x of L.allEdges) if (x.to === e.to && x !== e) x._cb = x.overlapIn;
    S.options.forEach((o, i) => { if (i !== S.choice) o.edge._ca = o.edge.overlapOut; });
  }
  if (split === 1 && e.from && S.s < e.overlapOut + 40) {
    for (const i of L.out[e.from]) { const x = L.edges[i]; if (x !== e) x._ca = x.overlapOut; }
    for (const x of L.allEdges) if (x.to === e.from && x !== S.prevEdge) x._cb = x.overlapIn;
  }
  for (const x of L.allEdges) {
    const u = x.mats[0].uniforms;
    u.uCutA.value += (x._ca - u.uCutA.value) * k; u.uCutB.value += (x._cb - u.uCutB.value) * k;
  }
}

// fireworks beside the track ahead: n shells
function celebrate(n) {
  if (CALM.on) n = Math.min(1, n - 1);
  const e = S.edge, L = S.level;
  for (let i = 0; i < n; i++) {
    sampleFrame(e.path, Math.min(e.path.len, S.s + 90 + Math.random() * 220), fr);
    const a = Math.random() * Math.PI * 2, d = 45 + Math.random() * 90;
    _pp.copy(fr.pos).addScaledVector(fr.right, Math.cos(a) * d).addScaledVector(fr.up, Math.sin(a) * d);
    const cols = [L.pal.alt, L.pal.c3, L.pal.color, '#ffffff', '#ffd05e', '#ff6fd0'];
    fireworks.launch(_pp, cols[Math.floor(Math.random() * 6)], cols[Math.floor(Math.random() * 6)], 35 + Math.random() * 45);
  }
}

function updateFX(dt) {
  const vel = S.v + S.boost + S.draft;
  const px = renderer.getDrawingBufferSize(_sz).y / (2 * Math.tan(camera.fov * Math.PI / 360));
  particles.mat.uniforms.uPx.value = px;
  dust.material.uniforms.uPx.value = px; dust.material.uniforms.uTime.value = S.t;
  S.level.sky.userData.stars.material.uniforms.uPx.value = Math.max(1, renderer.getPixelRatio());
  RIDER.uRider.value.copy(player.position);
  RIDER.uSpeed.value = vel;
  flash = Math.max(0, flash - dt * 1.4);
  // frame of the rider for spray and bursts
  FWD.set(0, 0, -1).applyQuaternion(player.quaternion);
  UPV.set(0, 1, 0).applyQuaternion(player.quaternion);
  RGT.set(1, 0, 0).applyQuaternion(player.quaternion);
  // wakes: tell each slide's water where the riders on it are
  for (const x of S.level.allEdges) for (const w of x.mats[2].uniforms.uWake.value) w.x = -1e9;
  {
    let k = 0;
    const wake = (o) => { if (k < 4 && o.edge?.mats && !o.done && !o.air) o.edge.mats[2].uniforms.uWake.value[k++].set(o.s, o.th); };
    if (!S.warp) humans().forEach(wake);
    rivals.forEach((r) => { if (!r.off) wake(r); });
  }
  if (split > 1) { for (let i = 1; i < players.length; i++) withPlayer(i, () => { if (!S.done) spray(dt); }); }
  spray(dt);
  if (S.mode !== 'paused') particles.update(dt);
  fireworks.update(dt, px);
  {
    const fo = ffOwner < players.length ? ffOwner : 0;
    withPlayer(fo, () => {
      ffx.update(S.mode === 'paused' ? 0 : dt, S.ff ? Math.min(1, S.ff.t / S.ff.D) : 1, player.position, particles, S.edge.funnel);
      flyby.update(S.mode === 'paused' ? 0 : dt, S.t, S.ff ? Math.min(1, S.ff.t / S.ff.D) : null);
    });
  }
  // fireworks on the downbeat when the track is going off
  if (BEAT.bar !== lastBar) {
    lastBar = BEAT.bar;
    if (S.mode !== 'paused' && !S.warp && BEAT.energy > 0.5) celebrate(BEAT.energy > 0.75 || S.hypeOn > 0 ? 2 : 1);
  }
}
// water thrown up by the current rider
function spray(dt) {
  const vel = S.v + S.boost + S.draft;
  const cine = fiveLook.who === cur && fiveLook.k > 0.3; // keep spray off the lens in the high-five shot
  if (S.mode !== 'paused' && !S.air && !S.warp && !S.done && !cine) {
    // bow splash thrown forward and out, and a fine mist that hangs behind
    const bn = Math.round(Math.min(1, vel / 40) * (2 + (S.boost > 4 ? 3 : 0)));
    _pg.copy(UPV).multiplyScalar(-16);
    for (let i = 0; i < bn; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      _pp.copy(player.position).addScaledVector(FWD, 1.0 + Math.random() * 0.4).addScaledVector(RGT, side * Math.random() * 0.6).addScaledVector(UPV, 0.1);
      _pv.copy(FWD).multiplyScalar(vel * (0.9 + Math.random() * 0.15)).addScaledVector(RGT, side * (3 + Math.random() * 5)).addScaledVector(UPV, 1.5 + Math.random() * 3.5);
      particles.emit(_pp, _pv, SPRAY, 0.12 + Math.random() * 0.22, 0.25 + Math.random() * 0.35, _pg);
    }
    if (Math.random() < Math.min(1, vel / 45)) {
      _pp.copy(player.position).addScaledVector(FWD, -1.5).addScaledVector(UPV, 0.5 + Math.random() * 0.6).addScaledVector(RGT, (Math.random() - 0.5) * 1.6);
      _pv.copy(FWD).multiplyScalar(vel * 0.25).addScaledVector(UPV, 0.8);
      particles.emit(_pp, _pv, MIST, 1.3 + Math.random() * 1.2, 0.7 + Math.random() * 0.6);
    }
    // rooster tail and side spray, heavier when carving or boosting
    const carve = Math.min(1, Math.abs(S.om) * 0.8), n = Math.round((2 + carve * 6 + (S.boost > 4 ? 4 : 0) + (S.hypeOn > 0 ? 2 : 0)) * Math.min(1, vel / 30));
    _pg.copy(UPV).multiplyScalar(-14);
    for (let i = 0; i < n; i++) {
      const side = Math.random() < 0.5 ? -1 : 1;
      _pp.copy(player.position).addScaledVector(RGT, side * (0.7 + Math.random() * 0.5)).addScaledVector(FWD, -0.6 - Math.random() * 0.8).addScaledVector(UPV, 0.15);
      _pv.copy(FWD).multiplyScalar(vel * (0.45 + Math.random() * 0.25)).addScaledVector(UPV, 2 + Math.random() * (5 + carve * 6)).addScaledVector(RGT, side * (1.5 + Math.random() * 4) - Math.sign(S.om) * carve * 5);
      particles.emit(_pp, _pv, S.hypeOn > 0 ? _hc.setHSL(Math.random(), 1, 0.7) : SPRAY, 0.16 + Math.random() * 0.3, 0.35 + Math.random() * 0.5, _pg);
    }
  }
}
const _sz = new THREE.Vector2(), _hc = new THREE.Color();
const MIST = new THREE.Color(0.1, 0.14, 0.16);

const _cw = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
function camWorld() { camera.getWorldPosition(_cw.position); camera.getWorldQuaternion(_cw.quaternion); return _cw; }

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  post.setSize();
});

// test hook: run the ride headless for N seconds
function sim(sec, auto = true) {
  S.auto = auto; const log = [];
  for (let t = 0; t < sec; t += 1 / 60) {
    S.t += 1 / 60;
    const before = S.edge;
    if (S.warp) updateWarp(1 / 60); else { step(1 / 60, { steer: 0, tuck: 0, brake: 0, hype: 0 }); if (!S.warp) stepRivals(1 / 60); }
    if (S.edge !== before) log.push(`${S.level.data.id}:${S.edge.data.name}:p${S.place}`);
    if (!isFinite(S.s) || !isFinite(S.th)) return { error: 'NaN', log };
  }
  return { log };
}
window.__SS = { ready, MU, outs, arcade, BEAT, THREE, xr, sim, frame, step: (dt, inp) => { S.count = 0; if (!S.warp) arcade.orbStep(dt); if (S.warp) updateWarp(dt); else { step(dt, inp); if (!S.warp) stepRivals(dt); } }, recap, objectiveInfo, hud: () => hud, partyCheck, humans, pads, menus, touch, perf, input, post, particles, fireworks, celebrate, stopLoop: () => renderer.setAnimationLoop(null), S, players, startParty, addRideFeatures, fiveLook: () => fiveLook, endParty, openParty, lobby, layout, save, park, enterLevel, startRide, startEdge, levels, renderer, scene, camera, rivals, music };

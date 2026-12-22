// The race layer on top of the slide physics:
//   beat pump   tap tuck on the beat for a surge; chains build up to x8
//   start       3-2-1 on the grid, GO lands on a beat; tuck on GO = rocket start
//   laps        two laps per race, so you can take a different route each time
//   rivals      three named racers with their own habits, plus a difficulty
//   powers      orbs on the tube: shield, magnet, wave, rocket (cannon button)
//   coach       first-ride prompts that tick off as you do each thing
// main.js owns the ride sim and calls in through the hooks returned here.
import * as THREE from 'three';
import { sampleFrame, newFrame, surfaceOffset, R } from './track.js';

export const LAPS = 2;
const wrap = (a) => a - Math.PI * 2 * Math.floor((a + Math.PI) / (Math.PI * 2));

// ------------------------------------------------------------------ tuning
export const DIFFS = {
  chill: { label: 'Chill', pace: 0.9, surge: 3, aim: 0.35, rubberUp: 1.04, rubberDown: 0.84 },
  race: { label: 'Race', pace: 1.03, surge: 6, aim: 0.65, rubberUp: 1.09, rubberDown: 0.9 },
  pro: { label: 'Pro', pace: 1.14, surge: 8, aim: 0.95, rubberUp: 1.12, rubberDown: 0.97 },
};
const PUMP_WINDOW = 0.22;     // fraction of a beat either side
export const PUMP_MAX = 8;
export const MAX_PACE = 50;   // m/s: no slide's target pace is above this

export const POWERS = {
  shield: { name: 'SHIELD', color: '#7ff6ff', secs: 9, icon: '<path d="M12 2l8 3v6c0 5-3.4 9-8 11-4.600-2-8-6-8-11V5z"/>' },
  magnet: { name: 'MAGNET', color: '#ff9bd4', secs: 7, icon: '<path d="M4 3h5v9a3 3 0 006 0V3h5v9a8 8 0 01-16 0z"/>' },
  wave: { name: 'WAVE', color: '#59a8ff', secs: 0, icon: '<path d="M2 17c3 0 4-9 10-9 4 0 5 3 5 5-1-1-4-1-4 1 0 3 5 3 9 3v4H2z"/>' },
  rocket: { name: 'ROCKET', color: '#ffb347', secs: 3.2, icon: '<path d="M12 1c4 3 5 7 5 11l3 4-4 1-1 2H9l-1-2-4-1 3-4c0-4 1-8 5-11zm0 7a2 2 0 100 4 2 2 0 000-4zM10 20h4l-2 4z"/>' },
};
// what you get depends on how far back you are: [1st, 2nd, 3rd, 4th+]
const ODDS = { shield: [5, 3, 2, 1], magnet: [4, 3, 2, 1], wave: [0, 2, 3, 4], rocket: [1, 2, 3, 4] };
export function rollPower(place, rnd = Math.random) {
  const i = Math.max(0, Math.min(3, (place || 1) - 1)), k = Object.keys(ODDS);
  let t = rnd() * k.reduce((a, n) => a + ODDS[n][i], 0);
  for (const n of k) if ((t -= ODDS[n][i]) < 0) return n;
  return 'shield';
}
export const powerIcon = (k) => `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${POWERS[k].icon}</svg>`;

export function createArcade(C) {
  const { S, rivals, scene, audio, music, BEAT, save } = C;
  const diff = () => DIFFS[save.settings.difficulty] || DIFFS.race;
  const laps = () => (S.zone ? 1 : LAPS);
  const racing = () => !S.auto && !S.zone;

  // ---------------------------------------------------------------- beat pump
  // called every sim step on the tube with this step's input
  function pump(inp, dt) {
    const on = inp.tuck > 0.5, was = S.tuckWas; S.tuckWas = on;
    S.pumpT = (S.pumpT ?? 9) + dt;
    const spb = 60 / (BEAT.bpm || 120);
    if (S.pumpN && S.pumpT > spb * 4.5) S.pumpN = 0;
    if (S.auto || !on || was || S.ko > 0 || S.pumpT < spb * 0.5) return;
    if (music.beatError() > PUMP_WINDOW) { S.pumpN = 0; S.pumpT = spb; S.pumpMiss = 0.35; return; }
    S.pumpT = 0; S.pumpN = Math.min(PUMP_MAX, (S.pumpN || 0) + 1);
    const n = S.pumpN;
    S.boost = Math.min(Math.max(S.boost, 24), S.boost + 1.5 + 0.17 * n);
    S.flow = Math.min(1, (S.flow ?? 1) + 0.006 + 0.001 * n);
    S.pumpFx = 1;
    C.addScore(5 * n, 'skill'); C.keepCombo(n >= 4 ? 0.12 : 0.05, 0.008);
    C.stat('pumps'); if (S.stats) S.stats.bestPump = Math.max(S.stats.bestPump || 0, n);
    audio.pump(n);
    C.rumble(0.15 + 0.04 * n, 0.1, 55);
    if (n === PUMP_MAX && S.pumpPeak !== true) { S.pumpPeak = true; C.hud().pop('PERFECT RHYTHM!', '#9fffb0'); C.bumpHype(0.12); }
    if (n < 3) S.pumpPeak = false;
  }

  // the timing ring: closes on your tube as the beat lands
  const ringGeo = new THREE.TorusGeometry(1.55, 0.06, 6, 56);
  function pumpRing(o, mesh, dt, show) {
    let r = mesh.userData.pumpRing;
    if (!r) {
      r = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x9fffb0, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      r.rotation.x = Math.PI / 2; r.position.y = 0.25; r.frustumCulled = false; mesh.add(r); mesh.userData.pumpRing = r;
    }
    o.pumpFx = Math.max(0, (o.pumpFx || 0) - dt * 4); o.pumpMiss = Math.max(0, (o.pumpMiss || 0) - dt);
    r.visible = show;
    if (!show) return;
    const n = o.pumpN || 0, ph = BEAT.phase || 0;
    r.scale.setScalar(1 + (1 - ph) * 0.95 + o.pumpFx * 0.5);
    const near = Math.min(ph, 1 - ph) < PUMP_WINDOW;
    r.material.opacity = Math.min(1, (0.42 + 0.07 * n) * (0.25 + 0.75 * ph) + (near ? 0.25 : 0) + o.pumpFx);
    if (o.pumpMiss > 0) r.material.color.setRGB(1, 0.3, 0.3);
    else r.material.color.setRGB(0.5 + 0.06 * n + o.pumpFx, 1 + o.pumpFx, 0.7 - 0.05 * n + o.pumpFx);
  }

  // ---------------------------------------------------------------- the start
  function startCount() {
    if (S.auto || C.inVR() === undefined) return;
    S.count = 3.4; S.countShown = 4; S.countT = 0; S.launchTap = null; S.tuckHeld = false;
  }
  // returns true while the grid is held
  function tickCount(dt, tucks) {
    if (!(S.count > 0)) return false;
    S.count -= dt; S.countT += dt;
    // stretch the last moment so GO lands on a beat
    if (S.count <= 0 && BEAT.bpm && S.countT < 4.4 && music.beatError() > 0.1) S.count = 1e-4;
    const n = Math.ceil(S.count / 0.8);
    if (S.count > 0.01 && n <= 3 && n < S.countShown) { S.countShown = n; C.each((h) => h.count(String(n))); audio.count(false); }
    // tuck pressed in the last moment = rocket start; sitting on it is too early
    C.humans().forEach((h, i) => {
      const on = tucks[i] > 0.5;
      if (on && !h.tuckHeld) h.launchTap = S.count;
      if (!on) h.launchTap = null;
      h.tuckHeld = on;
    });
    if (S.count > 0) return true;
    S.count = 0;
    for (const o of C.humans()) o.v = 16;
    for (const r of rivals) r.v = 16;
    C.each((h, i) => {
      h.count('GO!');
      const o = C.humans()[i]; o.goT = 0.3;
      if (o.launchTap != null && o.launchTap < 0.55) rocketStart(o, i);
      else if (o.launchTap != null) h.feed('TOO EARLY: tuck right on GO', '#ff9a8a');
    });
    audio.count(true);
    for (const r of rivals) r.boost = 2 + Math.random() * diff().surge;
    C.celebrate(3);
    return false;
  }
  function rocketStart(o, i) {
    o.goT = 0; o.boost = 15;
    C.withPlayer(i, () => { const h = C.hud(); setTimeout(() => h.pop('ROCKET START!', '#ffb347'), 650); C.addScore(200, 'skill'); C.rumble(0.8, 0.6, 260); C.burst(['#ffb347', '#ffe27a', '#ffffff'], 90, 13); });
  }
  // a tap just after GO still counts
  function lateStart(inp, dt) {
    if (!(S.goT > 0)) return;
    S.goT -= dt;
    if (inp.tuck > 0.5 && !S.tuckHeld) rocketStart(S, C.cur());
    S.tuckHeld = inp.tuck > 0.5;
  }

  // ---------------------------------------------------------------- rivals
  function resetRivals() {
    for (const r of rivals) {
      r.boost = 0; r.lap = 1; r.power = null; r.shieldT = 0; r.rocketT = 0; r.magnetT = 0; r.surgeT = 3 + Math.random() * 4; r.place = 0; r.checked = null;
    }
    S.feedCd = 0; S.lastOrder = null;
  }
  // extra speed on top of the pace: surges, rockets, start boosts
  function rivalDrive(r, dt) {
    const d = diff();
    r.boost = (r.boost || 0) * Math.exp(-dt * 0.6);
    r.surgeT = (r.surgeT ?? 4) - dt;
    if (r.surgeT <= 0 && r.edge.kind !== 'entry') {
      r.surgeT = (r.style === 'speed' ? 4 : 6.5) + Math.random() * 4;
      r.boost += d.surge * (r.style === 'speed' ? 1.25 : 0.9);
    }
    if (r.rocketT > 0) { r.rocketT -= dt; r.boost = Math.max(r.boost, 20); }
    if (r.shieldT > 0) r.shieldT -= dt;
    if (r.power) { r.useT -= dt; if (r.useT <= 0 && !(r.ko > 0)) useRival(r); }
    // spinners catch them out sometimes, more often on Chill
    for (const g of r.edge.gates || []) {
      if (g.s < r.s - 3 || g.s > r.s) continue;
      if (r.checked === g) break;
      r.checked = g;
      if (!(r.rocketT > 0) && Math.random() > 0.55 + 0.45 * d.aim) { r.v *= 0.55; r.boost = 0; r.wobA = 0.4; }
      break;
    }
    return r.boost;
  }
  // racers know the quick way out; how reliably depends on difficulty, and
  // Blitz likes a detour. A wrong turn is only ever a small one.
  function rivalRoute(L, opts, r) {
    const cost = (i) => L.edges[i].path.len + (L.exitDist?.[L.edges[i].to] ?? 0);
    const by = [...opts].sort((a, b) => cost(a) - cost(b));
    if (Math.random() < 0.55 + 0.4 * diff().aim - (r.style === 'trouble' ? 0.12 : 0)) return by[0];
    const near = by.filter((i) => cost(i) - cost(by[0]) < 700);
    return near[Math.floor(Math.random() * near.length)];
  }
  const rivalPace = (r, gap) => diff().pace * r.skill * (gap > 90 ? diff().rubberUp : gap < -140 ? diff().rubberDown : 1) * (r.lap >= laps() && r.style === 'speed' && racing() ? 1.02 : 1);

  // "Nova is 1.2 s ahead" and overtakes, one quiet line under your place
  function feedTick(dt, prog) {
    if (!racing() || C.split() > 1 || S.recap) return;
    S.feedCd = (S.feedCd || 0) - dt;
    const order = rivals.filter((r) => !r.off).map((r) => ({ r, p: prog(r) })).sort((a, b) => a.p - b.p);
    const my = prog(null), ahead = order.filter((x) => x.p < my), was = S.lastOrder;
    const set = new Set(ahead.map((x) => x.r));
    if (was && S.levelTime > 2.5) {
      for (const x of order) {
        if (x.r.done || set.has(x.r) === was.has(x.r) || (x.r.saidT ?? -9) > S.levelTime - 5) continue;
        x.r.saidT = S.levelTime;
        const place = ahead.length + 1;
        if (set.has(x.r)) { C.hud().feed(`${x.r.name} TOOK ${place - 1 === 1 ? '1ST' : 'THE SPOT'}`, C.hex(x.r.color)); S.feedCd = 1.8; }
        else { C.hud().feed(place === 1 ? `YOU TAKE THE LEAD!` : `PASSED ${x.r.name}!`, place === 1 ? '#ffd05e' : '#9fffb0'); S.feedCd = 1.8; C.addScore(place === 1 ? 150 : 75, 'rivals'); audio.pad(); }
      }
    }
    S.lastOrder = set;
    if (S.feedCd > 0) return;
    S.feedCd = 0.35;
    const v = Math.max(25, S.v + S.boost), near = ahead.length ? ahead[ahead.length - 1] : order[0];
    if (!near || near.r.done) { C.hud().feed('', ''); return; }
    const g = Math.abs(near.p - my) / v;
    C.hud().feed(g > 30 ? '' : `${near.r.name} ${ahead.length ? '+' : '−'}${g.toFixed(1)}s`, C.hex(near.r.color), true);
  }

  // ---------------------------------------------------------------- powers
  const orbGeo = new THREE.IcosahedronGeometry(1.05, 1), coreGeo = new THREE.OctahedronGeometry(0.5, 0);
  const _f = newFrame(), _o = new THREE.Vector3();
  function orbsFor(level) {
    if (level.powerOrbs) return level.powerOrbs;
    const list = [];
    const shell = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } },
      vertexShader: 'varying vec3 vN, vV; void main(){ vec4 m=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-m.xyz); gl_Position=projectionMatrix*m; }',
      fragmentShader: 'uniform float uT; varying vec3 vN, vV; void main(){ float f=pow(max(1. - abs(dot(normalize(vN),vV)), 0.),1.6); vec3 c=.55+.45*cos(6.283*(vec3(0.,.33,.67)+f*.9+uT*.35)); gl_FragColor=vec4(c*(f*1.5+.18),1.); }',
    });
    const core = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.4, 1.1) });
    const mk = (edge, s, th) => {
      sampleFrame(edge.path, s, _f); surfaceOffset(_f, th, R - 1.5, _o);
      const g = new THREE.Group(); g.add(new THREE.Mesh(orbGeo, shell), new THREE.Mesh(coreGeo, core));
      g.position.copy(_f.pos).add(_o); level.group.add(g);
      list.push({ edge, s, th, mesh: g, cool: 0 });
    };
    let seed = 7;
    for (const e of level.edges) {
      const len = e.path.len, n = Math.max(1, Math.round(len / 420));
      for (let i = 0; i < n; i++) {
        let s = len * (i + 0.45) / n;
        if (e.air && s > e.air[0] - 45 && s < e.air[1] + 25) s = e.air[1] + 45;
        // clear of spinners
        for (const g of e.gates || []) if (Math.abs(g.s - s) < 24) s = g.s + 28;
        if (s < 40 || s > len - 60) continue;
        seed = (seed * 16807) % 2147483647;
        const c = (seed / 2147483647 - 0.5) * 1.2;
        mk(e, s, c - 0.62); mk(e, s, c + 0.62);
      }
    }
    level.powerOrbs = list; level.orbMat = shell;
    return list;
  }
  function take(o, orb) { orb.cool = 5; orb.mesh.visible = false; }
  function orbStep(dt) {
    const L = S.level; if (!L) return;
    const list = orbsFor(L);
    L.orbMat.uniforms.uT.value = S.t;
    for (const orb of list) {
      if (orb.cool > 0) { orb.cool -= dt; if (orb.cool <= 0) orb.mesh.visible = true; continue; }
      orb.mesh.rotation.y = S.t * 1.7; orb.mesh.rotation.x = S.t * 1.1; orb.mesh.scale.setScalar(1 + 0.16 * (BEAT.pulse || 0));
      if (S.auto) continue;
      let got = false;
      C.players.forEach((p, i) => {
        if (got) return;
        const o = i === C.cur() ? S : p.st;
        if (o.done || o.power || o.edge !== orb.edge || o.ko > 0 || Math.abs(o.s - orb.s) > 2.6 || Math.abs(wrap(o.th - orb.th)) * R > 2.3) return;
        got = true; take(o, orb);
        C.withPlayer(i, () => {
          S.power = rollPower(C.split() > 1 ? S.place : S.place); C.stat('powers');
          C.hud().feed(`${POWERS[S.power].name} READY`, POWERS[S.power].color); audio.power(); C.rumble(0.3, 0.5, 90);
          C.burst([POWERS[S.power].color, '#ffffff'], 55, 9); S.feedCd = 1.6;
        });
      });
      if (!got) for (const r of rivals) if (!r.done && !r.off && !r.power && r.edge === orb.edge && Math.abs(r.s - orb.s) < 2 && Math.abs(wrap(r.th - orb.th)) < 0.7 && Math.random() < 0.4) {
        take(r, orb); r.power = rollPower(r.lastPlace || 3); r.useT = 1.5 + Math.random() * (r.style === 'trouble' ? 2 : 5); break;
      }
    }
  }
  function wave(o, isP) {
    C.shots.push({ wave: true, edge: o.edge, s: o.s + 3, th: o.th, v: Math.max(20, isP ? S.v + S.boost : o.v) + 48, life: 2.1, owner: isP ? null : o, hp: isP ? C.cur() : -1, hits: new Set() });
    audio.wave();
  }
  // the cannon button spends a held power first; true = handled
  function usePower() {
    const k = S.power; if (!k || S.air || S.ff || S.ko > 0) return false;
    S.power = null;
    if (k === 'shield') S.shieldT = POWERS.shield.secs;
    if (k === 'magnet') S.magnetT = POWERS.magnet.secs;
    if (k === 'rocket') { S.rocketT = POWERS.rocket.secs; C.setFlash(0.12); }
    if (k === 'wave') wave(S, true);
    C.hud().pop(`${POWERS[k].name}!`, POWERS[k].color); C.stat('powersUsed');
    if (k !== 'wave') audio.power(true);
    C.rumble(0.6, 0.6, 180);
    return true;
  }
  function useRival(r) {
    const k = r.power; r.power = null;
    if (k === 'shield') r.shieldT = 8;
    else if (k === 'rocket' || k === 'magnet') r.rocketT = k === 'rocket' ? 2.6 : 1;
    else {
      wave(r, false);
      C.each((h, i) => { const o = C.humans()[i]; if (o.edge === r.edge && o.s > r.s && o.s - r.s < 110) h.feed(`${r.name}: WAVE INCOMING!`, '#ff9a5a'); });
      S.feedCd = 1.6;
    }
  }
  // per-step timers for the current rider
  function powerStep(dt) {
    S.shieldT = Math.max(0, (S.shieldT || 0) - dt); S.magnetT = Math.max(0, (S.magnetT || 0) - dt);
    if (S.rocketT > 0) {
      S.rocketT -= dt; S.boost = Math.max(S.boost, 22);
      if (Math.random() < dt * 60) C.trail();
    }
  }
  // true if a shield soaked it up
  function blocks(o) { if (!(o.shieldT > 0)) return false; o.shieldT = 0; return true; }

  const bubGeo = new THREE.SphereGeometry(1.75, 28, 18);
  const bubMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uT: { value: 0 } },
    vertexShader: 'varying vec3 vN, vV; varying float vY; void main(){ vec4 m=modelViewMatrix*vec4(position,1.); vN=normalize(normalMatrix*normal); vV=normalize(-m.xyz); vY=position.y; gl_Position=projectionMatrix*m; }',
    fragmentShader: 'uniform float uT; varying vec3 vN, vV; varying float vY; void main(){ float f=pow(max(1. - abs(dot(normalize(vN),vV)), 0.),2.6); vec3 c=mix(vec3(.3,.9,1.),vec3(1.,.6,.9),.5+.5*sin(vY*3.+uT*3.)); gl_FragColor=vec4(c*f*1.3,1.); }',
  });
  function shieldMesh(o, mesh) {
    let b = mesh.userData.shield;
    if (!(o.shieldT > 0)) { if (b) b.visible = false; return; }
    if (!b) { b = new THREE.Mesh(bubGeo, bubMat); b.position.y = 0.9; mesh.add(b); mesh.userData.shield = b; }
    b.visible = o.shieldT > 1.5 || Math.sin(o.shieldT * 24) > 0;
    b.scale.setScalar(1 + 0.05 * (BEAT.pulse || 0));
  }

  // ---------------------------------------------------------------- coach
  const STEPS = [
    ['steer', () => `Lean with ${C.key('steer')}`, () => Math.abs(S.th) > 0.8],
    ['pump', () => `Tap ${C.key('tuck')} when the ring closes on you. Get 3 in a row`, () => (S.pumpN || 0) >= 3],
    ['fork', () => `Push ${C.key('steer')} to pick your slide`, () => S.forkLock, () => !!S.options],
    ['orb', () => 'Ride through a rainbow orb to grab a power', () => !!S.power, () => S.edge.kind !== 'entry'],
    ['power', () => `Press ${C.key('cannon')} to use it`, () => (S.stats?.powersUsed || 0) > 0, () => !!S.power],
    ['cam', () => `Press ${C.key('camera')} to ride outside the tubes`, () => save.settings.view === 'outside', () => C.device() !== 'touch' && S.levelTime > 25 && S.edge.kind !== 'entry' && !S.options],
    ['air', () => `In the air: steer to spin, ${C.key('tuck')} or ${C.key('brake')} to flip`, () => S.tk && Math.abs(S.tk.flip) + Math.abs(S.spin) > 3, () => S.air || !!S.ff],
    ['hype', () => `Hype is full. Press ${C.key('hype')}`, () => S.hypeOn > 0, () => S.hype >= 1],
  ];
  function coachTick(dt) {
    const el = C.coachEl; if (!el) return;
    const done = (save.coach = save.coach || {});
    let show = '';
    if (!S.auto && C.split() === 1 && !(S.count > 0) && !S.warp && !S.recap && S.mode === 'ride' && !C.inVR()) {
      if (S.coachOk > 0) { S.coachOk -= dt; show = null; }
      else for (const [id, text, ok, when] of STEPS) {
        if (done[id] || (when && !when())) continue;
        if (ok()) { done[id] = 1; C.persist(); if (S.coachId === id) { S.coachOk = 0.9; el.classList.add('ok'); audio.choose(); show = null; } S.coachT = 0; break; }
        if (S.coachId !== id) { S.coachId = id; S.coachT = 0; }
        S.coachT += dt;
        // don't nag: a prompt gives way after a while and comes back next ride
        if (S.coachT > 14 && id !== 'pump') { (S.coachSkip = S.coachSkip || {})[id] = 1; }
        if (S.coachSkip?.[id]) continue;
        el.classList.remove('ok'); show = text(); break;
      }
    }
    if (show === null) return;
    if (el._t !== show) { el._t = show; el.innerHTML = show; el.classList.toggle('on', !!show); }
  }

  return { diff, laps, pump, pumpRing, startCount, tickCount, lateStart, resetRivals, rivalDrive, rivalRoute, rivalPace, feedTick, orbStep, usePower, powerStep, blocks, shieldMesh, bubMat, coachTick };
}

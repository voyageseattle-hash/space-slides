// Minimal HUD: race place, speed, score/combo, hype meter, fork arrows at the
// screen edges, one big pop-up line. A canvas copy rides on the tube in VR.
import { flashGate } from './calm.js';
import * as THREE from 'three';
import { KIND_COLORS } from './level.js';
import { POWERS, powerIcon } from './arcade.js';

// held power: full icon; running power: icon with a draining ring
export function powerSlot(el, k, held) {
  el.className = `${el.className.split(' ')[0]}${k ? ' has' : ''}${held ? ' held' : ''}`;
  if (!k) { el.innerHTML = ''; return; }
  el.style.setProperty('--pw', POWERS[k].color); el.style.setProperty('--k', 1);
  el.innerHTML = `${powerIcon(k)}<b>${POWERS[k].name}</b>`;
}

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ORD = ['', '1st', '2nd', '3rd', '4th'];

// everyday wins and bumps; everything else earns the middle of the screen
const MINOR = /^(HOOP|THREADED|SMASH!|BUMP!|SLAM!|OOF!|PERFECT!|HYPE READY|HYPE!|BLOCKED!|SHIELD!|MAGNET!|WAVE!|ROCKET!|MISSED IT!|★.*)$/;

export class HUD {
  constructor(rig) {
    this.el = $('hud');
    this.vr = false;
    this.mapOn = false;
    this.popT = 0; this.popText = '';
    this.cv = document.createElement('canvas'); this.cv.width = 1024; this.cv.height = 400;
    this.tex = new THREE.CanvasTexture(this.cv); 
    this.panel = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.35), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false }));
    this.panel.position.set(0, -0.62, -1.0); this.panel.rotation.x = -0.55; this.panel.renderOrder = 998;
    this.panel.visible = false;
    rig.add(this.panel);
    this.acc = 0;
    this.map = $('minimap'); this.mapCtx = this.map.getContext('2d');
    this.map.hidden = true;
    this.last = {};
  }
  show(on) {
    // a hidden HUD keeps its finished CSS animations; showing it again would
    // replay the last run's callouts and results, so clear them first
    if (on && this.el.hidden) this.clearCallouts();
    this.el.hidden = !on; this.panel.visible = on && this.vr;
  }
  clearCallouts() {
    for (const id of ['pop', 'results', 'level-card', 'trick', 'course', 'count', 'feed']) { const el = $(id); if (el) { el.classList.remove('on'); el.textContent = ''; } }
    $('ticks').textContent = '';
    this.popT = 0; this.popText = ''; this.busyT = 0; this.next = null;
  }
  setVR(on) { this.vr = on; this.panel.visible = on; this.el.classList.toggle('vr', on); }
  toggleMap() { this.mapOn = !this.mapOn; this.map.hidden = !this.mapOn; }
  set(id, v) { if (this.last[id] !== v) { this.last[id] = v; $(id).textContent = v; } }

  levelCard(L) {
    const c = $('level-card');
    c.style.setProperty('--c', L.color);
    c.innerHTML = `<h1>${esc(L.name)}</h1>`;
    c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
    this.popText = L.name.toUpperCase(); this.popT = 2;
  }
  slideName(edge) {
    if (edge.kind === 'entry') { this.set('slide', ''); return; }
    $('slide').style.color = KIND_COLORS[edge.kind];
    this.set('slide', edge.data.name);
  }
  pop(text, color = '#fff') {
    if (!text) return;
    if (MINOR.test(text)) { this.tick(text, color); return; }
    this.centre(() => {
      const p = $('pop');
      p.textContent = text; p.style.color = color;
      p.classList.remove('on'); void p.offsetWidth; p.classList.add('on');
      this.popText = text; this.popT = 1.4;
    }, /^[◀▶]?\s*(✋|🙃)/u.test(text) || text === 'KNOCKED OFF!');
  }
  // one big callout at a time: the next waits its turn, and only the newest
  // waits, so nothing shows long after it happened. Prompts cut straight in.
  centre(fn, now) {
    if (!now && this.busyT > 0) { this.next = { fn, t: 1.3 }; return; }
    this.next = null; this.busyT = 0.85;
    for (const id of ['pop', 'trick']) $(id).classList.remove('on');
    fn();
  }
  // small wins stack by the score, away from the rider
  tick(text, color) {
    const box = $('ticks'), el = document.createElement('div');
    el.textContent = text; el.style.color = color;
    box.appendChild(el); while (box.children.length > 3) box.firstChild.remove();
    el.addEventListener('animationend', () => el.remove());
    if (!(this.popT > 0.4)) { this.popText = text; this.popT = 0.8; }
  }
  // a player trick: big card with what you did and what it earned
  trick(t, shown) { this.centre(() => this.trickCard(t, shown)); }
  trickCard(t, shown) {
    const el = $('trick');
    el.style.setProperty('--tc', t.color || '#ffd05e');
    el.classList.toggle('big', !!t.big);
    el.innerHTML = `<div class="tag">TRICK</div><div class="tn">${esc(t.name)}</div>${shown ? `<div class="tp">+${shown.toLocaleString()}</div>` : ''}<div class="tc">${t.chips.map((c) => `<span>${esc(c)}</span>`).join('')}</div>`;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    this.popText = t.name; this.popT = 1.4;
  }
  // a course event (the track did it): smaller, lower, tagged
  course(text, color = '#fff', big) {
    const el = $('course');
    el.style.setProperty('--cc', color);
    el.style.fontSize = big ? '34px' : '';
    el.innerHTML = `<small>COURSE</small>${esc(text)}`;
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    if (!(this.popT > 0.6)) { this.popText = text; this.popT = 1.1; }
  }
  // race line under your place: events pop, gaps just tick over
  feed(text, color = '#fff', quiet) {
    const el = $('feed');
    if (el._t !== text) { el._t = text; el.textContent = text; }
    el.style.color = color;
    el.classList.toggle('quiet', !!quiet);
    if (!quiet && text) { el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); }
  }
  count(t) {
    const el = $('count'); el.textContent = t; el.classList.toggle('go', t === 'GO!');
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    this.popText = t; this.popT = 0.8; this.busyT = Math.max(this.busyT || 0, 0.6);
  }
  live(text) { this.set('trickline', text); }
  objective(html, key, low) {
    if (this.objKey !== key) { this.objKey = key; $('obj').innerHTML = html; }
    $('obj').classList.toggle('low', !!low);
  }
  flash(color) {
    if (!(this.mayFlash ??= flashGate())()) return;
    const f = $('flash'); f.style.background = `radial-gradient(ellipse at center, transparent 40%, ${color}66)`;
    f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
  }
  results(r) {
    const c = $('results');
    c.style.setProperty('--c', r.level.color);
    c.innerHTML = `<b>${ORD[r.place]}</b><span>${esc(r.level.name)} · ${r.time.toFixed(1)} s${r.bonus ? ` · +${r.bonus}` : ''}</span><small>Next: ${esc(r.next)}</small>`;
    c.classList.remove('on'); void c.offsetWidth; c.classList.add('on');
    this.popText = `${ORD[r.place]} PLACE`; this.popT = 3;
  }

  buildMinimap(level) {
    const W = this.map.width, H = this.map.height;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const e of level.edges) for (let i = 0; i <= e.path.n; i += 6) {
      x0 = Math.min(x0, e.path.pos[i * 3]); x1 = Math.max(x1, e.path.pos[i * 3]);
      y0 = Math.min(y0, e.path.pos[i * 3 + 1]); y1 = Math.max(y1, e.path.pos[i * 3 + 1]);
    }
    const sc = Math.min((W - 24) / (x1 - x0), (H - 24) / (y1 - y0));
    this.proj = (x, y) => [12 + (x - x0) * sc, H - 12 - (y - y0) * sc];
    const bg = document.createElement('canvas'); bg.width = W; bg.height = H;
    const c = bg.getContext('2d');
    c.fillStyle = 'rgba(6,14,32,0.6)'; c.fillRect(0, 0, W, H);
    for (const e of level.edges) {
      c.strokeStyle = KIND_COLORS[e.kind]; c.globalAlpha = 0.5; c.lineWidth = 2;
      c.beginPath();
      for (let i = 0; i <= e.path.n; i += 3) { const [x, y] = this.proj(e.path.pos[i * 3], e.path.pos[i * 3 + 1]); i ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.stroke();
    }
    this.mapBg = bg;
  }

  update(S, dt, rivals) {
    if (S.mode === 'title' || !S.level) return;
    const e = S.edge, vel = S.v + S.boost + S.draft;
    const kmh = S.count > 0 ? 0 : Math.round(vel * 3.6);
    this.set('speed', String(kmh));
    this.set('place', ORD[S.place]);
    this.set('score', S.score.toLocaleString());
    const cx = Math.floor(S.combo);
    const pn = S.pumpN || 0;
    this.set('pumpn', pn > 1 ? `♪ ×${pn}` : '');
    if (this.pnWas !== pn) { this.pnWas = pn; $('pumpn').style.setProperty('--n', pn); }
    const pw = S.power || (S.shieldT > 0 ? 'shield' : S.magnetT > 0 ? 'magnet' : S.rocketT > 0 ? 'rocket' : null);
    const pk = `${pw}|${S.power ? 1 : 0}`;
    if (this.pwKey !== pk) { this.pwKey = pk; powerSlot($('pow'), pw, !!S.power); }
    if (pw && !S.power) $('pow').style.setProperty('--k', (S[pw + 'T'] / POWERS[pw].secs).toFixed(3));
    this.set('combo', cx > 1 ? `×${cx}` : '');
    this.set('timer', e.kind !== 'entry' ? `${S.edgeTime.toFixed(1)} / ${e.data.seconds}s` : '');
    $('timer').className = e.kind !== 'entry' && S.edgeTime > e.data.seconds ? 'over' : '';
    $('hypefill').style.width = `${Math.round((S.hypeOn > 0 ? S.hypeOn / 5 : S.hype) * 100)}%`;
    $('hype').className = S.hypeOn > 0 ? 'on' : S.hype >= 1 ? 'ready' : '';
    this.el.classList.toggle('hypeready', S.hype >= 1 && !(S.hypeOn > 0));
    this.el.style.setProperty('--hype', S.hypeOn > 0 ? 1 : Math.min(1, S.hype).toFixed(3));
    $('draft').hidden = S.draft < 2;

    // fork arrows at the screen edges, in the same left/right order as the tubes
    const fk = $('fork');
    if (S.options) {
      fk.hidden = false;
      const save = window.__SS?.save;
      const n = S.options.length;
      const key = S.options.map((o, i) => o.edge.data.id + (i === S.choice ? '*' : '')).join() + (S.forkLock ? 'L' : '');
      if (key !== this.forkKey) {
        this.forkKey = key;
        fk.innerHTML = S.options.map((o, i) => {
          const pos = n === 2 ? (i === 0 ? 'l' : 'r') : (i === 0 ? 'l' : i === n - 1 ? 'r' : 'm');
          const hidden = o.edge.kind === 'secret' && !save?.secrets[`${S.level.data.id}-${o.edge.data.id}`];
          const name = hidden ? '? ? ?' : o.edge.data.name;
          const arrow = pos === 'l' ? '◀' : pos === 'r' ? '▶' : '▲';
          return `<div class="arrow ${pos} ${i === S.choice ? 'sel' : ''}" style="--k:${o.color || KIND_COLORS[o.edge.kind]}"><i>${arrow}</i>${esc(name)}${i === S.choice && S.forkLock ? '<b class="lk">LOCKED</b>' : o.tag ? `<b class="lk tg">${o.tag}</b>` : ''}</div>`;
        }).join('');
        fk.classList.toggle('locked', !!S.forkLock);
      }
    } else if (!fk.hidden) { fk.hidden = true; this.forkKey = ''; }

    if (this.mapOn && this.mapBg) {
      const c = this.mapCtx; c.clearRect(0, 0, this.map.width, this.map.height);
      c.drawImage(this.mapBg, 0, 0);
      const dot = (edge, s, col, r) => {
        const p = edge.path, k = Math.min(p.n, Math.max(0, Math.round(s / p.step)));
        const [x, y] = this.proj(p.pos[k * 3], p.pos[k * 3 + 1]);
        c.fillStyle = col; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
      };
      for (const r of rivals) if (!r.done && r.edge) dot(r.edge, r.s, '#' + r.color.toString(16).padStart(6, '0'), 4);
      dot(e, S.s, '#ffc928', 6);
    }

    if (this.vr) {
      this.acc += dt;
      if (this.acc > 0.1) { this.acc = 0; this.drawPanel(S, kmh); }
    }
    this.popT -= dt; this.busyT = (this.busyT || 0) - dt;
    if (this.next && (this.next.t -= dt) <= 0) this.next = null;
    if (this.next && this.busyT <= 0) this.centre(this.next.fn);
  }

  drawPanel(S, kmh) {
    const c = this.cv.getContext('2d'), W = this.cv.width, H = this.cv.height;
    c.clearRect(0, 0, W, H);
    c.fillStyle = 'rgba(6,14,32,0.72)';
    c.beginPath(); c.roundRect(8, 8, W - 16, H - 16, 36); c.fill();
    c.textAlign = 'left'; c.fillStyle = '#fff'; c.font = '900 italic 110px system-ui';
    c.fillText(ORD[S.place], 40, 130);
    c.textAlign = 'right'; c.fillStyle = '#ffd05e'; c.fillText(kmh, W - 40, 130);
    c.font = 'bold 40px system-ui'; c.fillStyle = '#fff';
    c.fillText(`${S.score.toLocaleString()}${S.combo >= 2 ? `  ×${Math.floor(S.combo)}` : ''}`, W - 40, 190);
    c.textAlign = 'center'; c.font = '900 italic 44px system-ui';
    if (S.pumpN > 1) { c.fillStyle = '#9fffb0'; c.fillText(`♪ ×${S.pumpN}`, W / 2 + 40, 80); }
    if (S.power) { c.fillStyle = POWERS[S.power].color; c.fillText(POWERS[S.power].name, W / 2 + 40, 140); }
    c.textAlign = 'left';
    c.fillStyle = 'rgba(255,255,255,0.15)'; c.fillRect(40, 160, 400, 24);
    c.fillStyle = '#ff9bd4'; c.fillRect(40, 160, 400 * (S.hypeOn > 0 ? S.hypeOn / 5 : S.hype), 24);
    if (S.options) {
      const n = S.options.length, w = (W - 80) / n;
      S.options.forEach((o, i) => {
        const x = 40 + i * w, y = 220;
        c.fillStyle = i === S.choice ? (o.color || KIND_COLORS[o.edge.kind]) : 'rgba(255,255,255,0.12)';
        c.beginPath(); c.roundRect(x + 6, y, w - 12, 140, 22); c.fill();
        c.fillStyle = i === S.choice ? '#071526' : '#fff';
        const sec = o.edge.kind === 'secret' && !window.__SS?.save.secrets[`${S.level.data.id}-${o.edge.data.id}`];
        c.font = 'bold 40px system-ui'; c.fillText(sec ? '? ? ?' : o.edge.data.name, x + 26, y + 85);
      });
    } else if (this.popT > 0) {
      c.fillStyle = '#fff'; c.font = '900 italic 64px system-ui'; c.textAlign = 'center';
      c.fillText(this.popText.slice(0, 24), W / 2, 300);
    }
    this.tex.needsUpdate = true;
  }
}

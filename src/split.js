// Local split screen (2-4 players): per-player HUD panels laid over each
// viewport, the viewport layout, and the join lobby.
import { flashGate } from './calm.js';
import { KIND_COLORS } from './level.js';
import { powerSlot } from './hud.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th'];
export const P_COLORS = ['#ffd05e', '#59eafa', '#ff6fd0', '#9dff6a'];
export const P_TUBES = [0xffc928, 0x2fd6ff, 0xff4fc0, 0x7dff4a];

// viewport rects in CSS pixels, origin bottom-left (WebGL convention)
export function layout(n, W, H) {
  if (n <= 1) return [{ x: 0, y: 0, w: W, h: H }];
  if (n === 2) return [{ x: 0, y: H / 2, w: W, h: H / 2 }, { x: 0, y: 0, w: W, h: H / 2 }];
  const w = W / 2, h = H / 2;
  return [{ x: 0, y: h, w, h }, { x: w, y: h, w, h }, { x: 0, y: 0, w, h }, { x: w, y: 0, w, h }].slice(0, Math.max(n, 3) === 3 ? 4 : n);
}

// A small HUD for one player's viewport. Same method names as the main HUD,
// so gameplay code can talk to whichever HUD belongs to the current player.
export class PlayerHUD {
  constructor(i, root) {
    this.i = i; this.popT = 0; this.last = {};
    const el = document.createElement('div');
    el.className = 'pv'; el.style.setProperty('--pc', P_COLORS[i]);
    el.innerHTML = `
      <div class="pv-tl"><b class="pv-tag">P${i + 1}</b><b class="pv-place"></b><span class="pv-slide"></span></div>
      <canvas class="pv-map" width="220" height="140"></canvas>
      <div class="pv-fork"></div>
      <div class="pv-pop"></div>
      <div class="pv-flash"></div>
      <div class="pv-bl"><div class="pv-bar pv-hype"><i></i></div><div class="pv-ammo"></div><div class="pv-pow"></div><div class="pv-bar pv-slow"><i></i></div></div>
      <div class="pv-bc"><b class="pv-speed">0</b><small>km/h</small></div>
      <div class="pv-br"><b class="pv-combo"></b><b class="pv-score">0</b></div>
      <div class="pv-done"></div>`;
    root.appendChild(el);
    this.el = el;
    this.q = (c) => el.querySelector(c);
    this.map = this.q('.pv-map'); this.mapCtx = this.map.getContext('2d');
  }
  remove() { this.el.remove(); }
  place(r, H) { // r in GL coords
    Object.assign(this.el.style, { left: `${r.x}px`, top: `${H - r.y - r.h}px`, width: `${r.w}px`, height: `${r.h}px` });
  }
  setText(cls, v) { if (this.last[cls] !== v) { this.last[cls] = v; this.q(cls).textContent = v; } }
  show() {}
  setVR() {}
  levelCard(L) { this.pop(L.name.toUpperCase(), L.color || '#fff'); }
  slideName(edge) {
    const s = this.q('.pv-slide');
    if (edge.kind === 'entry') { s.textContent = ''; return; }
    s.style.color = KIND_COLORS[edge.kind]; s.textContent = edge.data.name;
  }
  trick(t, shown) { this.pop(`${t.name}${shown ? ' +' + shown : ''}`, t.color || '#ffd05e'); }
  course(text, color) { this.pop(text, color); }
  feed(text, color, quiet) { if (!quiet && text) this.pop(text, color); }
  count(t) { this.pop(t, t === 'GO!' ? '#9fffb0' : '#ffd05e'); }
  live() {}
  objective() {}
  clearCallouts() {}
  pop(text, color = '#fff') {
    const p = this.q('.pv-pop'); p.textContent = text; p.style.color = color;
    p.classList.remove('on'); void p.offsetWidth; p.classList.add('on');
  }
  flash(color) {
    if (!(this.mayFlash ??= flashGate())()) return;
    const f = this.q('.pv-flash'); f.style.background = `radial-gradient(ellipse at center, transparent 40%, ${color}66)`;
    f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
  }
  results(r) {
    const d = this.q('.pv-done');
    d.innerHTML = `<b>${ORD[r.place]}</b><span>${r.time.toFixed(1)} s${r.bonus ? ` · +${r.bonus}` : ''}</span>`;
    d.classList.add('on');
  }
  clearResults() { this.q('.pv-done').classList.remove('on'); }
  buildMinimap(level) {
    const W = this.map.width, H = this.map.height;
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const e of level.edges) for (let i = 0; i <= e.path.n; i += 6) {
      x0 = Math.min(x0, e.path.pos[i * 3]); x1 = Math.max(x1, e.path.pos[i * 3]);
      y0 = Math.min(y0, e.path.pos[i * 3 + 2]); y1 = Math.max(y1, e.path.pos[i * 3 + 2]);
    }
    const sc = Math.min((W - 16) / (x1 - x0), (H - 16) / (y1 - y0));
    this.proj = (x, z) => [8 + (x - x0) * sc, 8 + (z - y0) * sc];
    const bg = document.createElement('canvas'); bg.width = W; bg.height = H;
    const c = bg.getContext('2d');
    for (const e of level.edges) {
      c.strokeStyle = KIND_COLORS[e.kind]; c.globalAlpha = 0.55; c.lineWidth = 2;
      c.beginPath();
      for (let i = 0; i <= e.path.n; i += 3) { const [x, y] = this.proj(e.path.pos[i * 3], e.path.pos[i * 3 + 2]); i ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.stroke();
    }
    this.mapBg = bg;
  }
  update(S, dt, riders) {
    const vel = window.__SS?.S.count > 0 ? 0 : S.v + S.boost + S.draft;
    this.setText('.pv-speed', String(Math.round(Math.abs(vel) * 3.6)));
    this.setText('.pv-place', ORD[S.place] || '');
    this.setText('.pv-score', (S.score || 0).toLocaleString());
    const cx = Math.floor(S.combo || 1); this.setText('.pv-combo', cx > 1 ? `×${cx}` : '');
    this.q('.pv-hype i').style.width = `${Math.round((S.hypeOn > 0 ? S.hypeOn / 5 : S.hype) * 100)}%`;
    this.el.classList.toggle('hypeready', S.hype >= 1 && !(S.hypeOn > 0));
    this.q('.pv-slow i').style.width = `${Math.round((S.slowM ?? 1) * 100)}%`;
    const a = Math.floor(S.ammo ?? 3);
    if (this.last.ammo !== a) { this.last.ammo = a; this.q('.pv-ammo').innerHTML = '<i></i>'.repeat(a) + '<i class="e"></i>'.repeat(3 - a); }
    const pk = `${S.power}|${S.shieldT > 0}`;
    if (this.pwKey !== pk) { this.pwKey = pk; powerSlot(this.q('.pv-pow'), S.power || (S.shieldT > 0 ? 'shield' : null), !!S.power); }
    this.el.classList.toggle('ko', S.ko > 0);
    // fork arrows
    const fk = this.q('.pv-fork');
    if (S.options && !S.done) {
      const key = S.options.map((o, i) => o.edge.data.id + (i === S.choice ? '*' : '')).join() + (S.forkLock ? 'L' : '');
      if (key !== this.forkKey) {
        this.forkKey = key;
        const n = S.options.length;
        fk.innerHTML = S.options.map((o, i) => {
          const pos = n === 2 ? (i === 0 ? 'l' : 'r') : (i === 0 ? 'l' : i === n - 1 ? 'r' : 'm');
          const arrow = pos === 'l' ? '◀' : pos === 'r' ? '▶' : '▲';
          const name = o.edge.kind === 'secret' ? '? ? ?' : o.edge.data.name;
          return `<div class="arrow ${pos} ${i === S.choice ? 'sel' : ''}" style="--k:${o.color || KIND_COLORS[o.edge.kind]}"><i>${arrow}</i>${esc(name)}${i === S.choice && S.forkLock ? '<b class="lk">LOCKED</b>' : o.tag ? `<b class="lk tg">${o.tag}</b>` : ''}</div>`;
        }).join('');
        fk.classList.toggle('locked', !!S.forkLock);
      }
      fk.hidden = false;
    } else { fk.hidden = true; this.forkKey = ''; }
    // minimap: everyone's dots, yours biggest
    if (this.mapBg) {
      const c = this.mapCtx; c.clearRect(0, 0, this.map.width, this.map.height);
      c.drawImage(this.mapBg, 0, 0);
      for (const r of riders) {
        if (!r.edge || r.done) continue;
        const p = r.edge.path, k = Math.min(p.n, Math.max(0, Math.round(r.s / p.step)));
        const [x, y] = this.proj(p.pos[k * 3], p.pos[k * 3 + 2]);
        c.fillStyle = r.mapColor; c.beginPath(); c.arc(x, y, r.me ? 7 : 5, 0, 7); c.fill();
        if (r.me) { c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke(); }
      }
    }
  }
}

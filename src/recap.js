// What each mode is for, how you're doing right now, and what the run earned.
//   Race    : a 5-park tour. Each park: win the heat vs 3 rivals, plus medals
//             (Win, Stunt score, Route). Medals raise your tour rank.
//   Endless : keep your FLOW meter alive. It drains; tricks, hoops, gates,
//             high-fives and clearing zones refill it. Empty = run over.
//   Party   : split screen, most points over the round wins. Rounds chain.
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ORD = ['', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th'];

export const CATS = [
  ['trick', 'Tricks', '#ff9bd4'],
  ['course', 'Course', '#7ff6ff'],
  ['skill', 'Hoops & pickups', '#9fffb0'],
  ['rivals', 'Rivals & high-fives', '#ff9a5a'],
  ['route', 'Route', '#c58cff'],
  ['finish', 'Finish', '#ffd05e'],
];
export const RANKS = [[0, 'Rookie'], [3, 'Slider'], [6, 'Tube Pro'], [9, 'Star Rider'], [12, 'Nebula Ace'], [15, 'Cosmic Legend']];
export const rankOf = (n) => RANKS.filter((r) => n >= r[0]).pop()[1];
export const stuntTarget = (levelIndex) => 5000 + 1500 * levelIndex;

export function newStats() {
  return { pts: {}, tricks: 0, best: null, names: {}, route: [], slides: 0, stars: 0, secrets: 0, hoops: 0, perfect: 0, gates: 0, bubbles: 0, fives: 0, soaks: 0, bumps: 0, crashes: 0, knocked: 0, zones: 0 };
}

export function medalCount(save) {
  let n = 0;
  for (const m of Object.values(save.medals || {})) n += (m.win ? 1 : 0) + (m.stunt ? 1 : 0) + (m.route ? 1 : 0);
  return n;
}

export class Recap {
  constructor() { this.el = $('recap'); this.open = false; this.lastObj = ''; }

  // ------------------------------------------------------------ objective strip
  objective(S, o) {
    const el = $('obj');
    if (!o) { if (this.lastObj) { el.innerHTML = ''; this.lastObj = ''; } return; }
    const key = `${o.mode}|${o.levelId}`;
    if (key !== this.lastObj) {
      this.lastObj = key;
      el.style.setProperty('--mc', o.mode === 'race' ? '#ffd05e' : '#7ff6ff');
      el.innerHTML = `<div><span class="om">${o.mode === 'race' ? 'RACE' : 'ENDLESS'}</span><span class="og">${o.goal}</span></div>
        <div class="ob"><b></b></div><div class="os"></div>`;
      this.bar = el.querySelector('.ob'); this.fill = el.querySelector('.ob b'); this.sub = el.querySelector('.os');
      this.ticks = [];
    }
    if (o.mode === 'race') {
      this.fill.style.width = '0';
      const all = [...o.rivals, [o.me, null]];
      while (this.ticks.length < all.length) { const i = document.createElement('i'); this.bar.appendChild(i); this.ticks.push(i); }
      all.forEach(([f, col], i) => {
        const t = this.ticks[i];
        t.className = col ? '' : 'me';
        if (col) t.style.background = col;
        t.style.left = `${(Math.max(0, Math.min(1, f)) * 100).toFixed(1)}%`;
      });
      const m = o.medals;
      const sub = `<span class="${m.win ? 'got' : ''}">🏆 WIN</span><span class="${m.stunt ? 'got' : ''}">✦ STUNTS ${o.stunt.toLocaleString()} / ${o.stuntTarget.toLocaleString()}</span><span class="${m.route ? 'got' : ''}">★ ROUTE ${o.route}</span>`;
      if (sub !== this.subHTML) { this.subHTML = sub; this.sub.innerHTML = sub; }
      el.classList.remove('low');
    } else {
      this.fill.style.width = `${Math.max(0, Math.min(1, S.flow ?? 1)) * 100}%`;
      const sub = `<span>ZONE ${o.zone}</span><span>BEST ${o.best ? o.best.toLocaleString() : '-'}${o.bestZone ? ` · ZONE ${o.bestZone}` : ''}</span>`;
      if (sub !== this.subHTML) { this.subHTML = sub; this.sub.innerHTML = sub; }
      el.classList.toggle('low', (S.flow ?? 1) < 0.25);
    }
  }

  // ------------------------------------------------------------ recap screen
  breakdown(st, total) {
    const parts = CATS.map(([k, n, c]) => [n, c, st.pts[k] || 0]).filter((p) => p[2] > 0);
    const sum = parts.reduce((a, p) => a + p[2], 0) || 1;
    return `<div class="bars">${parts.map(([, c, v]) => `<i style="width:${(v / sum * 100).toFixed(1)}%;background:${c}"></i>`).join('')}</div>
      <div class="legend">${parts.map(([n, c, v]) => `<span><b style="background:${c}"></b>${n} ${v.toLocaleString()}</span>`).join('')}</div>`;
  }
  cards(st) {
    const best = st.best ? `${esc(st.best.name)} (+${st.best.pts.toLocaleString()})` : 'none yet. Steer, tuck or brake in the air';
    const top = Object.entries(st.names).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n, k]) => `${esc(n)} ×${k}`).join(' · ');
    const route = st.route.length ? (st.route.length > 7 ? '… ' : '') + st.route.slice(-7).map((r) => `${r.star ? '★ ' : ''}${esc(r.name)}`).join(' → ') : 'Straight through';
    return `<div class="grid">
      <div class="card"><h4>ROUTE</h4><div class="v">${st.slides} slide${st.slides === 1 ? '' : 's'} · ${st.stars}★</div><div class="l">${route}${st.secrets ? '<br>🔮 Secret slide found' : ''}</div></div>
      <div class="card"><h4>STUNTS</h4><div class="v">${st.tricks} trick${st.tricks === 1 ? '' : 's'}</div><div class="l">Best: ${best}${top ? `<br>${top}` : ''}</div></div>
      <div class="card"><h4>SKILL</h4><div class="v">${st.perfect + st.hoops} hoops</div><div class="l">${st.perfect} perfect · ${st.pumps ? `${st.pumps} beat pumps (best ×${st.bestPump}) · ` : ''}${st.gates} gates threaded · ${st.bubbles} bubbles${st.crashes ? ` · ${st.crashes} splash${st.crashes > 1 ? 'es' : ''}` : ''}</div></div>
      <div class="card"><h4>RIVALS</h4><div class="v">${st.fives} high-five${st.fives === 1 ? '' : 's'}</div><div class="l">${st.soaks} soaked · ${st.bumps} bumps${st.knocked ? ` · knocked off ${st.knocked}×` : ''}</div></div>
    </div>`;
  }

  show(html, color, actions) {
    this.el.innerHTML = `<div class="rc" style="--c:${color || '#ff7a3d'}">${html}<div class="acts">${actions.map((a, i) => `<button class="big ${i ? 'ghost' : ''}" data-i="${i}">${esc(a[0])}</button>`).join('')}</div></div>`;
    this.el.hidden = false; this.open = true;
    requestAnimationFrame(() => this.el.classList.add('on'));
    this.el.querySelectorAll('button').forEach((b) => b.onclick = () => { const a = actions[+b.dataset.i]; this.hide(); a[1](); });
    setTimeout(() => this.el.querySelector('button')?.focus({ preventScroll: true }), 60);
    this.actions = actions;
  }
  confirm() { if (this.open && this.actions) { const a = this.actions[0]; this.hide(); a[1](); } }
  hide() { this.el.classList.remove('on'); this.el.hidden = true; this.open = false; this.el.innerHTML = ''; this.actions = null; }

  race(r, actions) {
    const m = r.medals, was = r.was || {};
    const medal = (k, label) => `<div class="medal ${m[k] ? 'got' : ''} ${m[k] && !was[k] ? 'new' : ''}">${label}${m[k] && !was[k] ? ' · NEW' : ''}</div>`;
    const html = `<h2>${ORD[r.place]} · ${esc(r.level.name)}</h2>
      <div class="sub">RACE · ${r.time.toFixed(1)} s · SCORE ${r.score.toLocaleString()}${r.place === 1 ? ' · HEAT WON' : ' · WIN THE HEAT FOR THE 🏆 MEDAL'}</div>
      ${this.cards(r.st)}
      ${this.breakdown(r.st)}
      <div class="medals">${medal('win', '🏆 Win the heat')}${medal('stunt', `✦ Stunts ${r.stuntTarget.toLocaleString()}+ (${r.stunt.toLocaleString()})`)}${medal('route', '★ Route: 3 star slides or a secret')}</div>
      <div class="tour">Tour: ${r.medalsTotal} / 15 medals · ${r.wins} / 5 parks won · Rank <b style="color:var(--gold)">${esc(r.rank)}</b>${r.rankUp ? ' · RANK UP!' : ''}${r.next ? ` · Next park: ${esc(r.next)}` : ''}</div>`;
    this.show(html, r.level.color, actions);
  }

  endless(r, actions) {
    const html = `<h2>${r.reason}</h2>
      <div class="sub">ENDLESS · REACHED ZONE ${r.zone} · ${Math.round(r.dist / 100) / 10} km · SCORE ${r.score.toLocaleString()}${r.newBest ? ' · NEW BEST!' : ` · BEST ${r.best.toLocaleString()}`}</div>
      ${this.cards(r.st)}
      ${this.breakdown(r.st)}
      <div class="tour">Flow refills from tricks, hoops, gates, high-fives and clearing zones. Splashes and knock-offs drain it.</div>`;
    this.show(html, '#29d8ff', actions);
  }

  party(r, actions) {
    const ps = [...r.players].sort((a, b) => b.score - a.score);
    const html = `<h2>ROUND ${r.round} · P${ps[0].i + 1} WINS</h2>
      <div class="sub">PARTY · ${esc(r.level)} · MOST POINTS WINS · ROUND WINS SO FAR: ${r.players.map((p) => `P${p.i + 1} ${p.wins}`).join(' · ')}</div>
      <div class="ps">${ps.map((p, k) => `<div class="pc ${k === 0 ? 'win' : ''}" style="--pc:${p.color}"><h3>P${p.i + 1} · ${p.score.toLocaleString()}</h3>
        <div class="l">${ORD[p.place] || '-'} to the exit · ${p.st.tricks} tricks${p.st.best ? ` (best ${esc(p.st.best.name)})` : ''}<br>${p.st.soaks} soaked · ${p.st.fives} high-fives · ${p.st.perfect + p.st.hoops} hoops</div>
        ${this.breakdown(p.st)}</div>`).join('')}</div>`;
    this.show(html, ps[0].color, actions);
  }
}

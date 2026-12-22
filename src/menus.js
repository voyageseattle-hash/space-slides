// Device-aware UI: tracks the last device you touched (keyboard/mouse, pad,
// touch), swaps every on-screen prompt to match it (Xbox / PlayStation /
// Switch glyphs), drives the menus with a pad (focus ring, D-pad / stick
// navigation, A to choose, B to go back) and owns the Controls screen
// (remap pad buttons, vibration, sensitivity, touch steering style).
import { TRICK_LIST } from './tricks.js';
import { ACTIONS, ACTION_NAMES, DEFAULT_BINDS, glyph, stickGlyph } from './pad.js';

const $ = (id) => document.getElementById(id);
const FAM_NAME = { xbox: 'Xbox controller', ps: 'PlayStation controller', switch: 'Switch controller' };

export class Menus {
  constructor({ pads, touch, settings, persist, onToast }) {
    this.pads = pads; this.touch = touch; this.settings = settings; this.persist = persist;
    this.toast = onToast;
    this.capture = null; this.repeatT = 0;
    this.device = matchMedia('(pointer:coarse)').matches ? 'touch' : 'kbd';
    addEventListener('keydown', () => this.use('kbd'), true);
    addEventListener('pointerdown', (e) => this.use(e.pointerType === 'touch' || e.pointerType === 'pen' ? 'touch' : 'kbd'), true);
    addEventListener('mousemove', (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 4) this.use('kbd'); });
    pads.onConnect = (on, gp) => {
      if (on) { this.use('pad'); this.toast?.(`${FAM_NAME[pads.fam]} connected`); }
      else this.toast?.('Controller disconnected', true);
      this.render();
    };
    this.apply();
  }

  use(dev) {
    if (dev === this.device && document.body.classList.contains(`dev-${dev}`)) return;
    this.device = dev;
    this.apply();
  }
  apply() {
    const b = document.body.classList;
    b.remove('dev-kbd', 'dev-pad', 'dev-touch');
    b.add(`dev-${this.device}`);
    if (this.device === 'pad' && !this.list().includes(document.activeElement)) this.list()[0]?.focus({ preventScroll: true });
    this.prompts();
  }

  // ---------------------------------------------------------------- prompts
  key(act) {
    const d = this.device, p = this.pads, b = p.binds(), f = p.fam;
    if (d === 'pad') return {
      steer: `${stickGlyph()} or ${glyph(f, 14)}${glyph(f, 15)}`, tuck: `${glyph(f, 7)} or ${glyph(f, b.tuck)}`, brake: `${glyph(f, 6)} or ${glyph(f, b.brake)}`,
      hype: glyph(f, b.hype), cannon: glyph(f, b.cannon), slow: glyph(f, b.slow), map: glyph(f, b.map), camera: glyph(f, b.camera), pause: glyph(f, 9), back: glyph(f, 1),
    }[act];
    if (d === 'touch') {
      const m = this.settings.touchSteer || 'drag';
      return {
        steer: m === 'tilt' ? 'tilt the phone' : m === 'zones' ? 'hold the left or right side' : 'drag your left thumb',
        tuck: '<kbd class="g pill">TUCK</kbd>', brake: '<kbd class="g pill">BRAKE</kbd>', hype: '<kbd class="g pill">HYPE</kbd>', cannon: '<kbd class="g pill">SPLASH</kbd>', slow: '<kbd class="g pill">SLO-MO</kbd>',
        map: 'tap the globe', camera: 'the pause menu', pause: '<kbd class="g pill">❚❚</kbd>', back: 'tap',
      }[act];
    }
    return { steer: '<kbd class="g k">←</kbd><kbd class="g k">→</kbd> or <kbd class="g k">A</kbd><kbd class="g k">D</kbd>', tuck: '<kbd class="g k">↑</kbd> or <kbd class="g k">Space</kbd>',
      brake: '<kbd class="g k">↓</kbd>', hype: '<kbd class="g k">Shift</kbd>', cannon: '<kbd class="g k">F</kbd>', slow: '<kbd class="g k">Q</kbd>', map: '<kbd class="g k">M</kbd>', camera: '<kbd class="g k">C</kbd>', pause: '<kbd class="g k">Esc</kbd>', back: '<kbd class="g k">Esc</kbd>' }[act];
  }
  prompts() {
    document.querySelectorAll('[data-act]').forEach((el) => { el.innerHTML = this.key(el.dataset.act) ?? ''; });
  }

  // ---------------------------------------------------------------- focus
  screen() {
    for (const id of ['warn', 'recap', 'controls', 'help', 'credits', 'pause']) if ($(id) && !$(id).hidden) return $(id);
    if (!$('title').hidden) return $('title');
    return null;
  }
  list() {
    const s = this.screen();
    if (!s) return [];
    return [...s.querySelectorAll('button')].filter((b) => !b.hidden && b.offsetParent !== null && !b.disabled);
  }
  move(dx, dy) {
    const L = this.list(); if (!L.length) return;
    const cur = L.includes(document.activeElement) ? document.activeElement : null;
    if (!cur) { L[0].focus(); return; }
    const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
    let best = null, bs = Infinity;
    for (const el of L) {
      if (el === cur) continue;
      const r = el.getBoundingClientRect(), x = r.left + r.width / 2 - ax, y = r.top + r.height / 2 - ay;
      const along = x * dx + y * dy; if (along <= 4) continue;
      const across = Math.abs(x * dy) + Math.abs(y * dx);
      const s = along + across * 2.2;
      if (s < bs) { bs = s; best = el; }
    }
    if (!best && dy) { // wrap top/bottom
      const sorted = L.slice().sort((p, q) => p.getBoundingClientRect().top - q.getBoundingClientRect().top);
      best = dy > 0 ? sorted[0] : sorted[sorted.length - 1];
    }
    if (best) { best.focus(); best.scrollIntoView({ block: 'nearest' }); this.pads.rumble(0, 0.12, 25); }
  }
  back() {
    const s = this.screen(); if (!s) return false;
    const b = s.querySelector('[data-back]:not([hidden])') || (s.id === 'pause' ? $('resume') : null);
    if (b) { b.click(); return true; }
    return false;
  }

  // per frame; returns true while a menu has the pad
  update(dt) {
    const p = this.pads;
    if (p.active) this.use('pad');
    if (this.capture) {
      const i = p.firstHit();
      if (i >= 0) {
        const act = this.capture, refocus = () => document.querySelector(`[data-bind="${act}"]`)?.focus();
        if (i === 9 || i === 16) { this.capture = null; this.render(); refocus(); return true; }
        const binds = { ...DEFAULT_BINDS, ...(this.settings.binds || {}) };
        // swap if that button was already used by another action
        const prev = binds[this.capture];
        for (const a of ACTIONS) if (binds[a] === i) binds[a] = prev;
        binds[this.capture] = i;
        this.settings.binds = binds; this.persist();
        this.capture = null; p.rumble(0.3, 0.3, 80);
        this.render(); this.prompts(); refocus();
      }
      return true;
    }
    const s = this.screen();
    if (!s || !p.connected) return !!s;
    // D-pad / stick with hold-to-repeat
    let dx = p.navX, dy = p.navY;
    if (p.hit(12)) dy = -1; if (p.hit(13)) dy = 1; if (p.hit(14)) dx = -1; if (p.hit(15)) dx = 1;
    const held = p.down(12) || p.down(13) || p.down(14) || p.down(15) || Math.abs(p.lx) > 0.6 || Math.abs(p.ly) > 0.6;
    if (dx || dy) { this.repeatT = 0.4; this.move(dx, dy); }
    else if (held) {
      this.repeatT -= dt;
      if (this.repeatT <= 0) {
        this.repeatT = 0.12;
        const ry = p.down(12) ? -1 : p.down(13) ? 1 : Math.abs(p.ly) > 0.6 ? Math.sign(p.ly) : 0;
        const rx = p.down(14) ? -1 : p.down(15) ? 1 : Math.abs(p.lx) > 0.6 ? Math.sign(p.lx) : 0;
        this.move(rx, ry);
      }
    }
    if (p.hit(0)) {
      const L = this.list();
      const el = L.includes(document.activeElement) ? document.activeElement : L[0];
      el?.click(); p.rumble(0.15, 0.2, 40);
    }
    if (p.hit(1)) this.back();
    return true;
  }

  // ---------------------------------------------------------------- controls screen
  render() {
    const box = $('controls-body'); if (!box) return;
    const st = this.settings, p = this.pads, b = p.binds();
    const opt = (k, vals, labels) => {
      const v = st[k] ?? vals[0], i = vals.indexOf(v);
      return `<button class="ghost row2" data-cycle="${k}" data-vals="${vals.join(',')}"><span>${labels.title}</span><b>${labels[i] ?? v}</b></button>`;
    };
    let h = '';
    if (p.connected) {
      h += `<h3>${FAM_NAME[p.fam]}</h3>`;
      h += `<div class="ghost row2 static"><span>${ACTION_NAMES.steer}</span><b>${stickGlyph()} ${glyph(p.fam, 14)}${glyph(p.fam, 15)}</b></div>`;
      for (const a of ACTIONS) {
        const cap = this.capture === a;
        h += `<button class="ghost row2${cap ? ' cap' : ''}" data-bind="${a}"><span>${ACTION_NAMES[a]}</span><b>${cap ? 'Press a button…' : glyph(p.fam, b[a])}${a === 'tuck' ? ` + ${glyph(p.fam, 7)}` : a === 'brake' ? ` + ${glyph(p.fam, 6)}` : ''}</b></button>`;
      }
      h += opt('padSens', ['normal', 'high', 'low'], { title: 'Stick sensitivity', 0: 'Normal', 1: 'High', 2: 'Low' });
      h += opt('rumble', [true, false].map(String), { title: 'Vibration', 0: 'On', 1: 'Off' });
      h += `<button class="ghost" data-reset>Reset buttons to default</button>`;
    } else if (this.device !== 'touch') {
      h += '<h3>Controller</h3><p class="dim">Connect a controller and press any button. Xbox, PlayStation and Switch Pro controllers are supported.</p>';
    }
    if (this.device === 'touch' || matchMedia('(pointer:coarse)').matches) {
      h += '<h3>Touch</h3>';
      h += opt('touchSteer', ['drag', 'tilt', 'zones'], { title: 'Steering', 0: 'Thumb stick', 1: 'Tilt phone', 2: 'Hold sides' });
      h += opt('touchSens', ['normal', 'high', 'low'], { title: 'Steering sensitivity', 0: 'Normal', 1: 'High', 2: 'Low' });
      if (!p.connected) h += opt('rumble', [true, false].map(String), { title: 'Vibration', 0: 'On', 1: 'Off' });
    }
    if (this.device === 'kbd' && !p.connected) {
      h += '<h3>Keyboard</h3>';
      for (const a of ['steer', 'tuck', 'brake', 'cannon', 'slow', 'hype', 'map', 'camera', 'pause']) h += `<div class="ghost row2 static"><span>${ACTION_NAMES[a]}</span><b>${this.key(a)}</b></div>`;
    }
    // every player trick, so it's clear what you do vs what the course does
    h += '<h3>Tricks</h3><p class="dim">These are yours. Loops, corkscrews, spiral drops and waterfalls are the course: they show a small COURSE tag.</p>';
    for (const [n, how] of TRICK_LIST) h += `<div class="ghost row2 static"><span>${n}</span><b style="font-weight:600;font-size:.85em">${how}</b></div>`;
    box.innerHTML = h;
    box.querySelectorAll('[data-bind]').forEach((el) => el.onclick = () => { this.capture = el.dataset.bind; this.render(); box.querySelector('.cap')?.focus(); });
    box.querySelectorAll('[data-cycle]').forEach((el) => el.onclick = async () => {
      const k = el.dataset.cycle, vals = el.dataset.vals.split(',');
      const cur = String(st[k] ?? vals[0]); let nx = vals[(vals.indexOf(cur) + 1) % vals.length];
      if (k === 'touchSteer' && nx === 'tilt' && !(await this.touch.askTilt())) nx = vals[(vals.indexOf(nx) + 1) % vals.length];
      st[k] = nx === 'true' ? true : nx === 'false' ? false : nx;
      if (k === 'touchSteer') this.touch.recenter();
      this.persist(); this.render(); this.prompts();
      box.querySelector(`[data-cycle="${k}"]`)?.focus();
      if (k === 'rumble' && st.rumble) { p.rumble(0.5, 0.5, 150); this.touch.buzz(60); }
    });
    const r = box.querySelector('[data-reset]');
    if (r) r.onclick = () => { st.binds = { ...DEFAULT_BINDS }; this.persist(); this.render(); this.prompts(); r && box.querySelector('[data-reset]')?.focus(); };
  }
}

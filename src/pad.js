// Gamepads: family detection (Xbox / PlayStation / Switch), glyphs that match
// the pad in your hands, radial dead zone + response curve on the stick,
// edge-detected buttons for menus, remappable actions and rumble.

export const ACTIONS = ['tuck', 'brake', 'cannon', 'slow', 'hype', 'map', 'camera'];
export const ACTION_NAMES = { tuck: 'Tuck (tap on the beat)', brake: 'Brake / paddle back', cannon: 'Water cannon / use power', slow: 'Slow motion', hype: 'Hype', map: 'Map', camera: 'Camera', steer: 'Lean / steer', pause: 'Pause' };
// standard-mapping button indices
export const DEFAULT_BINDS = { tuck: 0, brake: 1, hype: 2, map: 3, camera: 8, cannon: 5, slow: 4 };

const NAMES = {
  xbox: ['A', 'B', 'X', 'Y', 'LB', 'RB', 'LT', 'RT', 'View', 'Menu', 'LS', 'RS', 'D↑', 'D↓', 'D←', 'D→', 'Xbox'],
  ps: ['✕', '○', '□', '△', 'L1', 'R1', 'L2', 'R2', 'Create', 'Options', 'L3', 'R3', 'D↑', 'D↓', 'D←', 'D→', 'PS'],
  switch: ['B', 'A', 'Y', 'X', 'L', 'R', 'ZL', 'ZR', '−', '+', 'LS', 'RS', 'D↑', 'D↓', 'D←', 'D→', 'Home'],
};
const FACE = {
  xbox: ['#5bd35b', '#ff5a5a', '#4aa8ff', '#ffd23a'],
  ps: ['#7fa8ff', '#ff6b7a', '#ff8ad8', '#4fe0b0'],
  switch: ['#e8eef6', '#e8eef6', '#e8eef6', '#e8eef6'],
};

export function family(id = '') {
  const s = id.toLowerCase();
  if (/054c|playstation|dualsense|dualshock|sony/.test(s)) return 'ps';
  if (/057e|nintendo|pro controller|joy-con/.test(s)) return 'switch';
  return 'xbox';
}

// HTML for one button glyph
export function glyph(fam, i) {
  const n = NAMES[fam]?.[i] ?? `B${i}`;
  if (i <= 3) return `<kbd class="g face" style="--g:${FACE[fam][i]}">${n}</kbd>`;
  return `<kbd class="g ${i >= 12 && i <= 15 ? 'dpad' : 'pill'}">${n}</kbd>`;
}
export const stickGlyph = () => '<kbd class="g pill">L-stick</kbd>';

export class Pads {
  constructor(settings, fixedIndex = null) {
    this.settings = settings;           // save.settings: pad binds, rumble, sens
    this.fixed = fixedIndex;            // split screen: one reader per pad
    this.fam = 'xbox'; this.connected = false; this.index = -1;
    this.lx = 0; this.ly = 0; this.rx = 0; this.ry = 0;
    this.prev = []; this.cur = [];
    this.edges = new Set();
    this.active = false;                // used this frame (for "last device")
    this.onConnect = null;
    if (fixedIndex == null) {
      addEventListener('gamepadconnected', (e) => { this.pick(); this.onConnect?.(true, e.gamepad); });
      addEventListener('gamepaddisconnected', (e) => { this.pick(); this.onConnect?.(false, e.gamepad); });
    }
  }
  binds() { return { ...DEFAULT_BINDS, ...(this.settings.binds || {}) }; }
  pick() {
    const list = navigator.getGamepads ? [...navigator.getGamepads()] : [];
    if (this.fixed != null) {
      const g = list[this.fixed];
      this.connected = !!(g && g.connected); this.index = this.connected ? this.fixed : -1;
      if (g) this.fam = family(g.id);
      return this.connected ? g : null;
    }
    const gp = list.find((g) => g && g.connected && g.mapping === 'standard') || list.find((g) => g && g.connected);
    this.connected = !!gp; this.index = gp ? gp.index : -1;
    if (gp) this.fam = family(gp.id);
    return gp;
  }
  get gp() { return this.index >= 0 ? navigator.getGamepads?.()[this.index] : null; }
  poll() {
    this.edges.clear(); this.active = false;
    let gp = this.gp;
    if (!gp) gp = this.pick();
    if (!gp) { this.lx = this.ly = this.rx = this.ry = 0; this.cur = []; return; }
    // left stick: radial dead zone, rescaled, then a gentle curve for fine control
    const dz = 0.16, sens = { low: 0.75, normal: 1, high: 1.3 }[this.settings.padSens || 'normal'];
    const stick = (x, y) => {
      const m = Math.hypot(x, y);
      if (m < dz) return [0, 0];
      const k = Math.min(1, (m - dz) / (1 - dz)), c = Math.pow(k, 1.6) / m;
      return [x * c, y * c];
    };
    [this.lx, this.ly] = stick(gp.axes[0] || 0, gp.axes[1] || 0);
    [this.rx, this.ry] = stick(gp.axes[2] || 0, gp.axes[3] || 0);
    this.lx = Math.max(-1, Math.min(1, this.lx * sens));
    this.prev = this.cur;
    this.cur = gp.buttons.map((b) => b.value > 0.5 || b.pressed);
    for (let i = 0; i < this.cur.length; i++) if (this.cur[i] && !this.prev[i]) { this.edges.add(i); this.active = true; }
    if (Math.abs(this.lx) > 0.3 || Math.abs(this.ly) > 0.3) this.active = this.active || !this.wasStick;
    this.wasStick = Math.abs(this.lx) > 0.3 || Math.abs(this.ly) > 0.3;
    // stick flicks count as d-pad edges for menus
    this.navX = this.navY = 0;
    const flick = (v, key) => { const on = Math.abs(v) > 0.55; const d = on && !this[key] ? Math.sign(v) : 0; this[key] = on; return d; };
    this.navX = flick(gp.axes[0] || 0, '_fx'); this.navY = flick(gp.axes[1] || 0, '_fy');
  }
  value(i) { const b = this.gp?.buttons[i]; return b ? Math.max(b.value, b.pressed ? 1 : 0) : 0; }
  down(i) { return !!this.cur[i]; }
  hit(i) { return this.edges.has(i); }
  act(name) { return this.value(this.binds()[name]); }
  actHit(name) { return this.hit(this.binds()[name]); }
  // first newly pressed button (for remapping)
  firstHit() { for (const i of this.edges) return i; return -1; }

  // ride input from the pad
  read() {
    if (!this.connected) return null;
    const b = this.binds();
    let steer = this.lx;
    if (this.down(14)) steer = -1; if (this.down(15)) steer = 1;
    const tuck = Math.max(this.value(7), this.value(b.tuck));
    const brake = Math.max(this.value(6), this.value(b.brake));
    const hype = this.down(b.hype) ? 1 : 0;
    return { steer, tuck, brake, hype, slow: this.down(b.slow) ? 1 : 0 };
  }

  rumble(strong, weak, ms) {
    if (this.settings.rumble === false) return;
    const gp = this.gp, a = gp?.vibrationActuator;
    try {
      if (a?.playEffect) a.playEffect('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak });
      else if (gp?.hapticActuators?.[0]?.pulse) gp.hapticActuators[0].pulse(Math.max(strong, weak), ms);
    } catch {}
  }
}

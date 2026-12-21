// One input model for every device: steer (-1..1), tuck (0..1), brake (0..1),
// hype. Keyboard, gamepad (pad.js), touch (touch.js) and WebXR controllers /
// head lean all feed it; the strongest steer wins.
export class Input {
  constructor(pads, touch) {
    this.pads = pads; this.touch = touch;
    this.keys = new Set();
    this.xr = { steer: 0, tuck: 0, brake: 0, hype: 0, slow: 0, cannon: 0, reach: 0 };
    this.pressed = new Set();
    addEventListener('keydown', (e) => {
      if (!this.keys.has(e.code)) this.pressed.add(e.code);
      this.keys.add(e.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Tab'].includes(e.code) && !(e.target instanceof HTMLButtonElement && ['Space'].includes(e.code))) e.preventDefault();
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }
  take(code) { const had = this.pressed.has(code); this.pressed.delete(code); return had; }
  endFrame() { this.pressed.clear(); }
  // keyboard only (split screen: the keyboard is one player)
  // which: 'all' (one keyboard rider), 'wasd' or 'arrows' (two riders sharing it)
  readKeys(which = 'all') {
    const k = this.keys, w = which !== 'arrows', ar = which !== 'wasd';
    const on = (c) => k.has(c);
    return {
      steer: ((ar && on('ArrowRight')) || (w && on('KeyD')) ? 1 : 0) - ((ar && on('ArrowLeft')) || (w && on('KeyA')) ? 1 : 0),
      tuck: (ar && on('ArrowUp')) || (w && (on('KeyW') || on('Space'))) ? 1 : 0,
      brake: (ar && on('ArrowDown')) || (w && on('KeyS')) ? 1 : 0,
      hype: (w && (on('ShiftLeft') || on('KeyE'))) || (ar && (on('ShiftRight') || (which === 'arrows' && on('Slash')))) ? 1 : 0,
      slow: (w && on('KeyQ')) || (which === 'arrows' && on('Period')) ? 1 : 0,
    };
  }
  read() {
    const k = this.keys;
    let steer = (k.has('ArrowRight') || k.has('KeyD') ? 1 : 0) - (k.has('ArrowLeft') || k.has('KeyA') ? 1 : 0);
    let tuck = k.has('ArrowUp') || k.has('KeyW') || k.has('Space') ? 1 : 0;
    let brake = k.has('ArrowDown') || k.has('KeyS') ? 1 : 0;
    let hype = k.has('ShiftLeft') || k.has('ShiftRight') || k.has('KeyE') || this.xr.hype ? 1 : 0;
    let slow = k.has('KeyQ') ? 1 : 0;
    for (const src of [this.pads.read(), this.touch.read(), this.xr]) {
      if (!src) continue;
      if (Math.abs(src.steer) > Math.abs(steer)) steer = src.steer;
      tuck = Math.max(tuck, src.tuck); brake = Math.max(brake, src.brake); hype = Math.max(hype, src.hype ? 1 : 0); slow = Math.max(slow, src.slow ? 1 : 0);
    }
    return { steer: Math.max(-1, Math.min(1, steer)), tuck, brake, hype, slow, reach: this.xr.reach ? 1 : 0 };
  }
}

// Touch controls. Three steering styles (save.settings.touchSteer):
//  'drag'  - a floating thumb stick: touch anywhere on the left of the screen
//            and slide; analog, re-centres wherever your thumb lands (default)
//  'tilt'  - turn the phone like a steering wheel (recentred at each start)
//  'zones' - hold the left or right half of the screen
// Right-thumb buttons: TUCK (hold), BRAKE (hold), HYPE (tap). Multi-touch
// safe (each finger is tracked by its pointer id).
const $ = (id) => document.getElementById(id);

export class TouchControls {
  constructor(settings, hud) {
    this.settings = settings;
    this.steer = 0; this.tuck = 0; this.brake = 0; this.hype = 0; this.slow = 0; this.fire = false;
    this.used = false; this.stickId = null; this.ox = 0; this.oy = 0;
    this.tilt = 0; this.tilt0 = null; this.tiltOK = false;
    const host = $('hud');
    host.insertAdjacentHTML('beforeend', `
      <div id="tzone"><div id="tring"><div id="tknob"></div></div></div>
      <div id="tbtns">
        <button id="tb-hype" class="tb" aria-label="Hype">HYPE</button>
        <button id="tb-cannon" class="tb" aria-label="Water cannon">SPLASH<i id="tb-ammo"></i></button>
        <button id="tb-slow" class="tb" aria-label="Slow motion">SLO-MO</button>
        <button id="tb-brake" class="tb" aria-label="Brake">BRAKE</button>
        <button id="tb-tuck" class="tb" aria-label="Tuck">TUCK</button>
      </div>`);
    this.zone = $('tzone'); this.ring = $('tring'); this.knob = $('tknob');
    const z = this.zone;
    z.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      this.used = true;
      if (this.stickId !== null) return;
      this.stickId = e.pointerId; try { z.setPointerCapture(e.pointerId); } catch {}
      this.ox = e.clientX; this.oy = e.clientY;
      this.zoneSide = e.clientX < innerWidth / 2 ? -1 : 1;
      this.ring.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`;
      this.ring.classList.add('on');
      this.move(e);
    });
    z.addEventListener('pointermove', (e) => { if (e.pointerId === this.stickId) this.move(e); });
    const up = (e) => {
      if (e.pointerId !== this.stickId) return;
      this.stickId = null; this.dragSteer = 0; this.zoneSide = 0;
      this.ring.classList.remove('on'); this.knob.style.transform = '';
    };
    z.addEventListener('pointerup', up); z.addEventListener('pointercancel', up);
    const hold = (id, key) => {
      const b = $(id);
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); this.used = true; this[key] = 1; b.classList.add('down'); try { b.setPointerCapture(e.pointerId); } catch {} this.buzz(12); });
      const off = () => { this[key] = 0; b.classList.remove('down'); };
      b.addEventListener('pointerup', off); b.addEventListener('pointercancel', off); b.addEventListener('lostpointercapture', off);
    };
    hold('tb-tuck', 'tuck'); hold('tb-brake', 'brake'); hold('tb-hype', 'hype'); hold('tb-slow', 'slow');
    $('tb-cannon').addEventListener('pointerdown', (e) => { e.preventDefault(); this.used = true; this.fire = true; this.buzz(15); });
    for (const el of [z, $('tbtns')]) el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('deviceorientation', (e) => this.orient(e));
  }
  move(e) {
    const R = 70 * { low: 1.3, normal: 1, high: 0.75 }[this.settings.touchSens || 'normal'];
    let dx = e.clientX - this.ox; const dy = e.clientY - this.oy;
    // let the stick origin follow if the thumb drifts far past the edge
    if (Math.abs(dx) > R * 1.4) { this.ox += dx - Math.sign(dx) * R * 1.4; dx = Math.sign(dx) * R * 1.4; this.ring.style.transform = `translate(${this.ox}px, ${this.oy}px)`; }
    this.dragSteer = Math.max(-1, Math.min(1, dx / R));
    this.dragUp = Math.max(-1, Math.min(1, -dy / R));
    const Ry = this.free ? R : R * 0.5; // the Gauntlet drives forward and back too
    this.knob.style.transform = `translate(${Math.max(-R, Math.min(R, dx))}px, ${Math.max(-Ry, Math.min(Ry, dy))}px)`;
  }
  get up() { return this.free && this.stickId !== null ? this.dragUp || 0 : 0; }
  orient(e) {
    if (e.beta == null) return;
    this.tiltOK = true;
    const ang = (screen.orientation?.angle ?? window.orientation ?? 0) % 360;
    // like a steering wheel in landscape, side-to-side lean in portrait
    const raw = ang === 90 ? e.beta : (ang === 270 || ang === -90) ? -e.beta : e.gamma;
    if (this.tilt0 == null) this.tilt0 = raw;
    this.tilt = raw - this.tilt0;
  }
  recenter() { this.tilt0 = null; }
  // iOS needs a user gesture to grant motion access
  async askTilt() {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && DeviceOrientationEvent.requestPermission) {
        return (await DeviceOrientationEvent.requestPermission()) === 'granted';
      }
    } catch { return false; }
    return true;
  }
  read() {
    const mode = this.settings.touchSteer || 'drag';
    let steer = 0;
    if (mode === 'tilt' && this.tiltOK) {
      const range = { low: 32, normal: 24, high: 16 }[this.settings.touchSens || 'normal'];
      const t = this.tilt / range, d = 0.08;
      steer = Math.abs(t) < d ? 0 : Math.sign(t) * Math.min(1, (Math.abs(t) - d) / (1 - d));
    } else if (mode === 'zones') steer = this.stickId !== null ? this.zoneSide : 0;
    else steer = this.stickId !== null ? this.dragSteer || 0 : 0;
    return { steer, tuck: this.tuck, brake: this.brake, hype: this.hype, slow: this.slow };
  }
  buzz(ms) { if (this.settings.rumble !== false && navigator.vibrate) try { navigator.vibrate(ms); } catch {} }
}

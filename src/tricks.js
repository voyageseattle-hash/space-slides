// Player tricks. Everything here is something the rider does on purpose;
// carved course sections (loops, corkscrews...) are course events, scored in main.js.
//
// In the air (kicker jumps and launch-out freefall):
//   steer      spin (yaw), counted in half turns
//   tuck       front flip      brake  back flip
//   cannon     grab (style multiplier)
//   land on the beat for x1.5; flips must be landed upright or they don't count
// On the tube:
//   barrel roll (over the top), chained rolls, wall ride (hold on the wall),
//   ceiling ride (hold upside down)

const TAU = Math.PI * 2;
const wrapPi = (a) => a - TAU * Math.floor((a + Math.PI) / TAU);

export const FLIP_RATE = 6.2; // rad/s at full tuck/brake
export const SPIN_RATE = 7;

// shown on the Controls screen; each entry is a real, separately scored trick
export const TRICK_LIST = [
  ['Spin 180 / 360 / 540…', 'In the air: steer left or right', 'air'],
  ['Front flip', 'In the air: hold tuck', 'air'],
  ['Backflip', 'In the air: hold brake', 'air'],
  ['Nova / Comet flips', 'In the air: spin and flip together', 'air'],
  ['Star grab', 'In the air: press water cannon', 'air'],
  ['On-beat landing ×1.5', 'Touch down on the beat', 'air'],
  ['Barrel roll', 'On the tube: steer up and over the top', 'tube'],
  ['Double / triple barrel', 'Chain rolls within 3.5 s', 'tube'],
  ['Wall ride', 'Hold yourself high on the wall', 'tube'],
  ['Ceiling ride', 'Hold yourself upside down', 'tube'],
];

export function airBegin(o) {
  o.tk = { spin: 0, flip: 0, grab: 0, grabT: 0, t: 0 };
}

export function airStep(o, inp, dt) {
  const k = o.tk || (airBegin(o), o.tk);
  k.t += dt;
  k.flip += ((inp.tuck || 0) - (inp.brake || 0)) * FLIP_RATE * dt;
  k.grabT = Math.max(0, k.grabT - dt);
  o.flip = k.flip;
}

export function grab(o) {
  const k = o.tk;
  if (!k || k.grabT > 0.25) return false;
  k.grab++; k.grabT = 0.9;
  return true;
}

// spin = total yaw (rad). Returns a trick card or null, plus the leftover
// rotations so the rider can settle smoothly instead of snapping.
export function airLand(o, spin, beatErr) {
  const k = o.tk; o.tk = null;
  if (!k) return null;
  const half = Math.min(8, Math.floor(Math.abs(spin) / Math.PI + 0.25));
  const fl = k.flip, nFlip = Math.floor(Math.abs(fl) / TAU + 0.2);
  const rem = wrapPi(fl);
  const clean = Math.abs(rem) < 1.15;
  const flips = clean ? Math.min(4, nFlip) : 0;
  const front = fl > 0;
  o.flipRes = rem; o.spinRes = wrapPi(spin);
  if (!half && !nFlip && !k.grab) return null;
  const chips = [];
  let pts = 0, name = '';
  const deg = half * 180;
  const mult = ['', '', 'DOUBLE ', 'TRIPLE ', 'QUAD '][Math.min(flips, 4)];
  if (flips && half) { name = `${mult}${front ? 'NOVA' : 'COMET'} ${deg}`; pts = (flips * (front ? 300 : 340) + half * 110) * 1.25; }
  else if (flips) { name = front ? `${mult}FRONT FLIP` : `${mult}BACKFLIP`; pts = flips * (front ? 300 : 340); }
  else if (half) { name = `${deg} SPIN`; pts = half * 110; }
  if (half) chips.push(`↻ ${deg}`);
  if (flips) chips.push(`${front ? '⤵' : '⤴'} ${flips > 1 ? flips + '× ' : ''}${front ? 'FRONT' : 'BACK'}`);
  if (k.grab) {
    chips.push('✋ GRAB');
    if (pts) pts *= 1.3; else { name = 'STAR GRAB'; pts = 200; }
  }
  const sketchy = nFlip > 0 && !clean || (!clean && Math.abs(fl) > 2);
  if (sketchy) {
    chips.push('✖ SKETCHY');
    if (!pts) { return { name: 'SKETCHY LANDING', pts: 0, chips, sketchy: true, color: '#ff8a8a' }; }
    pts *= 0.5;
  }
  const onBeat = beatErr < 0.15;
  if (onBeat && pts) { pts *= 1.5; chips.push('♪ ON BEAT'); }
  const big = flips >= 2 || half >= 4 || (flips && half >= 2);
  return { name, pts: Math.round(pts), chips, sketchy, big, color: flips ? (front ? '#ff9bd4' : '#9f8bff') : '#ffd05e' };
}

// on-tube tricks; call every step while on the tube. Returns a trick card or null.
export function tubeStep(o, dt, rolled) {
  const t = o.tt || (o.tt = { wall: 0, ceil: 0, rollN: 0, rollT: 9 });
  t.rollT += dt;
  let out = null;
  if (rolled) {
    t.rollN = t.rollT < 3.5 ? t.rollN + 1 : 1; t.rollT = 0;
    const n = t.rollN;
    const name = n === 1 ? 'BARREL ROLL' : n === 2 ? 'DOUBLE BARREL' : n === 3 ? 'TRIPLE BARREL' : `BARREL STORM ×${n}`;
    out = { name, pts: 200 * n, chips: [`⟳ ${n > 1 ? n + '× ' : ''}ROLL`], color: '#7ff6ff', big: n >= 3, roll: n };
  }
  const a = Math.abs(o.th);
  // only yours if you steered into it; banked turns can carry anyone up there
  if (a > 1.1) t.eff = Math.max(t.eff || 0, Math.abs(o.steerAcc || 0)); else if (!t.wall && !t.ceil) t.eff = 0;
  const onWall = a > 1.3 && a < 2.3, onCeil = a >= 2.3;
  // a stint ends when you leave the band; award what you held
  if (onCeil) t.ceil += dt; else if (t.ceil > 0) { if (t.ceil >= 0.6 && t.eff > 0.3 && !out) out = hold('CEILING RIDE', t.ceil, 120, 150, '⤒', '#ff9bd4'); t.ceil = 0; }
  if (onWall || onCeil) t.wall += dt; else if (t.wall > 0) { if (t.wall >= 1.5 && t.eff > 0.3 && !out) out = hold('WALL RIDE', t.wall, 60, 60, '⇡', '#9fffb0'); t.wall = 0; }
  return out;
}
function hold(name, secs, base, per, icon, color) {
  return { name, pts: Math.round(base + per * secs), chips: [`${icon} ${secs.toFixed(1)} s`], color };
}

// live readout while a trick is in progress (or '')
export function liveText(o) {
  if (o.tk) {
    const k = o.tk, half = Math.floor(Math.abs(o.spin || 0) / Math.PI + 0.25), fl = Math.floor(Math.abs(k.flip) / TAU + 0.2);
    const bits = [];
    if (half) bits.push(`↻ ${half * 180}`);
    if (fl) bits.push(`${k.flip > 0 ? '⤵' : '⤴'} ${fl}`);
    if (k.grab) bits.push('✋');
    return bits.join('  ');
  }
  const t = o.tt;
  if (t && !(t.eff > 0.3)) return '';
  if (t && t.ceil > 0.3) return `⤒ CEILING ${t.ceil.toFixed(1)} s`;
  if (t && t.wall > 0.6) return `⇡ WALL ${t.wall.toFixed(1)} s`;
  return '';
}

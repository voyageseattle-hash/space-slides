// Audio engine and mix bus.
//   music ──► musicBus ──► duck ─┐
//   sfx   ──► sfxBus  ───────────┼──► mixBus ──► limiter ──► clip ──► out
//   water ──► bed     ───────────┘
// Tracks are pre-mastered to -14 LUFS / -1.5 dBTP, so one music level works
// for all of them. SFX briefly duck the music, a fast compressor on the
// master holds the sum down, and a soft clipper after it catches the few ms
// the compressor's attack lets through (Web Audio's compressor also adds
// makeup gain, so on its own the sum went over 0 dBFS on sound hits).
//
// Mix targets, measured through this exact chain with audio-tools/mixcheck
// (a scripted ride, all 5 levels; "vs music" = the sound's own loudness
// against the music at that moment):
//   music in a ride   -17.0 to -17.8 LUFS integrated, mix about -16.4
//   big moments       launch, swell, catch, crash, splash, star, warp,
//                     trick(1/2): level with the music, -1 to +3 dB
//   gameplay ticks    pickup, pad, bump, cannon, choose, trick(0): 2-6 dB under
//   UI and slow-mo    slowIn/Out, menu clicks on the title: 5-9 dB under
//   water bed         about -27 LUFS (max -25.5 flat out)
//   master peak       -0.5 dBFS (soft clip ceiling -0.45)
// LEVELS is each sound's trim in dB on top of its synth volume; retune here,
// not at the call site. New sounds: add a method that starts with this.lv(name),
// plays its voices through this._t() / this._n() (not tone/noise, which reset
// the trim) and has an entry here.
export const LEVELS = {
  pickup: 8, pad: 10, bump: 8, cannon: 8.5, choose: 10.5,
  star: 5.5, crash: 8, launch: 7, catch: 1.5, splashHit: 7, warp: 4,
  slowIn: 4, slowOut: 4, swell: 2, trick: 4,
  pump: 7, count: 8, power: 6, wave: 7, lap: 5,
  tone: 0, noise: 0,
};
export class Audio {
  constructor() { this.ctx = null; this.muted = false; this.ready = []; this._k = 1; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const ctx = (this.ctx = new C({ latencyHint: 'interactive' }));
    this.out = ctx.createGain(); this.out.gain.value = this.muted ? 0 : 1;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -3; this.limiter.knee.value = 0; this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002; this.limiter.release.value = 0.12;
    // soft clip: linear up to 0.75, then a tanh knee that never passes 0.95
    // (-0.45 dBFS); the 0.5 pre-gain lets the curve cover inputs up to +-2
    this.clipIn = ctx.createGain(); this.clipIn.gain.value = 0.5;
    this.clip = ctx.createWaveShaper(); this.clip.oversample = '2x';
    const N = 4097, curve = new Float32Array(N);
    for (let i = 0; i < N; i++) {
      const x = (i / (N - 1)) * 4 - 2, a = Math.abs(x);
      curve[i] = a < 0.75 ? x : Math.sign(x) * (0.75 + 0.2 * Math.tanh((a - 0.75) / 0.2));
    }
    this.clip.curve = curve;
    this.mixBus = ctx.createGain(); this.mixBus.gain.value = 1.0;
    this.mixBus.connect(this.limiter).connect(this.clipIn).connect(this.clip).connect(this.out).connect(ctx.destination);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.62;
    this.duckGain = ctx.createGain(); this.duckGain.gain.value = 1;
    // slow-mo darkens the music as well as slowing it
    this.slowLP = ctx.createBiquadFilter(); this.slowLP.type = 'lowpass'; this.slowLP.frequency.value = 20000; this.slowLP.Q.value = 0.7;
    this.musicBus.connect(this.slowLP).connect(this.duckGain).connect(this.mixBus);
    this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = 1.75;
    // SFX EQ: high-pass keeps sub rumble off the kick's turf, a small 2.5 kHz
    // lift helps blips cut through the drops, and a gentle top shelf keeps
    // raw saws from getting harsh
    this.sfxHP = ctx.createBiquadFilter(); this.sfxHP.type = 'highpass'; this.sfxHP.frequency.value = 45; this.sfxHP.Q.value = 0.7;
    this.sfxPres = ctx.createBiquadFilter(); this.sfxPres.type = 'peaking'; this.sfxPres.frequency.value = 2500; this.sfxPres.Q.value = 0.8; this.sfxPres.gain.value = 2;
    this.sfxTone = ctx.createBiquadFilter(); this.sfxTone.type = 'highshelf'; this.sfxTone.frequency.value = 7000; this.sfxTone.gain.value = -4;
    this.sfxBus.connect(this.sfxHP).connect(this.sfxPres).connect(this.sfxTone).connect(this.mixBus);
    // water bed: pink-ish noise through a speed-driven lowpass
    const len = ctx.sampleRate * 2, buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch); let b = 0;
      for (let i = 0; i < len; i++) { b = 0.97 * b + 0.03 * (Math.random() * 2 - 1); d[i] = b * 3 + (Math.random() * 2 - 1) * 0.08; }
    }
    const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
    this.filt = ctx.createBiquadFilter(); this.filt.type = 'lowpass'; this.filt.frequency.value = 500; this.filt.Q.value = 0.5;
    this.bed = ctx.createGain(); this.bed.gain.value = 0;
    src.connect(this.filt).connect(this.bed).connect(this.mixBus); src.start();
    this.ready.forEach((f) => f(ctx)); this.ready = [];
  }
  onReady(f) { if (this.ctx) f(this.ctx); else this.ready.push(f); }
  setSpeed(v, air) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.filt.frequency.setTargetAtTime(air ? 300 : 350 + v * 25, t, 0.15);
    this.bed.gain.setTargetAtTime(air ? 0.02 : Math.min(0.16, 0.03 + v / 450), t, 0.15);
  }
  setMuted(m) { this.muted = m; if (this.out) this.out.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.05); }
  // dip the music under an important sound, then recover
  duck(amount = 0.55, hold = 0.12) {
    if (!this.ctx) return;
    const g = this.duckGain.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(amount, t, 0.015);
    g.setTargetAtTime(1, t + hold, 0.18);
  }
  // set the level trim for the sound about to be played (see LEVELS)
  lv(name) { this._k = Math.pow(10, (LEVELS[name] ?? 0) / 20); return this; }
  // public one-off voices (e.g. the hard-landing thud in main.js) use their
  // own trim, so they never inherit the last sound's LEVELS entry
  tone(...a) { this.lv('tone'); return this._t(...a); }
  noise(...a) { this.lv('noise'); return this._n(...a); }
  _t(freq, dur = 0.18, type = 'sine', vol = 0.25, slide = 0, cutoff = 6000, when = 0) {
    if (!this.ctx) return;
    vol *= this._k;
    const t = this.ctx.currentTime + when, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.sfxBus); o.start(t); o.stop(t + dur + 0.05);
  }
  // filtered white noise with a frequency sweep and a shaped envelope
  // (rise > 0: swells up over the whole length, else a hit that decays)
  _n(dur, type = 'bandpass', f0 = 2000, f1 = f0, vol = 0.1, when = 0, rise = 0, q = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime + when;
    if (!this._nb) {
      const b = (this._nb = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate)), d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource(); src.buffer = this._nb; src.loop = true;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain(); vol *= this._k;
    g.gain.setValueAtTime(0.0001, t);
    if (rise > 0) { g.gain.exponentialRampToValueAtTime(vol, t + dur); g.gain.setTargetAtTime(0.0001, t + dur, 0.04); }
    else { g.gain.exponentialRampToValueAtTime(vol, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); }
    src.connect(f).connect(g).connect(this.sfxBus); src.start(t, Math.random()); src.stop(t + dur + 0.3);
  }
  // rising swell that peaks `secs` from now (telegraphs a big launch):
  // a noise wash opening upward, a saw riser and a reverse-cymbal hiss
  swell(secs = 2) {
    this.lv('swell'); const d = Math.max(0.4, secs);
    this._n(d, 'bandpass', 300, 6000, 0.12, 0, 1, 0.8);
    this._n(d, 'highpass', 4000, 9000, 0.05, 0, 1, 0.7);
    this._t(110, d, 'sawtooth', 0.05, 4, 2600);
    this._t(165, d, 'sawtooth', 0.035, 4, 2600);
  }
  // landing a trick: 0 small, 1 big, 2 huge (bigger = longer arpeggio,
  // octave sparkle and a whoosh)
  trick(level = 0) {
    const n = Math.max(0, Math.min(2, level | 0));
    this.lv('trick');
    if (n >= 1) this.duck(n === 2 ? 0.55 : 0.7, 0.15 + 0.1 * n);
    const steps = [[0, 7], [0, 4, 7, 12], [0, 4, 7, 12, 16, 19]][n];
    steps.forEach((s, i) => this._t(784 * Math.pow(2, s / 12), 0.16 + 0.04 * n, 'triangle', [0.13, 0.08, 0.07][n], 0, 5500, i * 0.05));
    if (n >= 1) this._t(784 * 4, 0.3, 'sine', 0.025, 1, 8000, steps.length * 0.05);
    if (n === 2) { this._n(0.45, 'bandpass', 800, 5000, 0.045, 0, 0, 0.9); this._t(98, 0.4, 'sine', 0.1, 0.5); }
  }
  pickup(streak) {
    // the streak climbs the scale; higher notes are trimmed ~0.3 dB per
    // semitone so the top of a streak doesn't jump out of the mix
    this.lv('pickup'); const n = [0, 2, 4, 7, 9, 12, 14, 16][Math.min(streak, 7)];
    this._t(880 * Math.pow(2, n / 12), 0.14, 'triangle', 0.12 * Math.pow(10, -0.3 * n / 20), 0, 5000);
  }
  pad() { this.lv('pad'); this.duck(0.7, 0.1); this._t(180, 0.35, 'sawtooth', 0.08, 3, 1800); }
  bump() { this.lv('bump'); this._t(110, 0.14, 'triangle', 0.12, 0.5, 900); }
  choose() { this.lv('choose'); this._t(1046, 0.07, 'sine', 0.06); }
  star() { this.lv('star'); this.duck(0.6, 0.25); [0, 4, 7, 12].forEach((n, i) => this._t(659 * Math.pow(2, n / 12), 0.22, 'triangle', 0.1, 0, 5000, i * 0.07)); }
  // beat pump: a tuned kick that climbs a pentatonic with the chain
  pump(n) { this.lv('pump'); const f = 196 * Math.pow(2, [0, 3, 5, 7, 10, 12, 15, 17][Math.min(7, n - 1)] / 12); this._t(f / 2, 0.12, 'sine', 0.14, 0.6); this._t(f * 2, 0.1, 'triangle', 0.045 + 0.004 * n); }
  count(go) { this.lv('count'); if (go) { this.duck(0.6, 0.2); [0, 7, 12].forEach((k) => this._t(523 * Math.pow(2, k / 12), 0.5, 'square', 0.035, 0, 4000)); } else this._t(523, 0.14, 'square', 0.05, 0, 3000); }
  power(use) { this.lv('power'); (use ? [0, 7, 12, 19] : [0, 4, 9]).forEach((k, i) => this._t(587 * Math.pow(2, k / 12), 0.18, 'triangle', 0.08, 0, 6000, i * 0.05)); if (use) this._t(140, 0.6, 'sawtooth', 0.06, 5, 2400); }
  wave() { this.lv('wave'); this.duck(0.6, 0.4); this._t(70, 1.1, 'sine', 0.16, 1.6); this._n(1.2, 'lowpass', 500, 3200, 0.16, 0, 0.8); }
  lap(last) { this.lv('lap'); this.duck(0.55, 0.4); (last ? [0, 4, 7, 12, 16, 19] : [0, 7, 12]).forEach((k, i) => this._t(440 * Math.pow(2, k / 12), 0.3, 'square', 0.03, 0, 4500, i * 0.07)); }
  crash() { this.lv('crash'); this.duck(0.45, 0.3); this._t(90, 0.5, 'sawtooth', 0.14, 0.4, 600); this._t(220, 0.25, 'square', 0.05, 0.3, 1200); }
  launch(dur) { this.lv('launch'); this.duck(0.6, 0.3); this._t(70, 0.6, 'sawtooth', 0.09, 0.4, 900); this._t(220, dur, 'sawtooth', 0.04, 4, 3200); this._t(330, dur, 'sine', 0.03, 4); }
  catch() { this.lv('catch'); this.duck(0.55, 0.2); this._t(55, 0.9, 'sine', 0.22, 0.5); this._t(110, 0.5, 'square', 0.05, 0.6, 1200); this._t(880, 0.25, 'sine', 0.05, 1.5); }
  cannon() { this.lv('cannon'); this._t(900, 0.18, 'sawtooth', 0.04, 0.3, 2600); this._t(180, 0.22, 'triangle', 0.08, 0.5, 1200); }
  splashHit() { this.lv('splashHit'); this.duck(0.6, 0.15); this._t(160, 0.3, 'sine', 0.16, 0.4); this._t(1400, 0.2, 'triangle', 0.04, 0.4, 5000); }
  slowIn() { this.lv('slowIn'); this._t(300, 0.5, 'sine', 0.06, 0.35); }
  slowOut() { this.lv('slowOut'); this._t(120, 0.35, 'sine', 0.06, 2.4); }
  setSlow(k) { if (this.slowLP) this.slowLP.frequency.setTargetAtTime(20000 * Math.pow(0.12, k), this.ctx.currentTime, 0.05); }
  warp() { this.lv('warp'); this.duck(0.5, 0.6); this._t(110, 1.4, 'sawtooth', 0.07, 8, 2500); this._t(165, 1.4, 'sine', 0.08, 6); }
}

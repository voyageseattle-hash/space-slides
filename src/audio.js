// Audio engine and mix bus.
//   music ──► musicBus ──► duck ─┐
//   sfx   ──► sfxBus  ───────────┼──► mixBus ──► limiter ──► out
//   water ──► bed     ───────────┘
// Tracks are pre-mastered to -14 LUFS / -1.5 dBTP, so one music level works
// for all of them. SFX briefly duck the music, and a brickwall-style limiter
// on the master keeps the sum from ever clipping.
export class Audio {
  constructor() { this.ctx = null; this.muted = false; this.ready = []; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return;
    const ctx = (this.ctx = new C({ latencyHint: 'interactive' }));
    this.out = ctx.createGain(); this.out.gain.value = this.muted ? 0 : 1;
    this.limiter = ctx.createDynamicsCompressor();
    Object.assign(this.limiter, {});
    this.limiter.threshold.value = -2; this.limiter.knee.value = 0; this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002; this.limiter.release.value = 0.12;
    this.mixBus = ctx.createGain(); this.mixBus.gain.value = 0.9;
    this.mixBus.connect(this.limiter).connect(this.out).connect(ctx.destination);
    this.musicBus = ctx.createGain(); this.musicBus.gain.value = 0.62;
    this.duckGain = ctx.createGain(); this.duckGain.gain.value = 1;
    // slow-mo darkens the music as well as slowing it
    this.slowLP = ctx.createBiquadFilter(); this.slowLP.type = 'lowpass'; this.slowLP.frequency.value = 20000; this.slowLP.Q.value = 0.7;
    this.musicBus.connect(this.slowLP).connect(this.duckGain).connect(this.mixBus);
    this.sfxBus = ctx.createGain(); this.sfxBus.gain.value = 0.55;
    // gentle high shelf cut so synthetic SFX never sound harsh
    this.sfxTone = ctx.createBiquadFilter(); this.sfxTone.type = 'highshelf'; this.sfxTone.frequency.value = 5000; this.sfxTone.gain.value = -6;
    this.sfxBus.connect(this.sfxTone).connect(this.mixBus);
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
  tone(freq, dur = 0.18, type = 'sine', vol = 0.25, slide = 0, cutoff = 6000, when = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + when, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    const f = this.ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cutoff;
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(this.sfxBus); o.start(t); o.stop(t + dur + 0.05);
  }
  pickup(streak) { const n = [0, 2, 4, 7, 9, 12, 14, 16][Math.min(streak, 7)]; this.tone(880 * Math.pow(2, n / 12), 0.14, 'triangle', 0.12, 0, 5000); }
  pad() { this.duck(0.7, 0.1); this.tone(180, 0.35, 'sawtooth', 0.08, 3, 1800); }
  bump() { this.tone(110, 0.14, 'triangle', 0.12, 0.5, 900); }
  choose() { this.tone(1046, 0.07, 'sine', 0.06); }
  star() { this.duck(0.6, 0.25); [0, 4, 7, 12].forEach((n, i) => this.tone(659 * Math.pow(2, n / 12), 0.22, 'triangle', 0.1, 0, 5000, i * 0.07)); }
  crash() { this.duck(0.45, 0.3); this.tone(90, 0.5, 'sawtooth', 0.14, 0.4, 600); this.tone(220, 0.25, 'square', 0.05, 0.3, 1200); }
  launch(dur) { this.duck(0.6, 0.3); this.tone(70, 0.6, 'sawtooth', 0.09, 0.4, 900); this.tone(220, dur, 'sawtooth', 0.04, 4, 3200); this.tone(330, dur, 'sine', 0.03, 4); }
  catch() { this.tone(55, 0.9, 'sine', 0.22, 0.5); this.tone(110, 0.5, 'square', 0.05, 0.6, 1200); this.tone(880, 0.25, 'sine', 0.05, 1.5); }
  cannon() { this.tone(900, 0.18, 'sawtooth', 0.04, 0.3, 2600); this.tone(180, 0.22, 'triangle', 0.08, 0.5, 1200); }
  splashHit() { this.duck(0.6, 0.15); this.tone(160, 0.3, 'sine', 0.16, 0.4); this.tone(1400, 0.2, 'triangle', 0.04, 0.4, 5000); }
  slowIn() { this.tone(300, 0.5, 'sine', 0.06, 0.35); }
  slowOut() { this.tone(120, 0.35, 'sine', 0.06, 2.4); }
  setSlow(k) { if (this.slowLP) this.slowLP.frequency.setTargetAtTime(20000 * Math.pow(0.12, k), this.ctx.currentTime, 0.05); }
  warp() { this.duck(0.5, 0.6); this.tone(110, 1.4, 'sawtooth', 0.07, 8, 2500); this.tone(165, 1.4, 'sine', 0.08, 6); }
}

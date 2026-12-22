// Original soundtrack with an exact beat grid (tracks are generated at a known
// BPM starting on beat 1), so visuals and gameplay lock to the music.
// Playback goes through the Audio mix bus (ducking + master limiter). If the
// files can't be fetched (e.g. opened from disk), it falls back to <audio>.
import { CALM } from './calm.js';
import tracks from './tracks.json';

export const BEAT = { t: 0, phase: 0, pulse: 0, bar: 0, energy: 0.6, bpm: 120, index: 0, layers: 3 };
// level tracks come as 3 stems that build with your combo: base (kick, bass,
// chords, pad), groove (hats, claps, rolls) and top (lead, arps)
const STEMS = ['base', 'groove', 'top'];
const HAS_STEMS = new Set(['l1', 'l2', 'l3', 'l4', 'l5']);
// shared shader uniforms (same objects are plugged into many materials)
export const MU = { uBeat: { value: 0 }, uBeatT: { value: 0 }, uEnergy: { value: 0.6 }, uHype: { value: 0 } };

export const CREDITS = Object.entries(tracks).map(([k, t]) => ({ key: k, ...t }));

export class Music {
  constructor(audio) {
    this.audio = audio;
    this.buffers = {}; this.loading = {};
    this.key = null; this.info = tracks.title;
    this.cur = null; // { src, gain, start, el }
    this.clock = 0;
    this.muted = false;
    this.layers = { groove: 0, top: 0 }; this.cutoff = 20000; this.onLayer = null;
  }
  async fetchBuf(ctx, name) {
    const r = await fetch(`music/${name}.mp3`);
    if (!r.ok) throw new Error(r.status);
    return ctx.decodeAudioData(await r.arrayBuffer());
  }
  load(key) {
    if (this.loading[key]) return this.loading[key];
    this.loading[key] = new Promise((res) => {
      this.audio.onReady(async (ctx) => {
        try {
          if (HAS_STEMS.has(key)) {
            try {
              const b = await Promise.all(STEMS.map((s) => this.fetchBuf(ctx, `${key}_${s}`)));
              this.buffers[key] = { stems: Object.fromEntries(STEMS.map((s, i) => [s, b[i]])), duration: b[0].duration };
            } catch { this.buffers[key] = await this.fetchBuf(ctx, key); }
          } else this.buffers[key] = await this.fetchBuf(ctx, key);
        } catch { this.buffers[key] = null; }
        res(this.buffers[key]);
      });
    });
    return this.loading[key];
  }
  preload(keys) { keys.forEach((k) => this.load(k)); }
  async play(key) {
    if (this.key === key) return;
    this.key = key; this.info = tracks[key];
    const buf = await this.load(key);
    if (this.key !== key) return; // superseded while loading
    const a = this.audio, ctx = a.ctx;
    const old = this.cur;
    if (old) {
      if (old.gain) { old.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.25); for (const s of old.srcs) s.stop(ctx.currentTime + 1.5); }
      if (old.el) { const el = old.el; const iv = setInterval(() => { el.volume = Math.max(0, el.volume - 0.08); if (el.volume <= 0) { el.pause(); clearInterval(iv); } }, 50); }
    }
    if (buf) {
      const gain = ctx.createGain(); gain.gain.value = 0.0001;
      gain.connect(a.musicBus);
      const start = ctx.currentTime + 0.05;
      const cur = { gain, start, dur: buf.duration, srcs: [], g: {}, pos: 0, last: start };
      const add = (b, dest) => { const src = ctx.createBufferSource(); src.buffer = b; src.loop = true; src.playbackRate.value = this.rate ?? 1; src.connect(dest); src.start(start); cur.srcs.push(src); return src; };
      if (buf.stems) {
        // base runs through a low-pass that opens up as you play well
        cur.filter = ctx.createBiquadFilter(); cur.filter.type = 'lowpass'; cur.filter.Q.value = 0.9;
        cur.filter.frequency.value = this.cutoff;
        cur.filter.connect(gain);
        add(buf.stems.base, cur.filter);
        for (const s of ['groove', 'top']) {
          const g = ctx.createGain(); g.gain.value = this.layers[s] ? 1 : 0.0001; g.connect(gain);
          add(buf.stems[s], g); cur.g[s] = g;
        }
      } else add(buf, gain);
      gain.gain.setTargetAtTime(1, start, 0.15);
      this.cur = cur;
    } else {
      const el = new window.Audio(`music/${key}.mp3`);
      el.loop = true; el.volume = this.muted ? 0 : 0.6; el.play().catch(() => {});
      this.cur = { el };
    }
  }
  setMuted(m) { this.muted = m; if (this.cur?.el) this.cur.el.volume = m ? 0 : 0.6; }
  update(dt) {
    const info = this.info || tracks.title;
    let t;
    const c = this.cur, ctx = this.audio.ctx;
    if (c?.srcs && ctx) {
      // integrate position so slow-mo (playbackRate) keeps the beat grid exact
      const now = ctx.currentTime;
      if (now > c.last) { c.pos += (now - c.last) * (this.rate ?? 1); c.last = now; }
      t = c.pos % c.dur;
    }
    else if (c?.el && !c.el.paused) t = c.el.currentTime;
    else { this.clock += dt; t = this.clock; }
    const beats = (t - info.offset) * info.bpm / 60;
    BEAT.t = beats; BEAT.bpm = info.bpm;
    BEAT.index = Math.floor(beats);
    BEAT.phase = beats - BEAT.index;
    BEAT.pulse = Math.exp(-BEAT.phase * 5);
    BEAT.bar = Math.floor(beats / 4);
    const e = info.energy, i = Math.min(e.length - 1, Math.max(0, Math.floor(t)));
    const en = e[i] + (e[Math.min(e.length - 1, i + 1)] - e[i]) * (t - Math.floor(t));
    BEAT.energy += (en - BEAT.energy) * Math.min(1, dt * 2);
    MU.uBeat.value = BEAT.pulse * (0.5 + 0.5 * BEAT.energy) * (CALM.on ? 0.2 : 1);
    MU.uBeatT.value = beats;
    MU.uEnergy.value = BEAT.energy;
  }
  // intensity 0..1 (from combo / hype). Layers come in on the next bar and
  // drop out over a bar; the base's filter opens as you climb.
  // freefall: everything but the kick and pad drains out under a closing
  // filter; on the catch the whole track slams back in at once
  freefall(on) {
    const c = this.cur, ctx = this.audio.ctx;
    this.ff = on;
    if (!c?.g?.groove || !ctx) return;
    const now = ctx.currentTime;
    for (const s of ['groove', 'top']) {
      const g = c.g[s].gain; g.cancelScheduledValues(now); g.setValueAtTime(g.value, now);
      g.setTargetAtTime(on ? 0.0001 : 1, now, on ? 0.25 : 0.01);
      this.layers[s] = on ? 0 : 1;
    }
    const f = c.filter.frequency; f.cancelScheduledValues(now); f.setValueAtTime(f.value, now);
    if (on) f.exponentialRampToValueAtTime(380, now + 1.6); else f.setTargetAtTime(20000, now, 0.02);
    this.cutoff = on ? 380 : 20000;
  }
  setIntensity(x, hype = false) {
    const c = this.cur, ctx = this.audio.ctx;
    if (this.ff) return;
    const want = { groove: x >= 0.12 || hype ? 1 : 0, top: x >= 0.4 || hype ? 1 : 0 };
    const cutoff = hype ? 20000 : 2800 * Math.pow(20000 / 2800, Math.min(1, x / 0.3));
    BEAT.layers = 1 + want.groove + want.top;
    if (!c?.g?.groove || !ctx) { this.layers = want; this.cutoff = cutoff; return; }
    const now = ctx.currentTime;
    if (Math.abs(cutoff - this.cutoff) > 50) { c.filter.frequency.setTargetAtTime(cutoff, now, cutoff > this.cutoff ? 0.25 : 0.8); this.cutoff = cutoff; }
    const spb = 60 / (this.info?.bpm || 120);
    for (const s of ['groove', 'top']) {
      if (want[s] === this.layers[s]) continue;
      this.layers[s] = want[s];
      const g = c.g[s].gain;
      g.cancelScheduledValues(now); g.setValueAtTime(g.value, now);
      if (want[s]) {
        const beats = c.pos / spb, at = now + (Math.ceil(beats / 4 + 0.02) * 4 - beats) * spb / (this.rate || 1);
        g.setTargetAtTime(hype && s === 'top' ? 1.25 : 1, at, 0.03);
        this.onLayer?.(s, at - now);
      } else g.setTargetAtTime(0.0001, now, spb * 1.2);
    }
    if (hype && c.g.top) c.g.top.gain.setTargetAtTime(this.layers.top ? 1.25 : 0.0001, now, 0.2);
  }
  // slow motion: 1 = normal
  setRate(r) {
    if (r === this.rate) return;
    const c = this.cur, ctx = this.audio.ctx;
    if (c?.srcs && ctx) {
      const now = ctx.currentTime;
      if (now > c.last) { c.pos += (now - c.last) * (this.rate ?? 1); c.last = now; }
      for (const src of c.srcs) src.playbackRate.setValueAtTime(r, now);
    }
    this.rate = r;
    if (c?.el) c.el.playbackRate = Math.max(0.5, r);
  }
  // how close "now" is to a beat, 0 = on the beat, 0.5 = off-beat
  beatError() { return Math.min(BEAT.phase, 1 - BEAT.phase); }
}

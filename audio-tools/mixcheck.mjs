// Offline mix check: plays a scripted ride through the game's real audio code
// (src/audio.js + src/music.js, same buses, ducking, EQ and limiter) and
// writes WAVs that mixcheck.py measures.
//
// Needs node-web-audio-api (a Web Audio implementation for Node) in some
// folder of your own, not in the game's package.json:
//   mkdir ~/mixtools && cd ~/mixtools && npm i node-web-audio-api
//   NODE_PATH=~/mixtools/node_modules node audio-tools/mixcheck.mjs OUTDIR [l1 ...]
// (Linux also needs libpipewire-0.3-0 for the native module to load.)
//
// Per track it renders four files: <key>_mix.wav (music + every sound + the
// water bed), <key>_music.wav (same music and layer moves only, no ducking),
// <key>_sfx.wav (the sounds alone) and <key>_bed.wav (the water bed alone), plus
// <key>_events.json with when each sound fired. MIXROOT=dir checks another
// checkout (e.g. an older commit) with this script.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const WA = require('node-web-audio-api');
const ROOT = process.env.MIXROOT ? path.resolve(process.env.MIXROOT) : path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.resolve(process.argv[2] || 'mixcheck-out');
const KEYS = process.argv.slice(3).length ? process.argv.slice(3) : ['title', 'l1', 'l2', 'l3', 'l4', 'l5'];
const SR = 44100, LEN = 62;
fs.mkdirSync(OUT, { recursive: true });

// music.js imports tracks.json with a bundler-style import; load a copy that
// reads it with require instead
const tmp = fs.mkdtempSync(path.join(OUT, '.src-'));
for (const f of ['audio.js', 'music.js']) {
  let s = fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');
  s = s.replace(/import tracks from '\.\/tracks\.json';/, `import { createRequire } from 'node:module'; const tracks = createRequire(import.meta.url)(${JSON.stringify(path.join(ROOT, 'src', 'tracks.json'))});`);
  fs.writeFileSync(path.join(tmp, f.replace('.js', '.mjs')), s.replace(/from '\.\/(\w+)\.js'/g, "from './$1.mjs'"));
}
const { Audio } = await import(pathToFileURL(path.join(tmp, 'audio.mjs')));
const { Music } = await import(pathToFileURL(path.join(tmp, 'music.mjs')));
globalThis.fetch = async (u) => {
  const p = path.join(ROOT, 'public', u);
  if (!fs.existsSync(p)) return { ok: false, status: 404 };
  const b = fs.readFileSync(p);
  return { ok: true, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
};

function writeWav(file, buf) {
  const n = buf.length, ch = buf.numberOfChannels, data = Buffer.alloc(44 + n * ch * 4);
  data.write('RIFF', 0); data.writeUInt32LE(36 + n * ch * 4, 4); data.write('WAVEfmt ', 8);
  data.writeUInt32LE(16, 16); data.writeUInt16LE(3, 20); data.writeUInt16LE(ch, 22); data.writeUInt32LE(SR, 24);
  data.writeUInt32LE(SR * ch * 4, 28); data.writeUInt16LE(ch * 4, 32); data.writeUInt16LE(32, 34);
  data.write('data', 36); data.writeUInt32LE(n * ch * 4, 40);
  const c = [...Array(ch)].map((_, i) => buf.getChannelData(i));
  for (let i = 0; i < n; i++) for (let k = 0; k < ch; k++) data.writeFloatLE(c[k][i], 44 + (i * ch + k) * 4);
  fs.writeFileSync(file, data);
}

// A ride, roughly as the game plays one: the combo climbs (layers come in,
// filter opens), pickups in streaks, pads, bumps, a fork, tricks of each size,
// a telegraphed big launch into freefall and the catch, a star, slow-mo,
// a crash, a splash and a hype warp. Title gets menu clicks over the theme.
function script(key) {
  const ev = [];
  if (key === 'title') {
    for (let t = 4; t < 58; t += 3.1) ev.push([t, 'choose']);
    ev.push([20, 'pickup', 4]);
    return ev;
  }
  for (let t = 2; t < 58; t += 9) for (let i = 0; i < 6; i++) ev.push([t + i * 0.45, 'pickup', i]);
  for (const t of [8, 20, 41]) ev.push([t, 'pad']);
  for (const t of [5, 17, 38, 55]) ev.push([t, 'bump']);
  ev.push([15, 'bump'], [15, 'tone', 70, 0.25, 'sine', 0.18 * 0.9, 0.6]); // hard landing thud
  for (const t of [12, 12.6, 25]) ev.push([t, 'choose']);
  ev.push([18, 'cannon'], [10, 'trick', 0], [22, 'trick', 1], [36.5, 'trick', 2]);
  ev.push([27.6, 'swell', 2], [29.6, 'launch', 1.6], [29.6, 'freefall', true], [33.5, 'catch'], [33.5, 'freefall', false]);
  ev.push([40, 'star'], [44, 'slow', true], [47, 'slow', false]);
  ev.push([50, 'crash'], [53, 'splashHit'], [56, 'warp'], [56, 'hype', true]);
  return ev;
}

async function render(key, mode) {
  const withSfx = mode === 'mix' || mode === 'sfx', withBed = mode === 'mix' || mode === 'bed';
  const ctx = new WA.OfflineAudioContext({ numberOfChannels: 2, length: SR * LEN, sampleRate: SR });
  globalThis.window = { AudioContext: function () { return ctx; } };
  const audio = new Audio(); audio.start();
  if (mode === 'sfx' || mode === 'bed') audio.musicBus.gain.value = 0;
  const music = new Music(audio);
  await music.load(key);
  const ev = script(key).sort((a, b) => a[0] - b[0]);
  const log = [];
  let hype = false, slow = 0, x = 0;
  // control loop at 20 Hz, like a (slow) frame loop
  const STEP = 0.05;
  const sched = [];
  for (let t = 0; t < LEN - 0.5; t += STEP) sched.push(t);
  let ei = 0;
  const tick = (t) => {
    music.update(STEP);
    if (key !== 'title') {
      x = Math.min(1, t / 40);
      music.setIntensity(x, hype);
      if (withBed) audio.setSpeed(30 + 30 * x, false);
    }
    while (ei < ev.length && ev[ei][0] <= t + 1e-6) {
      const [at, name, ...args] = ev[ei++];
      if (name === 'freefall') { music.freefall(args[0]); continue; }
      if (name === 'hype') { hype = args[0]; continue; }
      if (name === 'slow') {
        slow = args[0] ? 1 : 0; music.setRate(slow ? 0.4 : 1); audio.setSlow(slow);
        if (withSfx) audio[slow ? 'slowIn' : 'slowOut']();
        log.push([at, slow ? 'slowIn' : 'slowOut']); continue;
      }
      // older builds lack some sounds: do what main.js does (trick falls
      // back to star, swell is skipped)
      const fn = audio[name] ?? (name === 'trick' ? audio.star : null);
      if (withSfx && fn) fn.apply(audio, args);
      log.push([at, name === 'trick' ? `trick${args[0]}` : name]);
    }
  };
  // suspend points must land on distinct 128-frame render quanta
  let failed = false;
  const q = 128 / SR, seen = new Set();
  for (const t of sched) {
    const at = Math.ceil((t + 0.01) / q) * q;
    if (seen.has(at.toFixed(6))) continue; seen.add(at.toFixed(6));
    ctx.suspend(at).then(() => { tick(t); ctx.resume(); }).catch(() => { failed = true; });
  }
  if (key !== 'title') music.setIntensity(0); // start of ride: base only
  await music.play(key);
  const buf = await ctx.startRendering();
  // node-web-audio-api now and then misses a suspend point; render again
  if (failed || ei < ev.length) return null;
  return { buf, log };
}

for (const key of KEYS) {
  for (const mode of ['mix', 'music', 'sfx', 'bed']) {
    let r = null;
    for (let i = 0; i < 4 && !r; i++) r = await render(key, mode);
    if (!r) throw new Error(`render failed: ${key}`);
    const { buf, log } = r;
    writeWav(path.join(OUT, `${key}_${mode}.wav`), buf);
    if (mode === 'mix') fs.writeFileSync(path.join(OUT, `${key}_events.json`), JSON.stringify(log));
  }
  console.error('rendered', key);
}
fs.rmSync(tmp, { recursive: true, force: true });

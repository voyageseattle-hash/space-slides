# Space Slides audio: how it is mastered and checked

## Music
- `synth.py` renders every track. Level tracks also render as 3 adaptive stems
  (`STEMS=1`): base (kick, bass, chords, pad, fx), groove (hats, claps,
  shaker, rolls) and top (lead, arps).
- Layer balance, measured in drop 2: groove about 10 LU under the base, top
  about 4.5 to 6.5 LU under. `GROOVE_DB` and each track's `top_db` in
  `synth.py` set this. Before Dec 2026 the groove stem sat 23 LU under the
  base, so earning the groove layer was nearly silent.
- `master_stems.sh` gives the three stems one shared gain so they sum to
  -14 LUFS; `master.sh` masters the full mixes (title, and the l1-l5 fallback
  files) to -14 LUFS.

  ```
  STEMS=1 python3 -I audio-tools/synth.py /tmp/r l1 l2 l3 l4 l5
  for k in l1 l2 l3 l4 l5; do bash audio-tools/master_stems.sh /tmp/r $k public/music; done
  python3 -I audio-tools/synth.py /tmp/f title l1 l2 l3 l4 l5
  for k in title l1 l2 l3 l4 l5; do bash audio-tools/master.sh /tmp/f/$k.wav public/music/$k.mp3; done
  ```
  Render one track at a time: numpy uses several cores, and parallel renders
  slow each other down badly.

## Sounds and the master bus
- `src/audio.js` holds every sound. Per-sound trims live in `LEVELS` (dB);
  the header comment lists the measured targets.
- Master: compressor (threshold -3 dB) then a soft clipper with a -0.45 dBFS
  ceiling. Web Audio's compressor adds makeup gain, so without the clipper
  sound hits went over 0 dBFS.

## Checking the mix
`mixcheck.mjs` plays a scripted ride (combo climbing, pickups, pads, bumps,
fork clicks, tricks 0-2, swell, launch, freefall and catch, star, slow-mo,
crash, splash, hype warp) through the real `audio.js` and `music.js` offline,
and `mixcheck.py` measures it.

```
mkdir ~/mixtools && (cd ~/mixtools && npm i node-web-audio-api)   # Linux also needs libpipewire-0.3-0
NODE_PATH=~/mixtools/node_modules node audio-tools/mixcheck.mjs /tmp/mc
python3 -I audio-tools/mixcheck.py /tmp/mc
```
`MIXROOT=<other checkout>` measures another commit with the same script.

What it can't tell you: how it sounds on phone speakers, in a headset (VR),
with a pad's rumble, or with the real frame timing of a play session.

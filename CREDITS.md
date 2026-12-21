# Music credits

Original Space Slides soundtrack, generated for this game (audio-tools/synth.py). The project owns it outright: no licence terms, attribution or platform restrictions.

| Where | Track | Style | BPM |
|---|---|---|---|
| Title | Orbit Pool Party | nu-disco | 118 |
| 1 The Great Knot | Knot Theory | bouncy house | 124 |
| 2 Solar Rush | Solar Flare | big-room electro | 128 |
| 3 Crystal Orbit | Crystal Coast | tropical house | 112 |
| 4 The Deep End | Event Horizon | dark tech-house | 126 |
| 5 Nebula Falls | Rainbow Freefall | future bass | 150 |

Mastering (audio-tools/master.sh): two-pass EBU R128 loudness normalisation to -14 LUFS integrated, -1.5 dBTP ceiling, then a limiter. All six tracks measure -14.2 to -14.3 LUFS with peaks at or below -5 dBFS.

In-game mix (src/audio.js): music bus -> duck -> mix bus -> master limiter. Pads, stars, crashes and warps briefly duck the music. SFX pass through a high-shelf cut, and the water bed sits low.

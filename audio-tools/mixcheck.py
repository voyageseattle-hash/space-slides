"""Measure the renders from mixcheck.mjs.
usage: python3 -I mixcheck.py OUTDIR [key ...]

For each track: integrated loudness of the music alone and of the full mix,
sample peak, and for every sound the loudest momentary (400 ms) level of the
mix in the second after it fires, next to the music-only level at the same
moment. "lift" = how far the sound pushes the mix above the music there;
"vs music" = the sound's own loudness (from the sfx-only render) minus the
music-only loudness at that moment, i.e. how it sits against the music.
"""
import sys, os, json, re, subprocess

def frames(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-loglevel', 'verbose', '-i', path, '-af', 'ebur128=framelog=verbose:peak=sample',
                        '-f', 'null', '-'], capture_output=True, text=True).stderr
    m = [(float(a), float(b)) for a, b in re.findall(r't:\s*([\d.]+)\s+TARGET:.*?M:\s*(-?[\d.]+|-inf)', r) if b != '-inf']
    I = float(re.findall(r'I:\s+(-?[\d.]+) LUFS', r)[-1])
    pk = re.findall(r'Peak:\s+(-?[\d.]+|-inf) dBFS', r)
    return m, I, float(pk[-1]) if pk and pk[-1] != '-inf' else -99

def window_max(m, t0, t1):
    v = [b for a, b in m if t0 <= a <= t1]
    return max(v) if v else float('nan')

out = sys.argv[1]
keys = sys.argv[2:] or sorted({f.split('_')[0] for f in os.listdir(out) if f.endswith('_mix.wav')})
for k in keys:
    mm, Imix, pk = frames(f'{out}/{k}_mix.wav')
    mu, Imus, _ = frames(f'{out}/{k}_music.wav')
    ms, _, _ = frames(f'{out}/{k}_sfx.wav')
    bed = None
    if os.path.exists(f'{out}/{k}_bed.wav'):
        mb, Ib, _ = frames(f'{out}/{k}_bed.wav')
        bed = (Ib, window_max(mb, 0, 99))
    ev = json.load(open(f'{out}/{k}_events.json'))
    print(f'{k}: music {Imus:.1f} LUFS, mix {Imix:.1f} LUFS, peak {pk:.1f} dBFS' + (f', water bed {bed[0]:.1f} LUFS (max {bed[1]:.1f})' if bed and bed[0] > -70 else ''))
    by = {}
    for t, name in ev:
        # momentary frames are stamped at the end of their 400 ms window;
        # the swell rises for ~2 s, so look over its whole length
        w = 2.2 if name == 'swell' else 1.0
        a, b = window_max(mm, t + 0.1, t + w), window_max(mu, t + 0.1, t + w)
        c = window_max(ms, t + 0.1, t + w)
        by.setdefault(name, []).append((a, a - b, c - b))
    for name, v in sorted(by.items()):
        mx = max(x[0] for x in v); lift = sum(x[1] for x in v) / len(v); rel = sum(x[2] for x in v) / len(v)
        print(f'   {name:10s} x{len(v):<2d} mix max {mx:6.1f}   lift {lift:+5.1f}   vs music {rel:+6.1f} dB')

"""Space Slides original soundtrack generator.
Renders 6 EDM/house tracks with numpy (additive, band-limited synthesis),
writes 32-bit float WAV stems mixes + a JSON beat/energy map.
Usage: python3 -I synth.py OUTDIR [track ...]
"""
import sys, os, json, wave
import numpy as np

SR = 44100
rng_global = np.random.default_rng(7)

def midi(n): return 440.0 * 2 ** ((n - 69) / 12)

# ---------------------------------------------------------------- dsp utils
def env_adsr(n, a, d, s, r, sustain_len=None):
    a, d, r = int(a * SR), int(d * SR), int(r * SR)
    hold = n - r if sustain_len is None else int(sustain_len * SR)
    e = np.zeros(n)
    t = np.arange(n)
    e = np.where(t < a, t / max(a, 1), 1.0)
    dec = np.clip((t - a) / max(d, 1), 0, 1)
    e = np.where(t >= a, 1 - (1 - s) * dec, e)
    rel = np.clip((t - hold) / max(r, 1), 0, 1)
    e = e * np.where(t >= hold, 1 - rel, 1.0)
    return e

def fft_filter(x, lo=None, hi=None, gain_db=None):
    """Static brickwall-ish filter with smooth edges via FFT (mono or stereo)."""
    axis = -1
    X = np.fft.rfft(x, axis=axis)
    f = np.fft.rfftfreq(x.shape[-1], 1 / SR)
    m = np.ones_like(f)
    if lo: m *= 1 / (1 + (lo / np.maximum(f, 1)) ** 4)
    if hi: m *= 1 / (1 + (f / hi) ** 4)
    return np.fft.irfft(X * m, n=x.shape[-1], axis=axis)

def stft_sweep(x, cut_fn, kind='lp'):
    """Time-varying filter by overlap-add. cut_fn(t in 0..1) -> Hz."""
    N, H = 4096, 1024
    w = np.hanning(N)
    pad = np.concatenate([np.zeros(N), x, np.zeros(N)])
    out = np.zeros_like(pad)
    norm = np.zeros_like(pad)
    f = np.fft.rfftfreq(N, 1 / SR)
    nfr = (len(pad) - N) // H
    for i in range(nfr):
        s = i * H
        fr = pad[s:s + N] * w
        c = cut_fn(min(1, max(0, (s - N) / max(len(x), 1))))
        if kind == 'lp': m = 1 / (1 + (f / c) ** 4)
        else: m = 1 / (1 + (c / np.maximum(f, 1)) ** 4)
        out[s:s + N] += np.fft.irfft(np.fft.rfft(fr) * m) * w
        norm[s:s + N] += w * w
    out /= np.maximum(norm, 1e-6)
    return out[N:N + len(x)]

def reverb_ir(seconds=2.2, damp=3.5, seed=1):
    r = np.random.default_rng(seed)
    n = int(seconds * SR)
    t = np.arange(n) / SR
    ir = r.standard_normal((2, n)) * np.exp(-t * damp)
    ir = fft_filter(ir, lo=200, hi=7000)
    ir[:, :int(0.012 * SR)] = 0
    return ir / np.sqrt((ir ** 2).sum(axis=1, keepdims=True))

def convolve_st(x, ir):
    """x stereo (2,n), ir stereo (2,m) -> (2,n)"""
    n = x.shape[1] + ir.shape[1]
    L = 1 << (n - 1).bit_length()
    X = np.fft.rfft(x, L, axis=1); I = np.fft.rfft(ir, L, axis=1)
    return np.fft.irfft(X * I, L, axis=1)[:, :x.shape[1]]

def pan(mono, p):  # p in -1..1, equal power
    a = (p + 1) * np.pi / 4
    return np.stack([mono * np.cos(a), mono * np.sin(a)])

# ---------------------------------------------------------------- instruments
_cache = {}

def saw(freq, n, cutoff, phase=0.0, k_decay=0.0, square=False):
    """Band-limited saw by additive synthesis. k_decay>0 makes upper
    harmonics die faster (pluck)."""
    t = np.arange(n) / SR
    out = np.zeros(n)
    kmax = int(min(cutoff, 16000) / freq)
    for k in range(1, max(kmax, 1) + 1):
        if square and k % 2 == 0: continue
        amp = 1.0 / k
        # soft rolloff near cutoff
        amp *= 1 / (1 + (k * freq / cutoff) ** 4)
        h = amp * np.sin(2 * np.pi * k * freq * t + phase * k)
        if k_decay: h *= np.exp(-t * k_decay * k)
        out += h
    return out

def supersaw(notes, dur, cutoff=6000, voices=5, detune=18, a=0.01, r=0.15, s=0.85, seed=0):
    key = ('ss', tuple(notes), round(dur, 4), cutoff, voices, detune, a, r, s)
    if key in _cache: return _cache[key]
    n = int(dur * SR)
    r_ = np.random.default_rng(seed)
    st = np.zeros((2, n))
    for note in notes:
        for v in range(voices):
            cents = (v - (voices - 1) / 2) / ((voices - 1) / 2 or 1) * detune
            f = midi(note) * 2 ** (cents / 1200)
            sig = saw(f, n, cutoff, phase=r_.uniform(0, 6.28))
            st += pan(sig, (v - (voices - 1) / 2) / ((voices - 1) / 2 or 1) * 0.8)
    st *= env_adsr(n, a, 0.2, s, r) / (len(notes) * voices) * 2.2
    _cache[key] = st
    return st

def pluck(note, dur, bright=5000, decay=6.0, square=False):
    key = ('pl', note, round(dur, 4), bright, decay, square)
    if key in _cache: return _cache[key]
    n = int(dur * SR)
    sig = saw(midi(note), n, bright, k_decay=decay * 0.35, square=square)
    sig *= np.exp(-np.arange(n) / SR * decay) * env_adsr(n, 0.002, 0.05, 1, 0.03)
    _cache[key] = sig
    return sig

def marimba(note, dur):
    key = ('ma', note, round(dur, 4))
    if key in _cache: return _cache[key]
    n = int(dur * SR); t = np.arange(n) / SR; f = midi(note)
    sig = np.sin(2 * np.pi * f * t) * np.exp(-t * 7) + 0.35 * np.sin(2 * np.pi * f * 4 * t) * np.exp(-t * 30) + 0.15 * np.sin(2 * np.pi * f * 10 * t) * np.exp(-t * 60)
    sig *= env_adsr(n, 0.001, 0.05, 1, 0.02)
    _cache[key] = sig
    return sig

def subbass(note, dur, drive=1.5, cutoff=300, saw_mix=0.0):
    key = ('sb', note, round(dur, 4), drive, cutoff, saw_mix)
    if key in _cache: return _cache[key]
    n = int(dur * SR); t = np.arange(n) / SR; f = midi(note)
    sig = np.sin(2 * np.pi * f * t) + 0.25 * np.sin(4 * np.pi * f * t)
    if saw_mix: sig += saw_mix * saw(f, n, cutoff)
    sig = np.tanh(sig * drive) / np.tanh(drive)
    sig *= env_adsr(n, 0.004, 0.1, 0.9, 0.03)
    _cache[key] = sig
    return sig

def kick(punch=1.0, length=0.42):
    n = int(length * SR); t = np.arange(n) / SR
    f = 46 + 120 * np.exp(-t / 0.028) * punch
    ph = 2 * np.pi * np.cumsum(f) / SR
    s = np.sin(ph) * np.exp(-t / 0.17)
    click = rng_global.standard_normal(n) * np.exp(-t / 0.0025) * 0.35
    s = np.tanh((s + click) * 2.2) * 0.95
    return s

def noise_hit(length, lo, hi, decay, seed=0, bursts=1):
    r = np.random.default_rng(seed)
    n = int(length * SR); t = np.arange(n) / SR
    x = r.standard_normal(n)
    x = fft_filter(x, lo=lo, hi=hi)
    e = np.exp(-t / decay)
    if bursts > 1:
        e2 = np.zeros(n)
        for b in range(bursts):
            o = int(b * 0.011 * SR)
            e2[o:] += np.exp(-np.arange(n - o) / SR / (0.006 if b < bursts - 1 else decay))
        e = e2 / bursts * 1.6
    return x / (np.abs(x).max() + 1e-9) * e

def clap(): return noise_hit(0.35, 900, 5000, 0.12, seed=3, bursts=3)
def snare():
    n = int(0.25 * SR); t = np.arange(n) / SR
    return noise_hit(0.25, 1200, 9000, 0.09, seed=4) * 0.8 + np.sin(2 * np.pi * 190 * t) * np.exp(-t / 0.05) * 0.5
def hat(open_=False, seed=5): return noise_hit(0.3 if open_ else 0.08, 7000, 16000, 0.11 if open_ else 0.022, seed=seed)
def shaker(): return noise_hit(0.12, 5000, 12000, 0.04, seed=9) * np.sin(np.linspace(0, np.pi, int(0.12 * SR))) ** 0.5
def crash():
    return noise_hit(2.5, 3500, 16000, 0.8, seed=11)

def riser(seconds):
    n = int(seconds * SR); t = np.arange(n) / SR
    x = np.random.default_rng(12).standard_normal(n)
    x = stft_sweep(x, lambda u: 300 + 9000 * u ** 2, 'hp') * 0.5
    sweep = np.sin(2 * np.pi * np.cumsum(200 + 1800 * (t / seconds) ** 2) / SR) * 0.15
    return (x + sweep) * (t / seconds) ** 2

def impact():
    n = int(1.5 * SR); t = np.arange(n) / SR
    boom = np.sin(2 * np.pi * np.cumsum(30 + 60 * np.exp(-t / 0.15)) / SR) * np.exp(-t / 0.6)
    return boom * 0.9 + crash()[:n] * 0.25

# ---------------------------------------------------------------- arrangement
class Track:
    def __init__(self, bpm, bars):
        self.bpm = bpm
        self.spb = 60 / bpm
        self.n = int(bars * 4 * self.spb * SR) + SR * 3
        self.bars = bars
        self.stems = {k: np.zeros((2, self.n)) for k in ['kick', 'drums', 'bass', 'chords', 'lead', 'pluck', 'fx', 'pad']}
    def at(self, beat): return int(beat * self.spb * SR)
    def add(self, stem, sig, beat, gain=1.0, p=0.0):
        s = self.at(beat)
        if sig.ndim == 1: sig = pan(sig, p)
        e = min(self.n, s + sig.shape[1])
        if s >= self.n: return
        self.stems[stem][:, s:e] += sig[:, :e - s] * gain

def sidechain(tr, depth=0.6, release=0.18, beats=None):
    """Volume pump keyed to each kick (classic EDM duck)."""
    env = np.ones(tr.n)
    rel = int(release * SR)
    curve = 1 - depth * (1 - (np.arange(rel) / rel) ** 0.6)
    for b in beats:
        s = tr.at(b)
        e = min(tr.n, s + rel)
        env[s:e] = np.minimum(env[s:e], curve[:e - s])
    return env

def chord_notes(root, minor, octave=60):
    r = octave + root
    return [r, r + (3 if minor else 4), r + 7]

def build_track(cfg):
    bpm = cfg['bpm']
    sections = cfg['sections']  # list of (name, bars)
    bars = sum(b for _, b in sections)
    tr = Track(bpm, bars)
    prog = cfg['prog']  # list of (root semitone from key, minor)
    key = cfg['key']
    rnd = np.random.default_rng(cfg['seed'])
    K = kick(cfg.get('punch', 1.0))
    CL, SN, HC, HO, SH = clap(), snare(), hat(False), hat(True), shaker()
    kick_beats = []
    energy = []
    # melodic motif (scale degrees over 2 bars, 8th-note grid)
    scale = cfg['scale']
    motif = []
    pos = 0
    while pos < 16:
        step = rnd.choice([1, 1, 2, 2, 3])
        deg = int(rnd.choice([0, 1, 2, 3, 4, 2, 4, 5]))
        motif.append((pos, deg, min(step, 16 - pos)))
        pos += step
    bar0 = 0
    for name, nb in sections:
        lv = cfg['layers'][name]
        for b in range(nb):
            bar = bar0 + b
            beat0 = bar * 4
            ch = prog[(bar // cfg.get('chord_bars', 1)) % len(prog)]
            root = key + ch[0]
            last_bar = b == nb - 1
            # ----- drums
            if 'kick' in lv:
                kpat = cfg.get('kick_pattern', [0, 1, 2, 3])
                for k in kpat:
                    if last_bar and 'build' in name and k >= 2: continue
                    tr.add('kick', K, beat0 + k, 0.9)
                    kick_beats.append(beat0 + k)
            if 'clap' in lv:
                for k in cfg.get('clap_pattern', [1, 3]): tr.add('drums', CL, beat0 + k, 0.45, 0.05)
            if 'hats' in lv:
                for k in range(4):
                    tr.add('drums', HO if cfg.get('open_hats', True) else HC, beat0 + k + 0.5, 0.18, 0.25)
                    tr.add('drums', HC, beat0 + k + 0.25, 0.07, -0.3); tr.add('drums', HC, beat0 + k + 0.75, 0.07, -0.3)
            if 'shaker' in lv:
                for k in range(8): tr.add('drums', SH, beat0 + k * 0.5 + 0.25, 0.12, 0.4)
            if 'roll' in lv:
                prog_b = b / nb
                div = 1 if prog_b < 0.5 else 2 if prog_b < 0.75 else 4
                for k in range(4 * div):
                    tr.add('drums', SN, beat0 + k / div, 0.15 + 0.35 * (b + k / (4 * div)) / nb, 0.0)
            # ----- bass
            if 'bass' in lv:
                bn = 33 + (root % 12)
                style = cfg['bass']
                if style == 'offbeat':
                    for k in range(4): tr.add('bass', subbass(bn, tr.spb * 0.45, 1.8, 600, 0.4), beat0 + k + 0.5, 0.55)
                elif style == 'rolling':
                    for k in range(16):
                        if k % 4 == 0: continue
                        tr.add('bass', subbass(bn + (12 if k % 4 == 3 else 0), tr.spb * 0.22, 2.5, 900, 0.6), beat0 + k * 0.25, 0.5)
                elif style == 'disco':
                    for k in range(8): tr.add('bass', subbass(bn + (12 if k % 2 else 0), tr.spb * 0.4, 1.6, 800, 0.5), beat0 + k * 0.5, 0.5)
                elif style == 'long':
                    tr.add('bass', subbass(bn, tr.spb * 4 - 0.02, 2.0, 400, 0.3), beat0, 0.6)
            # ----- chords
            if 'chords' in lv:
                notes = chord_notes(root, ch[1], cfg.get('chord_oct', 60))
                style = cfg['chords']
                if style == 'stabs':
                    for k in cfg.get('stab_pattern', [0.5, 1.5, 2.5, 3.5]):
                        tr.add('chords', supersaw(notes, tr.spb * 0.35, 5000, 5, 15, a=0.003, r=0.08, s=0.7), beat0 + k, 0.45)
                elif style == 'saw':
                    tr.add('chords', supersaw(notes + [notes[0] + 12], tr.spb * 4, cfg.get('saw_cut', 7000), 7, 22, a=0.01, r=0.2), beat0, 0.5)
                elif style == 'futurebass':
                    for k, l in [(0, 0.75), (0.75, 0.75), (1.5, 0.5), (2.5, 0.75), (3.25, 0.5)]:
                        tr.add('chords', supersaw(notes + [notes[1] + 12], tr.spb * l, 8000, 7, 25, a=0.004, r=0.06, s=0.8), beat0 + k, 0.5)
                elif style == 'piano':
                    for k in [0, 1.5, 2.5, 3.0]:
                        for i, nn in enumerate(notes + [notes[0] + 12]):
                            tr.add('chords', pluck(nn, tr.spb * 1.2, 4000, 3.5), beat0 + k + i * 0.004, 0.22, (i - 1.5) * 0.3)
            if 'pad' in lv:
                notes = chord_notes(root, ch[1], 48)
                tr.add('pad', supersaw(notes + [notes[2] + 12], tr.spb * 4, 1800, 5, 10, a=0.6, r=0.6, s=1.0), beat0, 0.35)
            # ----- lead / arps
            if 'lead' in lv:
                inst = cfg['lead']
                for (p, deg, l) in motif:
                    bp = (bar % 2) * 8
                    if not (bp <= p < bp + 8): continue
                    octv = cfg.get('lead_oct', 72)
                    note = octv + key + scale[(deg + (2 if ch[1] else 0)) % len(scale)]
                    dur = l * tr.spb * 0.5
                    beat = beat0 + (p - bp) * 0.5
                    if inst == 'saw': tr.add('lead', supersaw([note], dur * 0.95, 7000, 5, 14, a=0.005, r=0.08), beat, 0.4)
                    elif inst == 'pluck': tr.add('lead', pluck(note, dur + 0.3, 6000, 4.0), beat, 0.4)
                    elif inst == 'marimba': tr.add('lead', marimba(note, dur + 0.4), beat, 0.5)
                    elif inst == 'square': tr.add('lead', pluck(note, dur + 0.25, 5000, 3.0, square=True), beat, 0.35)
            if 'arp' in lv:
                notes = chord_notes(root, ch[1], cfg.get('arp_oct', 72))
                seq = notes + [notes[1] + 12]
                for k in range(16):
                    nn = seq[[0, 1, 2, 3, 2, 1, 3, 0][k % 8]]
                    if cfg.get('arp_inst') == 'marimba': tr.add('pluck', marimba(nn, tr.spb * 0.6), beat0 + k * 0.25, 0.25, (k % 2 - 0.5) * 0.6)
                    else: tr.add('pluck', pluck(nn, tr.spb * 0.5, 7000, 8.0), beat0 + k * 0.25, 0.18, (k % 2 - 0.5) * 0.6)
            # ----- fx
            if 'build' in name and b == 0:
                tr.add('fx', riser(nb * 4 * tr.spb), beat0, 0.45)
            if 'drop' in name and b == 0:
                tr.add('fx', impact(), beat0, 0.55)
            energy.append(cfg['energy'][name])
        bar0 += nb
    # ---------------------------------------------------- mixdown
    duck = sidechain(tr, cfg.get('pump', 0.6), cfg.get('pump_rel', 0.22) * tr.spb * 2, kick_beats)
    ir = reverb_ir(2.4, 3.0, cfg['seed'])
    gains = {'kick': 1.0, 'drums': 0.85, 'bass': 0.9, 'chords': 0.75, 'lead': 0.7, 'pluck': 0.6, 'fx': 0.6, 'pad': 0.55}
    # per-layer trims in dB (measured in drop 2 with ebur128): groove (hats,
    # claps, shaker, rolls) sits ~10 LU under the base, top (lead, arps) ~6 LU
    # under, so each adaptive layer is clearly heard when the combo earns it
    trim = {'drums': cfg.get('groove_db', GROOVE_DB), 'lead': cfg.get('top_db', 0.0), 'pluck': cfg.get('top_db', 0.0)}
    for k, db in trim.items(): gains[k] *= 10 ** (db / 20)
    sends = {'drums': 0.08, 'chords': 0.25, 'lead': 0.3, 'pluck': 0.35, 'pad': 0.4, 'fx': 0.2}
    def bus(keys):
        mix = np.zeros((2, tr.n)); send = np.zeros((2, tr.n))
        for k in keys:
            st = tr.stems[k]
            if k == 'bass': st = fft_filter(st, lo=30, hi=cfg.get('bass_hi', 2500))
            if k in ('chords', 'pad', 'lead', 'pluck'): st = fft_filter(st, lo=180)
            if k == 'drums': st = fft_filter(st, lo=200)
            if k != 'kick': st = st * duck
            mix += st * gains[k]
            if k in sends: send += st * sends[k]
        if send.any(): mix += convolve_st(send, ir) * 0.6
        # stereo-safe low end: mono below 120 Hz
        low = fft_filter(mix, hi=120)
        mid = low.mean(axis=0, keepdims=True)
        mix = mix - low + np.repeat(mid, 2, axis=0)
        return fft_filter(mix, lo=25)
    groups = cfg.get('groups') or {'mix': list(tr.stems)}
    buses = {g: bus(keys) for g, keys in groups.items()}
    mix = sum(buses.values())
    # section leveling: lift quiet breakdowns so they sit ~5 dB under the drops
    bar_n = tr.at(4)
    nb_ = tr.n // bar_n
    rms = np.array([np.sqrt((mix[:, i * bar_n:(i + 1) * bar_n] ** 2).mean() + 1e-12) for i in range(nb_)])
    target = np.percentile(rms, 90) * 0.56
    g = np.clip((target / rms) ** 0.7, 1.0, 3.0)
    gs = np.repeat(g, bar_n)
    gs = np.concatenate([gs, np.full(tr.n - len(gs), g[-1])])
    k = int(0.5 * SR); gs = np.convolve(gs, np.ones(k) / k, 'same')
    length = tr.at(bars * 4)
    def finish(x, peak, clip):
        x = x * gs / peak
        # glue: gentle soft clip (full mixes only; stems stay linear so they sum)
        if clip: x = np.tanh(x * 1.4) / np.tanh(1.4)
        # loop seam: fold the reverb tail past the end back onto the start
        tail = x[:, length:length + SR * 2]
        x = x[:, :length].copy()
        x[:, :tail.shape[1]] += tail * 0.9
        return x
    if len(buses) == 1:
        mix = finish(mix, np.abs(mix * gs).max() + 1e-9, True)
        mix /= np.abs(mix).max() + 1e-9
    else:
        peak = np.abs(mix * gs).max() + 1e-9
        mix = {g: finish(x, peak, False) for g, x in buses.items()}
    # energy per second
    secs = int(length / SR)
    bar_sec = 4 * tr.spb
    en = [round(float(energy[min(len(energy) - 1, int(s / bar_sec))]), 2) for s in range(secs + 1)]
    return mix, en, length / SR

def write_wav(path, x):
    y = (np.clip(x.T, -1, 1) * 32767 * 0.98).astype(np.int16)
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(y.tobytes())

# ---------------------------------------------------------------- the tracks
STD = {
    'intro': {'kick', 'hats', 'pad', 'arp'},
    'build1': {'kick', 'roll', 'arp', 'pad', 'chords'},
    'drop1': {'kick', 'clap', 'hats', 'bass', 'chords', 'lead', 'shaker'},
    'break': {'pad', 'lead', 'arp'},
    'build2': {'roll', 'arp', 'chords', 'pad'},
    'drop2': {'kick', 'clap', 'hats', 'bass', 'chords', 'lead', 'arp', 'shaker'},
    'outro': {'kick', 'hats', 'bass', 'arp', 'pad'},
}
EN = {'intro': 0.35, 'build1': 0.6, 'drop1': 0.95, 'break': 0.3, 'build2': 0.65, 'drop2': 1.0, 'outro': 0.55}
SEC = [('intro', 8), ('build1', 8), ('drop1', 16), ('break', 8), ('build2', 8), ('drop2', 16), ('outro', 8)]
MAJ = [0, 2, 4, 7, 9, 12, 14]   # pentatonic-ish
MIN = [0, 3, 5, 7, 10, 12, 15]

# adaptive stems: base always plays, groove and top come in as the combo climbs
GROOVE_DB = 13.0
GROUPS = {'base': ['kick', 'bass', 'chords', 'pad', 'fx'], 'groove': ['drums'], 'top': ['lead', 'pluck']}

TRACKS = {
    'title': dict(title='Orbit Pool Party', bpm=118, key=2, seed=11, prog=[(9, 1), (7, 0), (2, 0), (9, 0)],
                  scale=MAJ, bass='disco', chords='piano', lead='pluck', sections=[('intro', 4), ('drop1', 16), ('break', 8), ('drop2', 16)],
                  layers={'intro': {'kick', 'hats', 'pad'}, 'drop1': {'kick', 'clap', 'hats', 'bass', 'chords', 'shaker'},
                          'break': {'pad', 'lead', 'chords'}, 'drop2': {'kick', 'clap', 'hats', 'bass', 'chords', 'lead', 'shaker'}},
                  energy={'intro': 0.4, 'drop1': 0.75, 'break': 0.35, 'drop2': 0.85}, pump=0.45),
    'l1': dict(top_db=3.2, title='Knot Theory', bpm=124, key=5, seed=21, prog=[(9, 1), (5, 0), (0, 0), (7, 0)], scale=MAJ,
               bass='offbeat', chords='piano', lead='square', sections=SEC, layers=STD, energy=EN, pump=0.55),
    'l2': dict(top_db=-2.4, title='Solar Flare', bpm=128, key=4, seed=31, prog=[(0, 1), (8, 0), (3, 0), (10, 0)], scale=MIN,
               bass='rolling', chords='saw', lead='saw', sections=SEC, layers=STD, energy=EN, pump=0.7, punch=1.2, saw_cut=8000),
    'l3': dict(top_db=2.6, title='Crystal Coast', bpm=112, key=9, seed=41, prog=[(9, 1), (5, 0), (0, 0), (7, 0)], scale=MAJ,
               bass='long', chords='stabs', lead='marimba', arp_inst='marimba', sections=SEC, layers=STD, energy=EN, pump=0.5,
               kick_pattern=[0, 2.5, 3], clap_pattern=[1, 3], stab_pattern=[0.5, 1.75, 2.5, 3.25]),
    'l4': dict(top_db=1.7, title='Event Horizon', bpm=126, key=7, seed=51, prog=[(0, 1), (0, 1), (8, 0), (10, 0)], scale=MIN,
               bass='rolling', chords='stabs', lead='pluck', sections=SEC, layers=STD, energy=EN, pump=0.65, open_hats=True,
               chord_oct=55, stab_pattern=[0.75, 2.75], bass_hi=1800),
    'l5': dict(top_db=-2.0, title='Rainbow Freefall', bpm=150, key=0, seed=61, prog=[(9, 1), (5, 0), (0, 0), (7, 0)], scale=MAJ,
               bass='long', chords='futurebass', lead='saw', sections=SEC, layers=STD, energy=EN, pump=0.75,
               kick_pattern=[0, 2.5], clap_pattern=[2], chord_bars=1, lead_oct=76),
}

if __name__ == '__main__':
    out = sys.argv[1]
    names = sys.argv[2:] or list(TRACKS)
    os.makedirs(out, exist_ok=True)
    meta = {}
    stems = os.environ.get('STEMS') == '1'
    for k in names:
        cfg = dict(TRACKS[k])
        if stems: cfg['groups'] = GROUPS
        _cache.clear()
        mix, en, dur = build_track(cfg)
        if isinstance(mix, dict):
            for g, x in mix.items(): write_wav(f'{out}/{k}_{g}.wav', x)
        else: write_wav(f'{out}/{k}.wav', mix)
        meta[k] = dict(title=cfg['title'], artist='Space Slides OST (original)', license='Owned by the project', bpm=cfg['bpm'], offset=0.0, duration=round(dur, 2), energy=en)
        print(k, cfg['title'], cfg['bpm'], round(dur, 1), 's', file=sys.stderr)
    json.dump(meta, open(f'{out}/meta_{"_".join(names)}.json', 'w'))

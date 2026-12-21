#!/bin/bash
# Adaptive stems: measure the loudness of the summed stems, then apply the
# same gain to every stem so all three together land at -14 LUFS (the
# in-game limiter catches the peaks). usage: master_stems.sh DIR KEY OUTDIR
set -e
D="$1"; K="$2"; O="$3"
ffmpeg -v error -y -i "$D/${K}_base.wav" -i "$D/${K}_groove.wav" -i "$D/${K}_top.wav" -filter_complex amix=inputs=3:normalize=0 "$D/${K}_sum.wav"
I=$(ffmpeg -hide_banner -i "$D/${K}_sum.wav" -af ebur128 -f null - 2>&1 | grep -E '^\s+I:' | tail -1 | awk '{print $2}')
G=$(python3 -I -c "print(round(-14.0 - ($I), 2))")
echo "$K sum I=$I gain=${G}dB"
for s in base groove top; do
  ffmpeg -v error -y -i "$D/${K}_$s.wav" -af "volume=${G}dB,aresample=44100" -c:a libmp3lame -b:a 160k "$O/${K}_$s.mp3"
done

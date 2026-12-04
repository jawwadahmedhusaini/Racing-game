"""Render the four original Phase 4 circuit scores as loopable stereo Vorbis."""
from pathlib import Path
import subprocess

import numpy as np
from scipy.signal import butter, sosfilt

RATE = 44100
OUT = Path(__file__).resolve().parents[1] / 'public/assets/audio'
TRACKS = {
    'alpine': (132, [42, 42, 38, 40, 42, 45, 38, 40], [12, 17, 19, 24], (0, 6, 10, 14), .14, .57),
    'canyon': (145, [36, 36, 39, 37, 36, 43, 41, 37], [7, 12, 15, 19], (0, 3, 8, 11, 14), .28, .78),
    'forest': (118, [45, 40, 43, 38, 45, 47, 43, 40], [12, 19, 22, 26], (0, 8, 12), .09, .48),
    'desert': (152, [33, 33, 41, 36, 33, 40, 38, 36], [12, 19, 24, 27], (0, 4, 8, 12), .19, .67),
}


def clock(seconds):
    return np.arange(round(seconds * RATE)) / RATE


def note(midi):
    return 440 * 2 ** ((midi - 69) / 12)


def render(name, bpm, roots, motif, pulse, edge, drum):
    beat = 60 / bpm
    length = round(24 * 4 * beat * RATE)
    mix = np.zeros((length, 2))
    rng = np.random.default_rng(bpm)
    band = butter(2, [800, 8700], btype='bandpass', fs=RATE, output='sos')

    def add(position, signal, pan=0):
        start = round(position * beat * RATE) % length
        stereo = signal[:, None] * np.sqrt([(1 - pan) / 2, (1 + pan) / 2])
        fit = min(length - start, len(signal))
        mix[start:start + fit] += stereo[:fit]
        mix[:len(signal) - fit] += stereo[fit:]

    for bar in range(24):
        root = roots[bar % len(roots)]
        bass = note(root)
        for step in range(16):
            position = bar * 4 + step / 4
            if step in pulse:
                t = clock(.27)
                kick = np.sin(2 * np.pi * (47 * t + 2.8 * (1 - np.exp(-t * 51))))
                add(position, drum * kick * np.exp(-t * 16))
                t = clock(.15 if name == 'canyon' else .24)
                f = bass * (2 if step == pulse[-1] else 1)
                tone = np.sin(2 * np.pi * f * t) + edge * np.sin(6 * np.pi * f * t)
                add(position + .035, .37 * np.tanh(tone * 1.5) * (1 - np.exp(-t * 160)) * np.exp(-t * 12))
            if step in (2, 6, 10, 14) or step in (4, 12) and bar >= 4:
                t = clock(.11 if step % 4 else .2)
                burst = sosfilt(band, rng.normal(size=len(t))) * np.exp(-t * (60 if step % 4 else 24))
                add(position, burst * (.15 if step % 4 else .26), (-1) ** (step // 2) * .38)
            if bar >= 3 and step in (1, 5, 10, 14):
                t = clock(.62 if name in ('forest', 'alpine') else .35)
                pitch = note(root + motif[(step // 4 + bar) % len(motif)])
                lead = np.sin(2 * np.pi * pitch * t) + edge * np.sin(2 * np.pi * pitch * t * 2.002)
                lead *= .14 * (1 - np.exp(-t * 95)) * np.exp(-t * (6 if name == 'forest' else 11))
                add(position, lead, -.48)
                add(position + .73, lead * .36, .54)
        t = clock(4 * beat)
        envelope = np.minimum(1, t * 4) * np.minimum(1, (4 * beat - t) * 4)
        for i, interval in enumerate([12, 15, 19 if name != 'alpine' else 24]):
            pitch = note(root + interval)
            pad = np.sin(2 * np.pi * pitch * t) + .45 * np.sin(2 * np.pi * pitch * 1.003 * t)
            add(bar * 4, .061 * envelope * pad, (i - 1) * .61)

    pcm = np.asarray(27700 * np.tanh(mix), dtype='<i2')
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 's16le', '-ar', str(RATE), '-ac', '2',
                    '-i', '-', '-c:a', 'libvorbis', '-q:a', '2.5', str(OUT / f'circuit-{name}.ogg')],
                   input=pcm.tobytes(), check=True)


if __name__ == '__main__':
    for key, options in TRACKS.items():
        render(key, *options)

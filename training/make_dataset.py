"""Genera piezas de prueba con notas conocidas, usando muestras reales de FluidR3 GM (CC BY 3.0).

Uso: python make_dataset.py CARPETA [cantidad]
Baja las muestras la primera vez. Necesita ffmpeg, numpy, scipy y librosa.
"""
import functools
import json
import os
import subprocess
import sys
import urllib.request

import librosa
import numpy as np
from scipy.signal import fftconvolve

OUT = sys.argv[1]
COUNT = int(sys.argv[2]) if len(sys.argv) > 2 else 60
URL = 'https://raw.githubusercontent.com/gleitz/midi-js-soundfonts/gh-pages/FluidR3_GM'
RATE = 44100
SECONDS = 12
STEPS = {'C': 0, 'Eb': 3, 'Gb': 6, 'A': 9}
CHORDS = [(0, 4, 7), (9, 0, 4), (5, 9, 0), (7, 11, 2), (2, 5, 9), (4, 7, 11)]
PADS = ['pad_2_warm', 'string_ensemble_1', 'church_organ', 'choir_aahs', 'accordion']
PLUCKED = ['acoustic_grand_piano', 'electric_piano_1', 'acoustic_guitar_nylon', 'orchestral_harp', 'music_box', 'vibraphone']
BASSES = ['electric_bass_finger', 'cello', 'acoustic_grand_piano']
LEADS = ['violin', 'trumpet', 'french_horn', 'alto_sax', 'clarinet', 'flute', 'acoustic_grand_piano', 'distortion_guitar', 'cello', 'string_ensemble_1']
rng = np.random.default_rng(99)
os.makedirs(f'{OUT}/samples', exist_ok=True)


@functools.lru_cache(None)
def sample(instrument, midi):
    _, name, base = min((abs(midi - (12 * (o + 1) + s)), f'{n}{o}', 12 * (o + 1) + s) for n, s in STEPS.items() for o in range(1, 8))
    path = f'{OUT}/samples/{instrument}-{name}.mp3'
    if not os.path.exists(path):
        urllib.request.urlretrieve(f'{URL}/{instrument}-mp3/{name}.mp3', path)
    raw = subprocess.run(['ffmpeg', '-v', 'quiet', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-'], capture_output=True, check=True).stdout
    data = np.frombuffer(raw, 'float32')
    ratio = 2 ** ((midi - base) / 12)
    return np.interp(np.arange(0, len(data) - 1, ratio), np.arange(len(data)), data)


def render(parts, noise):
    y = np.zeros(int((SECONDS + 3) * RATE))
    for instrument, gain, notes in parts:
        for start, end, midi, velocity in notes:
            a = sample(instrument, midi)
            a = a[: int((end - start + 0.25) * RATE)].copy()
            fade = min(len(a), int(0.25 * RATE))
            a[-fade:] *= np.linspace(1, 0, fade)
            k = int(start * RATE)
            a = a[: len(y) - k]
            y[k : k + len(a)] += a * gain * (velocity / 100) ** 1.5
    n = int(1.2 * RATE)
    room = rng.standard_normal(n) * np.exp(-np.arange(n) / RATE * 5)
    room /= np.sqrt((room**2).sum())
    y = (y + 0.18 * fftconvolve(y, room)[: len(y)])[: SECONDS * RATE]
    y += noise * np.abs(y).max() * rng.standard_normal(len(y))
    return y / np.abs(y).max() * 0.8


def compose(beat, key):
    pad, plucked, bass, lead = [], [], [], []
    t = 0
    while t < SECONDS - 4 * beat:
        chord = CHORDS[rng.integers(6)]
        pitches = [60 + key + (x if x < 8 else x - 12) for x in chord]
        pad += [(t, t + 7.84 * beat, p - 12, 60) for p in pitches]
        bass.append((t, t + 7.6 * beat, 36 + key + chord[0] - (12 if chord[0] > 7 else 0), 75))
        plucked += [(t + k * beat, t + k * beat + 0.9 * beat, pitches[[0, 1, 2, 1][k % 4]], int(rng.integers(55, 95))) for k in range(8)]
        k = 0
        while k < 8:
            d = min(int(rng.integers(1, 4)), 8 - k)
            lead.append((t + k * beat, t + (k + d * 0.95) * beat, 72 + key + chord[rng.integers(3)] % 12, 85))
            k += d
        t += 8 * beat
    return pad, plucked, bass, lead


truth = {}
for i in range(COUNT):
    chosen = rng.random(4) < [0.7, 0.7, 0.6, 0.7]
    chosen[1] |= not chosen.any()
    parts = []
    for on, options, notes in zip(chosen, (PADS, PLUCKED, BASSES, LEADS), compose(float(rng.uniform(0.2, 0.6)), int(rng.integers(-5, 6)))):
        if not on:
            continue
        octave = int(rng.choice([-12, 0, 0, 12])) if options in (PLUCKED, LEADS) else 0
        human = [(max(0, s + rng.normal(0, 0.008)), e, p + octave, int(np.clip(v + rng.integers(-20, 20), 25, 110))) for s, e, p, v in notes]
        parts.append((str(rng.choice(options)), float(rng.uniform(0.35, 1)), human))
    audio = render(parts, float(rng.choice([0, 0, 0.005, 0.02])))
    name = f'piece-{i:03d}'
    librosa.resample(audio, orig_sr=RATE, target_sr=22050).astype('<f4').tofile(f'{OUT}/{name}.22050.f32')
    truth[name] = sorted((round(s, 3), round(e, 3), p) for _, _, notes in parts for s, e, p, _ in notes if s < SECONDS - 0.2)
    print(name, [p[0] for p in parts], len(truth[name]))
json.dump(truth, open(f'{OUT}/truth.json', 'w'))

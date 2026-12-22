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
from concurrent.futures import ThreadPoolExecutor
from multiprocessing import Pool

import librosa
import numpy as np
from scipy.signal import butter, fftconvolve, sosfilt

OUT = sys.argv[1]
COUNT = int(sys.argv[2]) if len(sys.argv) > 2 else 400
URL = 'https://raw.githubusercontent.com/gleitz/midi-js-soundfonts/gh-pages/FluidR3_GM'
RATE = 44100
SECONDS = 12
STEPS = {'C': 0, 'Eb': 3, 'Gb': 6, 'A': 9}
SCALES = [(0, 2, 4, 5, 7, 9, 11), (0, 2, 3, 5, 7, 8, 10), (0, 2, 3, 5, 7, 8, 11)]
PADS = ['pad_2_warm', 'pad_3_polysynth', 'pad_4_choir', 'string_ensemble_1', 'string_ensemble_2', 'synth_strings_1', 'tremolo_strings',
        'choir_aahs', 'voice_oohs', 'church_organ', 'drawbar_organ', 'rock_organ', 'accordion', 'french_horn', 'brass_section']
PLUCKED = ['acoustic_grand_piano', 'electric_piano_1', 'electric_piano_2', 'harpsichord', 'acoustic_guitar_nylon', 'acoustic_guitar_steel',
           'electric_guitar_clean', 'orchestral_harp', 'music_box', 'vibraphone', 'marimba', 'pizzicato_strings', 'lead_1_square']
BASSES = ['electric_bass_finger', 'electric_bass_pick', 'acoustic_bass', 'synth_bass_1', 'cello', 'contrabass', 'acoustic_grand_piano']
LEADS = ['violin', 'viola', 'cello', 'trumpet', 'trombone', 'french_horn', 'alto_sax', 'tenor_sax', 'clarinet', 'oboe', 'flute', 'pan_flute',
         'acoustic_grand_piano', 'electric_guitar_clean', 'overdriven_guitar', 'distortion_guitar', 'string_ensemble_1', 'lead_1_square',
         'lead_2_sawtooth', 'voice_oohs', 'harmonica']


def path_of(instrument, name):
    return f'{OUT}/samples/{instrument}-{name}.mp3'


def download(job):
    path = path_of(*job)
    if not os.path.exists(path):
        urllib.request.urlretrieve(f'{URL}/{job[0]}-mp3/{job[1]}.mp3', path + '.part')
        os.replace(path + '.part', path)


@functools.lru_cache(500)
def sample(instrument, midi):
    _, name, base = min((abs(midi - (12 * (o + 1) + s)), f'{n}{o}', 12 * (o + 1) + s) for n, s in STEPS.items() for o in range(1, 8))
    raw = subprocess.run(['ffmpeg', '-v', 'quiet', '-i', path_of(instrument, name), '-f', 'f32le', '-ac', '1', '-ar', str(RATE), '-'], capture_output=True, check=True).stdout
    data = np.frombuffer(raw, 'float32')
    ratio = 2 ** ((midi - base) / 12)
    return np.interp(np.arange(0, len(data) - 1, ratio), np.arange(len(data)), data).astype('float32')


def add_note(y, instrument, gain, start, end, midi, velocity, attack):
    release = 0.25
    a = sample(instrument, midi)[: int((end - start + release) * RATE)].copy()
    fade = min(len(a), int(release * RATE))
    a[-fade:] *= np.linspace(1, 0, fade)
    ramp = min(len(a), int(attack * RATE))
    if ramp:
        a[:ramp] *= np.linspace(0, 1, ramp)
    k = int(start * RATE)
    a = a[: len(y) - k]
    y[k : k + len(a)] += a * gain * (velocity / 100) ** 1.5


def add_drums(rng, y, beat, gain):
    kicks, snares = rng.choice([1, 2, 4]), rng.choice([0, 2, 4])
    for k in range(int(SECONDS / beat * 2)):
        t, n = k * beat / 2, int(0.3 * RATE)
        e = np.arange(n) / RATE
        hit = np.diff(rng.standard_normal(n + 1)) * np.exp(-e * 70) * 0.18
        if k % (2 * kicks) == 0:
            hit += np.sin(2 * np.pi * (50 * e + 2 * (1 - np.exp(-e * 30)))) * np.exp(-e * 12) * 0.9
        if snares and k % (2 * snares) == snares:
            hit += rng.standard_normal(n) * np.exp(-e * 18) * 0.35 + np.sin(2 * np.pi * 190 * e) * np.exp(-e * 25) * 0.4
        i = int(t * RATE)
        y[i : i + n] += hit[: len(y) - i] * gain


def compose(rng, role, beat, root, scale, progression):
    """Entrega notas (inicio, fin, altura, fuerza) de una parte; cada acorde dura lo que diga la progresión."""
    degree = lambda d: root + 12 * (d // 7) + scale[d % 7]
    notes, t = [], 0
    again, step = rng.random() < 0.3, float(rng.choice([1, 0.5, 0.5, 0.33, 0.25]))
    pattern = rng.permutation([0, 2, 4, 7])[: rng.integers(3, 5)]
    legato = float(rng.uniform(0.7, 1.05))
    place = int(rng.integers(0, 8))
    for chord, size, beats in progression:
        voices = [chord + 2 * i for i in range(size)]
        if role == 'pad':
            parts = 2 if again else 1
            for k in range(parts):
                s = t + k * beats * beat / parts
                notes += [(s, s + beats * beat / parts * 0.98, degree(v) + 48, 60) for v in voices]
        elif role == 'plucked' and again:
            for k in range(int(beats)):
                strum = float(rng.choice([0, 0, 0.012]))
                notes += [(t + k * beat + i * strum, t + (k + 0.8) * beat, degree(v) + 60, 75) for i, v in enumerate(voices)]
        elif role == 'plucked':
            for k in range(int(beats / step)):
                s = t + k * step * beat
                notes.append((s, s + step * beat * 0.9, degree(chord + int(pattern[k % len(pattern)])) + 60, 75))
        elif role == 'bass':
            repeats = int(beats) if again else 1
            for k in range(repeats):
                notes.append((t + k * beats * beat / repeats, t + (k + 0.92) * beats * beat / repeats, degree(chord) + 36, 80))
        else:
            k = 0.0
            while k < beats - 0.01:
                d = min(float(rng.choice([0.5, 0.5, 1, 1, 1.5, 2, 3])), beats - k)
                if rng.random() > 0.12:
                    notes.append((t + k * beat, t + (k + d * legato) * beat, degree(place) + 72, 85))
                place = int(np.clip(place + rng.choice([-2, -1, -1, 0, 1, 1, 2, 4, -3]), -3, 11))
                k += d
        t += beats * beat
    return notes


def make(index):
    rng = np.random.default_rng([99, index])
    beat, root = float(rng.uniform(0.28, 0.7)), int(rng.integers(-6, 6))
    scale = SCALES[rng.integers(3)]
    progression = [(int(rng.integers(-3, 4)), int(rng.choice([2, 3, 3, 4])), int(rng.choice([2, 4, 4, 8]))) for _ in range(40)]
    roles = [role for role, chance in (('pad', 0.6), ('pad', 0.3), ('plucked', 0.55), ('bass', 0.55), ('lead', 0.6)) if rng.random() < chance] or ['pad']
    options = dict(pad=PADS, plucked=PLUCKED, bass=BASSES, lead=LEADS)
    y, truth, used = np.zeros(int((SECONDS + 3) * RATE)), {}, []
    for role in roles:
        instrument = str(rng.choice(options[role]))
        octave = 12 * int(rng.choice([-1, 0, 0, 0, 1])) if role != 'bass' else 0
        gain, slow = float(rng.uniform(0.3, 1)), role == 'pad' and rng.random() < 0.4
        attack = float(rng.uniform(0.05, 0.25)) if slow else 0
        used.append(instrument)
        for s, e, p, v in compose(rng, role, beat, root, scale, progression):
            s = max(0, s + rng.normal(0, 0.008))
            p += octave
            if s >= SECONDS or not 24 <= p <= 105:
                continue
            add_note(y, instrument, gain, s, max(e, s + 0.05), p, int(np.clip(v + rng.integers(-22, 22), 25, 110)), attack)
            # Dos partes en la misma nota al mismo tiempo suenan como una sola.
            if s < SECONDS - 0.2 and not any(abs(s - other) < 0.05 for other in truth.get(p, {})):
                truth.setdefault(p, {})[s] = e
    n = int(1.2 * RATE)
    room = rng.standard_normal(n) * np.exp(-np.arange(n) / RATE * rng.uniform(2.5, 7))
    y = y + float(rng.uniform(0.03, 0.35)) * fftconvolve(y, room / np.sqrt((room**2).sum()))[: len(y)]
    if rng.random() < 0.35:
        add_drums(rng, y, beat, np.abs(y).max() * float(rng.uniform(0.3, 1)))
    y = y[: SECONDS * RATE]
    if rng.random() < 0.3:
        y = sosfilt(butter(2, float(rng.uniform(3000, 9000)), fs=RATE, output='sos'), y)
    y += float(rng.choice([0, 0, 0.003, 0.015])) * np.abs(y).max() * rng.standard_normal(len(y))
    y = y / np.abs(y).max() * float(rng.uniform(0.3, 0.9))
    name = f'piece-{index:03d}'
    librosa.resample(y, orig_sr=RATE, target_sr=22050).astype('<f4').tofile(f'{OUT}/{name}.22050.f32')
    return name, used, sorted((round(s, 3), round(e, 3), int(p)) for p, starts in truth.items() for s, e in starts.items())


if __name__ == '__main__':
    os.makedirs(f'{OUT}/samples', exist_ok=True)
    wanted = [(i, f'{n}{o}') for i in sorted({*PADS, *PLUCKED, *BASSES, *LEADS}) for n in STEPS for o in range(1, 8)]
    with ThreadPoolExecutor(16) as pool:
        list(pool.map(download, wanted))
    pieces = {}
    with Pool() as pool:
        for name, used, notes in pool.imap(make, range(COUNT)):
            pieces[name] = notes
            print(name, used, len(notes), flush=True)
    json.dump(pieces, open(f'{OUT}/truth.json', 'w'))

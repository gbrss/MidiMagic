"""Genera fragmentos de batería con golpes conocidos, tocados por un banco SF2.

Uso: python make_drums.py CARPETA cantidad BANCO.sf2 [primera]
"""
import json
import os
import subprocess
import sys
from multiprocessing import Pool

import mido
import numpy as np

OUT, COUNT, BANK = sys.argv[1], int(sys.argv[2]), sys.argv[3]
FIRST = int(sys.argv[4]) if len(sys.argv) > 4 else 0
RATE, SECONDS = 44100, 8
# Clase que entrega la app -> notas General MIDI que cuentan como ella.
CLASSES = {36: [35, 36], 38: [38, 40], 42: [42, 44, 46, 51], 45: [41, 43, 45, 47, 48, 50], 49: [49, 57]}


def pattern(rng):
    beat = float(rng.uniform(0.3, 0.75))
    pick = {c: int(rng.choice(v)) for c, v in CLASSES.items()}
    step = float(rng.choice([0.5, 0.5, 1, 0.25]))
    k = 0
    while (t := 0.1 + k * step * beat) < SECONDS - 0.6:
        pos = (k * step) % 4
        hits = []
        if rng.random() < 0.8:
            hits.append(pick[42] if rng.random() > 0.08 else int(rng.choice(CLASSES[42])))
        if pos in (0, 2) or rng.random() < 0.08:
            hits.append(pick[36])
        if pos in (1, 3) or rng.random() < 0.05:
            hits.append(pick[38])
        if rng.random() < 0.12:
            hits.append(int(rng.choice(CLASSES[45])))
        if rng.random() < (0.3 if pos == 0 else 0.02):
            hits.append(pick[49])
        yield t, hits
        k += 1


def make(index):
    rng = np.random.default_rng([5, index])
    events, truth = [], []
    kit = int(rng.choice([0, 0, 0, 8, 16, 24, 32, 40]))
    events.append((0, 0, mido.Message('program_change', channel=9, program=kit)))
    level = int(rng.integers(60, 115))
    for t, hits in pattern(rng):
        for note in set(hits):
            v = int(np.clip(level + rng.integers(-25, 20), 30, 127))
            events.append((t, 2, mido.Message('note_on', channel=9, note=note, velocity=v)))
            events.append((t + 0.1, 1, mido.Message('note_off', channel=9, note=note)))
            truth.append((round(t, 3), next(c for c, v in CLASSES.items() if note in v)))
    # Restos de otros instrumentos, como los que deja la separación de pistas.
    if rng.random() < 0.5:
        events.append((0, 0, mido.Message('program_change', channel=0, program=int(rng.choice([0, 33, 48, 27])))))
        events.append((0, 0, mido.Message('control_change', channel=0, control=7, value=int(rng.integers(15, 60)))))
        for k in range(16):
            note = int(rng.integers(30, 76))
            events.append((k * 0.5, 2, mido.Message('note_on', channel=0, note=note, velocity=70)))
            events.append((k * 0.5 + 0.45, 1, mido.Message('note_off', channel=0, note=note)))
    song, track, at = mido.MidiFile(ticks_per_beat=500), mido.MidiTrack(), 0
    song.tracks.append(track)
    for time, _, message in sorted(events, key=lambda x: (x[0], x[1])):
        tick = int(round(time * 1000))
        track.append(message.copy(time=tick - at))
        at = tick
    name = f'drum-{index:04d}'
    path = f'{OUT}/{name}'
    song.save(f'{path}.mid')
    subprocess.run(['fluidsynth', '-ni', '-q', '-F', f'{path}.raw', '-T', 'raw', '-O', 'float', '-r', str(RATE), '-g', '0.5', BANK, f'{path}.mid'],
                   check=True, capture_output=True)
    y = np.fromfile(f'{path}.raw', 'float32').reshape(-1, 2).mean(axis=1)[: SECONDS * RATE]
    y = y + float(rng.choice([0, 0.001, 0.008])) * np.abs(y).max() * rng.standard_normal(len(y))
    (y / max(1e-6, np.abs(y).max()) * float(rng.uniform(0.2, 0.9))).astype('<f4').tofile(f'{path}.44100.f32')
    os.remove(f'{path}.raw')
    os.remove(f'{path}.mid')
    return name, sorted(truth)


if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    with Pool() as pool:
        pieces = dict(pool.map(make, range(FIRST, FIRST + COUNT)))
    json.dump(pieces, open(f'{OUT}/truth.json', 'w'))
    print(len(pieces), 'fragmentos')

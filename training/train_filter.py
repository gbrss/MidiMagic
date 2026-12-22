"""Entrena el filtro que distingue notas reales de armónicos y ruido.

Uso: python train_filter.py CARPETA [CARPETA...] [--guardar src/app/note-filter.weights.js]
Sin --guardar solo muestra los resultados (validación cruzada por pieza).
"""
import json
import sys

import numpy as np
from sklearn.model_selection import KFold
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

args = sys.argv[1:]
target = args.pop(args.index('--guardar') + 1) if '--guardar' in args else None
folders = [a for a in args if a != '--guardar']


class Piece:
    def __init__(self, truth, rows):
        self.truth, self.time, self.midi, self.x = truth, rows[:, 1], rows[:, 2], rows[:, 3:]
        # Se acepta algo más de diferencia que al medir: una nota real no deja de serlo por partir un poco corrida.
        self.y = np.zeros(len(rows), bool)
        self.y[self.match(np.ones(len(rows), bool), 0.12)] = True

    def match(self, keep, tolerance):
        used = []
        for start, _, midi in self.truth:
            near = [(abs(self.time[j] - start), j) for j in np.where((self.midi == midi) & keep)[0] if j not in used]
            if near and min(near)[0] < tolerance:
                used.append(min(near)[1])
        return used


groups = []
for folder in folders:
    info = json.load(open(f'{folder}/features.json'))
    table = np.fromfile(f'{folder}/features.f32', 'float32').reshape(-1, info['width'])
    groups.append([Piece(p['truth'], table[table[:, 0] == i]) for i, p in enumerate(info['pieces'])])
largest = max(len(g) for g in groups)


def fit(chosen):
    """`chosen` tiene una lista de piezas por carpeta. Las carpetas chicas se repiten para que también pesen."""
    pieces = [p for group, full in zip(chosen, groups) for p in group * min(4, round(largest / len(full)))]
    x, y = np.vstack([p.x for p in pieces]), np.concatenate([p.y for p in pieces])
    scaler = StandardScaler().fit(x)
    net = MLPClassifier((48, 24), alpha=1, max_iter=300, random_state=0, early_stopping=True, n_iter_no_change=12, batch_size=512)
    return scaler, net.fit(scaler.transform(x), y)


if not target:
    splits = [list(KFold(5, shuffle=True, random_state=0).split(g)) for g in groups]
    score = {}
    for k in range(5):
        scaler, net = fit([[g[i] for i in s[k][0]] for g, s in zip(groups, splits)])
        for g, s in zip(groups, splits):
            for i in s[k][1]:
                score[g[i]] = net.predict_proba(scaler.transform(g[i].x))[:, 1]
    for folder, group in zip(folders, groups):
        for threshold in (0.2, 0.35, 0.5, 0.65):
            rows = []
            for p in group:
                keep = score[p] > threshold
                hits = len(p.match(keep, 0.08))
                recall, precision = hits / len(p.truth), hits / max(1, keep.sum())
                rows.append((recall, precision, 2 * recall * precision / ((recall + precision) or 1)))
            print(folder, f'umbral {threshold}: encuentra %.2f, acierta %.2f, F1 %.3f' % tuple(np.mean(rows, axis=0)))
else:
    scaler, net = fit(groups)
    r = lambda a: np.round(a, 4).tolist()
    layers = [dict(weights=r(w.T), bias=r(b)) for w, b in zip(net.coefs_, net.intercepts_)]
    with open(target, 'w') as f:
        f.write('// Generado por training/train_filter.py. No editar a mano.\nexport default ' + json.dumps(dict(mean=r(scaler.mean_), scale=r(scaler.scale_), layers=layers), separators=(',', ':')) + ';\n')

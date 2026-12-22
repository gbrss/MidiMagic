"""Entrena el filtro que distingue notas reales de armónicos y ruido.

Uso: python train_filter.py CARPETA [src/app/note-filter.weights.js]
Sin el segundo argumento solo muestra los resultados (validación cruzada por pieza).
"""
import json
import sys

import numpy as np
from sklearn.model_selection import GroupKFold
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

data = json.load(open(f'{sys.argv[1]}/features.json'))
names = list(data)


def match(truth, notes, keep):
    used = set()
    for start, _, midi in truth:
        near = [(abs(n[0] - start), j) for j, n in enumerate(notes) if n[2] == midi and abs(n[0] - start) < 0.08 and j not in used and keep[j]]
        if near:
            used.add(min(near)[1])
    return used


X = {n: np.array(data[n]['features']) for n in names}
Y = {n: np.isin(np.arange(len(X[n])), list(match(data[n]['truth'], data[n]['notes'], np.ones(len(X[n]), bool)))) for n in names}


def fit(group):
    x, y = np.vstack([X[n] for n in group]), np.concatenate([Y[n] for n in group])
    scaler = StandardScaler().fit(x)
    net = MLPClassifier((16,), alpha=0.3, max_iter=500, random_state=0, early_stopping=True, n_iter_no_change=20)
    return scaler, net.fit(scaler.transform(x), y)


scores = {}
for train, test in GroupKFold(5).split(names, groups=names):
    scaler, net = fit([names[i] for i in train])
    for i in test:
        scores[names[i]] = net.predict_proba(scaler.transform(X[names[i]]))[:, 1]
for threshold in (0.2, 0.35, 0.5, 0.65):
    rows = []
    for n in names:
        keep = scores[n] > threshold
        hits = len(match(data[n]['truth'], data[n]['notes'], keep))
        recall, precision = hits / len(data[n]['truth']), hits / max(1, keep.sum())
        rows.append((recall, precision, 2 * recall * precision / (recall + precision or 1)))
    print(f'umbral {threshold}: encuentra %.2f, acierta %.2f, F1 %.2f' % tuple(np.mean(rows, axis=0)))

if len(sys.argv) > 2:
    scaler, net = fit(names)
    r = lambda a: np.round(a, 4).tolist()
    weights = dict(mean=r(scaler.mean_), scale=r(scaler.scale_), w1=r(net.coefs_[0].T), b1=r(net.intercepts_[0]), w2=r(net.coefs_[1][:, 0]), b2=round(float(net.intercepts_[1][0]), 4))
    with open(sys.argv[2], 'w') as f:
        f.write('// Generado por training/train_filter.py. No editar a mano.\nexport default ' + json.dumps(weights) + ';\n')

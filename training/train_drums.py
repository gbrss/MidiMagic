"""Entrena el clasificador de golpes y lo mide en fragmentos de otro banco de sonidos.

Uso: python train_drums.py CARPETA_ENTRENAMIENTO CARPETA_EXAMEN [--guardar src/app/drums.weights.js]
"""
import json
import sys

import numpy as np
from sklearn.neural_network import MLPClassifier
from sklearn.preprocessing import StandardScaler

args = sys.argv[1:]
target = args.pop(args.index('--guardar') + 1) if '--guardar' in args else None
train, exam = [a for a in args if a != '--guardar']


def load(folder):
    info = json.load(open(f'{folder}/hits.json'))
    table = np.fromfile(f'{folder}/hits.f32', 'float32').reshape(-1, info['width'])
    n = len(info['classes'])
    return info, table, table[:, 3 : 3 + n].astype(int), table[:, 3 + n :]


info, _, labels, x = load(train)
scaler = StandardScaler().fit(x)
net = MLPClassifier((48, 24), alpha=0.3, max_iter=250, random_state=0, early_stopping=True, n_iter_no_change=15, batch_size=256)
net.fit(scaler.transform(x), labels)

info, table, _, x = load(exam)
truth = json.load(open(f'{exam}/truth.json'))
found = net.predict_proba(scaler.transform(x)) > 0.5
for i, midi in enumerate(info['classes']):
    hits = total = marked = 0
    for index, name in enumerate(info['names']):
        real = [t for t, m in truth[name] if m == midi]
        mine = list(table[(table[:, 0] == index) & found[:, i], 1])
        total += len(real)
        marked += len(mine)
        for t in real:
            near = [m for m in mine if abs(m - t) < 0.05]
            if near:
                mine.remove(near[0])
                hits += 1
    recall, precision = hits / max(1, total), hits / max(1, marked)
    print(f'{midi}: encuentra {recall:.2f}, acierta {precision:.2f}, F1 {2 * recall * precision / max(1e-9, recall + precision):.2f} ({total} golpes)')

if target:
    r = lambda a: np.round(a, 4).tolist()
    layers = [dict(weights=r(w.T), bias=r(b)) for w, b in zip(net.coefs_, net.intercepts_)]
    with open(target, 'w') as f:
        f.write('// Generado por training/train_drums.py. No editar a mano.\nexport default ' + json.dumps(dict(mean=r(scaler.mean_), scale=r(scaler.scale_), layers=layers), separators=(',', ':')) + ';\n')

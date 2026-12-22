"""Convierte Spleeter 4stems (Deezer, MIT) a pesos int8 para TensorFlow.js.

Descarga antes https://github.com/deezer/spleeter/releases/download/v1.4.0/4stems.tar.gz
Uso: python export_spleeter.py CARPETA_DESCOMPRIMIDA public/separate
"""
import json, os, sys
import numpy as np
import tensorflow as tf

source, target = sys.argv[1:3]
os.makedirs(target, exist_ok=True)
ckpt = tf.train.load_checkpoint(os.path.join(source, 'model'))
STEMS = ['vocals', 'drums', 'bass', 'other']
EPS = 1e-3


def name(base, i):
    return base if i == 0 else f'{base}_{i}'


def weights(scope, part):
    return ckpt.get_tensor(f'{scope}/{part}')


for s, stem in enumerate(STEMS):
    blob = bytearray()
    layers = []

    def add(kind, kernel, bias, axis, extra):
        """Cuantiza a int8 con una escala por canal de salida."""
        other = tuple(i for i in range(4) if i != axis)
        scale = np.maximum(np.abs(kernel).max(axis=other, keepdims=True), 1e-9) / 127
        data = np.round(kernel / scale).astype(np.int8)
        entry = dict(type=kind, shape=list(kernel.shape), axis=axis, **extra)
        entry['weights'] = [len(blob), data.size]
        blob.extend(data.tobytes())
        blob.extend(b'\0' * (-len(blob) % 4))
        for key, value in (('scales', scale.ravel()), ('bias', bias)):
            entry[key] = [len(blob), value.size]
            blob.extend(value.astype('<f4').tobytes())
        for key in ('mul', 'add'):
            if key in entry:
                value = entry[key]
                entry[key] = [len(blob), value.size]
                blob.extend(value.astype('<f4').tobytes())
        layers.append(entry)

    def norm(i):
        scope = name('batch_normalization', i)
        g, b, m, v = (weights(scope, p) for p in ('gamma', 'beta', 'moving_mean', 'moving_variance'))
        mul = g / np.sqrt(v + EPS)
        return mul, b - m * mul

    for i in range(6):
        scope = name('conv2d', s * 7 + i)
        kernel, bias = weights(scope, 'kernel'), weights(scope, 'bias')
        # La primera parte necesita la salida de la convolución sin normalizar (conexiones laterales).
        mul, offset = norm(s * 12 + i)
        add('conv', kernel, bias, 3, dict(mul=mul, add=offset))
    for i in range(6):
        scope = name('conv2d_transpose', s * 6 + i)
        mul, offset = norm(s * 12 + 6 + i)
        add('deconv', weights(scope, 'kernel'), weights(scope, 'bias'), 2, dict(mul=mul, add=offset))
    scope = name('conv2d', s * 7 + 6)
    add('mask', weights(scope, 'kernel'), weights(scope, 'bias'), 3, {})

    with open(f'{target}/{stem}.bin', 'wb') as f:
        f.write(blob)
    with open(f'{target}/{stem}.json', 'w') as f:
        json.dump(dict(source='deezer/spleeter 4stems v1.4.0', license='MIT', layers=layers), f)
    print(stem, len(blob), [l['shape'] for l in layers])

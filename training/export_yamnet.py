"""Convierte el yamnet.tflite oficial de Google (Apache 2.0) al formato que lee src/app/tagger.js.

Descarga antes https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite
Uso: python export_yamnet.py yamnet.tflite public/yamnet
"""
import hashlib
import json
import sys
import zipfile

import numpy as np
from ai_edge_litert.interpreter import Interpreter, OpResolverType

model, target = sys.argv[1:3]
SHA256 = '4d8b4a53282dc83ef04e3e7dbc4fbc98082e34e44ed798e16c3a0cdd4c584faf'
assert hashlib.sha256(open(model, 'rb').read()).hexdigest() == SHA256, 'El archivo no es el oficial'
net = Interpreter(model, experimental_op_resolver_type=OpResolverType.BUILTIN_WITHOUT_DEFAULT_DELEGATES)
net.allocate_tensors()
tensors = {d['index']: d for d in net.get_tensor_details()}
blob = bytearray()
layers = []


def put(array):
    blob.extend(b'\0' * (-len(blob) % 4))
    entry = [len(blob), int(array.size)]
    blob.extend(array.tobytes())
    return entry


floats = lambda a: np.asarray(a).astype('<f4')
KINDS = {'CONV_2D': 'conv', 'DEPTHWISE_CONV_2D': 'depthwise', 'FULLY_CONNECTED': 'dense'}
for op in net._get_ops_details():
    kind = KINDS.get(op['op_name'])
    if not kind:
        continue
    source, w, b = op['inputs'][:3]
    out = tensors[op['outputs'][0]]
    weights, bias = net.get_tensor(w), net.get_tensor(b)
    if weights.dtype != np.int8:  # la única capa sin cuantizar es el banco de filtros mel
        mel, mel_bias = weights, bias
        continue
    weights = weights.T if kind == 'dense' else weights.transpose(1, 2, 3, 0)
    quant = out['quantization_parameters']
    stride = 1 if kind == 'dense' else round(tensors[source]['shape'][1] / out['shape'][1])
    layers.append(dict(
        type=kind, stride=int(stride), shape=[int(x) for x in weights.shape],
        weights=put(np.ascontiguousarray(weights)),
        scales=put(floats(tensors[w]['quantization_parameters']['scales'])),
        bias=put(floats(bias * tensors[b]['quantization_parameters']['scales'])),
        max=float((127 - quant['zero_points'][0]) * quant['scales'][0]),
    ))
window = net.get_tensor(next(i for i, d in tensors.items() if 'hann_window' in d['name']))
labels = zipfile.ZipFile(model).read('yamnet_label_list.txt').decode().strip().split('\n')
spec = dict(source='mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite', license='Apache-2.0',
            window=put(floats(window)), mel=put(floats(mel)), melBias=put(floats(mel_bias)), layers=layers, labels=labels)
open(f'{target}/yamnet.bin', 'wb').write(blob)
json.dump(spec, open(f'{target}/yamnet.json', 'w'))
print(len(blob), 'bytes,', len(layers), 'capas,', len(labels), 'etiquetas')

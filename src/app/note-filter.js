import net from './note-filter.weights.js';

// Red pequeña entrenada con piezas de 20 instrumentos y notas conocidas. Devuelve de 0 a 1 qué tan real es la nota.
export function noteScore(features) {
  const x = features.map((v, i) => (v - net.mean[i]) / net.scale[i]);
  let out = net.b2;
  net.w1.forEach((weights, h) => {
    const sum = weights.reduce((acc, w, i) => acc + w * x[i], net.b1[h]);
    if (sum > 0) out += sum * net.w2[h];
  });
  return 1 / (1 + Math.exp(-out));
}

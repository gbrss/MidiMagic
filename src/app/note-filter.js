import net from './note-filter.weights.js';

// Red pequeña entrenada con piezas de notas conocidas. Devuelve de 0 a 1 qué tan real es la nota.
export function noteScore(features) {
  let values = features.map((v, i) => (v - net.mean[i]) / net.scale[i]);
  net.layers.forEach(({ weights, bias }, depth) => {
    const last = depth === net.layers.length - 1;
    values = weights.map((row, n) => {
      const sum = row.reduce((acc, w, i) => acc + w * values[i], bias[n]);
      return last ? sum : Math.max(0, sum);
    });
  });
  return 1 / (1 + Math.exp(-values[0]));
}

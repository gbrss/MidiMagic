import { readFile } from 'node:fs/promises';
import * as tf from '@tensorflow/tfjs';
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import { createEngine } from '../src/app/engine.js';
import { createTasks } from '../src/app/tasks.js';

const bytes = async (path) => {
  const file = await readFile(path);
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.length);
};

const local = (path) => (path.startsWith('/model/') ? `node_modules/@spotify/basic-pitch${path}` : `public${path}`);
const load = { json: async (p) => JSON.parse(await readFile(local(p), 'utf8')), bytes: (p) => bytes(local(p)) };

export async function loadEngine(openCrew) {
  setWasmPaths(`${process.cwd()}/node_modules/@tensorflow/tfjs-backend-wasm/dist/`);
  await tf.setBackend('wasm');
  await tf.ready();
  return createEngine(tf, load, openCrew);
}

export const loadTasks = () => createTasks(tf, load);

// Muestras de 16 bits sin cabecera, para que las piezas de prueba pesen poco.
export async function loadSamples(path) {
  return Float32Array.from(new Int16Array(await bytes(path)), (v) => v / 32768);
}

export function compare(truth, notes, tolerance = 0.08) {
  const used = new Set();
  for (const [start, , midi] of truth) {
    let best = -1;
    let distance = tolerance;
    notes.forEach((n, i) => {
      const d = Math.abs(n.time - start);
      if (!used.has(i) && n.midi === midi && d < distance) [best, distance] = [i, d];
    });
    if (best >= 0) used.add(best);
  }
  const recall = used.size / truth.length;
  const precision = used.size / Math.max(1, notes.length);
  return { recall, precision, f1: (2 * recall * precision) / (recall + precision || 1) };
}

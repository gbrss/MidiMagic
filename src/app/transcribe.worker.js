// Corre el motor fuera del hilo principal, para no congelar la página.
//
// Se usa WebAssembly y no WebGL a propósito: la GPU de algunos celulares calcula con menos
// precisión y el modelo entrega notas equivocadas. WebAssembly da lo mismo en todos los equipos.
import * as tf from '@tensorflow/tfjs';
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import { at } from './base.js';
import { createEngine } from './engine.js';

async function request(path) {
  const response = await fetch(new URL(at(path), self.location.origin));
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response;
}

const engine = createEngine(tf, {
  json: async (path) => (await request(path)).json(),
  bytes: async (path) => (await request(path)).arrayBuffer(),
});

const ready = (async () => {
  setWasmPaths(new URL(at('/wasm/'), self.location.origin).href);
  if (!(await tf.setBackend('wasm').catch(() => false))) await tf.setBackend('cpu');
  await tf.ready();
})();

self.onmessage = async ({ data }) => {
  try {
    await ready;
    const tracks = await engine.convert(data, (stage, value) => self.postMessage({ type: 'progress', stage, value }));
    self.postMessage({ type: 'done', tracks });
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error) });
  }
};

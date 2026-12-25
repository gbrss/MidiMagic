// Corre el motor fuera del hilo principal, para no congelar la página.
//
// Se usa WebAssembly y no WebGL a propósito: la GPU de algunos celulares calcula con menos
// precisión y el modelo entrega notas equivocadas. WebAssembly da lo mismo en todos los equipos.
import * as tf from '@tensorflow/tfjs';
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import { at } from './base.js';
import { createEngine } from './engine.js';
import { createTasks, openHelper, serve } from './tasks.js';

async function request(path) {
  const response = await fetch(new URL(at(path), self.location.origin));
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response;
}

const load = {
  json: async (path) => (await request(path)).json(),
  bytes: async (path) => (await request(path)).arrayBuffer(),
};

const ready = (async () => {
  setWasmPaths(new URL(at('/wasm/'), self.location.origin).href);
  if (!(await tf.setBackend('wasm').catch(() => false))) await tf.setBackend('cpu');
  await tf.ready();
})();

// En un celular el navegador cierra la página si se pide demasiada memoria.
const lowMemory = /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || navigator.deviceMemory <= 4;

// Los ayudantes son copias de este mismo worker que solo atienden tareas, uno por núcleo hasta cuatro.
function openCrew(wanted) {
  const cores = navigator.hardwareConcurrency || 1;
  const size = wanted ?? Math.min(cores, lowMemory ? 2 : 4);
  if ((size < 2 && !wanted) || typeof Worker === 'undefined') return [];
  try {
    return Array.from({ length: size }, () => openHelper(new Worker(self.location.href, { type: 'module', name: 'helper' })));
  } catch {
    return [];
  }
}

if (self.name === 'helper') {
  const tasks = createTasks(tf, load);
  const wait = (task) => async (value) => {
    await ready;
    return task(value);
  };
  serve(Object.fromEntries(Object.entries(tasks).map(([name, task]) => [name, wait(task)])), self);
} else {
  const engine = createEngine(tf, load, openCrew, { lowMemory });
  self.onmessage = async ({ data }) => {
    try {
      await ready;
      const tracks = await engine.convert(data, (stage, value) => self.postMessage({ type: 'progress', stage, value }));
      self.postMessage({ type: 'done', tracks });
    } catch (error) {
      self.postMessage({ type: 'error', message: String(error) });
    }
  };
}

// Los cálculos pesados, separados del resto para poder repartirlos entre varios núcleos.
// Los corre el mismo hilo (createTasks) o un ayudante en otro (openHelper), con las mismas funciones.
import { createUnet } from './separate.js';

export const WINDOW = 22050 * 2 - 256;
export const OVERLAP = 30;
export const ROWS = 142;
const OUTPUTS = ['Identity_1', 'Identity_2', 'Identity'];

export function createTasks(tf, load) {
  let model;
  const nets = new Map();

  async function loadModel() {
    const spec = await load.json('/model/model.json');
    const weights = spec.weightsManifest[0];
    const data = await load.bytes(`/model/${weights.paths[0]}`);
    return tf.loadGraphModel({
      load: async () => ({ modelTopology: spec.modelTopology, weightSpecs: weights.weights, weightData: data, signature: spec.signature }),
    });
  }

  return {
    // Recibe ventanas de audio seguidas y entrega, por cada una, ROWS filas de notas, ataques y contornos.
    async listen(windows) {
      model ??= await loadModel();
      const count = windows.length / WINDOW;
      const frames = new Float32Array(count * ROWS * 88);
      const onsets = new Float32Array(count * ROWS * 88);
      const contours = new Uint8Array(count * ROWS * 264);
      for (let i = 0; i < count; i++) {
        tf.tidy(() => {
          const input = tf.tensor3d(windows.subarray(i * WINDOW, (i + 1) * WINDOW), [1, WINDOW, 1]);
          const [f, o, c] = model.execute(input, OUTPUTS).map((t) => t.slice([0, OVERLAP / 2, 0], [1, ROWS, -1]).dataSync());
          frames.set(f, i * ROWS * 88);
          onsets.set(o, i * ROWS * 88);
          contours.set(c.map((v) => v * 255), i * ROWS * 264);
        });
      }
      return { frames, onsets, contours };
    },
    async loadStem(stem) {
      nets.set(stem, createUnet(tf, await load.json(`/separate/${stem}.json`), await load.bytes(`/separate/${stem}.bin`)));
    },
    async mask({ stem, input, shape }) {
      return tf.tidy(() => nets.get(stem).mask(tf.tensor4d(input, shape)).dataSync());
    },
    close() {
      nets.forEach((net) => net.dispose());
      nets.clear();
    },
  };
}

const buffersOf = (value) => (ArrayBuffer.isView(value) ? [value] : Object.values(value ?? {})).map((v) => v.buffer);

// Deja a este hilo atendiendo las tareas que le pida otro.
export function serve(tasks, scope) {
  scope.onmessage = async ({ data: { id, name, value } }) => {
    try {
      const result = await tasks[name](value);
      scope.postMessage({ id, result }, buffersOf(result));
    } catch (error) {
      scope.postMessage({ id, error: String(error) });
    }
  };
}

// Manda las tareas a un worker que las atiende con `serve`.
export function openHelper(worker) {
  const waiting = new Map();
  let broken;
  worker.onmessage = ({ data: { id, result, error } }) => {
    const { resolve, reject } = waiting.get(id);
    waiting.delete(id);
    if (error) reject(new Error(error));
    else resolve(result);
  };
  const stop = (reason) => {
    broken ??= new Error(reason);
    waiting.forEach(({ reject }) => reject(broken));
    waiting.clear();
    worker.terminate();
  };
  worker.onerror = (event) => stop(event.message || 'No se pudo abrir el ayudante');
  let last = 0;
  const call = (name) => (value) =>
    broken
      ? Promise.reject(broken)
      : new Promise((resolve, reject) => {
          waiting.set(++last, { resolve, reject });
          worker.postMessage({ id: last, name, value });
        });
  return { listen: call('listen'), loadStem: call('loadStem'), mask: call('mask'), close: () => stop('Ayudante cerrado') };
}

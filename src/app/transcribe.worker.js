// Analiza el audio y arma las notas fuera del hilo principal, para no congelar la página.
//
// Se usa WebAssembly y no WebGL a propósito: la GPU de algunos celulares calcula con menos
// precisión y el modelo entrega notas equivocadas. WebAssembly da lo mismo en todos los equipos.
import * as tf from '@tensorflow/tfjs';
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import { BasicPitch } from '@spotify/basic-pitch';
import { outputToNotesPoly, noteFramesToTime } from '@spotify/basic-pitch/esm/toMidi.js';

const WINDOW = 22050 * 2 - 256;
const OVERLAP = 30 * 256;
const HOP = WINDOW - OVERLAP;

// Divide el audio igual que la biblioteca, pero sin tf.signal.frame, que falla con WebAssembly.
class WasmBasicPitch extends BasicPitch {
  async prepareData(audio) {
    const lead = OVERLAP / 2;
    const count = Math.ceil((audio.length + lead) / HOP);
    const windows = new Float32Array(count * WINDOW);
    for (let i = 0; i < count; i++) {
      const start = i * HOP - lead;
      const part = audio.subarray(Math.max(0, start), Math.max(0, start + WINDOW));
      windows.set(part, i * WINDOW + Math.max(0, -start));
    }
    return [tf.tensor3d(windows, [count, WINDOW, 1]), audio.length];
  }
}

let pitch;
let output = null;

async function prepare() {
  setWasmPaths(new URL('/wasm/', self.location.origin).href);
  const ready = await tf.setBackend('wasm').catch(() => false);
  if (!ready) await tf.setBackend('cpu');
  await tf.ready();
  const model = await tf.loadGraphModel(new URL('/model/model.json', self.location.origin).href);
  return new WasmBasicPitch(Promise.resolve(model));
}

async function analyze(audio) {
  pitch ??= prepare();
  let engine;
  try {
    engine = await pitch;
  } catch (error) {
    pitch = undefined;
    throw error;
  }
  const frames = [];
  const onsets = [];
  // La biblioteca no libera sus tensores; el scope evita agotar la memoria con canciones largas.
  tf.engine().startScope();
  try {
    await engine.evaluateModel(
      audio,
      (f, o) => {
        for (const row of f) frames.push(row);
        for (const row of o) onsets.push(row);
      },
      (value) => self.postMessage({ type: 'progress', value }),
    );
  } finally {
    tf.engine().endScope();
  }
  output = { frames, onsets };
}

function extract({ onset, frame, minFrames }) {
  return noteFramesToTime(outputToNotesPoly(output.frames, output.onsets, onset, frame, minFrames))
    .map((n) => ({
      midi: n.pitchMidi,
      time: Math.max(0, n.startTimeSeconds),
      duration: n.durationSeconds,
      velocity: Math.min(1, Math.max(0.05, n.amplitude)),
    }))
    .sort((a, b) => a.time - b.time);
}

self.onmessage = async ({ data }) => {
  try {
    if (data.type === 'analyze') {
      await analyze(data.audio);
      self.postMessage({ type: 'analyzed', backend: tf.getBackend() });
    } else {
      self.postMessage({ type: 'notes', id: data.id, notes: extract(data) });
    }
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error) });
  }
};

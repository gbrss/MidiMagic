// Analiza el audio y arma las notas fuera del hilo principal, para no congelar la página.
//
// Se usa WebAssembly y no WebGL a propósito: la GPU de algunos celulares calcula con menos
// precisión y el modelo entrega notas equivocadas. WebAssembly da lo mismo en todos los equipos.
import * as tf from '@tensorflow/tfjs';
import { setWasmPaths } from '@tensorflow/tfjs-backend-wasm';
import { BasicPitch } from '@spotify/basic-pitch';
import { outputToNotesPoly, noteFramesToTime } from '@spotify/basic-pitch/esm/toMidi.js';
import { cleanAudio } from './clean.js';
import { createTagger } from './tagger.js';
import { pickInstrument } from './instruments.js';
import { describe } from './features.js';
import { noteScore } from './note-filter.js';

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
let tagger;

async function prepare() {
  setWasmPaths(new URL('/wasm/', self.location.origin).href);
  const ready = await tf.setBackend('wasm').catch(() => false);
  if (!ready) await tf.setBackend('cpu');
  await tf.ready();
  const model = await tf.loadGraphModel(new URL('/model/model.json', self.location.origin).href);
  return new WasmBasicPitch(Promise.resolve(model));
}

async function loadTagger() {
  const load = async (path) => {
    const response = await fetch(new URL(path, self.location.origin));
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response;
  };
  const spec = await (await load('/yamnet/yamnet.json')).json();
  const tag = createTagger(tf, spec, await (await load('/yamnet/yamnet.bin')).arrayBuffer());
  return (audio) => pickInstrument(tag(audio, 24), spec.labels);
}

async function detectInstrument(audio) {
  try {
    tagger ??= loadTagger();
    return (await tagger)(audio);
  } catch (error) {
    // Sin detección igual se entregan las notas; el instrumento se puede elegir a mano.
    console.warn('No se pudo detectar el instrumento', error);
    tagger = undefined;
    return null;
  }
}

async function analyze(source, clean, stretch) {
  pitch ??= prepare();
  let engine;
  try {
    engine = await pitch;
  } catch (error) {
    pitch = undefined;
    throw error;
  }
  self.postMessage({ type: 'progress', stage: 'clean', value: 0 });
  const audio = cleanAudio(source, clean, (value) => self.postMessage({ type: 'progress', stage: 'clean', value }));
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
      (value) => self.postMessage({ type: 'progress', stage: 'notes', value }),
    );
  } finally {
    tf.engine().endScope();
  }
  // Se buscan notas de más y luego un filtro entrenado puntúa cuáles son reales y cuáles armónicos o ruido.
  const found = outputToNotesPoly(frames, onsets, 0.4, 0.2, 5);
  const timed = noteFramesToTime(found);
  return found.map((note, id) => {
    const features = describe(note, frames, onsets);
    return {
      id,
      midi: note.pitchMidi,
      // Al corregir la afinación el audio cambia de velocidad; aquí se devuelve a sus tiempos reales.
      time: Math.max(0, timed[id].startTimeSeconds) * stretch,
      duration: timed[id].durationSeconds * stretch,
      velocity: Math.min(1, Math.max(0.05, note.amplitude)),
      attack: Math.min(1, features[0]),
      score: noteScore(features),
    };
  });
}

self.onmessage = async ({ data }) => {
  try {
    const notes = await analyze(data.audio, data.clean, data.stretch);
    self.postMessage({ type: 'progress', stage: 'instrument', value: 1 });
    self.postMessage({ type: 'done', notes, instrument: await detectInstrument(data.tagAudio) });
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error) });
  }
};

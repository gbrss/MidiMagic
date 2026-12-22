// Motor de conversión, sin nada propio del navegador: recibe TensorFlow.js y una función que entrega archivos.
import { BasicPitch } from '@spotify/basic-pitch';
import { outputToNotesPoly, noteFramesToTime } from '@spotify/basic-pitch/esm/toMidi.js';
import { cleanAudio } from './clean.js';
import { detectDrums } from './drums.js';
import { describe } from './features.js';
import { noteScore } from './note-filter.js';
import { pickInstrument } from './instruments.js';
import { createTagger, TAG_RATE } from './tagger.js';
import { createUnet, separate, STEMS } from './separate.js';

const RATE = 22050;
const WINDOW = RATE * 2 - 256;
const OVERLAP = 30 * 256;
const HOP = WINDOW - OVERLAP;
const BEND_STEP = 4;

function createPitch(tf, model) {
  // Divide el audio igual que la biblioteca, pero sin tf.signal.frame, que falla con WebAssembly.
  class WasmBasicPitch extends BasicPitch {
    async prepareData(audio) {
      const lead = OVERLAP / 2;
      const count = Math.ceil((audio.length + lead) / HOP);
      const windows = new Float32Array(count * WINDOW);
      for (let i = 0; i < count; i++) {
        const start = i * HOP - lead;
        windows.set(audio.subarray(Math.max(0, start), Math.max(0, start + WINDOW)), i * WINDOW + Math.max(0, -start));
      }
      return [tf.tensor3d(windows, [count, WINDOW, 1]), audio.length];
    }
  }
  return new WasmBasicPitch(Promise.resolve(model));
}

// Curva de afinación de una nota en semitonos, tomada del contorno del modelo (3 divisiones por semitono).
function bendsOf(note, contours) {
  const center = (note.pitchMidi - 21) * 3;
  const points = [];
  for (let t = note.startFrame; t < note.startFrame + note.durationFrames; t += BEND_STEP) {
    let sum = 0;
    let weight = 0;
    for (let k = t; k < Math.min(t + BEND_STEP, contours.length); k++) {
      for (let b = Math.max(0, center - 4); b <= Math.min(263, center + 4); b++) {
        const w = contours[k][b] ** 2;
        sum += w * (b - center);
        weight += w;
      }
    }
    points.push(weight > 200 ? sum / weight / 3 : (points.at(-1) ?? 0));
  }
  // El ataque y el final de la nota miden mal la altura: se copian de sus vecinos.
  if (points.length < 5) return null;
  points[0] = points[1];
  points[points.length - 1] = points[points.length - 2];
  const middle = [...points].sort((a, b) => a - b)[points.length >> 1];
  const curve = points.map((p) => Math.round(Math.max(-1.5, Math.min(1.5, p - middle)) * 100) / 100);
  return Math.max(...curve) - Math.min(...curve) > 0.25 ? curve : null;
}

// El vibrato parte una nota larga en pedazos pegados, y los que siguen al primero no tienen un ataque real.
// Se suman a la nota que continúan; si no, el filtro los descarta y la nota queda cortada.
function joinPieces(notes) {
  const sorted = [...notes].sort((a, b) => a.startFrame - b.startFrame);
  const last = new Map();
  return sorted.filter((note) => {
    const head = last.get(note.pitchMidi);
    const end = head && head.startFrame + head.durationFrames;
    if (head && head.score > 0.35 && note.score < 0.3 && Math.abs(note.startFrame - end) <= 2 && note.amplitude > head.amplitude * 0.5) {
      head.durationFrames = note.startFrame + note.durationFrames - head.startFrame;
      return false;
    }
    last.set(note.pitchMidi, note);
    return true;
  });
}

function resampleLinear(audio, from, to) {
  const out = new Float32Array(Math.floor((audio.length * to) / from));
  for (let i = 0; i < out.length; i++) {
    const p = (i * from) / to;
    const k = Math.floor(p);
    out[i] = audio[k] * (1 - p + k) + (audio[k + 1] || 0) * (p - k);
  }
  return out;
}

const rms = (audio) => {
  let sum = 0;
  for (let i = 0; i < audio.length; i++) sum += audio[i] ** 2;
  return Math.sqrt(sum / Math.max(1, audio.length));
};

// `load.json(ruta)` y `load.bytes(ruta)` entregan los archivos de los modelos.
export function createEngine(tf, load) {
  const once = (make) => {
    let job;
    return () => {
      job ??= make().catch((error) => {
        job = undefined;
        throw error;
      });
      return job;
    };
  };

  const pitch = once(async () => {
    const spec = await load.json('/model/model.json');
    const weights = spec.weightsManifest[0];
    const data = await load.bytes(`/model/${weights.paths[0]}`);
    const model = await tf.loadGraphModel({
      load: async () => ({ modelTopology: spec.modelTopology, weightSpecs: weights.weights, weightData: data, signature: spec.signature }),
    });
    return createPitch(tf, model);
  });

  const tagger = once(async () => {
    const spec = await load.json('/yamnet/yamnet.json');
    const tag = createTagger(tf, spec, await load.bytes('/yamnet/yamnet.bin'));
    return (audio) => pickInstrument(tag(audio, 24), spec.labels);
  });

  async function listen(source, { clean = 0, stretch = 1, onProgress = () => {} } = {}) {
    const engine = await pitch();
    const audio = cleanAudio(source, clean);
    const frames = [];
    const onsets = [];
    const contours = [];
    // La biblioteca no libera sus tensores; el scope evita agotar la memoria con canciones largas.
    tf.engine().startScope();
    try {
      await engine.evaluateModel(
        audio,
        (f, o, c) => {
          for (const row of f) frames.push(row);
          for (const row of o) onsets.push(row);
          for (const row of c) contours.push(Uint8Array.from(row, (v) => v * 255));
        },
        onProgress,
      );
    } finally {
      tf.engine().endScope();
    }
    // Se buscan notas de más; después el filtro decide cuáles son reales y cuáles armónicos o ruido.
    const found = outputToNotesPoly(frames, onsets, 0.4, 0.2, 5);
    return { contours, stretch, notes: found.map((note) => ({ ...note, features: describe(note, frames, onsets) })) };
  }

  // Al corregir la afinación el audio cambia de velocidad; `stretch` devuelve las notas a sus tiempos reales.
  const timing = (notes, stretch) =>
    noteFramesToTime(notes).map((n) => ({ time: Math.max(0, n.startTimeSeconds) * stretch, duration: n.durationSeconds * stretch }));

  async function describeNotes(audio, options) {
    const { notes, stretch } = await listen(audio, options);
    const times = timing(notes, stretch);
    return notes.map((n, i) => ({ midi: n.pitchMidi, ...times[i], features: n.features }));
  }

  async function findNotes(audio, options) {
    const { notes, contours, stretch } = await listen(audio, options);
    const joined = joinPieces(notes.map((n) => ({ ...n, score: noteScore(n.features) })));
    const times = timing(joined, stretch);
    return joined.map((n, i) => ({
      midi: n.pitchMidi,
      ...times[i],
      velocity: Math.min(1, Math.max(0.05, n.amplitude)),
      attack: Math.min(1, n.features[0]),
      score: n.score,
      bends: bendsOf(n, contours),
    }));
  }

  async function detectInstrument(audio) {
    try {
      return (await tagger())(audio);
    } catch (error) {
      // Sin detección igual se entregan las notas; el instrumento se puede elegir a mano.
      console.warn('No se pudo detectar el instrumento', error);
      return null;
    }
  }

  const label = (id, notes) => notes.map((n, i) => ({ ...n, id: `${id}:${i}`, track: id }));

  async function convertSingle({ audio, tagAudio, clean, stretch }, onProgress) {
    const notes = await findNotes(audio, { clean, stretch, onProgress: (v) => onProgress('notes', v) });
    onProgress('instrument', 1);
    const found = await detectInstrument(tagAudio);
    return [{ id: 'main', instrument: found?.id ?? 'piano', detected: found, notes: label('main', notes) }];
  }

  async function convertSplit({ left, right, clean, stretch }, onProgress) {
    onProgress('models', 0);
    const nets = [];
    let stems;
    try {
      for (const [i, stem] of STEMS.entries()) {
        nets.push(createUnet(tf, await load.json(`/separate/${stem}.json`), await load.bytes(`/separate/${stem}.bin`)));
        onProgress('models', (i + 1) / STEMS.length);
      }
      stems = await separate(tf, nets, left, right, (v) => onProgress('separate', v));
    } finally {
      nets.forEach((net) => net.dispose());
    }
    const levels = stems.map(rms);
    const loudest = Math.max(...levels);
    const tracks = [];
    // El resto va al final: recibe el audio de las partes que no alcanzan a ser una pista propia.
    const rest = stems[STEMS.indexOf('other')];
    const order = ['vocals', 'bass', 'drums', 'other'].filter((stem) => stem === 'other' || levels[STEMS.indexOf(stem)] > loudest * 0.08);
    for (const [k, stem] of order.entries()) {
      const audio = stems[STEMS.indexOf(stem)];
      if (stem === 'drums') {
        const hits = detectDrums(audio, RATE).map((n) => ({ ...n, time: n.time * stretch }));
        if (hits.length > 3) tracks.push({ id: 'drums', instrument: 'drums', detected: null, notes: label('drums', hits) });
        continue;
      }
      const notes = await findNotes(audio, { clean, stretch, onProgress: (v) => onProgress('notes', (k + v) / order.length) });
      const real = notes.filter((n) => n.score > 0.35).length;
      if (stem !== 'other' && real < 5) {
        for (let i = 0; i < rest.length; i++) rest[i] += audio[i];
        continue;
      }
      if (!real) continue;
      const found = stem === 'other' ? await detectInstrument(resampleLinear(audio, RATE, TAG_RATE)) : null;
      const instrument = { vocals: 'choir', bass: 'bass', other: found?.id ?? 'piano' }[stem];
      tracks.push({ id: stem, instrument, detected: found, notes: label(stem, notes) });
    }
    return tracks.length ? tracks : [{ id: 'other', instrument: 'piano', detected: null, notes: [] }];
  }

  return { describeNotes, convert: (job, onProgress = () => {}) => (job.left ? convertSplit : convertSingle)(job, onProgress) };
}

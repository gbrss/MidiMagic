// Motor de conversión, sin nada propio del navegador: recibe TensorFlow.js y una función que entrega archivos.
import { cleanAudio } from './clean.js';
import { detectDrums } from './drums.js';
import { describe, findRise } from './features.js';
import { findNotes as findCandidates } from './find-notes.js';
import { noteScore } from './note-filter.js';
import { pickInstrument } from './instruments.js';
import { createTagger, TAG_RATE } from './tagger.js';
import { separate, STEMS } from './separate.js';
import { createTasks, OVERLAP, ROWS, WINDOW } from './tasks.js';

const RATE = 22050;
const LEAD = (OVERLAP * 256) / 2;
const HOP = WINDOW - OVERLAP * 256;
const BLOCK = 3;
const BEND_STEP = 4;

// Segundo real de cada fila. Las ventanas avanzan HOP muestras, algo menos que sus ROWS filas, y así no se acumula desfase.
const clock = (row) => (Math.floor(row / ROWS) * HOP + (row % ROWS) * 256) / RATE;

// Corta el audio en ventanas que se pisan un poco, desde la ventana `first`.
function cutWindows(audio, first, count) {
  const windows = new Float32Array(count * WINDOW);
  for (let i = 0; i < count; i++) {
    const start = (first + i) * HOP - LEAD;
    windows.set(audio.subarray(Math.max(0, start), Math.max(0, start + WINDOW)), i * WINDOW + Math.max(0, -start));
  }
  return windows;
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
// `openCrew()` abre ayudantes: las mismas tareas de tasks.js corriendo en otros núcleos. Sin ellos, todo se calcula aquí.
// Con `lowMemory` (celulares) se separa con una sola red a la vez, cada una en un ayudante que después se cierra.
export function createEngine(tf, load, openCrew = () => [], { lowMemory = false } = {}) {
  const local = createTasks(tf, load);
  let crew = [];
  // Cerrarlos devuelve al sistema toda la memoria que ocuparon.
  const dismiss = () => crew.splice(0).forEach((helper) => helper.close());

  // Cada ayudante toma el siguiente trabajo al desocuparse. Si uno falla, su trabajo vuelve a la fila y sigue el resto.
  async function share(jobs, work) {
    const queue = [...jobs];
    const run = async (helper) => {
      while (queue.length) {
        const job = queue.shift();
        try {
          await work(helper, job);
        } catch (error) {
          console.warn('Un ayudante falló', error);
          queue.unshift(job);
          crew = crew.filter((h) => h !== helper);
          helper.close();
          return;
        }
      }
    };
    await Promise.all(crew.map(run));
    for (const job of queue) await work(local, job);
  }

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

  const tagger = once(async () => {
    const spec = await load.json('/yamnet/yamnet.json');
    const tag = createTagger(tf, spec, await load.bytes('/yamnet/yamnet.bin'));
    return (audio) => pickInstrument(tag(audio, 24), spec.labels);
  });

  async function listen(source, { clean = 0, stretch = 1, onProgress = () => {} } = {}) {
    const audio = cleanAudio(source, clean);
    const count = Math.ceil((audio.length + LEAD) / HOP);
    const rows = Math.min(count * ROWS, Math.floor((audio.length * 86) / RATE));
    const frames = new Array(rows);
    const onsets = new Array(rows);
    const contours = new Array(rows);
    let finished = 0;
    await share(Array.from({ length: Math.ceil(count / BLOCK) }, (_, i) => i * BLOCK), async (tasks, first) => {
      const size = Math.min(BLOCK, count - first);
      const found = await tasks.listen(cutWindows(audio, first, size));
      for (let i = 0; i < size * ROWS && first * ROWS + i < rows; i++) {
        const row = first * ROWS + i;
        frames[row] = found.frames.subarray(i * 88, (i + 1) * 88);
        onsets[row] = found.onsets.subarray(i * 88, (i + 1) * 88);
        contours[row] = found.contours.subarray(i * 264, (i + 1) * 264);
      }
      finished += size;
      onProgress(finished / count);
    });
    // Se buscan notas de más; después el filtro decide cuáles son reales y cuáles armónicos o ruido.
    const found = findCandidates(frames, onsets, 0.4, 0.2, 5);
    return { frames, contours, stretch, notes: found.map((note) => ({ ...note, features: describe(note, frames, onsets) })) };
  }

  // Al corregir la afinación el audio cambia de velocidad; `stretch` devuelve las notas a sus tiempos reales.
  function timing(note, frames, stretch) {
    const end = note.startFrame + note.durationFrames;
    const startFrame = note.features[0] > 0.75 ? note.startFrame : findRise(note, frames);
    const time = clock(startFrame) * stretch;
    return { startFrame, durationFrames: end - startFrame, time, duration: clock(end) * stretch - time };
  }

  async function describeNotes(audio, options) {
    const { notes, frames, stretch } = await listen(audio, options);
    return notes.map((n) => {
      const { time, duration } = timing(n, frames, stretch);
      return { midi: n.pitchMidi, time, duration, features: n.features };
    });
  }

  async function findNotes(audio, options) {
    const { notes, frames, contours, stretch } = await listen(audio, options);
    const joined = joinPieces(notes.map((n) => ({ ...n, score: noteScore(n.features) })));
    return joined.map((n) => {
      const { time, duration, ...place } = timing(n, frames, stretch);
      return {
        midi: n.pitchMidi,
        time,
        duration,
        velocity: Math.min(1, Math.max(0.05, n.amplitude)),
        attack: Math.min(1, n.features[0]),
        score: n.score,
        bends: bendsOf({ ...n, ...place }, contours),
      };
    });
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

  // Una red por vez. El ayudante es nuevo para cada parte: al cerrarlo se devuelve toda su memoria.
  async function separateOneByOne(left, right, onProgress) {
    dismiss();
    const open = async (i) => {
      const stem = STEMS[i];
      const [helper] = openCrew(1);
      const tasks = helper ?? local;
      await tasks.loadStem(stem);
      return { mask: (input, shape) => tasks.mask({ stem, input, shape }), close: () => tasks.close() };
    };
    onProgress('models', 1);
    return separate(null, left, right, (v) => onProgress('separate', v), open);
  }

  async function convertSplit({ left, right, clean, stretch }, onProgress) {
    onProgress('models', 0);
    // Cada ayudante se queda con una parte (o más, si son pocos), porque cada red ocupa cientos de MB.
    const separateWith = async (tasks) => {
      const owner = (i) => tasks[i % tasks.length];
      let loaded = 0;
      await Promise.all(STEMS.map((stem, i) => owner(i).loadStem(stem).then(() => onProgress('models', ++loaded / STEMS.length))));
      const nets = STEMS.map((stem, i) => (input, shape) => owner(i).mask({ stem, input, shape }));
      return separate(nets, left, right, (v) => onProgress('separate', v));
    };
    let stems;
    if (lowMemory) {
      stems = await separateOneByOne(left, right, onProgress);
    } else {
      try {
        stems = crew.length && (await separateWith(crew));
      } catch (error) {
        console.warn('Los ayudantes fallaron', error);
      }
      dismiss();
      stems ||= await separateWith([local]);
      local.close();
    }
    dismiss();
    crew = openCrew();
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

  async function convert(job, onProgress = () => {}) {
    // En modo de poca memoria la separación abre sus propios ayudantes.
    crew = lowMemory && job.left ? [] : openCrew();
    try {
      return await (job.left ? convertSplit : convertSingle)(job, onProgress);
    } finally {
      dismiss();
    }
  }

  return { describeNotes, convert };
}

// Busca las notas en la salida del modelo. Adaptado de outputToNotesPoly, de Basic Pitch (Spotify, Apache 2.0).
// Entrega lo mismo, pero la original recorre la canción completa por cada nota: aquí se recuerda el máximo de cada fila.
const PITCHES = 88;
const LOW = 21;
const PATIENCE = 11;
const DIFFS = 2;

// Un salto brusco de energía también cuenta como ataque, aunque el modelo no lo haya marcado.
function inferOnsets(frames, onsets) {
  const count = frames.length;
  const rise = new Float64Array(count * PITCHES);
  let onsetMax = 0;
  let riseMax = 0;
  for (let t = 0; t < count; t++) {
    for (let p = 0; p < PITCHES; p++) {
      onsetMax = Math.max(onsetMax, onsets[t][p]);
      if (t < DIFFS) continue;
      const value = Math.max(0, frames[t][p] - Math.max(frames[t - 1][p], frames[t - 2][p]));
      rise[t * PITCHES + p] = value;
      riseMax = Math.max(riseMax, value);
    }
  }
  for (let t = 0; t < count; t++) {
    for (let p = 0; p < PITCHES; p++) {
      const i = t * PITCHES + p;
      rise[i] = Math.max(onsets[t][p], riseMax ? (onsetMax * rise[i]) / riseMax : 0);
    }
  }
  return rise;
}

export function findNotes(frames, onsets, onsetLimit, frameLimit, minFrames) {
  const count = frames.length;
  if (!count) return [];
  const energy = new Float64Array(count * PITCHES);
  frames.forEach((row, t) => energy.set(row, t * PITCHES));
  const starts = inferOnsets(frames, onsets);
  const notes = [];

  const clear = (t, p) => {
    const i = t * PITCHES + p;
    energy[i] = 0;
    if (p < PITCHES - 1) energy[i + 1] = 0;
    if (p > 0) energy[i - 1] = 0;
  };
  const add = (from, to, p) => {
    if (to - from <= minFrames) return;
    let sum = 0;
    for (let t = from; t < to; t++) sum += frames[t][p];
    notes.push({ startFrame: from, durationFrames: to - from, pitchMidi: p + LOW, amplitude: sum / (to - from) });
  };

  // Primero las notas con ataque, desde el final hacia el comienzo.
  for (let t = count - 2; t >= 0; t--) {
    for (let p = PITCHES - 1; p >= 0; p--) {
      const i = t * PITCHES + p;
      if (!(starts[i] > onsetLimit) || !(starts[i] > starts[i + PITCHES]) || (t && !(starts[i] > starts[i - PITCHES]))) continue;
      let end = t + 1;
      let quiet = 0;
      for (; end < count - 1 && quiet < PATIENCE; end++) quiet = energy[end * PITCHES + p] < frameLimit ? quiet + 1 : 0;
      end -= quiet;
      if (end - t <= minFrames) continue;
      for (let k = t; k < end; k++) clear(k, p);
      add(t, end, p);
    }
  }

  // Después la energía que sobra, de la más fuerte a la más débil, hacia ambos lados.
  const best = new Uint8Array(count);
  const top = new Float64Array(count);
  const measure = (t) => {
    let at = 0;
    for (let p = 1; p < PITCHES; p++) if (energy[t * PITCHES + p] >= energy[t * PITCHES + at]) at = p;
    best[t] = at;
    top[t] = energy[t * PITCHES + at];
  };
  for (let t = 0; t < count; t++) measure(t);
  for (;;) {
    let mid = 0;
    for (let t = 1; t < count; t++) if (top[t] > top[mid]) mid = t;
    if (!(top[mid] > frameLimit)) return notes;
    const p = best[mid];
    energy[mid * PITCHES + p] = 0;
    let quiet = 0;
    let t = mid + 1;
    for (; t < count - 1 && quiet < PATIENCE; t++) {
      quiet = energy[t * PITCHES + p] < frameLimit ? quiet + 1 : 0;
      clear(t, p);
    }
    const last = t;
    const end = t - 1 - quiet;
    quiet = 0;
    t = mid - 1;
    for (; t > 0 && quiet < PATIENCE; t--) {
      quiet = energy[t * PITCHES + p] < frameLimit ? quiet + 1 : 0;
      clear(t, p);
    }
    for (let k = Math.max(0, t); k < last; k++) measure(k);
    add(t + 1 + quiet, end, p);
  }
}

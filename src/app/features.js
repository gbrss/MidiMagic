// Describe cada nota candidata para el filtro: cómo parte y se sostiene, y qué suena a la vez en sus armónicos y vecinas.
// Si esto cambia hay que volver a entrenar (ver training/README.md).
const PITCHES = 88;
const LOW = 21;
const NEAR = [-24, -19, -12, -7, -1, 1, 7, 12];
const FAR = [-36, -31, -28, -5, -3, -2, 2, 3, 4, 5, 19, 24];
const WHOLE = [-24, -19, -12, 12];
const BEFORE = 26;
const AFTER = 6;
const LOOK_BACK = 12;

const at = (rows, t, p) => (t >= 0 && t < rows.length && p >= 0 && p < PITCHES ? rows[t][p] : 0);

function peak(rows, from, to, p) {
  let best = 0;
  for (let t = from; t <= to; t++) best = Math.max(best, at(rows, t, p));
  return best;
}

function mean(rows, from, to, p) {
  let sum = 0;
  for (let t = from; t < to; t++) sum += at(rows, t, p);
  return sum / Math.max(1, to - from);
}

// Los ataques suaves (cuerdas, coros, sintetizadores) se marcan tarde, cuando la nota ya suena fuerte.
// Se retrocede hasta donde empieza a subir su energía.
export function findRise(note, frames) {
  const p = note.pitchMidi - LOW;
  const energy = (t) => frames[t][p];
  let valley = note.startFrame;
  for (let t = note.startFrame; t >= Math.max(0, note.startFrame - LOOK_BACK); t--) if (energy(t) < energy(valley)) valley = t;
  const limit = energy(valley) + 0.3 * (peak(frames, note.startFrame, note.startFrame + 7, p) - energy(valley));
  let start = note.startFrame;
  while (start > valley && energy(start - 1) > limit) start--;
  return start;
}

export function describe(note, frames, onsets) {
  const p = note.pitchMidi - LOW;
  const s = note.startFrame;
  const end = s + note.durationFrames;
  const head = s + Math.min(20, note.durationFrames);
  let clearest = 0;
  let density = 0;
  let strongest = 0;
  let around = 0;
  for (let q = 0; q < PITCHES; q++) {
    clearest = Math.max(clearest, peak(onsets, s - 1, s + 2, q));
    density += mean(frames, s, head, q);
    strongest = Math.max(strongest, peak(frames, s, head - 1, q));
    for (let t = s - PITCHES; t < s + PITCHES; t += 4) around = Math.max(around, at(frames, t, q));
  }
  const features = [
    peak(onsets, s - 2, s + 2, p),
    clearest,
    note.amplitude,
    mean(frames, s, head, p),
    peak(frames, s, head, p),
    mean(frames, s - 8, s - 1, p),
    Math.log(note.durationFrames) / 4,
    p / PITCHES,
    density,
    strongest,
    around,
    s - findRise(note, frames),
    peak(frames, s, end, p),
    mean(onsets, s - 4, s + 5, p),
  ];
  for (const n of [...NEAR, ...FAR]) features.push(peak(onsets, s - 2, s + 2, p + n), mean(frames, s, head, p + n));
  for (const n of WHOLE) features.push(mean(frames, s, end, p + n));
  // La forma del ataque, fila por fila.
  for (const rows of [onsets, frames]) for (let t = s - BEFORE; t <= s + AFTER; t++) features.push(at(rows, t, p));
  return features;
}

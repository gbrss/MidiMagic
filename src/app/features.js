// Describe cada nota candidata: qué tan claro es su ataque, su energía y la de sus armónicos y vecinas.
const PITCHES = 88;
const LOW = 21;
const NEIGHBORS = [-24, -19, -12, -7, -1, 1, 7, 12];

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

export function describe(note, frames, onsets) {
  const p = note.pitchMidi - LOW;
  const s = note.startFrame;
  const head = s + Math.min(20, note.durationFrames);
  let loudest = 0;
  for (let q = 0; q < PITCHES; q++) loudest = Math.max(loudest, peak(onsets, s - 1, s + 2, q));
  const features = [
    peak(onsets, s - 2, s + 2, p),
    loudest,
    note.amplitude,
    mean(frames, s, head, p),
    peak(frames, s, head, p),
    mean(frames, s - 8, s - 1, p),
    Math.log(note.durationFrames) / 4,
    p / PITCHES,
  ];
  for (const n of NEIGHBORS) {
    features.push(peak(onsets, s - 2, s + 2, p + n), mean(frames, s, head, p + n));
  }
  return features;
}

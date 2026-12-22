// Tempo y tonalidad estimados a partir de las notas.
import { lang as current } from './i18n.js';

const NAMES = {
  es: ['Do', 'Do#', 'Re', 'Re#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'],
  en: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'],
};
const MODES = { es: { major: 'mayor', minor: 'menor' }, en: { major: 'major', minor: 'minor' } };
export const noteName = (midi, lang = current) => `${NAMES[lang][midi % 12]}${Math.floor(midi / 12) - 1}`;
export const keyName = (id, lang = current) => {
  const { tonic, mode } = KEYS.find((k) => k.id === id);
  return `${NAMES[lang][tonic]} ${MODES[lang][mode]}`;
};

const SCALES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10] };
const PROFILES = {
  major: [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
  minor: [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17],
};

export const KEYS = ['major', 'minor'].flatMap((mode) =>
  NAMES.es.map((_, tonic) => ({ id: `${tonic}-${mode}`, tonic, mode })),
);

export function transposeKey(id, semitones) {
  const key = KEYS.find((k) => k.id === id);
  return key ? `${(((key.tonic + semitones) % 12) + 12) % 12}-${key.mode}` : id;
}

export function detectKey(notes) {
  const weights = new Array(12).fill(0);
  for (const n of notes) weights[n.midi % 12] += Math.min(2, n.duration) * n.velocity;
  const mean = weights.reduce((a, b) => a + b, 0) / 12;
  if (!mean) return null;
  const match = ({ tonic, mode }) => {
    const profile = PROFILES[mode];
    const pm = profile.reduce((a, b) => a + b, 0) / 12;
    let xy = 0;
    let xx = 0;
    let yy = 0;
    for (let i = 0; i < 12; i++) {
      const x = weights[(tonic + i) % 12] - mean;
      const y = profile[i] - pm;
      xy += x * y;
      xx += x * x;
      yy += y * y;
    }
    // Primero importa que las notas quepan en la escala; el perfil decide entre las que comparten notas.
    const inside = SCALES[mode].reduce((sum, d) => sum + weights[(tonic + d) % 12], 0) / (mean * 12);
    return xy / Math.sqrt(xx * yy || 1) + 20 * inside;
  };
  return KEYS.reduce((a, b) => (match(b) > match(a) ? b : a)).id;
}

export function scaleOf(id) {
  const key = KEYS.find((k) => k.id === id);
  return key && new Set(SCALES[key.mode].map((d) => (d + key.tonic) % 12));
}

// Busca el pulso constante que mejor explica los ataques. `phase` es el segundo en que cae un pulso.
export function detectTempo(notes) {
  if (notes.length < 6) return null;
  const all = notes.reduce((sum, n) => sum + n.velocity, 0);
  const wave = (hz) => {
    let x = 0;
    let y = 0;
    for (const n of notes) {
      x += n.velocity * Math.cos(2 * Math.PI * hz * n.time);
      y += n.velocity * Math.sin(2 * Math.PI * hz * n.time);
    }
    return { size: Math.hypot(x, y) / all, angle: Math.atan2(y, x) };
  };
  let best = null;
  for (let bpm = 60; bpm <= 180; bpm += 0.1) {
    const hz = bpm / 60;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / 110) / 0.8) ** 2);
    const score = (0.6 * wave(hz).size + wave(2 * hz).size + 0.5 * wave(4 * hz).size) * prior;
    if (!best || score > best.score) best = { bpm, score };
  }
  return { bpm: Math.round(best.bpm * 10) / 10, sure: best.score > 0.7 };
}

// Ajusta el inicio de la grilla para un tempo dado.
export function detectPhase(notes, bpm, division) {
  const step = 60 / bpm / division;
  let x = 0;
  let y = 0;
  for (const n of notes) {
    x += n.velocity * Math.cos((2 * Math.PI * n.time) / step);
    y += n.velocity * Math.sin((2 * Math.PI * n.time) / step);
  }
  const phase = (Math.atan2(y, x) / (2 * Math.PI)) * step;
  // Entre los pulsos posibles, elige aquel donde caen más ataques.
  let best = { sum: -1, phase };
  for (let k = 0; k < division; k++) {
    const beat = phase + k * step;
    const sum = notes.reduce((acc, n) => acc + n.velocity * Math.max(0, Math.cos((2 * Math.PI * (n.time - beat) * bpm) / 60)) ** 8, 0);
    if (sum > best.sum) best = { sum, phase: beat };
  }
  const beat = 60 / bpm;
  return ((best.phase % beat) + beat) % beat;
}

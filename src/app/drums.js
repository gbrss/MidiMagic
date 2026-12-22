// Busca golpes en la pista de batería y los clasifica con una red pequeña entrenada con baterías conocidas.
import net from './drums.weights.js';
import { createFFT, hann } from './fft.js';

const SIZE = 1024;
const HOP = 256;
const EDGES = [30, 70, 120, 200, 350, 700, 1400, 2800, 5000, 8000, 11000, 16000];
const BANDS = EDGES.length - 1;
// Tramos que se miran después de cada golpe, en milisegundos: el ataque y cómo se apaga.
const WINDOWS = [[0, 25], [25, 70], [70, 150], [150, 280], [280, 450]];
export const CLASSES = [36, 38, 42, 45, 49];
export const DRUMS = { 36: 'Bombo', 38: 'Caja', 42: 'Platillo', 45: 'Tom', 49: 'Crash' };
// El tom se confunde más que el resto: se le pide más seguridad.
const MINIMUM = { 45: 0.7 };

// Energía de cada banda a lo largo del tiempo.
function spectrogram(audio, rate) {
  const fft = createFFT(SIZE);
  const window = hann(SIZE);
  const frames = Math.floor(audio.length / HOP);
  const bins = EDGES.map((hz) => Math.min(SIZE / 2, Math.max(1, Math.round((hz * SIZE) / rate))));
  const energy = new Float32Array(frames * BANDS);
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  for (let t = 0; t < frames; t++) {
    // Cada cuadro queda centrado en su instante.
    const start = t * HOP - SIZE / 2;
    for (let i = 0; i < SIZE; i++) re[i] = (audio[start + i] ?? 0) * window[i];
    im.fill(0);
    fft(re, im);
    for (let k = 0; k < BANDS; k++) {
      let sum = 0;
      for (let i = bins[k]; i <= Math.max(bins[k], bins[k + 1] - 1); i++) sum += re[i] ** 2 + im[i] ** 2;
      energy[t * BANDS + k] = sum;
    }
  }
  return { energy, frames };
}

const level = (value) => Math.log10(value + 1e-4);

// Momentos donde sube de golpe la energía, con la descripción de cada uno.
export function findHits(audio, rate) {
  const { energy, frames } = spectrogram(audio, rate);
  const flux = new Float32Array(frames);
  for (let t = 0; t < frames; t++) {
    for (let k = 0; k < BANDS; k++) {
      const before = Math.max(t > 1 ? level(energy[(t - 2) * BANDS + k]) : -4, t > 0 ? level(energy[(t - 1) * BANDS + k]) : -4);
      flux[t] += Math.max(0, level(energy[t * BANDS + k]) - before);
    }
  }
  const sorted = Float32Array.from(flux).sort();
  const loud = sorted[Math.floor(sorted.length * 0.98)] || 0;
  const second = rate / HOP;
  const gap = Math.round(0.05 * second);
  const peaks = [];
  for (let t = 0; t < frames; t++) {
    if (flux[t] < Math.max(0.8, loud * 0.12) || t - (peaks.at(-1) ?? -gap) < gap) continue;
    let top = true;
    for (let i = Math.max(0, t - 5); i <= Math.min(frames - 1, t + 5); i++) if (flux[i] > flux[t]) top = false;
    if (top) peaks.push(t);
  }

  const mean = (from, to, k) => {
    let sum = 0;
    const a = Math.max(0, from);
    const b = Math.min(frames, Math.max(a + 1, to));
    for (let t = a; t < b; t++) sum += energy[t * BANDS + k];
    return level(sum / Math.max(1, b - a));
  };
  return peaks.map((peak, i) => {
    const next = peaks[i + 1] ?? frames;
    const parts = WINDOWS.map(([from, to]) => {
      const a = peak + Math.round((from / 1000) * second);
      return Array.from({ length: BANDS }, (_, k) => mean(a, peak + Math.round((to / 1000) * second), k));
    });
    const before = Array.from({ length: BANDS }, (_, k) => mean(peak - 8, peak - 2, k));
    const top = Math.max(...parts[0], ...parts[1]);
    const features = [
      ...parts.flat().map((v) => v - top),
      ...parts[0].map((v, k) => Math.max(v, parts[1][k]) - before[k]),
      top,
      Math.min(0.5, (next - peak) / second),
      Math.min(0.5, (peak - (peaks[i - 1] ?? -second)) / second),
    ];
    return { time: peak / second, strength: top, features };
  });
}

// Probabilidad de cada pieza en un golpe. Pueden sonar varias a la vez.
function classify(features) {
  let values = features.map((v, i) => (v - net.mean[i]) / net.scale[i]);
  net.layers.forEach(({ weights, bias }, depth) => {
    const last = depth === net.layers.length - 1;
    values = weights.map((row, n) => {
      const sum = row.reduce((acc, w, i) => acc + w * values[i], bias[n]);
      return last ? 1 / (1 + Math.exp(-sum)) : Math.max(0, sum);
    });
  });
  return values;
}

export function detectDrums(audio, rate) {
  const hits = findHits(audio, rate);
  const strongest = Math.max(0, ...hits.map((h) => h.strength));
  return hits.flatMap((hit) => {
    const power = Math.max(0.05, Math.min(1, 1 + (hit.strength - strongest) / 2));
    return classify(hit.features).flatMap((p, i) =>
      p < (MINIMUM[CLASSES[i]] ?? 0.5) ? [] : [{ midi: CLASSES[i], time: hit.time, duration: 0.1, velocity: 0.35 + 0.6 * power, attack: power, score: 0.3 + 0.7 * p }],
    );
  });
}

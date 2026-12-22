// Busca golpes en la pista de batería y los clasifica por la zona de frecuencia donde está su energía.
import { createFFT, hann } from './fft.js';

const SIZE = 1024;
const HOP = 128;
const BANDS = [
  { midi: 36, low: 30, high: 120, gap: 0.09, floor: 0.18 },
  { midi: 38, low: 180, high: 2500, gap: 0.09, floor: 0.2 },
  { midi: 42, low: 6000, high: 10500, gap: 0.06, floor: 0.12 },
];
export const DRUMS = { 36: 'Bombo', 38: 'Caja', 42: 'Platillo' };

export function detectDrums(audio, rate) {
  const fft = createFFT(SIZE);
  const window = hann(SIZE);
  const frames = Math.max(0, Math.floor((audio.length - SIZE) / HOP) + 1);
  const energy = BANDS.map(() => new Float32Array(frames));
  const re = new Float32Array(SIZE);
  const im = new Float32Array(SIZE);
  for (let t = 0; t < frames; t++) {
    for (let i = 0; i < SIZE; i++) re[i] = audio[t * HOP + i] * window[i];
    im.fill(0);
    fft(re, im);
    BANDS.forEach((band, k) => {
      const a = Math.max(1, Math.floor((band.low * SIZE) / rate));
      const b = Math.ceil((band.high * SIZE) / rate);
      let sum = 0;
      for (let i = a; i <= b; i++) sum += re[i] ** 2 + im[i] ** 2;
      energy[k][t] = Math.sqrt(sum / (b - a + 1));
    });
  }

  const hits = [];
  BANDS.forEach((band, k) => {
    const e = energy[k];
    // Subida de energía respecto de lo que sonaba justo antes.
    const rise = e.map((v, t) => {
      let before = Infinity;
      for (let i = Math.max(0, t - 8); i < t; i++) before = Math.min(before, e[i]);
      return t ? Math.max(0, v - before) : v;
    });
    const sorted = Float32Array.from(rise).sort();
    const loud = sorted[Math.floor(sorted.length * 0.995)] || 0;
    if (loud < 0.02) return;
    const span = Math.round((band.gap * rate) / HOP);
    let last = -Infinity;
    for (let t = 0; t < frames; t++) {
      if (rise[t] < loud * band.floor || t - last < span) continue;
      let top = true;
      for (let i = Math.max(0, t - 6); i <= Math.min(frames - 1, t + 6); i++) if (rise[i] > rise[t]) top = false;
      if (!top) continue;
      last = t;
      hits.push({ midi: band.midi, time: Math.max(0, (t * HOP + SIZE * 0.35) / rate), power: Math.min(1, rise[t] / loud) });
    }
  });

  // Un golpe de caja también suena en agudos: el platillo solo cuenta si no coincide con una caja más fuerte.
  return hits
    .filter((h) => h.midi !== 42 || !hits.some((o) => o.midi === 38 && Math.abs(o.time - h.time) < 0.03 && o.power > h.power * 0.6))
    .filter((h) => h.midi !== 38 || !hits.some((o) => o.midi === 36 && Math.abs(o.time - h.time) < 0.03 && o.power > h.power * 1.5))
    .sort((a, b) => a.time - b.time)
    .map((h) => ({ midi: h.midi, time: h.time, duration: 0.1, velocity: 0.35 + 0.6 * h.power, attack: h.power, score: 0.3 + 0.7 * h.power + 0.06 }));
}

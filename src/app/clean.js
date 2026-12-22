// Reduce ruido y percusión: lo tonal forma líneas en el tiempo; el ruido y los golpes se reparten en frecuencia.
import { createFFT, hann } from './fft.js';

const SIZE = 2048;
const HOP = 512;
const BINS = SIZE / 2 + 1;
const TIME = 17;
const FREQ = 31;
const CHUNK = 800;

// Mediana móvil sobre `count` valores separados por `stride`.
function slidingMedian(src, dst, base, stride, count, width) {
  const half = width >> 1;
  const sorted = new Float32Array(width + 1);
  let n = 0;
  const insert = (v) => {
    let i = n++;
    for (; i > 0 && sorted[i - 1] > v; i--) sorted[i] = sorted[i - 1];
    sorted[i] = v;
  };
  const remove = (v) => {
    let i = 0;
    while (sorted[i] !== v && i < n - 1) i++;
    n--;
    for (; i < n; i++) sorted[i] = sorted[i + 1];
  };
  for (let i = 0; i < Math.min(half, count); i++) insert(src[base + i * stride]);
  for (let i = 0; i < count; i++) {
    if (i + half < count) insert(src[base + (i + half) * stride]);
    if (i - half - 1 >= 0) remove(src[base + (i - half - 1) * stride]);
    dst[base + i * stride] = sorted[n >> 1];
  }
}

export function cleanAudio(audio, strength, onProgress = () => {}) {
  if (!(strength > 0)) return audio;
  const fft = createFFT(SIZE);
  const window = hann(SIZE);
  const padded = new Float32Array(audio.length + 2 * SIZE);
  padded.set(audio, SIZE);
  const total = Math.floor((padded.length - SIZE) / HOP) + 1;
  const out = new Float32Array(padded.length);
  const weight = strength * 2;

  // Por tramos, con margen, para no llenar la memoria con canciones largas.
  for (let first = 0; first < total; first += CHUNK) {
    const from = Math.max(0, first - TIME);
    const to = Math.min(total, first + CHUNK + TIME);
    const n = to - from;
    const re = new Float32Array(n * SIZE);
    const im = new Float32Array(n * SIZE);
    const mag = new Float32Array(n * BINS);
    for (let t = 0; t < n; t++) {
      const x = re.subarray(t * SIZE, (t + 1) * SIZE);
      const y = im.subarray(t * SIZE, (t + 1) * SIZE);
      const start = (from + t) * HOP;
      for (let i = 0; i < SIZE; i++) x[i] = padded[start + i] * window[i];
      fft(x, y);
      for (let b = 0; b < BINS; b++) mag[t * BINS + b] = Math.sqrt(x[b] * x[b] + y[b] * y[b]);
    }
    const tonal = new Float32Array(mag.length);
    const broad = new Float32Array(mag.length);
    for (let b = 0; b < BINS; b++) slidingMedian(mag, tonal, b, BINS, n, TIME);
    for (let t = 0; t < n; t++) slidingMedian(mag, broad, t * BINS, 1, BINS, FREQ);
    for (let t = first - from; t < Math.min(n, first - from + CHUNK); t++) {
      const x = re.subarray(t * SIZE, (t + 1) * SIZE);
      const y = im.subarray(t * SIZE, (t + 1) * SIZE);
      for (let b = 0; b < BINS; b++) {
        const h = tonal[t * BINS + b] ** 2;
        const p = (weight * broad[t * BINS + b]) ** 2;
        const gain = h + p > 0 ? h / (h + p) : 0;
        x[b] *= gain;
        y[b] *= -gain;
        if (b > 0 && b < SIZE / 2) {
          x[SIZE - b] = x[b];
          y[SIZE - b] = -y[b];
        }
      }
      // Con el espectro conjugado, la transformada directa hace de inversa.
      fft(x, y);
      const start = (from + t) * HOP;
      for (let i = 0; i < SIZE; i++) out[start + i] += (x[i] * window[i]) / (SIZE * 1.5);
    }
    onProgress(Math.min(1, (first + CHUNK) / total));
  }
  return out.slice(SIZE, SIZE + audio.length);
}

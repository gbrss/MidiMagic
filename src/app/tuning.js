// Mide cuántos centésimos de semitono se aparta la grabación de La 440.
import { createFFT, hann } from './fft.js';

const SIZE = 8192;
const MAX_FRAMES = 150;

export function detectTuning(audio, rate) {
  const fft = createFFT(SIZE);
  const window = hann(SIZE);
  const last = Math.max(0, audio.length - SIZE);
  const count = Math.min(MAX_FRAMES, Math.floor(last / 2048) + 1);
  const low = Math.ceil((200 * SIZE) / rate);
  const high = Math.floor((2500 * SIZE) / rate);
  let x = 0;
  let y = 0;
  let total = 0;
  for (let f = 0; f < count; f++) {
    const start = count === 1 ? 0 : Math.round((f * last) / (count - 1));
    const re = new Float32Array(SIZE);
    const im = new Float32Array(SIZE);
    for (let i = 0; i < SIZE; i++) re[i] = (audio[start + i] || 0) * window[i];
    fft(re, im);
    const mag = new Float32Array(high + 2);
    let top = 0;
    for (let b = low - 1; b <= high + 1; b++) {
      mag[b] = Math.sqrt(re[b] ** 2 + im[b] ** 2);
      top = Math.max(top, mag[b]);
    }
    if (top < 1) continue;
    for (let b = low; b <= high; b++) {
      if (mag[b] < top * 0.1 || mag[b] <= mag[b - 1] || mag[b] < mag[b + 1]) continue;
      const [p, q, r] = [Math.log(mag[b - 1] + 1e-9), Math.log(mag[b]), Math.log(mag[b + 1] + 1e-9)];
      const hz = ((b + (0.5 * (p - r)) / (p - 2 * q + r)) * rate) / SIZE;
      const angle = 2 * Math.PI * 12 * Math.log2(hz / 440);
      x += mag[b] * Math.cos(angle);
      y += mag[b] * Math.sin(angle);
      total += mag[b];
    }
  }
  if (!total) return { cents: 0, sure: false };
  const cents = Math.round((Math.atan2(y, x) / (2 * Math.PI)) * 100);
  return { cents, sure: Math.hypot(x, y) / total > 0.35 };
}

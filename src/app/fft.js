// Transformada rápida de Fourier para un tamaño fijo (potencia de 2). Trabaja sobre los mismos arreglos.
export function createFFT(size) {
  const cos = Float32Array.from({ length: size / 2 }, (_, k) => Math.cos((-2 * Math.PI * k) / size));
  const sin = Float32Array.from({ length: size / 2 }, (_, k) => Math.sin((-2 * Math.PI * k) / size));
  return function fft(re, im) {
    for (let i = 1, j = 0; i < size; i++) {
      let bit = size >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [re[i], re[j]] = [re[j], re[i]];
        [im[i], im[j]] = [im[j], im[i]];
      }
    }
    for (let span = 2; span <= size; span <<= 1) {
      const half = span >> 1;
      const step = size / span;
      for (let k = 0; k < half; k++) {
        const c = cos[k * step];
        const s = sin[k * step];
        for (let i = k; i < size; i += span) {
          const j = i + half;
          const x = re[j] * c - im[j] * s;
          const y = re[j] * s + im[j] * c;
          re[j] = re[i] - x;
          im[j] = im[i] - y;
          re[i] += x;
          im[i] += y;
        }
      }
    }
  };
}

export const hann = (size) => Float32Array.from({ length: size }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size));

// Spleeter (Deezer) sobre TensorFlow.js: separa una mezcla estéreo de 44.1 kHz en voz, batería, bajo y el resto.
// Entrega cada parte en mono a 22.05 kHz, que es lo que necesita el detector de notas.
import { createFFT, hann } from './fft.js';

export const SEPARATION_RATE = 44100;
export const STEMS = ['vocals', 'drums', 'bass', 'other'];

const SIZE = 4096;
const HOP = 1024;
const BINS = 1024;
const FRAMES = 512;
const HALF = SIZE / 2;
const OUT_HOP = HOP / 2;

// La convolución transpuesta (5x5, paso 2) es muy lenta en WebAssembly. Esta es exactamente equivalente:
// una convolución común de 3x3 que calcula los 4 píxeles de salida como canales, y luego los reordena.
function unrollDeconv(values, [size, , outputs, inputs]) {
  const kernel = new Float32Array(9 * inputs * outputs * 4);
  for (let ty = 0; ty < 3; ty++) {
    for (let tx = 0; tx < 3; tx++) {
      for (let r = 0; r < 4; r++) {
        const ky = 3 + (r >> 1) - 2 * ty;
        const kx = 3 + (r & 1) - 2 * tx;
        if (ky < 0 || kx < 0 || ky >= size || kx >= size) continue;
        for (let i = 0; i < inputs; i++) {
          for (let o = 0; o < outputs; o++) {
            kernel[((ty * 3 + tx) * inputs + i) * outputs * 4 + r * outputs + o] = values[((ky * size + kx) * outputs + o) * inputs + i];
          }
        }
      }
    }
  }
  return kernel;
}

export function createUnet(tf, spec, buffer) {
  const floats = ([offset, size]) => new Float32Array(buffer, offset, size).slice();
  const layers = spec.layers.map((layer) => {
    const raw = new Int8Array(buffer, layer.weights[0], layer.weights[1]);
    const scales = floats(layer.scales);
    const inner = layer.shape.slice(layer.axis + 1).reduce((a, b) => a * b, 1);
    const values = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) values[i] = raw[i] * scales[Math.floor(i / inner) % scales.length];
    return {
      ...layer,
      kernel:
        layer.type === 'deconv'
          ? tf.tensor4d(unrollDeconv(values, layer.shape), [3, 3, layer.shape[3], layer.shape[2] * 4])
          : tf.tensor4d(values, layer.shape),
      bias: tf.tensor1d(floats(layer.bias)),
      mul: layer.mul && tf.tensor1d(floats(layer.mul)),
      add: layer.add && tf.tensor1d(floats(layer.add)),
    };
  });
  const norm = (x, l) => tf.add(tf.mul(x, l.mul), l.add);

  return {
    // Recibe [1, FRAMES, BINS, 2] de magnitudes y devuelve la máscara del mismo tamaño.
    // Cada paso libera lo que ya no se usa: la memoria es lo más escaso en un celular.
    mask(input) {
      const skips = [];
      let x;
      for (const l of layers.slice(0, 6)) {
        const y = tf.tidy(() => tf.add(tf.conv2d(x ?? input, l.kernel, 2, 'same'), l.bias));
        x?.dispose();
        skips.push(y);
        x = tf.tidy(() => tf.elu(norm(y, l)));
      }
      x.dispose();
      x = skips.pop();
      layers.slice(6, 12).forEach((l, i) => {
        const skip = i ? skips.pop() : null;
        const y = tf.tidy(() => {
          const joined = skip ? tf.concat([skip, x], 3) : x;
          const wide = tf.depthToSpace(tf.conv2d(joined, l.kernel, 1, 'same'), 2, 'NHWC');
          return norm(tf.elu(tf.add(wide, l.bias)), l);
        });
        x.dispose();
        skip?.dispose();
        x = y;
      });
      const last = layers[12];
      const mask = tf.tidy(() => tf.sigmoid(tf.add(tf.conv2d(x, last.kernel, 1, 'same', 'NHWC', 2), last.bias)));
      x.dispose();
      return mask;
    },
    dispose: () => layers.forEach((l) => [l.kernel, l.bias, l.mul, l.add].forEach((t) => t?.dispose())),
  };
}

// `nets` calcula la máscara de cada parte, en el orden de STEMS; pueden correr al mismo tiempo.
// Con `open(i)`, en vez de `nets`, se abre una red a la vez y se cierra al terminar: gasta mucha menos memoria.
export async function separate(nets, left, right, onProgress = () => {}, open) {
  // Con poca memoria los trozos miden la mitad. La red acepta cualquier múltiplo de 64.
  const frames = open ? FRAMES / 2 : FRAMES;
  const fft = createFFT(SIZE);
  const inverse = createFFT(HALF);
  const window = hann(SIZE);
  const outWindow = hann(HALF);
  const length = left.length;
  const total = Math.ceil((length + SIZE) / HOP);
  const chunks = Math.ceil(total / frames);
  const count = (first) => Math.min(frames, total - first);
  const outputs = STEMS.map(() => new Float32Array(total * OUT_HOP + HALF));

  // Espectro de un trozo: partes real e imaginaria por canal y las magnitudes que recibe la red.
  function spectrum(first) {
    const re = [new Float32Array(frames * (BINS + 1)), new Float32Array(frames * (BINS + 1))];
    const im = [new Float32Array(frames * (BINS + 1)), new Float32Array(frames * (BINS + 1))];
    const mags = new Float32Array(frames * BINS * 2);
    const x = new Float32Array(SIZE);
    const y = new Float32Array(SIZE);
    for (let t = 0; t < count(first); t++) {
      const start = (first + t) * HOP - HALF;
      // Los dos canales son reales, así que caben en una sola transformada compleja.
      for (let i = 0; i < SIZE; i++) {
        const k = start + i;
        const inside = k >= 0 && k < length;
        x[i] = inside ? left[k] * window[i] : 0;
        y[i] = inside ? right[k] * window[i] : 0;
      }
      fft(x, y);
      for (let b = 0; b <= BINS; b++) {
        const m = (SIZE - b) % SIZE;
        const o = t * (BINS + 1) + b;
        re[0][o] = (x[b] + x[m]) / 2;
        im[0][o] = (y[b] - y[m]) / 2;
        re[1][o] = (y[b] + y[m]) / 2;
        im[1][o] = (x[m] - x[b]) / 2;
        if (b < BINS) for (let c = 0; c < 2; c++) mags[(t * BINS + b) * 2 + c] = Math.hypot(re[c][o], im[c][o]);
      }
    }
    return { re, im, mags };
  }

  // Aplica las máscaras de un trozo y suma cada parte a su salida. `scale` es el valor máximo de las máscaras.
  function rebuild(first, { re, im }, masks, scale) {
    const p = new Float32Array(HALF);
    const q = new Float32Array(HALF);
    for (const [s, out] of outputs.entries()) {
      for (let t = 0; t < count(first); t++) {
        p.fill(0);
        q.fill(0);
        for (let b = 0; b < BINS; b++) {
          const o = t * (BINS + 1) + b;
          for (let c = 0; c < 2; c++) {
            const at = (t * BINS + b) * 2 + c;
            let sum = 1e-10;
            for (const m of masks) sum += (m[at] / scale) ** 2;
            const gain = (masks[s][at] / scale) ** 2 / sum / 2;
            p[b] += re[c][o] * gain;
            q[b] -= im[c][o] * gain;
          }
          if (b) {
            p[HALF - b] = p[b];
            q[HALF - b] = -q[b];
          }
        }
        q[0] = 0;
        inverse(p, q);
        const start = (first + t) * OUT_HOP;
        for (let i = 0; i < HALF; i++) out[start + i] += (p[i] * outWindow[i]) / (SIZE * 1.5);
      }
    }
  }

  const shape = [1, frames, BINS, 2];
  if (open) {
    // Las máscaras se guardan en 8 bits: ocupan cuatro veces menos y no se nota.
    const stored = [];
    for (let s = 0; s < STEMS.length; s++) {
      const net = await open(s);
      for (let k = 0; k < chunks; k++) {
        const values = await net.mask(spectrum(k * frames).mags, shape);
        (stored[k] ??= [])[s] = Uint8Array.from(values, (v) => v * 255 + 0.5);
        onProgress((s * chunks + k + 1) / (STEMS.length * chunks));
      }
      net.close();
    }
    for (let k = 0; k < chunks; k++) rebuild(k * frames, spectrum(k * frames), stored[k], 255);
  } else {
    for (let k = 0; k < chunks; k++) {
      const spec = spectrum(k * frames);
      let finished = 0;
      const masks = await Promise.all(
        nets.map(async (mask) => {
          const values = await mask(spec.mags, shape);
          onProgress((k + ++finished / nets.length) / chunks);
          return values;
        }),
      );
      rebuild(k * frames, spec, masks, 1);
    }
  }
  return outputs.map((o) => o.slice(HALF / 2, HALF / 2 + Math.floor(length / 2)));
}

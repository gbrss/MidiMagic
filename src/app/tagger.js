// YAMNet (Google) sobre TensorFlow.js: dice qué sonidos e instrumentos se oyen en un audio de 16 kHz.
export const TAG_RATE = 16000;
const LENGTH = 15600;
const FRAMES = 96;
const FFT = 512;

const COS = Float32Array.from({ length: FFT / 2 }, (_, k) => Math.cos((-2 * Math.PI * k) / FFT));
const SIN = Float32Array.from({ length: FFT / 2 }, (_, k) => Math.sin((-2 * Math.PI * k) / FFT));

function fft(re, im) {
  for (let i = 1, j = 0; i < FFT; i++) {
    let bit = FFT >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) [re[i], re[j]] = [re[j], re[i]];
  }
  for (let size = 2; size <= FFT; size <<= 1) {
    const half = size >> 1;
    for (let k = 0; k < half; k++) {
      const c = COS[(k * FFT) / size];
      const s = SIN[(k * FFT) / size];
      for (let i = k; i < FFT; i += size) {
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
}

export function createTagger(tf, spec, buffer) {
  const floats = ([offset, size]) => new Float32Array(buffer, offset, size);
  const window = floats(spec.window);
  const mel = floats(spec.mel);
  const melBias = floats(spec.melBias);
  const bins = FFT / 2 + 1;

  const layers = spec.layers.map((layer) => {
    const raw = new Int8Array(buffer, layer.weights[0], layer.weights[1]);
    const scales = floats(layer.scales);
    const values = new Float32Array(raw.length);
    // Hay una escala por canal de salida, que siempre queda en la dimensión que varía más rápido.
    for (let i = 0; i < raw.length; i++) values[i] = raw[i] * scales[i % scales.length];
    return { ...layer, kernel: tf.tensor(values, layer.shape), offset: tf.tensor1d(floats(layer.bias).slice()) };
  });

  function patch(audio, start) {
    const out = new Float32Array(FRAMES * 64);
    const re = new Float32Array(FFT);
    const im = new Float32Array(FFT);
    for (let f = 0; f < FRAMES; f++) {
      re.fill(0);
      im.fill(0);
      for (let i = 0; i < 400; i++) re[i] = (audio[start + f * 160 + i] || 0) * window[i];
      fft(re, im);
      for (let b = 0; b < bins; b++) re[b] = Math.sqrt(re[b] * re[b] + im[b] * im[b]);
      for (let m = 0; m < 64; m++) {
        let sum = melBias[m];
        for (let b = 0; b < bins; b++) sum += mel[m * bins + b] * re[b];
        out[f * 64 + m] = Math.log(sum);
      }
    }
    return out;
  }

  function run(data) {
    return tf.tidy(() => {
      let x = tf.tensor4d(data, [1, FRAMES, 64, 1]);
      for (const { type, kernel, offset, stride, max } of layers) {
        if (type === 'dense') {
          x = tf.sigmoid(tf.add(tf.matMul(tf.mean(x, [1, 2]), kernel), offset));
        } else {
          const conv = type === 'conv' ? tf.conv2d : tf.depthwiseConv2d;
          x = tf.clipByValue(tf.add(conv(x, kernel, stride, 'same'), offset), 0, max);
        }
      }
      return x.dataSync();
    });
  }

  // Promedia hasta `limit` ventanas repartidas por el audio.
  return function tag(audio, limit = 40) {
    const last = Math.max(0, audio.length - LENGTH);
    const count = Math.min(limit, Math.floor(last / LENGTH) + 1);
    const total = new Float32Array(spec.labels.length);
    for (let i = 0; i < count; i++) {
      const start = count === 1 ? 0 : Math.round((i * last) / (count - 1));
      run(patch(audio, start)).forEach((v, k) => (total[k] += v / count));
    }
    return total;
  };
}

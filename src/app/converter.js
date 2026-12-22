// Prepara el audio y le pide las notas al motor, que corre en un worker.
import { TAG_RATE } from './tagger.js';
import { SEPARATION_RATE } from './separate.js';
import { detectTuning } from './tuning.js';

const RATE = 22050;
const MIN_CENTS = 12;

// Recorta y cambia la frecuencia de muestreo. `speed` cambia velocidad y altura a la vez.
async function resample(buffer, { from, to }, rate, channels = 1, speed = 1) {
  const ctx = new OfflineAudioContext(channels, Math.ceil(((to - from) / speed) * rate), rate);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = speed;
  source.connect(ctx.destination);
  source.start(0, from, to - from);
  const out = await ctx.startRendering();
  return Array.from({ length: channels }, (_, c) => out.getChannelData(c));
}

export function createConverter() {
  const worker = new Worker(new URL('./transcribe.worker.js', import.meta.url), { type: 'module' });

  return async function convert(buffer, range, { clean, tuning, split }, onProgress) {
    let [audio] = await resample(buffer, range, RATE);
    const found = tuning === 'auto' ? detectTuning(audio, RATE) : { cents: 0, sure: false };
    const cents = found.sure && Math.abs(found.cents) >= MIN_CENTS ? found.cents : 0;
    const speed = 2 ** (-cents / 1200);
    const job = { clean: clean / 100, stretch: speed };
    if (split === 'yes') {
      [job.left, job.right] = await resample(buffer, range, SEPARATION_RATE, 2, speed);
    } else {
      if (cents) [audio] = await resample(buffer, range, RATE, 1, speed);
      job.audio = audio;
      [job.tagAudio] = await resample(buffer, range, TAG_RATE);
    }
    const tracks = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => {
        if (data.type === 'progress') onProgress(data.stage, data.value);
        else if (data.type === 'done') resolve(data.tracks);
        else reject(new Error(data.message));
      };
      worker.onerror = (e) => reject(new Error(e.message));
      const buffers = [job.audio, job.tagAudio, job.left, job.right].filter(Boolean).map((a) => a.buffer);
      worker.postMessage(job, buffers);
    });
    return { tracks, cents };
  };
}

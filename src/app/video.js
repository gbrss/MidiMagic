// Saca el audio de un video sin cargarlo entero en memoria: lee el archivo por partes y copia solo la pista de sonido.
import {
  ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp3OutputFormat, Mp4OutputFormat, Output, WavOutputFormat, WebMOutputFormat,
} from 'mediabunny';

// Cada tipo de sonido va en un formato que los navegadores saben leer.
function formatFor(codec) {
  if (codec === 'opus' || codec === 'vorbis') return new WebMOutputFormat();
  if (codec === 'mp3') return new Mp3OutputFormat();
  if (codec?.startsWith('pcm') || codec === 'ulaw' || codec === 'alaw') return new WavOutputFormat();
  return new Mp4OutputFormat();
}

// Entrega { blob, cut }; blob es null si el video no tiene sonido y cut indica si era más largo que `limit` segundos.
export async function extractAudio(file, limit, onProgress = () => {}) {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return { blob: null, cut: false };
    const cut = (await track.computeDuration()) > limit;
    const output = new Output({ format: formatFor(track.codec), target: new BufferTarget() });
    const conversion = await Conversion.init({
      input,
      output,
      video: { discard: true },
      audio: (other) => (other.id === track.id ? {} : { discard: true }),
      ...(cut && { trim: { start: 0, end: limit } }),
      showWarnings: false,
    });
    if (!conversion.isValid) throw new Error('No se puede leer el sonido de este video');
    conversion.onProgress = onProgress;
    await conversion.execute();
    return { blob: new Blob([output.target.buffer], { type: output.format.mimeType.replace('video/', 'audio/') }), cut };
  } finally {
    input.dispose();
  }
}

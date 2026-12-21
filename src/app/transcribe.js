const MODEL_RATE = 22050;
let model;

async function resample(buffer, from, to) {
  const length = Math.ceil((to - from) * MODEL_RATE);
  const ctx = new OfflineAudioContext(1, length, MODEL_RATE);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0, from, to - from);
  return (await ctx.startRendering()).getChannelData(0);
}

// Devuelve la salida cruda del modelo, para poder ajustar la sensibilidad sin volver a analizar.
export async function analyze(buffer, from, to, onProgress) {
  const audio = await resample(buffer, from, to);
  if (!model) {
    const { BasicPitch } = await import('@spotify/basic-pitch');
    model = new BasicPitch('/model/model.json');
  }
  const frames = [];
  const onsets = [];
  try {
    await model.evaluateModel(
      audio,
      (f, o) => {
        for (const row of f) frames.push(row);
        for (const row of o) onsets.push(row);
      },
      onProgress,
    );
  } catch (error) {
    model = undefined;
    throw error;
  }
  return { frames, onsets };
}

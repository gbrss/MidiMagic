const MODEL_RATE = 22050;

// Recorta el fragmento y lo deja en mono a la frecuencia que espera el modelo.
export async function resample(buffer, from, to) {
  const length = Math.ceil((to - from) * MODEL_RATE);
  const ctx = new OfflineAudioContext(1, length, MODEL_RATE);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0, from, to - from);
  return (await ctx.startRendering()).getChannelData(0);
}

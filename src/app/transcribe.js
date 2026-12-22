export const MODEL_RATE = 22050;

// Recorta el fragmento y lo deja en mono a la frecuencia que espera el modelo.
export async function resample(buffer, from, to, rate = MODEL_RATE) {
  const length = Math.ceil((to - from) * rate);
  const ctx = new OfflineAudioContext(1, length, rate);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start(0, from, to - from);
  return (await ctx.startRendering()).getChannelData(0);
}

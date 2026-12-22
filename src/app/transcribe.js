export const MODEL_RATE = 22050;

// Recorta el fragmento y lo deja en mono a la frecuencia pedida. `speed` cambia velocidad y altura a la vez.
export async function resample(buffer, from, to, rate = MODEL_RATE, speed = 1) {
  const length = Math.ceil(((to - from) / speed) * rate);
  const ctx = new OfflineAudioContext(1, length, rate);
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = speed;
  source.connect(ctx.destination);
  source.start(0, from, to - from);
  return (await ctx.startRendering()).getChannelData(0);
}

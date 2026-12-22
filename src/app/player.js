// Reproduce el audio original, las notas MIDI (sintetizador simple) o ambos.
export function createPlayer(ctx, onEnd) {
  // Limita el volumen para que muchas notas juntas no saturen.
  const out = ctx.createDynamicsCompressor();
  out.threshold.value = -18;
  out.ratio.value = 12;
  out.connect(ctx.destination);

  let nodes = new Set();
  let timer;
  let startedAt = 0;
  let offset = 0;
  let playing = false;

  const track = (node) => {
    nodes.add(node);
    node.onended = () => nodes.delete(node);
  };

  function synth(note, when, length, volume) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 440 * 2 ** ((note.midi - 69) / 12);
    const peak = note.velocity * volume;
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(peak, when + 0.01);
    gain.gain.exponentialRampToValueAtTime(peak * 0.4, when + Math.max(0.02, length));
    gain.gain.linearRampToValueAtTime(0, when + Math.max(0.02, length) + 0.05);
    osc.connect(gain).connect(out);
    osc.start(when);
    osc.stop(when + Math.max(0.02, length) + 0.06);
    track(osc);
  }

  function stop() {
    playing = false;
    clearInterval(timer);
    for (const node of nodes) {
      node.onended = null;
      node.stop();
      node.disconnect();
    }
    nodes = new Set();
  }

  async function play({ buffer, from, length, notes, mode, at = 0 }) {
    stop();
    await ctx.resume();
    offset = at;
    startedAt = ctx.currentTime + 0.08;
    playing = true;

    if (mode !== 'midi') {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = buffer;
      gain.gain.value = mode === 'both' ? 0.6 : 1;
      source.connect(gain).connect(out);
      source.start(startedAt, from + at, Math.max(0, length - at));
      track(source);
    }

    // Las notas se programan de a poco para no crear miles de osciladores a la vez.
    let next = 0;
    const schedule = () => {
      const horizon = ctx.currentTime - startedAt + offset + 1.5;
      while (mode !== 'original' && next < notes.length && notes[next].time < horizon) {
        const note = notes[next++];
        const end = note.time + note.duration;
        if (end <= offset) continue;
        const start = Math.max(note.time, offset);
        synth(note, startedAt + start - offset, end - start, 0.25);
      }
      if (position() >= length) {
        stop();
        onEnd();
      }
    };
    schedule();
    timer = setInterval(schedule, 100);
  }

  const position = () => offset + Math.max(0, ctx.currentTime - startedAt);

  return { play, stop, position, isPlaying: () => playing };
}

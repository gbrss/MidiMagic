// Reproduce el audio original, las notas MIDI con sonidos reales del instrumento, o ambos.
const ANCHORS = [];
for (let octave = 1; octave <= 7; octave++) {
  ANCHORS.push({ midi: 12 * (octave + 1), file: `C${octave}` }, { midi: 12 * (octave + 1) + 6, file: `Gb${octave}` });
}
const nearest = (midi) => ANCHORS.reduce((a, b) => (Math.abs(b.midi - midi) < Math.abs(a.midi - midi) ? b : a));
const LOOP_START = 1.2;
const LOOP_END = 2.4;
const LOOP_FADE = 0.4;
const RELEASE = 0.15;

function prepare(buffer, sustain) {
  const data = buffer.getChannelData(0);
  const rate = buffer.sampleRate;
  // El MP3 agrega un silencio inicial que retrasaría las notas.
  const lead = Math.max(0, data.findIndex((v) => Math.abs(v) > 0.003)) / rate;
  const loop = sustain && buffer.duration > lead + LOOP_END + 0.1;
  if (loop) {
    // Funde el final del tramo con lo que precede a su inicio para que la repetición no suene cortada.
    const fade = Math.floor(LOOP_FADE * rate);
    const start = Math.floor((lead + LOOP_START) * rate) - fade;
    const end = Math.floor((lead + LOOP_END) * rate) - fade;
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const channel = buffer.getChannelData(c);
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        channel[end + i] = channel[end + i] * Math.sqrt(1 - t) + channel[start + i] * Math.sqrt(t);
      }
    }
  }
  return { buffer, lead, loop };
}

export function createPlayer(ctx, onEnd) {
  // Limita el volumen para que muchas notas juntas no saturen.
  const out = ctx.createDynamicsCompressor();
  out.threshold.value = -18;
  out.ratio.value = 12;
  out.connect(ctx.destination);

  const samples = new Map();
  let nodes = new Set();
  let timer;
  let startedAt = 0;
  let offset = 0;
  let playing = false;
  let run = 0;

  const track = (node) => {
    nodes.add(node);
    node.onended = () => nodes.delete(node);
  };

  function loadSample(instrument, file) {
    const url = `/sounds/${instrument.sound}/${file}.mp3`;
    if (!samples.has(url)) {
      const job = fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${url}: ${r.status}`))))
        .then((data) => ctx.decodeAudioData(data))
        .then((buffer) => prepare(buffer, instrument.sustain));
      job.catch(() => samples.delete(url));
      samples.set(url, job);
    }
    return samples.get(url);
  }

  // Si algún sonido no se puede bajar, esas notas se tocan con un tono simple.
  async function loadBank(instrument, notes) {
    const files = [...new Set(notes.map((n) => nearest(n.midi).file))];
    const bank = {};
    await Promise.all(files.map(async (f) => (bank[f] = await loadSample(instrument, f).catch(() => null))));
    return bank;
  }

  function playNote(note, bank, when, length) {
    const anchor = nearest(note.midi);
    const sample = bank[anchor.file];
    const end = when + Math.max(0.05, length);
    const gain = ctx.createGain();
    const peak = note.velocity * (sample ? 0.9 : 0.25);
    gain.gain.setValueAtTime(peak, when);
    gain.gain.setValueAtTime(peak, end);
    gain.gain.linearRampToValueAtTime(0, end + RELEASE);
    let node;
    if (sample) {
      node = ctx.createBufferSource();
      node.buffer = sample.buffer;
      node.playbackRate.value = 2 ** ((note.midi - anchor.midi) / 12);
      node.loop = sample.loop;
      node.loopStart = sample.lead + LOOP_START;
      node.loopEnd = sample.lead + LOOP_END;
    } else {
      node = ctx.createOscillator();
      node.type = 'triangle';
      node.frequency.value = 440 * 2 ** ((note.midi - 69) / 12);
    }
    node.connect(gain).connect(out);
    if (sample) node.start(when, sample.lead);
    else node.start(when);
    node.stop(end + RELEASE);
    track(node);
  }

  function stop() {
    run++;
    playing = false;
    clearInterval(timer);
    for (const node of nodes) {
      node.onended = null;
      node.stop();
      node.disconnect();
    }
    nodes = new Set();
  }

  // Devuelve false si se detuvo o se volvió a reproducir mientras cargaban los sonidos.
  async function play({ buffer, from, length, notes, mode, instrument, at = 0 }) {
    stop();
    const mine = run;
    await ctx.resume();
    const bank = mode === 'original' ? {} : await loadBank(instrument, notes);
    if (mine !== run) return false;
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

    // Las notas se programan de a poco para no crear miles de sonidos a la vez.
    let next = 0;
    const schedule = () => {
      const horizon = ctx.currentTime - startedAt + offset + 1.5;
      while (mode !== 'original' && next < notes.length && notes[next].time < horizon) {
        const note = notes[next++];
        const end = note.time + note.duration;
        if (end <= offset) continue;
        const start = Math.max(note.time, offset);
        playNote(note, bank, startedAt + start - offset, end - start);
      }
      if (position() >= length) {
        stop();
        onEnd();
      }
    };
    schedule();
    timer = setInterval(schedule, 100);
    return true;
  }

  const position = () => offset + Math.max(0, ctx.currentTime - startedAt);

  // Toca una sola nota breve, para oír los cambios al editar.
  async function preview(midi, instrument) {
    await ctx.resume();
    const note = { midi, velocity: 0.7 };
    playNote(note, await loadBank(instrument, [note]), ctx.currentTime + 0.02, 0.35);
  }

  return { play, stop, preview, position, isPlaying: () => playing };
}

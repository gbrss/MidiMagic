// Reproduce el audio original, las notas con sonidos reales de cada instrumento, o ambos.
import { at as assetPath } from './base.js';
import { stretchAudio } from './stretch.js';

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
  let speed = 1;
  let slowed = null;
  let playing = false;
  let run = 0;

  const track = (node) => {
    nodes.add(node);
    node.onended = () => nodes.delete(node);
  };

  function loadSample(instrument, file) {
    const url = assetPath(`/sounds/${instrument.sound}/${file}.mp3`);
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
  async function loadBank(notes) {
    const bank = new Map();
    await Promise.all(
      notes.map(async ({ midi, instrument }) => {
        if (instrument.id === 'drums') return;
        const key = `${instrument.id}/${nearest(midi).file}`;
        if (bank.has(key)) return;
        bank.set(key, null);
        bank.set(key, await loadSample(instrument, nearest(midi).file).catch(() => null));
      }),
    );
    return bank;
  }

  let noise;
  function playDrum(note, when) {
    const level = ctx.createGain();
    const strike = (node, peak, seconds) => {
      level.gain.setValueAtTime(peak * note.velocity, when);
      level.gain.exponentialRampToValueAtTime(0.001, when + seconds);
      node.connect(level).connect(out);
      node.start(when);
      node.stop(when + seconds);
      track(node);
    };
    if (note.midi === 36 || note.midi === 45) {
      const osc = ctx.createOscillator();
      const tom = note.midi === 45 ? 2 : 1;
      osc.frequency.setValueAtTime(140 * tom, when);
      osc.frequency.exponentialRampToValueAtTime(45 * tom, when + 0.12);
      return strike(osc, 1, 0.35);
    }
    if (!noise) {
      noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    // Cada pieza de ruido tiene su filtro, volumen y largo.
    const [type, hz, volume, decay] =
      { 42: ['highpass', 7000, 0.3, 0.06], 49: ['highpass', 4000, 0.4, 0.4] }[note.midi] ?? ['bandpass', 1800, 0.9, 0.2];
    const source = ctx.createBufferSource();
    source.buffer = noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = hz;
    filter.Q.value = 0.6;
    source.connect(filter);
    level.gain.setValueAtTime(volume * note.velocity, when);
    level.gain.exponentialRampToValueAtTime(0.001, when + decay);
    filter.connect(level).connect(out);
    source.start(when);
    source.stop(when + Math.min(0.45, decay + 0.05));
    track(source);
  }

  function playNote(note, bank, when, length) {
    if (note.instrument.id === 'drums') return playDrum(note, when);
    const anchor = nearest(note.midi);
    const sample = bank.get(`${note.instrument.id}/${anchor.file}`);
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
    if (note.curve && length > 0.1) {
      node.detune.setValueCurveAtTime(Float32Array.from(note.curve, (v) => v * 100), when, length);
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

  // El original a otra velocidad se calcula una vez y se guarda mientras no cambie el fragmento.
  function originalAt(buffer, from, length, rate) {
    if (rate === 1) return { buffer, from, length };
    if (slowed?.source !== buffer || slowed.from !== from || slowed.length !== length || slowed.rate !== rate) {
      const a = Math.floor(from * buffer.sampleRate);
      const b = Math.floor((from + length) * buffer.sampleRate);
      const data = stretchAudio(buffer.getChannelData(0).subarray(a, b), buffer.sampleRate, rate);
      const next = ctx.createBuffer(1, data.length, buffer.sampleRate);
      next.copyToChannel(data, 0);
      slowed = { source: buffer, from, length, rate, buffer: next };
    }
    return { buffer: slowed.buffer, from: 0, length: length / rate };
  }

  // Las notas llegan con su `instrument`. Devuelve false si se detuvo o se reinició mientras cargaban los sonidos.
  async function play({ buffer, from, length, notes, mode, at = 0, rate = 1, loop = null }) {
    stop();
    const mine = run;
    await ctx.resume();
    const bank = mode === 'original' ? new Map() : await loadBank(notes);
    if (mine !== run) return false;
    const original = mode === 'midi' ? null : originalAt(buffer, from, length, rate);
    const finish = loop ? loop.to : length;
    offset = loop && (at < loop.from || at >= loop.to) ? loop.from : at;
    speed = rate;
    const first = offset;
    startedAt = ctx.currentTime + 0.08;
    playing = true;

    if (original) {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = original.buffer;
      gain.gain.value = mode === 'both' ? 0.6 : 1;
      source.connect(gain).connect(out);
      source.start(startedAt, original.from + first / rate, Math.max(0, (finish - first) / rate));
      track(source);
    }

    // Las notas se programan de a poco para no crear miles de sonidos a la vez.
    let next = 0;
    const schedule = () => {
      const horizon = position() + 1.5 * rate;
      while (mode !== 'original' && next < notes.length && notes[next].time < Math.min(horizon, finish)) {
        const note = notes[next++];
        const end = Math.min(finish, note.time + note.duration);
        if (end <= first) continue;
        const start = Math.max(note.time, first);
        if (note.instrument.id === 'drums' && note.time < first) continue;
        playNote(note, bank, startedAt + (start - first) / rate, (end - start) / rate);
      }
      if (position() < finish) return;
      if (loop) {
        play({ buffer, from, length, notes, mode, at: loop.from, rate, loop });
        // Entre una vuelta y otra sigue contando como reproducción.
        playing = true;
      } else {
        stop();
        onEnd();
      }
    };
    schedule();
    timer = setInterval(schedule, 50);
    return true;
  }

  const position = () => offset + Math.max(0, ctx.currentTime - startedAt) * speed;

  // Toca una sola nota breve, para oír los cambios al editar.
  async function preview(midi, instrument) {
    await ctx.resume();
    const note = { midi, instrument, velocity: 0.7 };
    playNote(note, await loadBank([note]), ctx.currentTime + 0.02, 0.35);
  }

  return { play, stop, preview, position, isPlaying: () => playing };
}

import { Midi } from '@tonejs/midi';
import { resample } from './transcribe.js';
import { TAG_RATE } from './tagger.js';
import { INSTRUMENTS, byId } from './instruments.js';
import { createPlayer } from './player.js';
import { createRoll, noteName } from './roll.js';

const MAX_SECONDS = 600;
const $ = (id) => document.getElementById(id);
const worker = new Worker(new URL('./transcribe.worker.js', import.meta.url), { type: 'module' });

let ctx;
let player;
let buffer = null;
let fileName = 'audio';
let clip = { from: 0, length: 0 };
let allNotes = [];
let notes = [];
let requestId = 0;
let busy = false;
let recorder = null;

const audioContext = () => (ctx ??= new AudioContext());
const status = (text) => ($('status').textContent = text);

const roll = createRoll($('rollScroll'), $('rollSpace'), $('roll'), (time) => {
  if (player?.isPlaying()) start(time);
  else {
    head = time;
    roll.setHead(time, false);
  }
});
let head = 0;

for (let m = 21; m <= 108; m++) {
  $('low').add(new Option(noteName(m), m));
  $('high').add(new Option(noteName(m), m));
}
for (const i of INSTRUMENTS) $('instrument').add(new Option(i.name, i.id));
$('low').value = 21;
$('high').value = 108;

function setBusy(value) {
  busy = value;
  for (const id of ['convert', 'file', 'record']) $(id).disabled = value;
}

function stopPlayback() {
  player?.stop();
  $('play').textContent = '▶ Reproducir';
}

// ---------- Carga y grabación ----------

async function load(blob, name) {
  if (busy) return;
  stopPlayback();
  requestId++;
  status('Leyendo audio…');
  try {
    buffer = await audioContext().decodeAudioData(await blob.arrayBuffer());
  } catch {
    status('No pude leer ese archivo. Prueba con MP3 o WAV.');
    return;
  }
  fileName = name.replace(/\.[^.]+$/, '') || 'audio';
  const seconds = buffer.duration;
  $('name').textContent = `${name} · ${seconds.toFixed(1)} s`;
  $('from').value = 0;
  $('to').value = Math.min(seconds, MAX_SECONDS).toFixed(1);
  $('from').max = $('to').max = seconds.toFixed(1);
  $('editor').hidden = false;
  $('result').hidden = true;
  status(seconds > MAX_SECONDS ? 'El audio es largo: se convierten hasta 10 minutos por vez.' : '');
  drawWave();
}

function selection() {
  const from = Math.max(0, Number($('from').value) || 0);
  const to = Math.min(buffer.duration, Number($('to').value) || buffer.duration);
  return { from, to };
}

function drawWave() {
  if (!buffer) return;
  const canvas = $('wave');
  const width = (canvas.width = canvas.clientWidth);
  const g = canvas.getContext('2d');
  const data = buffer.getChannelData(0);
  const step = Math.max(1, Math.floor(data.length / width));
  const { from, to } = selection();
  for (let x = 0; x < width; x++) {
    let peak = 0;
    for (let i = x * step; i < (x + 1) * step && i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    const t = (x / width) * buffer.duration;
    g.fillStyle = t >= from && t <= to ? '#a78bfa' : '#453d66';
    const h = Math.max(1, peak * canvas.height);
    g.fillRect(x, (canvas.height - h) / 2, 1, h);
  }
}

$('file').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (file) load(file, file.name);
  e.target.value = '';
});
for (const type of ['dragover', 'dragleave', 'drop']) {
  $('drop').addEventListener(type, (e) => {
    e.preventDefault();
    $('drop').classList.toggle('over', type === 'dragover');
    const file = type === 'drop' && e.dataTransfer.files[0];
    if (file) load(file, file.name);
  });
}

$('record').addEventListener('click', async () => {
  if (recorder) return recorder.stop();
  stopPlayback();
  $('record').disabled = true;
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    recorder = new MediaRecorder(stream);
  } catch {
    stream?.getTracks().forEach((t) => t.stop());
    status('No pude usar el micrófono. Revisa el permiso del navegador.');
    $('record').disabled = false;
    return;
  }
  const chunks = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    stream.getTracks().forEach((t) => t.stop());
    const type = recorder.mimeType;
    recorder = null;
    $('record').textContent = '● Grabar con el micrófono';
    $('file').disabled = false;
    load(new Blob(chunks, { type }), 'grabacion');
  };
  recorder.start();
  $('record').disabled = false;
  $('file').disabled = true;
  $('record').textContent = '■ Detener grabación';
  status('Grabando…');
});

for (const id of ['from', 'to']) $(id).addEventListener('input', drawWave);
window.addEventListener('resize', drawWave);

// ---------- Conversión ----------

$('convert').addEventListener('click', async () => {
  if (recorder) return status('Primero detén la grabación.');
  const { from, to } = selection();
  if (to - from < 0.2) return status('El fragmento es demasiado corto.');
  if (to - from > MAX_SECONDS) return status('El fragmento puede durar hasta 10 minutos.');
  stopPlayback();
  setBusy(true);
  $('result').hidden = true;
  $('progress').hidden = false;
  $('progress').value = 0;
  status('Analizando… la primera vez se descarga el modelo.');
  try {
    const audio = await resample(buffer, from, to);
    clip = { from, length: to - from };
    head = 0;
    $('rollScroll').scrollLeft = 0;
    const tagAudio = await resample(buffer, from, to, TAG_RATE);
    worker.postMessage({ type: 'analyze', audio, tagAudio });
  } catch (error) {
    fail(error);
  }
});

function fail(error) {
  console.error(error);
  setBusy(false);
  $('progress').hidden = true;
  status('No se pudo convertir este audio en tu navegador. Prueba con un fragmento más corto.');
}

function extract(first = false) {
  stopPlayback();
  const s = Number($('sensitivity').value);
  if (first) status('Armando las notas…');
  $('download').disabled = $('play').disabled = true;
  worker.postMessage({
    type: 'extract',
    id: ++requestId,
    threshold: 0.8 - 0.75 * s,
    minSeconds: Number($('minlen').value) / 1000,
  });
}

worker.onmessage = ({ data }) => {
  if (data.type === 'progress') {
    $('progress').value = data.value;
    if (data.value === 1) status('Reconociendo el instrumento…');
    return;
  }
  if (data.type === 'error') return fail(data.message);
  if (data.type === 'analyzed') {
    showInstrument(data.instrument);
    return extract(true);
  }
  if (data.id !== requestId) return;
  allNotes = data.notes;
  setBusy(false);
  $('progress').hidden = true;
  $('result').hidden = false;
  status('');
  applyRange();
};

worker.onerror = (e) => fail(e.message);

function showInstrument(found) {
  $('instrument').value = found?.id ?? 'piano';
  $('detected').textContent = !found
    ? 'No se pudo detectar el instrumento. Elígelo en la lista.'
    : found.sure
      ? `Instrumento detectado: ${byId(found.id).name}.`
      : `Lo más parecido es ${byId(found.id).name}, pero no es seguro. Puedes cambiarlo.`;
}

function applyRange() {
  stopPlayback();
  const low = Number($('low').value);
  const high = Number($('high').value);
  notes = allNotes.filter((n) => n.midi >= low && n.midi <= high);
  $('count').textContent = notes.length
    ? `${notes.length} ${notes.length === 1 ? 'nota detectada' : 'notas detectadas'}`
    : 'No se detectaron notas. Sube la sensibilidad o amplía el rango.';
  $('download').disabled = !notes.length;
  $('play').disabled = false;
  roll.set({ notes, length: clip.length, zoom: Number($('zoom').value) });
}

$('sensitivity').addEventListener('change', () => extract());
$('minlen').addEventListener('change', () => extract());
$('minlen').addEventListener('input', () => ($('minlenOut').value = `${$('minlen').value} ms`));
$('low').addEventListener('change', applyRange);
$('high').addEventListener('change', applyRange);
$('zoom').addEventListener('input', () => roll.set({ zoom: Number($('zoom').value) }));

// ---------- Reproducción y descarga ----------

async function start(at) {
  player ??= createPlayer(audioContext(), () => {
    head = 0;
    $('play').textContent = '▶ Reproducir';
    roll.setHead(0, true);
  });
  $('play').textContent = 'Cargando sonidos…';
  const started = await player.play({ buffer, from: clip.from, length: clip.length, notes, mode: $('mode').value, at, instrument: byId($('instrument').value) });
  if (!started) return;
  $('play').textContent = '■ Detener';
  const tick = () => {
    if (!player.isPlaying()) return;
    head = Math.min(clip.length, player.position());
    roll.setHead(head, true);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

$('play').addEventListener('click', () => (player?.isPlaying() ? stopPlayback() : start(head)));
$('instrument').addEventListener('change', () => player?.isPlaying() && start(player.position()));
$('mode').addEventListener('change', () => player?.isPlaying() && start(player.position()));

$('download').addEventListener('click', () => {
  const midi = new Midi();
  const track = midi.addTrack();
  const instrument = byId($('instrument').value);
  track.name = instrument.name;
  track.instrument.number = instrument.program;
  for (const n of notes) {
    track.addNote({ midi: n.midi, time: n.time, duration: n.duration, velocity: n.velocity });
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([midi.toArray()], { type: 'audio/midi' }));
  link.download = `${fileName}.mid`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
});

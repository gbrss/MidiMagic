import { Midi } from '@tonejs/midi';
import { resample, MODEL_RATE } from './transcribe.js';
import { TAG_RATE } from './tagger.js';
import { detectTuning } from './tuning.js';
import { INSTRUMENTS, byId } from './instruments.js';
import { ANALYSIS, DEFAULTS, ITEMS, KEEP, PRESETS } from './settings.js';
import { KEYS, noteName } from './theory.js';
import { processNotes } from './process.js';
import { createEdits } from './edits.js';
import { createPlayer } from './player.js';
import { createRoll } from './roll.js';

const MAX_SECONDS = 600;
const MIN_CENTS = 12;
const $ = (id) => document.getElementById(id);
const worker = new Worker(new URL('./transcribe.worker.js', import.meta.url), { type: 'module' });
const edits = createEdits();

let ctx;
let player;
let buffer = null;
let fileName = 'audio';
let clip = { from: 0, length: 0 };
let analyzed = null;
let candidates = [];
let result = { notes: [], bpm: 120, phase: 0, key: null };
let notes = [];
let selected = null;
let editing = false;
let adding = false;
let head = 0;
let busy = false;
let recorder = null;

const audioContext = () => (ctx ??= new AudioContext());
const status = (text) => ($('status').textContent = text);

const roll = createRoll($('rollScroll'), $('rollSpace'), $('roll'), {
  onSeek(time) {
    head = time;
    if (player?.isPlaying()) start(time);
    else roll.setHead(time, false);
  },
  onSelect: select,
  onChange(note, patch) {
    edits.update(note, patch);
    refresh();
    preview(patch);
  },
  onAdd(midi, time) {
    const duration = Math.min(60 / result.bpm / 2, clip.length - time);
    adding = false;
    selected = edits.add({ midi, time, duration, velocity: 0.7, score: 1, attack: 1 });
    refresh();
    preview({ midi });
  },
});

for (const i of INSTRUMENTS) $('instrument').add(new Option(i.name, i.id));

function setBusy(value) {
  busy = value;
  for (const id of ['convert', 'reconvert', 'file', 'record']) $(id).disabled = value;
}

function stopPlayback() {
  player?.stop();
  $('play').textContent = '▶ Reproducir';
}

// ---------- Ajustes ----------

const field = (id) => $(`set-${id}`);

function readSettings() {
  return Object.fromEntries(
    ITEMS.map((i) => {
      const el = field(i.id);
      if (i.type === 'check') return [i.id, el.checked];
      if (i.type === 'select') return [i.id, el.value];
      const value = Number(el.value) || 0;
      return [i.id, i.type === 'bpm' && value ? Math.min(300, Math.max(30, value)) : value];
    }),
  );
}

function writeSettings(values) {
  for (const i of ITEMS) {
    if (!(i.id in values)) continue;
    const el = field(i.id);
    if (i.type === 'check') el.checked = values[i.id];
    else el.value = i.type === 'bpm' ? values[i.id] || '' : values[i.id];
  }
  showValues();
}

function showValues() {
  for (const i of ITEMS) {
    if (i.type !== 'range') continue;
    const value = Number(field(i.id).value);
    $(`out-${i.id}`).textContent = i.id === 'voices' && !value ? 'sin límite' : `${value}${i.unit}`;
  }
}

function applyPreset(id) {
  const preset = PRESETS.find((p) => p.id === id);
  if (!preset) return;
  const base = Object.fromEntries(Object.entries(DEFAULTS).filter(([key]) => !KEEP.includes(key)));
  writeSettings({ ...base, ...preset.values });
  settingsChanged();
}

let pending;
function settingsChanged() {
  clearTimeout(pending);
  pending = setTimeout(refresh, 60);
}

for (const i of ITEMS) {
  field(i.id).addEventListener(i.type === 'range' || i.type === 'bpm' ? 'input' : 'change', () => {
    if (i.id !== 'bpm') $('preset').value = KEEP.includes(i.id) ? $('preset').value : 'custom';
    showValues();
    settingsChanged();
  });
}
$('preset').addEventListener('change', () => applyPreset($('preset').value));
$('reset').addEventListener('click', () => {
  writeSettings(DEFAULTS);
  $('preset').value = 'general';
  settingsChanged();
});
for (const [id, factor] of [['bpmHalf', 0.5], ['bpmDouble', 2]]) {
  $(id).addEventListener('click', () => {
    field('bpm').value = Math.min(300, Math.max(30, Math.round(result.bpm * factor * 10) / 10));
    settingsChanged();
  });
}

// ---------- Carga y grabación ----------

async function load(blob, name) {
  if (busy) return;
  stopPlayback();
  status('Leyendo audio…');
  try {
    buffer = await audioContext().decodeAudioData(await blob.arrayBuffer());
  } catch {
    status('No pude leer ese archivo. Prueba con MP3 o WAV.');
    return;
  }
  analyzed = null;
  edits.reset();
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

async function convert() {
  if (busy) return;
  if (recorder) return status('Primero detén la grabación.');
  const { from, to } = selection();
  if (to - from < 0.2) return status('El fragmento es demasiado corto.');
  if (to - from > MAX_SECONDS) return status('El fragmento puede durar hasta 10 minutos.');
  if (edits.count() && !confirm('Al convertir de nuevo se pierden tus cambios a mano. ¿Continuar?')) return;
  stopPlayback();
  setBusy(true);
  $('result').hidden = true;
  $('progress').hidden = false;
  $('progress').value = 0;
  status('Preparando el audio…');
  try {
    const { clean, tuning } = readSettings();
    let audio = await resample(buffer, from, to);
    const found = tuning === 'auto' ? detectTuning(audio, MODEL_RATE) : { cents: 0, sure: false };
    const cents = found.sure && Math.abs(found.cents) >= MIN_CENTS ? found.cents : 0;
    const speed = 2 ** (-cents / 1200);
    if (cents) audio = await resample(buffer, from, to, MODEL_RATE, speed);
    const tagAudio = await resample(buffer, from, to, TAG_RATE);
    clip = { from, length: to - from };
    analyzed = { clean, tuning, cents };
    worker.postMessage({ audio, tagAudio, clean: clean / 100, stretch: speed }, [audio.buffer, tagAudio.buffer]);
  } catch (error) {
    fail(error);
  }
}

$('convert').addEventListener('click', convert);
$('reconvert').addEventListener('click', convert);

function fail(error) {
  console.error(error);
  setBusy(false);
  $('progress').hidden = true;
  status('No se pudo convertir este audio en tu navegador. Prueba con un fragmento más corto.');
}

const STAGES = {
  clean: 'Preparando el audio…',
  notes: 'Buscando las notas…',
  instrument: 'Reconociendo el instrumento…',
};

worker.onmessage = ({ data }) => {
  if (data.type === 'progress') {
    $('progress').value = data.value;
    return status(STAGES[data.stage]);
  }
  if (data.type === 'error') return fail(data.message);
  candidates = data.notes;
  edits.reset();
  selected = null;
  adding = false;
  head = 0;
  $('rollScroll').scrollLeft = 0;
  showInstrument(data.instrument);
  setBusy(false);
  $('progress').hidden = true;
  $('result').hidden = false;
  status('');
  refresh();
  roll.setHead(0, false);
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

// Recalcula las notas con los ajustes actuales y encima aplica los cambios hechos a mano.
function refresh() {
  if (!analyzed) return;
  const settings = readSettings();
  result = processNotes(candidates, settings);
  notes = edits.apply(result.notes);
  if (!notes.some((n) => n.id === selected)) selected = null;

  $('count').textContent = notes.length
    ? `${notes.length} ${notes.length === 1 ? 'nota' : 'notas'}`
    : 'No quedan notas. Sube la sensibilidad o suaviza los filtros.';
  const facts = [
    `Tempo: ${result.bpm} BPM${settings.bpm ? '' : result.tempoSure ? ' (detectado)' : ' (aproximado)'}`,
    result.key && `Tonalidad: ${KEYS.find((k) => k.id === result.key).name}`,
    analyzed.cents && `Afinación corregida: ${analyzed.cents > 0 ? '+' : ''}${analyzed.cents} centésimos`,
    edits.count() && `Cambios a mano: ${edits.count()}`,
  ];
  $('facts').textContent = facts.filter(Boolean).join(' · ');
  field('bpm').placeholder = settings.bpm ? '' : result.bpm;
  $('stale').hidden = ANALYSIS.every((id) => settings[id] === analyzed[id]);
  $('download').disabled = !notes.length;
  drawRoll();
  if (player?.isPlaying()) start(player.position());
}

// ---------- Edición a mano ----------

function drawRoll() {
  roll.set({
    notes,
    length: clip.length,
    zoom: Number($('zoom').value),
    bpm: result.bpm,
    phase: result.phase,
    selected: editing ? selected : null,
    editing,
    adding,
  });
  $('editTools').hidden = !editing;
  $('edit').setAttribute('aria-pressed', editing);
  $('edit').textContent = editing ? 'Terminar edición' : '✎ Editar notas';
  $('add').setAttribute('aria-pressed', adding);
  $('undo').disabled = !edits.canUndo();
  $('redo').disabled = !edits.canRedo();
  const note = notes.find((n) => n.id === selected);
  for (const el of document.querySelectorAll('[data-note]')) el.disabled = !note;
  $('noteForce').value = note ? Math.round(note.velocity * 100) : 50;
  $('editHint').textContent = adding
    ? 'Toca el lugar donde quieres la nota nueva.'
    : note
      ? `${noteName(note.midi)} · segundo ${note.time.toFixed(2)} · dura ${note.duration.toFixed(2)} s`
      : 'Toca una nota para elegirla. Arrástrala para moverla o tira de su borde derecho para alargarla.';
}

function select(id) {
  selected = id;
  drawRoll();
}

async function preview({ midi }) {
  if (midi === undefined || player?.isPlaying()) return;
  getPlayer().preview(midi, byId($('instrument').value));
}

function nudge(change) {
  const note = notes.find((n) => n.id === selected);
  if (!note) return;
  const patch = change(note);
  edits.update(note, patch);
  refresh();
  preview(patch);
}

const stepSize = () => 60 / result.bpm / 8;
const ACTIONS = {
  up: (n) => ({ midi: Math.min(127, n.midi + 1) }),
  down: (n) => ({ midi: Math.max(0, n.midi - 1) }),
  earlier: (n) => ({ time: Math.max(0, n.time - stepSize()) }),
  later: (n) => ({ time: Math.min(clip.length - 0.03, n.time + stepSize()) }),
  shorter: (n) => ({ duration: Math.max(0.03, n.duration - stepSize()) }),
  longer: (n) => ({ duration: n.duration + stepSize() }),
};
for (const button of document.querySelectorAll('[data-action]')) {
  button.addEventListener('click', () => nudge(ACTIONS[button.dataset.action]));
}

function removeSelected() {
  const note = notes.find((n) => n.id === selected);
  if (!note) return;
  edits.remove(note);
  refresh();
}

function travel(direction) {
  edits[direction]();
  refresh();
}

$('edit').addEventListener('click', () => {
  editing = !editing;
  adding = false;
  drawRoll();
});
$('add').addEventListener('click', () => {
  adding = !adding;
  selected = null;
  drawRoll();
});
$('remove').addEventListener('click', removeSelected);
$('undo').addEventListener('click', () => travel('undo'));
$('redo').addEventListener('click', () => travel('redo'));
$('noteForce').addEventListener('change', () => nudge(() => ({ velocity: Number($('noteForce').value) / 100 })));

document.addEventListener('keydown', (e) => {
  if (!editing || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === 'z') travel(e.shiftKey ? 'redo' : 'undo');
  else if (key === 'delete' || key === 'backspace') removeSelected();
  else if (selected !== null && key.startsWith('arrow')) {
    nudge(ACTIONS[{ arrowup: 'up', arrowdown: 'down', arrowleft: e.shiftKey ? 'shorter' : 'earlier', arrowright: e.shiftKey ? 'longer' : 'later' }[key]]);
  } else return;
  e.preventDefault();
});

$('zoom').addEventListener('input', drawRoll);

// ---------- Reproducción y descarga ----------

function getPlayer() {
  player ??= createPlayer(audioContext(), () => {
    head = 0;
    $('play').textContent = '▶ Reproducir';
    roll.setHead(0, true);
  });
  return player;
}

async function start(at) {
  $('play').textContent = 'Cargando sonidos…';
  const started = await getPlayer().play({
    buffer,
    from: clip.from,
    length: clip.length,
    notes,
    mode: $('mode').value,
    instrument: byId($('instrument').value),
    at,
  });
  if (!started) return;
  $('play').textContent = '■ Detener';
  const tick = () => {
    if (!player.isPlaying()) return;
    head = Math.min(clip.length, player.position());
    roll.setHead(head, true);
    ticking = requestAnimationFrame(tick);
  };
  cancelAnimationFrame(ticking);
  ticking = requestAnimationFrame(tick);
}
let ticking = 0;

$('play').addEventListener('click', () => (player?.isPlaying() ? stopPlayback() : start(head)));
for (const id of ['mode', 'instrument']) {
  $(id).addEventListener('change', () => player?.isPlaying() && start(player.position()));
}

$('download').addEventListener('click', () => {
  const midi = new Midi();
  midi.header.setTempo(result.bpm);
  const track = midi.addTrack();
  const instrument = byId($('instrument').value);
  track.name = instrument.name;
  track.instrument.number = instrument.program;
  const beat = 60 / result.bpm;
  const shift = readSettings().align ? (beat - result.phase) % beat : 0;
  for (const n of notes) {
    track.addNote({ midi: n.midi, time: n.time + shift, duration: n.duration, velocity: n.velocity });
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([midi.toArray()], { type: 'audio/midi' }));
  link.download = `${fileName}.mid`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
});

writeSettings(DEFAULTS);

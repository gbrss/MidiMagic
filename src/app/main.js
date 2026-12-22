import { zipSync } from 'fflate';
import { at } from './base.js';
import { createConverter } from './converter.js';
import { createEdits } from './edits.js';
import { DRUMS } from './drums.js';
import { t } from './i18n.js';
import { INSTRUMENTS, byId } from './instruments.js';
import { createLibrary } from './library.js';
import { buildMidi } from './midi-file.js';
import { buildMusicXml, quartersPerBar } from './musicxml.js';
import { createPlayer } from './player.js';
import { processTracks, transposeNotes } from './process.js';
import { clearProject, loadAudio, loadState, saveAudio, saveState } from './project.js';
import { createRoll } from './roll.js';
import { ANALYSIS, DEFAULTS, ITEMS, KEEP, PRESETS } from './settings.js';
import { keyName, noteName, transposeKey } from './theory.js';
import { TRACKS } from './tracks.js';
import { createWave } from './wave.js';

const MAX_SECONDS = 600;
const MAX_VIDEO = 1800;
const $ = (id) => document.getElementById(id);
const convertAudio = createConverter();
const edits = createEdits();

let ctx;
let player;
let buffer = null;
let fileName = 'audio';
let clip = { from: 0, length: 0 };
let analyzed = null;
let tracks = [];
let result = { notes: [], bpm: 120, phase: 0, key: null };
let notes = [];
let selected = new Set();
let multi = false;
// Las notas sin transponer: sobre estas se guardan los cambios a mano.
let originals = new Map();
let shift = 0;
let editing = false;
let adding = false;
let loop = null;
let head = 0;
let busy = false;
let recorder = null;

const audioContext = () => (ctx ??= new AudioContext());
const status = (text) => ($('status').textContent = text);
const trackName = (id) => t(TRACKS[id].name);
const included = () => tracks.filter((track) => track.included);
const pitchName = (note) => (note.track === 'drums' && DRUMS[note.midi] ? t(DRUMS[note.midi]) : noteName(note.midi));

const wave = createWave($('wave'), ({ from, to }) => {
  $('from').value = from.toFixed(1);
  $('to').value = to.toFixed(1);
});

const roll = createRoll($('rollScroll'), $('rollSpace'), $('roll'), {
  onSeek(time) {
    head = time;
    if (player?.isPlaying()) start(time);
    else roll.setHead(time, false);
  },
  onSelect: select,
  onChange(delta) {
    change((n) => ({
      ...(delta.time && { time: n.time + delta.time }),
      ...(delta.midi && { midi: n.midi + delta.midi }),
      ...(delta.duration && { duration: Math.max(0.03, n.duration + delta.duration) }),
    }));
  },
  onAdd(midi, time) {
    const track = $('addIn').value;
    const duration = track === 'drums' ? 0.1 : Math.min(60 / result.bpm / 2, clip.length - time);
    adding = false;
    const base = track === 'drums' ? midi : midi - shift;
    selected = new Set([edits.add({ midi: base, time, duration, track, velocity: 0.7, score: 1, attack: 1 })]);
    refresh();
    preview(track, midi);
  },
});

function setBusy(value) {
  busy = value;
  for (const id of ['convert', 'reconvert', 'file', 'record', 'libraryOpen', 'batchRun', 'resume']) $(id).disabled = value;
  $('progress').hidden = !value;
  if (value) $('progress').value = 0;
}

function stopPlayback() {
  player?.stop();
  $('play').textContent = t('▶ Reproducir');
}

function saveFile(data, name, type) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([data], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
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
    $(`out-${i.id}`).textContent = i.id === 'voices' && !value ? t('sin límite') : `${value}${i.unit}`;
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

const decode = async (blob) => audioContext().decodeAudioData(await blob.arrayBuffer());
const isVideo = (blob, name) => blob.type.startsWith('video/') || (!blob.type && /\.(mp4|m4v|mov|webm|mkv)$/i.test(name));

// Deja listo un archivo para convertir. De un video queda solo su audio, que es también lo que se guarda.
async function read(blob, name) {
  if (!isVideo(blob, name)) return { blob, audio: await decode(blob), cut: false };
  const { extractAudio } = await import('./video.js');
  const found = await extractAudio(blob, MAX_VIDEO, (value) => ($('progress').value = value));
  if (!found.blob) throw new Error('sin sonido');
  return { ...found, audio: await decode(found.blob) };
}

// La música buscada en la app lleva a la vista su autor, licencia y página de origen.
function showCredit(credit) {
  $('credit').hidden = !credit;
  if (!credit) return;
  const link = document.createElement('a');
  Object.assign(link, { href: credit.page, target: '_blank', rel: 'noopener', textContent: t('página original') });
  $('credit').replaceChildren([credit.author, t(credit.license)].filter(Boolean).join(' · ') + ' · ', link);
}

function showAudio(name, credit) {
  showCredit(credit);
  fileName = name.replace(/\.[^.]+$/, '') || 'audio';
  $('name').textContent = `${name} · ${buffer.duration.toFixed(1)} s`;
  $('from').max = $('to').max = buffer.duration.toFixed(1);
  $('editor').hidden = false;
  $('batch').hidden = true;
  $('saved').hidden = true;
  wave.load(buffer);
}

function setRange(from, to) {
  $('from').value = Number(from.toFixed(1));
  $('to').value = Number(to.toFixed(1));
  wave.setRange({ from, to });
}

async function load(blob, name, credit) {
  if (busy) return;
  stopPlayback();
  status(t('Leyendo audio…'));
  setBusy(true);
  let file;
  try {
    file = await read(blob, name);
  } catch (error) {
    console.warn(error);
    status(t(error.message === 'sin sonido' ? 'Ese video no tiene sonido.' : 'No pude leer ese archivo. Prueba con MP3 o WAV.'));
    return;
  } finally {
    setBusy(false);
  }
  buffer = file.audio;
  analyzed = null;
  tracks = [];
  edits.reset();
  setLoop(null);
  $('result').hidden = true;
  showAudio(name, credit);
  setRange(0, Math.min(buffer.duration, MAX_SECONDS));
  if (file.cut) status(t('El video es largo: se cargaron sus primeros 30 minutos. Se convierten hasta 10 por vez.'));
  else status(buffer.duration > MAX_SECONDS ? t('El audio es largo: se convierten hasta 10 minutos por vez.') : '');
  source = { blob: file.blob, name, credit, saved: false };
}
let source = null;

function selection() {
  const from = Math.max(0, Number($('from').value) || 0);
  const to = Math.min(buffer.duration, Number($('to').value) || buffer.duration);
  return { from, to };
}

function choose(files) {
  const list = [...files];
  if (busy || !list.length) return;
  if (list.length === 1) load(list[0], list[0].name);
  else showBatch(list);
}

$('file').addEventListener('change', (e) => {
  choose(e.target.files);
  e.target.value = '';
});
for (const type of ['dragover', 'dragleave', 'drop']) {
  $('drop').addEventListener(type, (e) => {
    e.preventDefault();
    $('drop').classList.toggle('over', type === 'dragover');
    if (type === 'drop') choose(e.dataTransfer.files);
  });
}
for (const id of ['from', 'to']) $(id).addEventListener('input', () => buffer && wave.setRange(selection()));

const library = createLibrary(load);
$('libraryOpen').addEventListener('click', () => {
  if (recorder) return status(t('Primero detén la grabación.'));
  stopPlayback();
  library.open();
});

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
    stream?.getTracks().forEach((track) => track.stop());
    status(t('No pude usar el micrófono. Revisa el permiso del navegador.'));
    $('record').disabled = false;
    return;
  }
  const chunks = [];
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = () => {
    stream.getTracks().forEach((track) => track.stop());
    const type = recorder.mimeType;
    recorder = null;
    $('record').textContent = t('● Grabar con el micrófono');
    $('file').disabled = false;
    load(new Blob(chunks, { type }), t('grabacion'));
  };
  recorder.start();
  $('record').disabled = false;
  $('file').disabled = true;
  $('record').textContent = t('■ Detener grabación');
  status(t('Grabando…'));
});

// ---------- Conversión ----------

const STAGES = {
  models: 'Descargando el separador de pistas…',
  separate: 'Separando las pistas… puede tardar varios minutos.',
  notes: 'Buscando las notas…',
  instrument: 'Reconociendo el instrumento…',
};

function showProgress(stage, value) {
  $('progress').value = value;
  status(t(STAGES[stage]));
}

const withDefaults = (found) => found.map((track) => ({ ...track, included: true }));

async function convert() {
  if (busy) return;
  if (recorder) return status(t('Primero detén la grabación.'));
  const range = selection();
  const length = range.to - range.from;
  if (length < 0.2) return status(t('El fragmento es demasiado corto.'));
  if (length > MAX_SECONDS) return status(t('El fragmento puede durar hasta 10 minutos.'));
  if (edits.count() && !confirm(t('Al convertir de nuevo se pierden tus cambios a mano. ¿Continuar?'))) return;
  stopPlayback();
  setBusy(true);
  $('result').hidden = true;
  status(t('Preparando el audio…'));
  try {
    const { clean, tuning, split } = readSettings();
    const found = await convertAudio(buffer, range, { clean, tuning, split }, showProgress);
    clip = { from: range.from, length };
    analyzed = { clean, tuning, split, cents: found.cents };
    tracks = withDefaults(found.tracks);
    edits.reset();
    selected = new Set();
    adding = false;
    head = 0;
    setLoop(null);
    $('rollScroll').scrollLeft = 0;
    showResult();
    status('');
  } catch (error) {
    console.error(error);
    status(t('No se pudo convertir este audio en tu navegador. Prueba con un fragmento más corto.'));
  } finally {
    setBusy(false);
  }
}

$('convert').addEventListener('click', convert);
$('reconvert').addEventListener('click', convert);

function showResult() {
  $('result').hidden = false;
  showTracks();
  refresh();
  roll.setHead(head, false);
}

// ---------- Varios archivos ----------

let batch = [];

function showBatch(files) {
  stopPlayback();
  batch = files;
  $('batchList').replaceChildren(
    ...files.map((file) => {
      const row = document.createElement('li');
      const state = document.createElement('span');
      row.append(file.name, state);
      state.textContent = t('En espera');
      return row;
    }),
  );
  $('batch').hidden = false;
  $('editor').hidden = true;
  $('result').hidden = true;
  status('');
}

$('batchRun').addEventListener('click', async () => {
  if (busy) return;
  setBusy(true);
  const settings = readSettings();
  const files = {};
  for (const [i, file] of batch.entries()) {
    const state = $('batchList').children[i].lastChild;
    state.textContent = t('Convirtiendo…');
    try {
      const { audio } = await read(file, file.name);
      const range = { from: 0, to: Math.min(audio.duration, MAX_SECONDS) };
      const found = await convertAudio(audio, range, settings, showProgress);
      const list = withDefaults(found.tracks);
      const base = file.name.replace(/\.[^.]+$/, '');
      let name = `${base}.mid`;
      for (let k = 2; files[name]; k++) name = `${base} ${k}.mid`;
      const made = processTracks(list, settings);
      files[name] = midiOf(list, { ...made, notes: transposeNotes(made.notes, settings.transpose) }, settings);
      state.textContent = t('Listo');
    } catch (error) {
      console.error(error);
      state.textContent = t('No se pudo convertir');
    }
  }
  const any = Object.keys(files).length > 0;
  if (any) saveFile(zipSync(files), 'midimagic.zip', 'application/zip');
  status(any ? t('Listo: se descargó el ZIP.') : t('Ningún archivo se pudo convertir.'));
  setBusy(false);
});

// ---------- Pistas y resultado ----------

function showTracks() {
  const several = tracks.length > 1;
  $('tracks').replaceChildren(
    ...tracks.map((track) => {
      const name = trackName(track.id);
      const row = document.createElement('div');
      row.className = 'track';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = track.included;
      box.hidden = !several;
      box.style.accentColor = TRACKS[track.id].color;
      box.setAttribute('aria-label', t('Incluir {name}', { name }));
      box.addEventListener('change', () => {
        track.included = box.checked;
        refresh();
      });
      const title = document.createElement('b');
      title.textContent = several ? name : t('Pista');
      title.style.color = several ? TRACKS[track.id].color : '';
      row.append(box, title);
      if (track.id !== 'drums') {
        const select = document.createElement('select');
        select.setAttribute('aria-label', t('Instrumento de {name}', { name }));
        for (const i of INSTRUMENTS) select.add(new Option(t(i.name), i.id));
        select.value = track.instrument;
        select.addEventListener('change', () => {
          track.instrument = select.value;
          refresh();
        });
        row.append(select);
      }
      return row;
    }),
  );
  $('addIn').replaceChildren(...tracks.map((track) => new Option(trackName(track.id), track.id)));
  $('addInRow').hidden = !several;
  const main = tracks.find((track) => track.id === 'main' || track.id === 'other');
  const name = main?.detected && t(byId(main.detected.id).name);
  $('detected').textContent = !main
    ? ''
    : !name
      ? t('No se pudo detectar el instrumento. Elígelo en la lista.')
      : main.detected.sure
        ? t('Instrumento detectado: {name}.', { name })
        : t('Lo más parecido es {name}, pero no es seguro. Puedes cambiarlo.', { name });
}

// Recalcula las notas con los ajustes actuales y encima aplica los cambios hechos a mano.
function refresh() {
  if (!analyzed) return;
  const settings = readSettings();
  result = processTracks(tracks, settings);
  const shown = new Set(included().map((track) => track.id));
  const own = edits.apply(result.notes).filter((n) => shown.has(n.track));
  originals = new Map(own.map((n) => [n.id, n]));
  shift = settings.transpose;
  notes = transposeNotes(own, shift);
  result = { ...result, key: transposeKey(result.key, shift) };
  selected = new Set([...selected].filter((id) => originals.has(id)));

  $('count').textContent = !notes.length
    ? t('No quedan notas. Sube la sensibilidad o suaviza los filtros.')
    : notes.length === 1
      ? t('1 nota')
      : t('{n} notas', { n: notes.length });
  const cents = analyzed.cents;
  const facts = [
    `${t('Tempo: {bpm} BPM', result)} ${settings.bpm ? '' : result.tempoSure ? t('(detectado)') : t('(aproximado)')}`.trim(),
    result.key && t('Tonalidad: {key}', { key: keyName(result.key) }),
    cents && t('Afinación corregida: {cents} centésimos', { cents: `${cents > 0 ? '+' : ''}${cents}` }),
    edits.count() && t('Cambios a mano: {n}', { n: edits.count() }),
  ];
  $('facts').textContent = facts.filter(Boolean).join(' · ');
  field('bpm').placeholder = settings.bpm ? '' : result.bpm;
  $('stale').hidden = ANALYSIS.every((id) => settings[id] === analyzed[id]);
  for (const id of ['download', 'scoreOpen', 'scoreSave']) $(id).disabled = !notes.length;
  drawRoll();
  if (player?.isPlaying()) start(player.position());
  save();
}

// ---------- Edición a mano ----------

const COLORS = Object.fromEntries(Object.entries(TRACKS).map(([id, track]) => [id, track.color]));

function drawRoll() {
  roll.set({
    colors: COLORS,
    loop,
    notes,
    length: clip.length,
    zoom: Number($('zoom').value),
    bpm: result.bpm,
    phase: result.phase,
    bar: quartersPerBar(readSettings().meter),
    selected: editing ? selected : new Set(),
    editing,
    multi,
    adding,
  });
  $('editTools').hidden = !editing;
  $('edit').setAttribute('aria-pressed', editing);
  $('edit').textContent = editing ? t('Terminar edición') : t('✎ Editar notas');
  $('add').setAttribute('aria-pressed', adding);
  $('undo').disabled = !edits.canUndo();
  $('redo').disabled = !edits.canRedo();
  const chosen = chosenNotes();
  const [note] = chosen;
  for (const el of document.querySelectorAll('[data-note]')) el.disabled = !note;
  $('noteForce').value = note ? Math.round(note.velocity * 100) : 50;
  $('multi').setAttribute('aria-pressed', multi);
  $('selectAll').disabled = !notes.length;
  $('editHint').textContent = adding
    ? t('Toca el lugar donde quieres la nota nueva.')
    : chosen.length > 1
      ? t('{n} notas elegidas. Arrastra una para moverlas todas.', { n: chosen.length })
      : note
        ? t('{note} · segundo {time} · dura {length} s', { note: pitchName(note), time: note.time.toFixed(2), length: note.duration.toFixed(2) })
        : multi
          ? t('Toca las notas que quieres elegir.')
          : t('Toca una nota para elegirla. Arrástrala para moverla o tira de su borde derecho para alargarla.');
}

const chosenNotes = () => notes.filter((n) => selected.has(n.id));

function select(id, additive) {
  if (id === null) selected = new Set();
  else if (!additive) selected = new Set([id]);
  else if (!selected.delete(id)) selected.add(id);
  drawRoll();
}

function preview(track, midi) {
  if (midi === undefined || player?.isPlaying()) return;
  getPlayer().preview(midi, byId(tracks.find((x) => x.id === track).instrument));
}

// Aplica un cambio a todas las notas elegidas. El cambio se calcula sobre lo que se ve y se guarda sin transponer.
function change(make) {
  const chosen = chosenNotes();
  if (!chosen.length) return;
  let heard;
  edits.batch(
    chosen.map((note) => {
      const patch = make(note);
      if (patch.midi !== undefined) {
        heard ??= { track: note.track, midi: patch.midi };
        if (note.track !== 'drums') patch.midi -= shift;
      }
      return [originals.get(note.id), patch];
    }),
  );
  refresh();
  if (heard) preview(heard.track, heard.midi);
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
  button.addEventListener('click', () => change(ACTIONS[button.dataset.action]));
}

function removeSelected() {
  edits.batch(chosenNotes().map((note) => [originals.get(note.id), null]));
  refresh();
}

function selectAll() {
  multi = true;
  adding = false;
  selected = new Set(notes.map((n) => n.id));
  drawRoll();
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
$('multi').addEventListener('click', () => {
  multi = !multi;
  adding = false;
  if (!multi) selected = new Set();
  drawRoll();
});
$('selectAll').addEventListener('click', selectAll);
$('add').addEventListener('click', () => {
  adding = !adding;
  selected = new Set();
  drawRoll();
});
$('remove').addEventListener('click', removeSelected);
$('undo').addEventListener('click', () => travel('undo'));
$('redo').addEventListener('click', () => travel('redo'));
$('noteForce').addEventListener('change', () => change(() => ({ velocity: Number($('noteForce').value) / 100 })));

document.addEventListener('keydown', (e) => {
  if (!editing || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === 'z') travel(e.shiftKey ? 'redo' : 'undo');
  else if (key === 'delete' || key === 'backspace') removeSelected();
  else if ((e.ctrlKey || e.metaKey) && key === 'a') selectAll();
  else if (selected.size && key.startsWith('arrow')) {
    change(ACTIONS[{ arrowup: 'up', arrowdown: 'down', arrowleft: e.shiftKey ? 'shorter' : 'earlier', arrowright: e.shiftKey ? 'longer' : 'later' }[key]]);
  } else return;
  e.preventDefault();
});

$('zoom').addEventListener('input', drawRoll);

// ---------- Reproducción ----------

function getPlayer() {
  player ??= createPlayer(audioContext(), () => {
    head = 0;
    $('play').textContent = t('▶ Reproducir');
    roll.setHead(0, true);
  });
  return player;
}

let ticking = 0;
async function start(at) {
  $('play').textContent = t('Cargando sonidos…');
  const { expression } = readSettings();
  const instruments = Object.fromEntries(tracks.map((track) => [track.id, byId(track.instrument)]));
  const started = await getPlayer().play({
    buffer,
    from: clip.from,
    length: clip.length,
    notes: notes.map((n) => ({ ...n, instrument: instruments[n.track], curve: expression ? n.bends : null })),
    mode: $('mode').value,
    rate: Number($('speed').value),
    loop,
    at,
  });
  if (!started) return;
  $('play').textContent = t('■ Detener');
  const tick = () => {
    if (!player.isPlaying()) return;
    head = Math.min(loop ? loop.to : clip.length, player.position());
    roll.setHead(head, true);
    ticking = requestAnimationFrame(tick);
  };
  cancelAnimationFrame(ticking);
  ticking = requestAnimationFrame(tick);
}

const restart = () => player?.isPlaying() && start(player.position());

function setLoop(next) {
  loop = next;
  $('loopClear').disabled = !loop;
  if (!analyzed) return;
  drawRoll();
  restart();
}

$('play').addEventListener('click', () => (player?.isPlaying() ? stopPlayback() : start(head)));
for (const id of ['mode', 'speed']) $(id).addEventListener('change', restart);
$('loopFrom').addEventListener('click', () => {
  const from = Math.min(head, clip.length - 0.3);
  setLoop({ from, to: loop && loop.to > from + 0.3 ? loop.to : clip.length });
});
$('loopTo').addEventListener('click', () => {
  const to = Math.max(0.3, head);
  setLoop({ from: loop && loop.from < to - 0.3 ? loop.from : 0, to });
});
$('loopClear').addEventListener('click', () => setLoop(null));

// ---------- Descargas ----------

const named = (list) => list.map(({ id, instrument }) => ({ id, instrument, name: id === 'main' ? t(byId(instrument).name) : trackName(id) }));
const alignment = ({ bpm, phase }) => (60 / bpm - phase) % (60 / bpm);

function midiOf(list, { notes: found, ...info }, { align, expression, meter }) {
  return buildMidi({ tracks: named(list), notes: found, bpm: info.bpm, shift: align ? alignment(info) : 0, expression, meter });
}

$('download').addEventListener('click', () => {
  saveFile(midiOf(included(), { ...result, notes }, readSettings()), `${fileName}.mid`, 'audio/midi');
});

const score = () =>
  buildMusicXml({ title: fileName, tracks: named(included()), notes, bpm: result.bpm, key: result.key, shift: alignment(result), meter: readSettings().meter });

$('scoreSave').addEventListener('click', () => saveFile(score(), `${fileName}.musicxml`, 'application/vnd.recordare.musicxml+xml'));
$('scoreOpen').addEventListener('click', async () => {
  stopPlayback();
  $('scorePage').replaceChildren();
  $('scoreStatus').textContent = t('Dibujando la partitura…');
  $('score').showModal();
  try {
    const { OpenSheetMusicDisplay } = await import('opensheetmusicdisplay');
    const view = new OpenSheetMusicDisplay($('scorePage'), { autoResize: false, backend: 'svg', drawingParameters: 'compacttight', drawTitle: true, pageFormat: 'A4_P', pageBackgroundColor: '#ffffff' });
    await view.load(score());
    view.zoom = Math.min(1, Math.max(0.35, $('scorePage').clientWidth / 900));
    view.render();
    // Con viewBox cada hoja se puede agrandar al imprimir.
    for (const page of $('scorePage').querySelectorAll('svg')) {
      if (!page.hasAttribute('viewBox')) page.setAttribute('viewBox', `0 0 ${parseFloat(page.getAttribute('width'))} ${parseFloat(page.getAttribute('height'))}`);
    }
    $('scoreStatus').textContent = '';
  } catch (error) {
    console.error(error);
    $('scoreStatus').textContent = t('No se pudo dibujar la partitura. Puedes descargarla en MusicXML.');
  }
});
$('scorePrint').addEventListener('click', () => window.print());
$('scoreClose').addEventListener('click', () => $('score').close());

// ---------- Guardado automático ----------

let saving;
function save() {
  if (!source) return;
  clearTimeout(saving);
  const origin = source;
  saving = setTimeout(async () => {
    if (origin !== source) return;
    if (!origin.saved) {
      await saveAudio(origin.blob);
      origin.saved = true;
    }
    await saveState({ name: origin.name, credit: origin.credit, clip, analyzed, tracks, edits: edits.dump(), settings: readSettings(), preset: $('preset').value });
  }, 800);
}

async function offerSaved() {
  const state = await loadState();
  if (!state || source || busy) return;
  $('savedName').textContent = state.name;
  $('saved').hidden = false;
  $('resume').onclick = async () => {
    setBusy(true);
    status(t('Leyendo audio…'));
    try {
      const blob = await loadAudio();
      buffer = await decode(blob);
      source = { blob, name: state.name, credit: state.credit, saved: true };
      ({ clip, analyzed, tracks } = state);
      edits.restore(state.edits);
      writeSettings({ ...DEFAULTS, ...state.settings });
      $('preset').value = state.preset;
      showAudio(state.name, state.credit);
      setRange(clip.from, clip.from + clip.length);
      showResult();
      status('');
    } catch (error) {
      console.error(error);
      status(t('No pude leer ese archivo. Prueba con MP3 o WAV.'));
    } finally {
      setBusy(false);
    }
  };
  $('discard').onclick = () => {
    clearProject();
    $('saved').hidden = true;
  };
}

// Archivos que llegan desde el botón "Compartir" de Android: el service worker los deja en esta caché.
async function openShared() {
  if (!new URLSearchParams(location.search).has('compartido')) return false;
  history.replaceState(null, '', location.pathname);
  const cache = await caches.open('compartido');
  const files = [];
  for (const key of await cache.keys()) {
    const response = await cache.match(key);
    const name = decodeURIComponent(response.headers.get('X-Name'));
    files.push(new File([await response.blob()], name, { type: response.headers.get('Content-Type') ?? '' }));
  }
  await caches.delete('compartido');
  if (!files.length) status(t('No llegó ningún archivo. Compártelo de nuevo o elígelo aquí.'));
  choose(files);
  return files.length > 0;
}

writeSettings(DEFAULTS);
openShared()
  .catch((error) => console.warn(error))
  .then((opened) => opened || offerSaved());
if (import.meta.env.PROD) navigator.serviceWorker?.register(at('/sw.js')).catch((error) => console.warn(error));

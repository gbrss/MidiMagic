import { expect, test } from 'vitest';
import { cleanAudio } from '../src/app/clean.js';
import { createEdits } from '../src/app/edits.js';
import { processTracks, transposeNotes } from '../src/app/process.js';
import { DEFAULTS } from '../src/app/settings.js';
import { stretchAudio } from '../src/app/stretch.js';
import { detectKey, detectTempo, transposeKey } from '../src/app/theory.js';
import { detectTuning } from '../src/app/tuning.js';

const note = (midi, time, duration = 0.4, extra = {}) => ({ id: `${midi}@${time}`, midi, time, duration, velocity: 0.6, score: 0.9, attack: 0.9, ...extra });
const run = (notes, settings = {}, id = 'main') => processTracks([{ id, notes }], { ...DEFAULTS, ...settings });
const tone = (hz, seconds, rate = 22050) => Float32Array.from({ length: seconds * rate }, (_, i) => 0.4 * Math.sin((2 * Math.PI * hz * i) / rate));

function pitchOf(audio, rate) {
  let crossings = 0;
  for (let i = 1; i < audio.length; i++) if (audio[i - 1] < 0 && audio[i] >= 0) crossings++;
  return (crossings * rate) / audio.length;
}

test('la sensibilidad deja fuera las notas dudosas', () => {
  const notes = [note(60, 0), note(64, 1, 0.4, { score: 0.2 })];
  expect(run(notes).notes).toHaveLength(1);
  expect(run(notes, { sensitivity: 100 }).notes).toHaveLength(2);
});

test('con una voz no hay notas encimadas', () => {
  const { notes } = run([note(60, 0, 2), note(64, 0.5, 1), note(67, 1, 1)], { voices: 1 });
  notes.slice(1).forEach((n, i) => expect(n.time).toBeGreaterThanOrEqual(notes[i].time + notes[i].duration - 1e-6));
});

test('el filtro de armónicos quita la octava débil', () => {
  const notes = [note(48, 0, 1), note(60, 0, 1, { velocity: 0.2, score: 0.5 })];
  expect(run(notes, { harmonics: 60 }).notes.map((n) => n.midi)).toEqual([48]);
});

test('une una nota cortada, pero respeta una repetida con ataque', () => {
  expect(run([note(60, 0), note(60, 0.43, 0.4, { attack: 0.3 })], { join: 80 }).notes).toHaveLength(1);
  expect(run([note(60, 0), note(60, 0.43)], { join: 80 }).notes).toHaveLength(2);
});

test('una nota repetida corta a la anterior en vez de encimarse', () => {
  const { notes } = run([note(60, 0, 0.5), note(64, 0.2), note(60, 0.4)]);
  expect(notes.map((n) => +n.duration.toFixed(2))).toEqual([0.4, 0.4, 0.4]);
});

test('detecta tempo y tonalidad, y ajusta al compás', () => {
  const scale = [60, 62, 64, 65, 67, 69, 71, 72];
  const notes = Array.from({ length: 48 }, (_, i) => note(scale[i % 8], i * 0.3 + (i % 3) * 0.01, 0.25));
  expect(detectTempo(notes).bpm).toBeCloseTo(100, 0);
  expect(['0-major', '9-minor']).toContain(detectKey(notes));
  const result = run(notes, { quantize: 100 });
  const step = 60 / result.bpm / 4;
  for (const n of result.notes) {
    const beats = (n.time - result.phase) / step;
    expect(Math.abs(beats - Math.round(beats))).toBeLessThan(0.02);
  }
});

test('la batería no pasa por los filtros de altura', () => {
  expect(run([note(36, 0, 0.1), note(42, 0.5, 0.05)], { low: 60, voices: 1, scale: 'remove', key: '1-major' }, 'drums').notes).toHaveLength(2);
});

test('mide la afinación', () => {
  const { cents, sure } = detectTuning(tone(440 * 2 ** (30 / 1200), 2), 22050);
  expect(sure).toBe(true);
  expect(Math.abs(cents - 30)).toBeLessThanOrEqual(3);
});

test('la limpieza baja el ruido y conserva el tono', () => {
  let seed = 1;
  const noise = Float32Array.from({ length: 44100 }, () => 0.2 * ((seed = (seed * 16807) % 2147483647) / 1073741823 - 1));
  const power = (a) => a.slice(4000, 40000).reduce((s, v) => s + v * v, 0);
  expect(power(cleanAudio(noise, 1)) / power(noise)).toBeLessThan(0.35);
  const pure = tone(440, 2);
  expect(power(cleanAudio(pure, 1)) / power(pure)).toBeGreaterThan(0.8);
});

test('cambiar la velocidad no cambia la altura', () => {
  const slow = stretchAudio(tone(440, 2), 22050, 0.5);
  expect(slow.length / 22050).toBeCloseTo(4, 0);
  expect(Math.abs(pitchOf(slow.slice(4000, 80000), 22050) - 440)).toBeLessThan(6);
});

test('los cambios a mano se deshacen, se rehacen y se guardan', () => {
  const edits = createEdits();
  const base = [note(60, 0), note(64, 1)];
  edits.remove(base[0]);
  edits.update(base[1], { midi: 65 });
  expect(edits.apply(base).map((n) => n.midi)).toEqual([65]);
  edits.undo();
  expect(edits.apply(base).map((n) => n.midi)).toEqual([64]);
  edits.redo();
  const copy = createEdits();
  copy.restore(structuredClone(edits.dump()));
  expect(copy.apply(base)).toEqual(edits.apply(base));
});

test('transponer mueve las notas y la tonalidad, no la batería', () => {
  const moved = transposeNotes([{ midi: 60, track: 'main' }, { midi: 36, track: 'drums' }, { midi: 126, track: 'main' }], 3);
  expect(moved.map((n) => n.midi)).toEqual([63, 36, 127]);
  expect(transposeKey('11-minor', 3)).toBe('2-minor');
  expect(transposeKey('0-major', -1)).toBe('11-major');
});

test('varios cambios se deshacen de una vez', () => {
  const edits = createEdits();
  const base = [note(60, 0), note(64, 1), note(67, 2)];
  const manual = edits.add({ ...note(72, 3) });
  edits.batch([[base[0], null], [base[1], { midi: 65 }], [edits.apply(base).find((n) => n.id === manual), null]]);
  expect(edits.apply(base).map((n) => n.midi)).toEqual([65, 67]);
  edits.undo();
  expect(edits.apply(base).map((n) => n.midi)).toEqual([60, 64, 67, 72]);
});

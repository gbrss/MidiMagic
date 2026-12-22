import { LICENSES } from '../src/app/archive.js';
import { readdir, readFile } from 'node:fs/promises';
import { Midi } from '@tonejs/midi';
import { expect, test } from 'vitest';
import en from '../src/app/en.js';
import { INSTRUMENTS } from '../src/app/instruments.js';
import { buildMidi } from '../src/app/midi-file.js';
import { buildMusicXml } from '../src/app/musicxml.js';
import { GROUPS, ITEMS, PRESETS } from '../src/app/settings.js';
import { TRACKS } from '../src/app/tracks.js';

const notes = [
  { track: 'other', midi: 60, time: 0, duration: 1, velocity: 0.7, bends: [0, 0.5, -0.5, 0] },
  { track: 'other', midi: 67, time: 2, duration: 3, velocity: 0.7 },
  { track: 'drums', midi: 36, time: 0, duration: 0.1, velocity: 0.9 },
];
const tracks = [
  { id: 'other', instrument: 'strings', name: 'Cuerdas' },
  { id: 'drums', instrument: 'drums', name: 'Batería' },
];

test('el MIDI lleva tempo, instrumento, canal de batería y vibrato', () => {
  const midi = new Midi(buildMidi({ tracks, notes, bpm: 120, expression: true }));
  expect(midi.header.tempos[0].bpm).toBeCloseTo(120, 1);
  const [strings, drums] = midi.tracks.filter((t) => t.notes.length);
  expect(strings.instrument.number).toBe(48);
  expect(strings.pitchBends).toHaveLength(5);
  expect(drums.channel).toBe(9);
  expect(strings.notes[1].time).toBeCloseTo(2, 2);
});

const lengths = (xml) =>
  [...xml.matchAll(/<measure .*?<\/measure>/gs)].flatMap(([measure]) =>
    measure.split('<backup>').map((staff) =>
      [...staff.matchAll(/<note>(.*?)<\/note>/gs)]
        .filter(([, n]) => !n.includes('<chord/>'))
        .reduce((sum, [, n]) => sum + Number(n.match(/<duration>(\d+)/)[1]), 0),
    ),
  );

test.each([['4/4', 48], ['3/4', 36], ['2/4', 24], ['6/8', 36]])('cada compás de %s suma lo que debe', (meter, size) => {
  const xml = buildMusicXml({ title: 'A & B', tracks, notes, bpm: 120, key: '2-major', meter });
  expect(xml).toContain('A &amp; B');
  expect(xml).toContain('<fifths>2</fifths>');
  expect(xml).toContain(`<beats>${meter[0]}</beats><beat-type>${meter[2]}</beat-type>`);
  expect(new Set(lengths(xml))).toEqual(new Set([size]));
  expect(new Midi(buildMidi({ tracks, notes, bpm: 120, meter })).header.timeSignatures[0].timeSignature).toEqual(meter.split('/').map(Number));
});

test('escribe tresillos solo donde los hay', () => {
  const at = (time, duration) => ({ track: 'other', midi: 60, time, duration, velocity: 0.7 });
  // A 120 BPM una negra dura 0,5 s: tres corcheas de tresillo, una negra, dos corcheas y una nota larga que entra en otro tresillo.
  const played = [at(0, 1 / 6), at(1 / 6, 1 / 6), at(1 / 3, 1 / 6), at(0.5, 0.5), at(1, 0.25), at(1.25, 1.083), at(2.333, 0.167), at(2.5, 0.5)];
  const xml = buildMusicXml({ title: 'T', tracks, notes: played, bpm: 120 });
  expect(new Set(lengths(xml))).toEqual(new Set([48]));
  expect(xml.match(/<tuplet type="start"\/>/g)).toHaveLength(2);
  expect(xml.match(/<tuplet type="stop"\/>/g)).toHaveLength(2);
  const even = [at(0, 0.25), at(0.25, 0.125), at(0.375, 0.125), at(0.5, 0.5)];
  expect(buildMusicXml({ title: 'E', tracks, notes: even, bpm: 120 })).not.toContain('time-modification');
});

test('todos los textos están traducidos al inglés', async () => {
  const texts = new Set([...Object.values(LICENSES), ...[...INSTRUMENTS, ...PRESETS, ...Object.values(TRACKS)].map((x) => x.name)]);
  for (const item of ITEMS) {
    texts.add(item.label);
    if (item.help) texts.add(item.help);
    for (const [, name] of item.options ?? []) if (typeof name === 'string') texts.add(name);
  }
  for (const group of GROUPS) {
    texts.add(group.title);
    if (group.note) texts.add(group.note);
  }
  const files = (await readdir('src', { recursive: true })).filter((f) => /\.(js|astro)$/.test(f));
  for (const file of files) {
    const code = await readFile(`src/${file}`, 'utf8');
    for (const [, text] of code.matchAll(/\bt\('((?:[^'\\]|\\.)+)'/g)) texts.add(text);
  }
  expect([...texts].filter((text) => !(text in en))).toEqual([]);
});

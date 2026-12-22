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

test('cada compás de la partitura suma lo que debe', () => {
  const xml = buildMusicXml({ title: 'A & B', tracks, notes, bpm: 120, key: '2-major' });
  expect(xml).toContain('A &amp; B');
  expect(xml).toContain('<fifths>2</fifths>');
  for (const [measure] of xml.matchAll(/<measure .*?<\/measure>/gs)) {
    for (const staff of measure.split('<backup>')) {
      const own = [...staff.matchAll(/<note>(.*?)<\/note>/gs)].filter(([, n]) => !n.includes('<chord/>'));
      expect(own.reduce((sum, [, n]) => sum + Number(n.match(/<duration>(\d+)/)[1]), 0)).toBe(16);
    }
  }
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

import { outputToNotesPoly } from '@spotify/basic-pitch/esm/toMidi.js';
import { expect, test } from 'vitest';
import { findNotes } from '../src/app/find-notes.js';

// Azar repetible, con notas que parten, se sostienen y se apagan.
function invent(seed, count) {
  const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const make = () => Array.from({ length: count }, () => Array.from({ length: 88 }, () => random() * 0.25));
  const [frames, onsets] = [make(), make()];
  for (let n = 0; n < count / 6; n++) {
    const [start, pitch, size] = [Math.floor(random() * count), Math.floor(random() * 88), 5 + Math.floor(random() * 60)];
    if (random() > 0.4) onsets[start][pitch] = 0.4 + random() * 0.6;
    for (let t = start; t < Math.min(count, start + size); t++) frames[t][pitch] = 0.3 + random() * 0.6;
  }
  return [frames, onsets];
}

test('encuentra las mismas notas que la biblioteca original', () => {
  for (const seed of [1, 22, 333, 4444]) {
    const [frames, onsets] = invent(seed, 500);
    const expected = outputToNotesPoly(frames, onsets, 0.4, 0.2, 5);
    expect(expected.length).toBeGreaterThan(50);
    expect(findNotes(frames, onsets, 0.4, 0.2, 5)).toEqual(expected);
  }
});

// Convierte piezas con notas conocidas y exige un mínimo de aciertos, para notar si un cambio empeora la conversión.
import { readFile } from 'node:fs/promises';
import { beforeAll, describe, expect, test } from 'vitest';
import { DEFAULTS } from '../src/app/settings.js';
import { processTracks } from '../src/app/process.js';
import { openHelper, serve } from '../src/app/tasks.js';
import { compare, loadEngine, loadSamples, loadTasks } from './helpers.js';

const fixtures = 'tests/fixtures';
let engine;
let truth;
let violin;

beforeAll(async () => {
  engine = await loadEngine();
  truth = JSON.parse(await readFile(`${fixtures}/truth.json`, 'utf8'));
  violin = await loadSamples(`${fixtures}/violin.16000.pcm`);
});

describe('conversión', () => {
  test.each([['piano', 0.85], ['newage_rain', 0.55]])('%s', async (name, minimum) => {
    const audio = await loadSamples(`${fixtures}/${name}.22050.pcm`);
    const tracks = await engine.convert({ audio, tagAudio: violin, clean: 0, stretch: 1 });
    const { notes } = processTracks(tracks, DEFAULTS);
    expect(compare(truth[name], notes).f1).toBeGreaterThan(minimum);
    expect(tracks[0].instrument).toBe('violin');
  });

  test('repartir el trabajo entrega lo mismo, aunque falle un ayudante', async () => {
    const audio = await loadSamples(`${fixtures}/piano.22050.pcm`);
    const open = (tasks) => {
      const scope = { postMessage: (data) => queueMicrotask(() => worker.onmessage({ data })) };
      const worker = { postMessage: (data) => queueMicrotask(() => scope.onmessage({ data })), terminate() {} };
      serve(tasks, scope);
      return openHelper(worker);
    };
    let calls = 0;
    const faulty = { ...loadTasks(), listen: (windows) => (calls++ ? Promise.reject(new Error('falla a propósito')) : loadTasks().listen(windows)) };
    const shared = await loadEngine(() => [open(faulty), open(loadTasks())]);
    const job = { audio, tagAudio: violin, clean: 0, stretch: 1 };
    const [together] = await shared.convert(job);
    const [alone] = await engine.convert(job);
    expect(calls).toBe(2);
    expect(together.notes).toEqual(alone.notes);
  });

  test('capta el vibrato', async () => {
    const rate = 22050;
    let phase = 0;
    const audio = Float32Array.from({ length: rate * 3 }, (_, i) => {
      const t = i / rate;
      phase += (2 * Math.PI * 440 * 2 ** ((0.3 * Math.sin(2 * Math.PI * 4 * t)) / 12)) / rate;
      return t > 0.3 && t < 2.7 ? 0.3 * (Math.sin(phase) + 0.5 * Math.sin(2 * phase) + 0.3 * Math.sin(3 * phase)) : 0;
    });
    const [track] = await engine.convert({ audio, tagAudio: violin, clean: 0, stretch: 1 });
    const longest = track.notes.filter((n) => n.midi === 69).reduce((a, b) => (b.duration > a.duration ? b : a));
    expect(longest.duration).toBeGreaterThan(1);
    expect(Math.max(...longest.bends) - Math.min(...longest.bends)).toBeGreaterThan(0.3);
  });

  test('separa la batería y encuentra los golpes', async () => {
    const rate = 44100;
    const beats = Array.from({ length: 12 }, (_, i) => 0.25 + i * 0.5);
    const mix = new Float32Array(rate * 7);
    let seed = 1;
    const noise = () => (seed = (seed * 16807) % 2147483647) / 1073741823 - 1;
    beats.forEach((time, k) => {
      for (let i = 0; i < rate * 0.3; i++) {
        const t = i / rate;
        const kick = Math.sin(2 * Math.PI * (50 * t + 2 * (1 - Math.exp(-30 * t)))) * Math.exp(-12 * t) * 0.7;
        const snare = noise() * Math.exp(-18 * t) * 0.3 + Math.sin(2 * Math.PI * 190 * t) * Math.exp(-25 * t) * 0.3;
        mix[Math.floor(time * rate) + i] += k % 2 ? snare : kick;
      }
    });
    const tracks = await engine.convert({ left: mix, right: mix.slice(), clean: 0, stretch: 1 });
    const drums = tracks.find((t) => t.id === 'drums');
    const expected = beats.map((time, k) => [time, 0, k % 2 ? 38 : 36]);
    expect(compare(expected, drums.notes.filter((n) => n.midi !== 42), 0.05).f1).toBeGreaterThan(0.85);
  });
});

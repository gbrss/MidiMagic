// Pasa las piezas por Basic Pitch y guarda la descripción de cada nota candidata.
// Uso: npx vite-node training/dump_features.mjs CARPETA
import { readFile, writeFile } from 'node:fs/promises';
import { loadEngine } from '../tests/helpers.js';

const folder = process.argv.at(-1);
const engine = await loadEngine();
const truth = JSON.parse(await readFile(`${folder}/truth.json`, 'utf8'));
const out = {};
for (const name of Object.keys(truth)) {
  const file = await readFile(`${folder}/${name}.22050.f32`);
  const audio = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  const found = await engine.describeNotes(audio);
  out[name] = { truth: truth[name], notes: found.map((n) => [n.time, n.duration, n.midi]), features: found.map((n) => n.features.map((v) => +v.toFixed(4))) };
  console.log(name, found.length);
}
await writeFile(`${folder}/features.json`, JSON.stringify(out));

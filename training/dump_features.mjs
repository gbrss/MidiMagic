// Pasa las piezas por Basic Pitch y guarda la descripción de cada nota candidata.
// Uso: npx vite-node training/dump_features.mjs CARPETA
import { readFile, writeFile } from 'node:fs/promises';
import { loadEngine } from '../tests/helpers.js';

const folder = process.argv.at(-1);
const engine = await loadEngine();
const truth = JSON.parse(await readFile(`${folder}/truth.json`, 'utf8'));
const pieces = [];
const rows = [];
for (const [index, name] of Object.keys(truth).entries()) {
  const file = await readFile(`${folder}/${name}.22050.f32`);
  const audio = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  const found = await engine.describeNotes(audio);
  pieces.push({ name, truth: truth[name] });
  for (const n of found) rows.push(Float32Array.of(index, n.time, n.midi, ...n.features));
  console.log(name, found.length);
}
const width = rows[0].length;
const table = new Float32Array(rows.length * width);
rows.forEach((row, i) => table.set(row, i * width));
await writeFile(`${folder}/features.f32`, table);
await writeFile(`${folder}/features.json`, JSON.stringify({ width, pieces }));

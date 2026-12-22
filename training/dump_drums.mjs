// Guarda la descripción de cada golpe encontrado, junto con las piezas que sonaban.
// Uso: npx vite-node training/dump_drums.mjs CARPETA
import { readFile, writeFile } from 'node:fs/promises';
import { CLASSES, findHits } from '../src/app/drums.js';

const folder = process.argv.at(-1);
const truth = JSON.parse(await readFile(`${folder}/truth.json`, 'utf8'));
const rows = [];
for (const [index, name] of Object.keys(truth).entries()) {
  const file = await readFile(`${folder}/${name}.44100.f32`);
  const audio = new Float32Array(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
  for (const hit of findHits(audio, 44100)) {
    const labels = CLASSES.map((midi) => Number(truth[name].some(([time, m]) => m === midi && Math.abs(time - hit.time) < 0.04)));
    rows.push(Float32Array.of(index, hit.time, hit.strength, ...labels, ...hit.features));
  }
}
const width = rows[0].length;
const table = new Float32Array(rows.length * width);
rows.forEach((row, i) => table.set(row, i * width));
await writeFile(`${folder}/hits.f32`, table);
await writeFile(`${folder}/hits.json`, JSON.stringify({ width, classes: CLASSES, names: Object.keys(truth), golpes: rows.length }));
console.log(rows.length, 'golpes');

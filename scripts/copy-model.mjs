// Copia el modelo y el motor WebAssembly desde node_modules a public/ para servirlos desde el mismo sitio.
import { cp } from 'node:fs/promises';
await cp('node_modules/@spotify/basic-pitch/model', 'public/model', { recursive: true });
for (const file of ['tfjs-backend-wasm.wasm', 'tfjs-backend-wasm-simd.wasm']) {
  await cp(`node_modules/@tensorflow/tfjs-backend-wasm/dist/${file}`, `public/wasm/${file}`);
}

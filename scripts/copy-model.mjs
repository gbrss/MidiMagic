// Copia el modelo de Basic Pitch desde node_modules a public/ para servirlo desde el mismo sitio.
import { cp } from 'node:fs/promises';
await cp('node_modules/@spotify/basic-pitch/model', 'public/model', { recursive: true });

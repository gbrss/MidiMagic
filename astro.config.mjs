import { cp } from 'node:fs/promises';
import { defineConfig } from 'astro/config';
import serviceWorker from './scripts/service-worker.mjs';

// La app se compila en dist/MidiMagic; los archivos de hosting/ van en la raíz de dist, que es lo que publica Pages.
const hosting = {
  name: 'hosting',
  hooks: { 'astro:build:done': () => cp('hosting', 'dist', { recursive: true }) },
};

export default defineConfig({
  // SITE_URL define las URL absolutas de la vista previa al compartir (Open Graph).
  site: process.env.SITE_URL || 'https://kadmiel.cl',
  base: '/MidiMagic/',
  outDir: './dist/MidiMagic',
  integrations: [serviceWorker(), hosting],
});

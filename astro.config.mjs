import { defineConfig } from 'astro/config';
import serviceWorker from './scripts/service-worker.mjs';

// SITE_URL define las URL absolutas de la vista previa al compartir (Open Graph).
export default defineConfig({
  integrations: [serviceWorker()],
  site: process.env.SITE_URL || process.env.CF_PAGES_URL || 'https://midimagic.pages.dev',
});

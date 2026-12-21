import { defineConfig } from 'astro/config';

// SITE_URL define las URL absolutas de la vista previa al compartir (Open Graph).
export default defineConfig({
  site: process.env.SITE_URL || process.env.CF_PAGES_URL || 'https://midimagic.pages.dev',
});

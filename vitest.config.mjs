import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: { include: ['tests/**/*.test.js'], testTimeout: 120000, server: { deps: { inline: [/@spotify\/basic-pitch/] } } },
});

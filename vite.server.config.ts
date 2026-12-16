/**
 * Builds the API server for Node into dist-server/ (`npm run server:build`).
 * The app's domain and service code is bundled in from src/; npm packages
 * (postgres) stay external and load from node_modules.
 */
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    ssr: true,
    target: 'node20',
    outDir: 'dist-server',
    emptyOutDir: true,
    sourcemap: true,
    rolldownOptions: {
      input: {
        main: fileURLToPath(new URL('./server/src/main.ts', import.meta.url)),
        migrate: fileURLToPath(new URL('./server/src/migrate-cli.ts', import.meta.url)),
      },
      output: { entryFileNames: '[name].js', chunkFileNames: 'chunks/[name]-[hash].js' },
    },
  },
});

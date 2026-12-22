/// <reference types="vitest/config" />
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vite';
import { bundleBudget } from './tooling/bundleBudget.ts';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    bundleBudget({
      initialGzipBytes: 170_000,
      chunkBytes: 500_000,
      // Lesson text and exercise simulation/scoring load when first needed (KNOWN-ISSUES #16).
      lazyOnly: [
        /[\\/]src[\\/]domain[\\/]learning[\\/]lessons[\\/]/,
        /[\\/]exercises[\\/](simulateMonth|evaluateFirstPaycheck|simulateCardPaydown|evaluateCardPaydown|firstPaycheck|cardPaydown)\.ts$/,
        // The investing screens load with their route.
        /[\\/]src[\\/]features[\\/]investing[\\/]/,
        // Only signed-in learners need the sync engine; only someone signing in needs the page.
        /[\\/]src[\\/]services[\\/]sync[\\/]syncedSimulation\.ts$/,
        /[\\/]src[\\/]features[\\/]account[\\/]/,
        // The installed app's IPC bridge: a browser never loads it.
        /[\\/]src[\\/]data[\\/]tauriBridge\.ts$/,
        /[\\/]node_modules[\\/]@tauri-apps[\\/]/,
      ],
    }),
  ],
  server: {
    // `tauri ios dev` on an iPhone or iPad sets TAURI_DEV_HOST to this computer's network
    // address, so the device can reach the dev server. Otherwise Vite stays on localhost.
    host: process.env.TAURI_DEV_HOST || false,
  },
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // React and the router change only on a dependency upgrade, so they get their own
            // long-cached chunk and an app release re-downloads only app code. Listed by name:
            // a catch-all node_modules rule would pull page-only libraries into every page load.
            { name: 'react', priority: 2, test: /[\\/]node_modules[\\/](react|react-dom|react-router|scheduler)[\\/]/ },
            // Everything else the first page needs stays together in one app chunk, instead of
            // being cut into shared chunks wherever a lazily loaded page reuses a module.
            { name: 'app', priority: 1, tags: ['$initial'] },
          ],
        },
      },
    },
  },
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: false,
  },
});

/**
 * Server integration tests (`npm run test:server`). They run against a real
 * Postgres: set TEST_DATABASE_URL to a role that may create databases. Each
 * test file gets its own throwaway database.
 */
import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['server/test/**/*.test.ts'],
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});

#!/usr/bin/env node
/**
 * Runs the Tauri CLI with the server's address added to the app's Content
 * Security Policy. tauri.conf.json lets the web view connect only to itself
 * and the shell; the one server it may also reach is the build's VITE_API_URL
 * (from the environment or a .env file, as Vite reads it).
 *
 *   node tooling/tauri.mjs dev
 *   node tooling/tauri.mjs build [--debug] [--bundles dmg] ...
 *   node tooling/tauri.mjs ios build ...
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadEnv } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const args = process.argv.slice(2);
const developing = args.includes('dev');
const env = { ...loadEnv(developing ? 'development' : 'production', root, 'VITE_'), ...process.env };

/** The origin connect-src must allow, or null for a guest-only build. */
function apiOrigin(value) {
  if (!value || !value.trim()) return null;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error(`VITE_API_URL is not a URL: ${value}`);
  }
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error(`VITE_API_URL must use https (plain http is allowed only for a server on this computer): ${value}`);
  }
  return url.origin;
}

const config = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const origin = apiOrigin(env.VITE_API_URL);
const overrides = [];
if (origin) {
  const security = {};
  for (const key of ['csp', 'devCsp']) {
    const connect = config.app.security[key]?.['connect-src'];
    if (connect) security[key] = { 'connect-src': `${connect} ${origin}` };
  }
  overrides.push('--config', JSON.stringify({ app: { security } }));
  console.log(`[tauri] The app may connect to ${origin}.`);
} else {
  console.log('[tauri] No VITE_API_URL: building a guest-only app that connects to no server.');
}

// Tauri's CLI reads `--config` only after the subcommand (and, for ios, after its own subcommand).
const position = args[0] === 'ios' ? 2 : 1;
const command = [...args.slice(0, position), ...overrides, ...args.slice(position)];
const result = spawnSync('npx', ['tauri', ...command], { cwd: root, stdio: 'inherit', env: process.env, shell: process.platform === 'win32' });
process.exit(result.status ?? 1);

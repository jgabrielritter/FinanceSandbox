/**
 * The installed app itself, not a browser: the Tauri shell built for Linux
 * (the only desktop tauri-driver and WebKitWebDriver can drive here), against
 * the real API server and a throwaway Postgres database.
 *
 * Linux is not a release platform, but it runs the same shell code as macOS
 * and Windows (src-tauri), the same WebKit engine family as Apple platforms,
 * and the same app build. It checks what unit tests cannot: the web view's
 * origin and CORS, the Content Security Policy, the commands' permissions,
 * the files written to the data folder, the session surviving a restart, and
 * deep links loading inside the app.
 *
 * Needs: TEST_DATABASE_URL, tauri-driver (cargo install tauri-driver),
 * WebKitWebDriver and Xvfb. Run with `npm run test:e2e:app`.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Driver, quote } from './webdriver.mjs';

const root = fileURLToPath(new URL('../..', import.meta.url));
const API = 'http://127.0.0.1:8799';
const CODES = 'http://127.0.0.1:8798';
const DRIVER = 'http://127.0.0.1:4444';
const APP = join(root, 'src-tauri/target/debug/finance-sandbox');
const IDENTIFIER = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8')).identifier;
const EMAIL = `shell-${Date.now()}@example.org`;
const shots = process.env.SCREENSHOT_DIR;

const dataHome = mkdtempSync(join(tmpdir(), 'fs-app-'));
const store = join(dataHome, IDENTIFIER, 'store');
const children = [];

function start(command, args, env = {}) {
  const child = spawn(command, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'inherit', 'inherit'] });
  children.push(child);
  return child;
}

async function waitFor(url) {
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (await fetch(url).then((r) => r.ok, () => false)) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`${url} did not start`);
}

before(async () => {
  assert.ok(process.env.TEST_DATABASE_URL, 'Set TEST_DATABASE_URL (a Postgres role that may create databases).');
  const build = (args, env = {}) => assert.equal(spawnSync(args[0], args.slice(1), { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } }).status, 0, args.join(' '));
  build(['npm', 'run', 'server:build']);
  build(['node', 'tooling/tauri.mjs', 'build', '--debug', '--no-bundle'], { VITE_API_URL: API });

  let display = process.env.DISPLAY;
  if (!display) {
    display = ':97';
    start('Xvfb', [display, '-screen', '0', '1440x900x24']);
  }
  start(process.execPath, ['e2e/account/startStack.mjs'], { APP_ORIGIN: 'tauri://localhost' });
  // XDG_DATA_HOME gives this run its own app data folder (and so its own first-install check).
  start('tauri-driver', ['--port', '4444'], { DISPLAY: display, XDG_DATA_HOME: dataHome });
  await waitFor(`${CODES}/ready`);
  await waitFor(`${DRIVER}/status`);
});

after(async () => {
  for (const child of children.reverse()) {
    child.kill('SIGTERM');
    await new Promise((resolve) => { child.once('exit', resolve); setTimeout(resolve, 5000); });
  }
  rmSync(dataHome, { recursive: true, force: true });
});

/** Opens the app (a fresh process each time) and waits for its first page. */
async function launch() {
  const app = await Driver.start(DRIVER, APP);
  await app.until('the first page', () => document.querySelector('h1')?.textContent);
  return app;
}

async function heading(app, pattern) {
  try {
    return await app.until(`a heading matching ${pattern}`, (source) => [...document.querySelectorAll('h1')].some((h) => new RegExp(source, 'i').test(h.textContent ?? '')), pattern.source);
  } catch (error) {
    await shot(app, 'failure');
    const page = await app.run(() => `${location.href}\n${document.body.innerText.slice(0, 1500)}`).catch(() => '(unreadable)');
    throw new Error(`${error.message}\nThe app showed: ${page}`);
  }
}

const text = (app, value) => app.until(`"${value}" on the page`, (v) => document.body.innerText.includes(v), value);
const button = (label) => `//button[normalize-space()=${quote(label)}]`;
const go = (app, path) => app.send('POST', '/url', { url: `tauri://localhost${path}` });
const files = () => (existsSync(store) ? readdirSync(store).sort() : []);

/** Retries a check made from the test's side (the files on disk) until it passes. */
async function eventually(check) {
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      return check();
    } catch (error) {
      if (Date.now() > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
}

async function shot(app, name) {
  if (!shots) return;
  mkdirSync(shots, { recursive: true });
  writeFileSync(join(shots, `app-${name}.png`), await app.screenshot());
}

test('the installed app keeps a guest in files, signs in through the keychain, and stays signed in after a restart', async () => {
  // First launch: a guest, saved to the app's data folder rather than the web view's storage.
  let app = await launch();
  await heading(app, /practise real money decisions/);
  await app.click(button('Skip setup'));
  await heading(app, /net worth/);
  assert.deepEqual(await app.run(() => ({ origin: location.origin, keys: Object.keys(localStorage) })), { origin: 'tauri://localhost', keys: [] });
  await eventually(() => assert.deepEqual(files(), ['state.json']));
  assert.match(readFileSync(join(store, 'state.json'), 'utf8'), /"onboarding":\{"status":"skipped"/);

  // The security policy: the build's server is reachable, nothing else is (here, a server on this same computer).
  const reach = await app.run(async (api, other) => {
    const status = (url) => fetch(url).then((r) => r.status, () => 'blocked');
    return { api: await status(`${api}/v1/health`), other: await status(`${other}/ready`) };
  }, API, CODES);
  assert.deepEqual(reach, { api: 200, other: 'blocked' });

  // A simulated transfer, then sign-in with an emailed code; the guest's progress moves to the new account.
  await go(app, '/simulations/banking'); // a deep link loaded inside the app
  await app.click(`(${button('Transfer')})[1]`);
  await app.type('Amount', '200');
  await app.click(`//dialog[@open]${button('Review')}`);
  await app.click(`//dialog[@open]${button('Confirm and post')}`);
  await text(app, 'Transfer posted');

  await go(app, '/sign-in');
  await heading(app, /^sign in$/);
  await shot(app, '1-sign-in');
  await app.type('Email address', EMAIL);
  await app.click(button('Email me a code'));
  await heading(app, /check your email/);
  const { code } = await (await fetch(`${CODES}/codes/${encodeURIComponent(EMAIL)}`)).json();
  await app.type('6-digit code', code);
  await app.click(button('Sign in'));
  await heading(app, /bring your simulation to your account/);
  await app.click(button('Continue'));
  await heading(app, /net worth/);
  await text(app, 'Saved to your account');
  const synced = files().find((name) => name.startsWith('sync-'));
  assert.ok(synced, `an account copy in ${files().join(', ')}`);
  assert.deepEqual(await app.run(() => Object.keys(localStorage)), []); // the session is in the keychain
  await app.quit();

  // Second launch: still signed in, with the account's simulation, opened from the device before any page shows.
  app = await launch();
  await go(app, '/simulations/banking');
  await text(app, '$1,879.79');
  await app.run(() => location.reload());
  await text(app, '$1,879.79');
  await go(app, '/settings');
  await text(app, 'Signed in as');
  await text(app, EMAIL);
  await shot(app, '2-settings');

  // Signing out removes the account's copy and the session; the guest simulation stays.
  await app.click(button('Sign out'));
  await app.click(`//dialog[@open]${button('Sign out')}`);
  await text(app, 'Signed out');
  await eventually(() => assert.deepEqual(files(), ['state.json']));
  await app.quit();

  // Third launch: a guest again.
  app = await launch();
  await go(app, '/settings');
  await text(app, 'Sign in or create an account');
  await app.quit();
});

/**
 * Starts the API server for the account browser tests: a throwaway database
 * under TEST_DATABASE_URL, the built server (npm run server:build) with the
 * development mailer, and a small helper on CODES_PORT that hands the tests the
 * sign-in code the server "emailed". Stopping this process stops the server and
 * drops the database. Test tooling only; nothing here ships.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import postgres from 'postgres';

const base = process.env.TEST_DATABASE_URL;
if (!base) {
  console.error('The account browser tests need TEST_DATABASE_URL (a Postgres role that may create databases).');
  process.exit(1);
}
const API_PORT = Number(process.env.API_PORT ?? 8799);
const CODES_PORT = Number(process.env.CODES_PORT ?? 8798);
const APP_ORIGIN = process.env.APP_ORIGIN ?? 'http://localhost:4174';

const name = `fs_e2e_${Date.now()}`;
const admin = postgres(base, { max: 1, onnotice: () => {} });
await admin.unsafe(`create database ${name}`);
const url = new URL(base);
url.pathname = `/${name}`;

const codes = new Map();
const api = spawn(process.execPath, ['dist-server/main.js'], {
  env: {
    ...process.env,
    DATABASE_URL: url.toString(),
    AUTH_CODE_SECRET: randomBytes(48).toString('base64'),
    ALLOWED_ORIGINS: APP_ORIGIN,
    PORT: String(API_PORT),
    HOST: '127.0.0.1',
    NODE_ENV: 'development',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let buffer = '';
api.stdout.on('data', (chunk) => {
  buffer += chunk;
  const lines = buffer.split('\n');
  buffer = lines.pop() ?? '';
  for (const line of lines) {
    const match = /sign-in code for (\S+): (\d{6})/.exec(line);
    if (match) codes.set(match[1], match[2]);
    else if (!line.startsWith('{')) console.log(line); // skip per-request log lines
  }
});

let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  api.kill('SIGTERM');
  await new Promise((resolve) => { api.once('exit', resolve); setTimeout(resolve, 3000); });
  await admin.unsafe(`drop database if exists ${name} with (force)`).catch(() => {});
  await admin.end();
  process.exit(code);
}
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());
api.on('exit', (code) => { if (!stopping) { console.error(`API server exited (${code})`); void stop(1); } });

createServer(async (req, res) => {
  const path = req.url ?? '/';
  if (path === '/ready') {
    const ok = await fetch(`http://127.0.0.1:${API_PORT}/v1/health`).then((r) => r.ok, () => false);
    res.writeHead(ok ? 200 : 503).end();
    return;
  }
  const email = decodeURIComponent(path.replace(/^\/codes\//, '')).toLowerCase();
  const code = codes.get(email);
  res.writeHead(code ? 200 : 404, { 'content-type': 'application/json' }).end(JSON.stringify({ code: code ?? null }));
}).listen(CODES_PORT, '127.0.0.1');

// Runs the browser tests on this computer. Each test file gets its own throwaway server, so they run side by side.
// node local.mjs [part of a file name ...]
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
const wanted = process.argv.slice(2);
const files = readdirSync('tests').filter((f) => f.endsWith('.spec.ts') && (!wanted.length || wanted.some((w) => f.includes(w))));
async function run(file, n) {
  const port = String(7441 + n);
  const data = mkdtempSync(join(tmpdir(), 'wims-e2e-'));
  const server = spawn(process.execPath, ['--import', 'tsx', 'src/main.ts'], {
    cwd: new URL('../apps/server', import.meta.url),
    env: {
      ...process.env,
      WIMS_DATA_DIR: data,
      WIMS_PORT: port,
      WIMS_WEB_DIR: '../web/dist',
      WIMS_ALLOW_FAKE_AI: '1',
      WIMS_CHECK_LEAKED_PASSWORDS: '0',
      WIMS_LOG_LEVEL: 'warn',
    },
    stdio: 'ignore',
  });
  const url = `http://localhost:${port}`;
  const up = () =>
    fetch(`${url}/health`).then(
      (r) => r.ok,
      () => false,
    );
  for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
  const code = await new Promise((done) => {
    const p = spawn(process.execPath, [cli, 'test', file, '--output', `test-results/${n}`], {
      env: { ...process.env, WIMS_URL: url },
    });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (c) => (console.log(out), done(c)));
  });
  server.kill();
  await new Promise((done) => server.once('exit', done));
  rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return code;
}
// Four at a time is kind to a laptop.
const queue = files.map((f, n) => [f, n]);
const codes = [];
await Promise.all(
  [0, 1, 2, 3].map(async () => {
    for (let next; (next = queue.shift());) codes.push(await run(...next));
  }),
);
process.exit(codes.some(Boolean) ? 1 : 0);

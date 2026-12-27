// Runs the browser tests. Each test file gets its own throwaway server, so they run side by side.
// In Docker those are copies of the real server image, named in WIMS_SERVERS. Elsewhere they are started here from source.
// node local.mjs [part of a file name ...]
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { connect, createServer } from 'node:net';
import { availableParallelism, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(import.meta.resolve('@playwright/test/cli'));
const ready = process.env.WIMS_SERVERS?.split(' ').filter(Boolean);
const wanted = process.argv.slice(2);
const files = readdirSync('tests').filter((f) => f.endsWith('.spec.ts') && (!wanted.length || wanted.some((w) => f.includes(w))));
const test = (file, n, url) =>
  new Promise((done) => {
    // In Docker on Windows the results folder is shared with Windows, where the browser can't finish saving a download.
    const work = ready ? join(tmpdir(), `results-${n}`) : `test-results/local-${n}`;
    const p = spawn(process.execPath, [cli, 'test', file, '--output', work], {
      env: { ...process.env, WIMS_URL: url },
    });
    let out = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (out += d));
    p.on('close', (c) => {
      console.log(out);
      if (ready) rmSync(`test-results/${n}`, { recursive: true, force: true });
      if (ready && existsSync(work)) cpSync(work, `test-results/${n}`, { recursive: true });
      done(c);
    });
  });
async function run(file, n) {
  const port = String(7440 + n);
  const url = `http://localhost:${port}`;
  if (ready) {
    // Plain HTTP is only accepted from this same machine, so each server is reached through a local port.
    const to = new URL(ready[n]);
    const door = createServer((c) => {
      const s = connect(Number(to.port), to.hostname);
      c.pipe(s).pipe(c);
      c.on('error', () => s.destroy());
      s.on('error', () => c.destroy());
    });
    await new Promise((done) => door.listen(Number(port), done));
    const code = await test(file, n, url);
    door.close();
    return code;
  }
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
  const up = () =>
    fetch(`${url}/health`).then(
      (r) => r.ok,
      () => false,
    );
  for (let i = 0; i < 60 && !(await up()); i++) await new Promise((r) => setTimeout(r, 500));
  const code = await test(file, n, url);
  server.kill();
  await new Promise((done) => server.once('exit', done));
  rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return code;
}
// A browser and a server each need room, or slow pages look like broken ones.
const atOnce = Math.min(4, Math.max(2, Math.floor(availableParallelism() / 2)));
const queue = files.map((f, n) => [f, n]);
const codes = [];
await Promise.all(
  Array.from({ length: atOnce }, async () => {
    for (let next; (next = queue.shift());) codes.push(await run(...next));
  }),
);
process.exit(codes.some(Boolean) ? 1 : 0);

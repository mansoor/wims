/** One command each for development, tests, sample data, backup and restore. Touches only containers named wims. */
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

process.chdir(join(dirname(fileURLToPath(import.meta.url)), '..'));
const [action, ...rest] = process.argv.slice(2);
const run = (args, options = {}) => {
  const r = spawnSync('docker', args, { stdio: 'inherit', ...options });
  if (r.status !== 0 && !options.allowFail) process.exit(r.status ?? 1);
  return r;
};
const running = (name) => spawnSync('docker', ['inspect', '-f', '{{.State.Running}}', name], { encoding: 'utf8' }).stdout.trim() === 'true';
/** The real server if it runs here, otherwise the development one. */
const target = () => {
  const flag = rest.find((a) => a === '--dev' || a === '--real');
  if (flag !== '--dev' && running('wims')) return { name: 'wims', cli: ['node', 'dist/cli.js'] };
  if (flag !== '--real' && running('wims-dev-server')) return { name: 'wims-dev-server', cli: ['npx', 'tsx', 'src/cli.ts'] };
  console.error('No WIMS server is running. Start one with "docker compose up -d" or "pnpm dev".');
  process.exit(1);
};
const samplePassword = () => {
  const text = existsSync('.env') ? readFileSync('.env', 'utf8') : '';
  const found = /^WIMS_SAMPLE_PASSWORD=(.+)$/m.exec(text)?.[1]?.trim();
  if (found) return found;
  const made = randomBytes(12).toString('base64url');
  writeFileSync('.env', `${text.replace(/^WIMS_SAMPLE_PASSWORD=\s*$/m, '').trimEnd()}\nWIMS_SAMPLE_PASSWORD=${made}\n`.trimStart());
  return made;
};
const files = rest.filter((a) => !a.startsWith('--'));

if (action === 'dev') {
  samplePassword();
  run(['compose', '-f', 'compose.dev.yml', 'up', '-d', '--build', '--wait']);
  console.log(
    '\nWeb app:  http://localhost:7431\nServer:   http://localhost:7430\nMail:     http://localhost:7433\nSample data: pnpm sample. Stop: pnpm dev:stop. Logs: docker logs -f wims-dev-server',
  );
} else if (action === 'stop') {
  run(['compose', '-f', 'compose.dev.yml', 'down']);
} else if (action === 'sample') {
  const password = samplePassword();
  run(['exec', '-e', `WIMS_SAMPLE_PASSWORD=${password}`, 'wims-dev-server', 'npx', 'tsx', 'src/cli.ts', 'sample']);
} else if (action === 'backup') {
  const t = target();
  const r = run(['exec', t.name, ...t.cli, 'backup'], { stdio: ['ignore', 'pipe', 'inherit'], encoding: 'utf8' });
  const file = r.stdout.trim().split('\n').pop();
  mkdirSync('backups', { recursive: true });
  run(['cp', `${t.name}:${file}`, join('backups', basename(file))]);
  console.log(`Saved ${join('backups', basename(file))}. It holds everything, including keys, so keep it somewhere safe.`);
} else if (action === 'restore') {
  if (!files[0] || !existsSync(files[0])) {
    console.error('Which file? For example: pnpm restore backups/backup-2026-01-31.tar.gz');
    process.exit(1);
  }
  const t = target();
  // Written by the container's own user, so that the server can read it.
  const inside = '/data/restore-upload.tar.gz';
  const data = readFileSync(resolve(files[0]));
  run(['exec', '-i', t.name, 'node', '-e', `process.stdin.pipe(require('node:fs').createWriteStream('${inside}'))`], {
    input: data,
    stdio: ['pipe', 'inherit', 'inherit'],
  });
  run(['exec', t.name, ...t.cli, 'restore', inside]);
  run(['restart', t.name]);
  console.log('Restored. The old data is kept beside the new data until the next restore.');
} else if (action === 'test') {
  const compose = ['compose', '-f', 'compose.test.yml'];
  const all = ['checks', 'core', 'api', 'mobile', 'e2e'];
  const wanted = files.length ? files : all;
  run([...compose, '--profile', 'run', 'build', ...(wanted.includes('e2e') ? ['server'] : []), 'checks']);
  mkdirSync('e2e/test-results', { recursive: true });
  // One copy of the real server for each file of browser tests, so that no file sees what another one did.
  const servers = wanted.includes('e2e') ? readdirSync('e2e/tests').filter((f) => f.endsWith('.spec.ts')).length : 0;
  if (servers) {
    run([...compose, 'up', '-d', '--wait', '--scale', `server=${servers}`, 'server', 'mail']);
    process.env.WIMS_SERVERS = Array.from({ length: servers }, (_, i) => `http://wims-test-server-${i + 1}:7430`).join(' ');
  }
  const one = (name) =>
    new Promise((done) => {
      const p = spawn('docker', [...compose, 'run', '--rm', '-T', name], { stdio: ['ignore', 'pipe', 'pipe'] });
      let out = '';
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (out += d));
      p.on('close', (code) => {
        console.log(
          `\n===== ${name}: ${code === 0 ? 'passed' : 'FAILED'} =====\n${out
            .trim()
            .split('\n')
            .slice(code === 0 ? -8 : -200)
            .join('\n')}`,
        );
        done({ name, code });
      });
    });
  const results = [];
  // The server's tests measure speed, so nothing else of ours may run beside them.
  if (wanted.includes('api')) results.push(await one('api'));
  // Two at a time keeps memory use reasonable on a laptop.
  const queue = wanted.filter((name) => name !== 'api');
  await Promise.all(
    [0, 1].map(async () => {
      while (queue.length) results.push(await one(queue.shift()));
    }),
  );
  run([...compose, '--profile', 'run', 'down', '-v'], { stdio: 'ignore' });
  const failed = results.filter((r) => r.code !== 0).map((r) => r.name);
  console.log(failed.length ? `\nFailed: ${failed.join(', ')}` : `\nAll ${results.length} parts passed.`);
  process.exit(failed.length ? 1 : 0);
} else {
  console.error('Use: dev, stop, sample, backup, restore or test.');
  process.exit(1);
}

import { execFile } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { expect, it } from 'vitest';
import { PASSWORD, startServer } from './server';

const run = promisify(execFile);
const root = join(import.meta.dirname, '..');
const cli = async (dir: string, ...args: string[]) =>
  (
    await run(process.execPath, ['--import', 'tsx', 'src/cli.ts', ...args], {
      cwd: root,
      env: { ...process.env, WIMS_DATA_DIR: dir, WIMS_SAMPLE_PASSWORD: PASSWORD },
    })
  ).stdout;

it('AT-16 ACC-5 SRV-6 the commands add sample data, back up, restore and let a locked-out admin back in', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'home-cli-'));
  expect(await cli(dir, 'sample')).toContain('maya@example.com');
  await expect(cli(dir, 'sample')).rejects.toThrow('already has data');
  const file = (await cli(dir, 'backup')).trim();
  const next = mkdtempSync(join(tmpdir(), 'home-cli-'));
  expect(await cli(next, 'restore', file)).toContain('is complete');
  const { applyStagedRestore } = await import('../src/backup');
  applyStagedRestore(next);
  const code = /Code: (\S+)/.exec(await cli(next, 'reset-password', 'maya@example.com'))![1]!;
  await expect(cli(next, 'reset-password', 'nobody@example.com')).rejects.toThrow('no account');
  const s = await startServer({ dataDir: next });
  const c = s.client();
  await c.ok(c.post('/api/auth/reset', { email: 'maya@example.com', token: code, password: 'green-kettle-sings-4' }));
  await c.ok(c.signIn('maya@example.com', 'green-kettle-sings-4'));
  const spaces = (await c.get('/api/workspaces')).body.workspaces as { id: string; name: string }[];
  expect(spaces.map((w) => w.name)).toEqual(['Primary house', 'Vacation home', 'Office']);
  const [drill] = (await c.get('/api/search?q=cordless')).body.items;
  const item = (await c.get(`/api/items/${drill.id}`)).body;
  expect(item.row.path).toBe('Garage › Metal rack 1 › Shelf 2 › Drills bin');
  expect(item.directions.steps.length).toBeGreaterThanOrEqual(3);
  expect((await c.get(`/api/photos/${drill.photoId}/large`)).status).toBe(200);
  await s.stop();
}, 150_000);

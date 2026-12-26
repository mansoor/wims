import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { applyStagedRestore, stageRestore } from '../src/backup';
import { Phone } from './phone';
import { household, newId, PASSWORD, startServer, type Server } from './server';

let h: Awaited<ReturnType<typeof household>>;
let file: string;
const item = newId('it');
let photo: string;
const servers: Server[] = [];
beforeAll(async () => {
  h = await household();
  await h.invite('Sam', 'member');
  await h.maya.ok(h.maya.post(`/api/workspaces/${h.house}/items`, { id: item, name: 'Violin' }));
  photo = await h.maya.photo(h.house, 'item', item);
  await h.maya.ok(h.maya.patch('/api/admin/settings', { secrets: { 'ai.openai': 'sealed-key' } }));
  const { name } = await h.maya.ok(h.maya.post('/api/admin/backups'));
  file = h.server.deps.backups.path(name);
});
afterAll(async () => {
  await h.server.stop();
  for (const s of servers) await s.stop();
});
const newMachine = () => mkdtempSync(join(tmpdir(), 'home-new-'));

describe('backup and restore', () => {
  it('AT-16 SRV-6 a backup restored on a new machine brings back items, photos and accounts', async () => {
    const dir = newMachine();
    await stageRestore(dir, file);
    expect(applyStagedRestore(dir)).toBeTypeOf('function');
    const s = await startServer({ dataDir: dir });
    servers.push(s);
    const c = s.client();
    expect((await c.get('/api/state')).body.setupDone).toBe(true);
    await c.ok(c.signIn('sam@example.test'));
    expect((await c.get(`/api/items/${item}`)).body.name).toBe('Violin');
    expect((await c.get(`/api/photos/${photo}/full`)).status).toBe(200);
    // The same server as before, so phones trust it, and its sealed settings still open.
    expect(s.deps.keys.serverId).toBe(h.server.deps.keys.serverId);
    expect(s.deps.settings.secret('ai.openai')).toBe('sealed-key');
  });
  it('a phone with newer data than the backup starts again from what the server has', async () => {
    const dir = newMachine();
    const phone = await Phone.signIn(h.server.client('10.0.0.120'), 'maya@example.test');
    await h.maya.ok(h.maya.post(`/api/workspaces/${h.house}/items`, { id: newId('it'), name: 'After the backup' }));
    await phone.sync();
    await stageRestore(dir, file);
    applyStagedRestore(dir);
    const s = await startServer({ dataDir: dir });
    servers.push(s);
    const again = await Phone.signIn(s.client(), 'maya@example.test');
    phone.net.sync = again.net.sync;
    await phone.sync();
    expect(phone.read('search', { q: 'backup' }).items).toEqual([]);
    expect(phone.read('search', { q: 'violin' }).items).toHaveLength(1);
  });
  it('refuses a damaged, foreign or newer backup and leaves everything as it was', async () => {
    const dir = newMachine();
    const bad = join(dir, 'bad.tar.gz');
    writeFileSync(bad, 'not a backup');
    await expect(stageRestore(dir, bad)).rejects.toThrow('damaged');
    const whole = gunzipSync(readFileSync(file));
    const at = whole.indexOf('Violin');
    whole[at] = 88;
    writeFileSync(bad, gzipSync(whole));
    await expect(stageRestore(dir, bad)).rejects.toThrow('damaged');
    const newer = gunzipSync(readFileSync(file));
    const m = newer.indexOf('"schema":');
    newer[m + 9] = '9'.charCodeAt(0);
    writeFileSync(bad, gzipSync(newer));
    await expect(stageRestore(dir, bad)).rejects.toThrow('newer version');
    expect(existsSync(join(dir, 'restore-staged'))).toBe(false);
    expect(applyStagedRestore(dir)).toBeNull();
  });
  it('a swap cut short by a power failure is finished or undone at the next start', async () => {
    for (const step of ['out', 'in']) {
      const dir = newMachine();
      await stageRestore(dir, file);
      mkdirSync(join(dir, 'before-restore'));
      if (step === 'out') {
        // The old database had moved, but its keys had not.
        writeFileSync(join(dir, 'before-restore/home.db'), 'old');
        writeFileSync(join(dir, 'server-keys.json'), 'old');
      } else {
        writeFileSync(join(dir, 'before-restore/home.db'), 'old');
        writeFileSync(join(dir, 'before-restore/server-keys.json'), 'old');
        copyFileSync(join(dir, 'restore-staged/home.db'), join(dir, 'home.db'));
        execFileSync(process.execPath, ['-e', `require('fs').rmSync(process.argv[1])`, join(dir, 'restore-staged/home.db')]);
      }
      writeFileSync(join(dir, 'restore-swapping'), step);
      const back = applyStagedRestore(dir)!;
      expect(readFileSync(join(dir, 'home.db')).subarray(0, 6).toString()).toBe('SQLite');
      expect(readFileSync(join(dir, 'server-keys.json'), 'utf8')).toContain('serverId');
      expect(readFileSync(join(dir, 'before-restore/home.db'), 'utf8')).toBe('old');
      back();
      expect(readFileSync(join(dir, 'home.db'), 'utf8')).toBe('old');
    }
  });
  it('WEB-4 downloading or restoring from the web needs the admin’s password again', async () => {
    const { maya } = h;
    const name = (await maya.get('/api/admin/backups')).body[0].name;
    expect((await maya.get(`/api/admin/backups/${name}`)).status).toBe(403);
    expect((await maya.post('/api/admin/confirm', { current: 'wrong' })).code).toBe('invalid');
    const pass = async () => (await maya.ok(maya.post('/api/admin/confirm', { current: PASSWORD }))).pass as string;
    const p = await pass();
    const got = await maya.get(`/api/admin/backups/${name}?pass=${p}`);
    expect([got.status, got.raw.rawPayload.equals(readFileSync(file))]).toEqual([200, true]);
    expect((await maya.get(`/api/admin/backups/${name}?pass=${p}`)).status).toBe(403);
    expect((await maya.get(`/api/admin/backups/..%2Fhome.db?pass=${await pass()}`)).status).toBe(404);
    const r = await maya.send('POST', '/api/admin/restore', Buffer.from('junk'), {
      'content-type': 'application/gzip',
      'x-pass': await pass(),
    });
    expect(r.message).toContain('can’t be used');
    const ok = await maya.send('POST', '/api/admin/restore', readFileSync(file), {
      'content-type': 'application/gzip',
      'x-pass': await pass(),
    });
    expect(ok.body.ok).toBe(true);
  });
});

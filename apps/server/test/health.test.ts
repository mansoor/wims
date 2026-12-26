import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { checkServer } from '@wims/core';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { openDb } from '../src/db';
import { Keys } from '../src/keys';

const dataDir = mkdtempSync(join(tmpdir(), 'home-'));
const config = loadConfig({ WIMS_DATA_DIR: dataDir, WIMS_LOG_LEVEL: 'silent' });
const db = openDb(config.dbFile);
const { app } = await buildApp({ config, db, keys: new Keys(dataDir) });
afterAll(async () => {
  await app.close();
  db.$client.close();
});

it('SRV-7 /health answers with its version, on a freshly migrated database', async () => {
  const r = await app.inject('/health');
  expect(r.json()).toMatchObject({ ok: true, api: 1 });
  expect(db.$client.pragma('journal_mode', { simple: true })).toBe('wal');
});
it('NET-4 proves who it is, and a different server is refused', async () => {
  const fetch = async (url: string) => {
    const r = await app.inject(url.replace('https://a.example', ''));
    return { ok: r.statusCode === 200, json: async () => r.json() as unknown };
  };
  const info = await checkServer('https://a.example', { fetch, nonce: 'n'.repeat(32) });
  await expect(checkServer('https://a.example', { fetch, nonce: 'm'.repeat(32), knownKey: info.publicKey })).resolves.toMatchObject({
    serverId: info.serverId,
  });
  await expect(checkServer('https://a.example', { fetch, nonce: 'm'.repeat(32), knownKey: 'ab'.repeat(32) })).rejects.toThrow(
    'different server',
  );
  const forged = async (url: string) => ({
    ok: true,
    json: async () => ({ ...((await (await fetch(url)).json()) as object), signature: '00'.repeat(64) }),
  });
  await expect(checkServer('https://a.example', { fetch: forged, nonce: 'n'.repeat(32) })).rejects.toThrow('isn’t a server');
});

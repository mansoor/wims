import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrationsDir, openDb } from '../src/db';
import { household, newId, startServer } from './server';

const BREAK = '--> statement-breakpoint';
/** The next version of the server, with one more migration. */
function nextVersion(sql: string) {
  const dir = mkdtempSync(join(tmpdir(), 'home-next-'));
  cpSync(migrationsDir, dir, { recursive: true });
  const file = join(dir, 'meta/_journal.json');
  const journal = JSON.parse(readFileSync(file, 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };
  const last = journal.entries.at(-1)!;
  journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1000, tag: '9999_next' });
  writeFileSync(file, JSON.stringify(journal));
  writeFileSync(join(dir, '9999_next.sql'), sql);
  return dir;
}
let old: string;
const [item, garage] = [newId('it'), newId('pl')];
const copyOfOld = () => {
  const dir = mkdtempSync(join(tmpdir(), 'home-old-'));
  cpSync(old, dir, { recursive: true });
  return dir;
};
beforeAll(async () => {
  const h = await household();
  await h.maya.ok(h.maya.post(`/api/workspaces/${h.house}/places`, { id: garage, type: 'room', kind: 'garage', name: 'Garage' }));
  await h.maya.ok(h.maya.post(`/api/workspaces/${h.house}/items`, { id: item, name: 'Violin', placeId: garage }));
  await h.maya.photo(h.house, 'item', item);
  old = h.server.dataDir;
  await h.server.stop(true);
});
afterAll(() => rmSync(old, { recursive: true, force: true }));

it('SRV-7 an update changes a database that is full of data, and everything still works', async () => {
  const dir = copyOfOld();
  const file = join(dir, 'home.db');
  // Rebuilds the table that most others point to, which is the hardest kind of change in SQLite.
  const raw = new Database(file, { readonly: true });
  const { sql } = raw.prepare(`SELECT sql FROM sqlite_master WHERE name = 'places'`).get() as { sql: string };
  const indexes = raw.prepare(`SELECT sql FROM sqlite_master WHERE tbl_name = 'places' AND type = 'index' AND sql NOT NULL`).all() as {
    sql: string;
  }[];
  const columns = (raw.pragma('table_info(places)') as { name: string }[]).map((c) => `"${c.name}"`).join(', ');
  raw.close();
  const wider = sql
    .replace(/^CREATE TABLE [`"]?places[`"]?/, 'CREATE TABLE places_new')
    .replace(/\)\s*$/, ", shelf_life text DEFAULT 'long' NOT NULL)");
  const folder = nextVersion(
    [
      wider,
      `INSERT INTO places_new (${columns}) SELECT ${columns} FROM places`,
      'DROP TABLE places',
      'ALTER TABLE places_new RENAME TO places',
      ...indexes.map((i) => i.sql),
    ].join(`;\n${BREAK}\n`) + ';',
  );
  const db = openDb(file, folder);
  expect(db.$client.prepare('SELECT name, shelf_life FROM places WHERE id = ?').get(garage)).toEqual({
    name: 'Garage',
    shelf_life: 'long',
  });
  expect(db.$client.prepare('SELECT count(*) AS n FROM photos').get()).toEqual({ n: 1 });
  // The triggers for search and sync belong to the table, and are made again.
  db.$client.prepare(`UPDATE places SET name = 'Workshop' WHERE id = ?`).run(garage);
  expect(db.$client.prepare(`SELECT count(*) AS n FROM search_fts WHERE search_fts MATCH '"orksho"'`).get()).toEqual({ n: 1 });
  db.$client.close();
  // The data as it was before the update is kept beside it.
  const before = new Database(join(dir, 'before-update.db'), { readonly: true });
  expect(before.prepare('SELECT name FROM places WHERE id = ?').get(garage)).toEqual({ name: 'Garage' });
  before.close();
  // Starting the old version on the new data is refused instead of damaging it.
  expect(() => openDb(file)).toThrow('newer version');
});
it('SRV-7 an update that fails leaves the data as it was', async () => {
  const dir = copyOfOld();
  const file = join(dir, 'home.db');
  const folder = nextVersion(`ALTER TABLE items ADD COLUMN fine text;\n${BREAK}\nUPDATE nothing_here SET x = 1;`);
  expect(() => openDb(file, folder)).toThrow(/could not be updated.*before-update\.db/);
  const s = await startServer({ dataDir: dir });
  const c = s.client();
  await c.ok(c.signIn('maya@example.test'));
  expect((await c.get(`/api/items/${item}`)).body.name).toBe('Violin');
  await s.stop();
});
it('makes no copy when there is nothing to change', () => {
  const dir = copyOfOld();
  openDb(join(dir, 'home.db')).$client.close();
  expect(existsSync(join(dir, 'before-update.db'))).toBe(false);
});

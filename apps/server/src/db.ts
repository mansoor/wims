import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { searchSql, serverTriggersSql, type Db } from '@wims/core';
import * as schema from './schema';

export type ServerDb = BetterSQLite3Database<typeof schema> & { $client: Database.Database };

const here = dirname(fileURLToPath(import.meta.url));
export const migrationsDir = [join(here, 'migrations'), join(here, '..', 'migrations')].find((d) => existsSync(d))!;

const steps = (folder: string) =>
  (JSON.parse(readFileSync(join(folder, 'meta/_journal.json'), 'utf8')) as { entries: unknown[] }).entries.length;
/** How many migrations this file has had. A new file has had none. */
const done = (raw: Database.Database) =>
  raw.prepare(`SELECT 1 FROM sqlite_master WHERE name = '__drizzle_migrations'`).get()
    ? (raw.prepare('SELECT count(*) AS n FROM __drizzle_migrations').get() as { n: number }).n
    : 0;

export function openDb(file: string, folder = migrationsDir): ServerDb {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const raw = new Database(file);
  raw.pragma('journal_mode = WAL');
  raw.pragma('synchronous = NORMAL');
  raw.pragma('busy_timeout = 5000');
  raw.pragma('cache_size = -32000');
  const db = drizzle(raw, { schema }) as ServerDb;
  const [had, has] = [done(raw), steps(folder)];
  if (had > has) {
    raw.close();
    throw new Error('This data was made by a newer version of the server. Please start that version, or a later one.');
  }
  if (had < has) update(raw, db, folder, had > 0 && file !== ':memory:' ? join(dirname(file), 'before-update.db') : '');
  raw.pragma('foreign_keys = ON');
  // The search index and triggers follow the current code, whatever version made the file.
  raw.transaction(() => {
    for (const q of [...searchSql, ...serverTriggersSql()]) raw.exec(q);
  })();
  return db;
}
/** Changes the tables to what this version needs, with a copy of the old file beside it in case it goes wrong. */ // SRV-7
function update(raw: Database.Database, db: ServerDb, folder: string, copy: string) {
  if (copy) {
    rmSync(copy, { force: true });
    raw.prepare('VACUUM INTO ?').run(copy);
  }
  // Migrations may rebuild tables, which only works with foreign keys off. They are checked straight after.
  raw.pragma('foreign_keys = OFF');
  try {
    migrate(db, { migrationsFolder: folder });
    const broken = raw.pragma('foreign_key_check') as unknown[];
    if (broken.length) throw new Error(`${broken.length} broken links after updating`);
  } catch (e) {
    raw.close();
    throw new Error(`The database could not be updated.${copy ? ` The data as it was is in ${copy}.` : ''}`, { cause: e });
  }
}
export const coreDb = (db: ServerDb) => db as unknown as Db;

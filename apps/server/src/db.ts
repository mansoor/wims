import { existsSync, mkdirSync } from 'node:fs';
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

export function openDb(file: string): ServerDb {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const raw = new Database(file);
  raw.pragma('journal_mode = WAL');
  raw.pragma('synchronous = NORMAL');
  raw.pragma('busy_timeout = 5000');
  raw.pragma('cache_size = -32000');
  const db = drizzle(raw, { schema }) as ServerDb;
  // Migrations may rebuild tables, which only works with foreign keys off. They are checked straight after.
  raw.pragma('foreign_keys = OFF');
  migrate(db, { migrationsFolder: migrationsDir });
  const broken = raw.pragma('foreign_key_check') as unknown[];
  if (broken.length) throw new Error(`The database has ${broken.length} broken links after updating`);
  raw.pragma('foreign_keys = ON');
  // The search index and triggers follow the current code, whatever version made the file.
  raw.transaction(() => {
    for (const q of [...searchSql, ...serverTriggersSql()]) raw.exec(q);
  })();
  return db;
}
export const coreDb = (db: ServerDb) => db as unknown as Db;

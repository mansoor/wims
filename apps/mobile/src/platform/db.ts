import type { Db } from '@wims/core';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import { deleteDatabaseSync, openDatabaseSync } from 'expo-sqlite';

export type Opened = { db: Db; run: (sql: string) => void; remove: () => void };
/** Nothing to load on a real phone. */
export const loadDb = async () => undefined;
export function openDb(name: string): Opened {
  const raw = openDatabaseSync(name);
  raw.execSync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF;');
  return {
    db: drizzle(raw) as unknown as Db,
    run: (sql) => raw.execSync(sql),
    remove: () => {
      raw.closeSync();
      deleteDatabaseSync(name);
    },
  };
}

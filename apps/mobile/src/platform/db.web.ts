import type { Db } from '@wims/core';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { Opened } from './db';

// The browser version of the phone app exists only for tests and pictures. Its data lives until the page closes.
type Raw = {
  exec(o: string | { sql: string; bind?: unknown[]; rowMode?: 'array' | 'object'; returnValue?: 'resultRows' }): unknown;
  changes(): number;
};
let make: () => Raw;
export async function loadDb() {
  const load = new Function('url', 'return import(url)') as (
    url: string,
  ) => Promise<{ default: () => Promise<{ oo1: { DB: new (n: string) => Raw } }> }>;
  const sqlite = await (await load('/sqlite/index.mjs')).default();
  make = () => new sqlite.oo1.DB(':memory:');
}
/** Gives SQLite's own browser build the few functions that Drizzle asks for. */
export function openDb(): Opened {
  const raw = make();
  const rows = (sql: string, bind: unknown[], rowMode: 'array' | 'object') =>
    raw.exec({
      sql,
      ...(bind.length ? { bind: bind.map((b) => (typeof b === 'boolean' ? Number(b) : b)) } : {}),
      rowMode,
      returnValue: 'resultRows',
    }) as unknown[];
  const client = {
    prepare: (sql: string) => ({
      run: (...bind: unknown[]) => (rows(sql, bind, 'array'), { changes: raw.changes() }),
      all: (...bind: unknown[]) => rows(sql, bind, 'object'),
      get: (...bind: unknown[]) => rows(sql, bind, 'object')[0],
      raw: () => ({ all: (...bind: unknown[]) => rows(sql, bind, 'array'), get: (...bind: unknown[]) => rows(sql, bind, 'array')[0] }),
    }),
    transaction(work: (...a: unknown[]) => unknown) {
      const run = (...a: unknown[]) => {
        raw.exec('BEGIN');
        try {
          const result = work(...a);
          raw.exec('COMMIT');
          return result;
        } catch (e) {
          raw.exec('ROLLBACK');
          throw e;
        }
      };
      return Object.assign(run, { deferred: run, immediate: run, exclusive: run });
    },
  };
  return { db: drizzle(client as never) as unknown as Db, run: (sql) => void raw.exec(sql), remove: () => undefined };
}

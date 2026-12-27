import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core';
import * as s from './schema';

/** Tables whose changes are numbered and sent to phones. */
export const syncedTables: SQLiteTable[] = [
  s.profiles,
  s.workspaces,
  s.memberships,
  s.places,
  s.photos,
  s.outlines,
  s.items,
  s.events,
  s.people,
  s.loans,
  s.transfers,
  s.transferEntries,
  s.packingLists,
  s.packingEntries,
  s.comments,
  s.scans,
  s.conflicts,
  s.notices,
];

/** Creates the phone's copy of the tables from the same schema the server uses. */
export function createTablesSql(tables: SQLiteTable[] = syncedTables): string[] {
  const quote = (v: unknown) =>
    typeof v === 'object'
      ? `'${JSON.stringify(v)}'`
      : typeof v === 'boolean'
        ? v
          ? 1
          : 0
        : typeof v === 'number'
          ? v
          : `'${String(v).replace(/'/g, "''")}'`;
  return tables.flatMap((table) => {
    const c = getTableConfig(table);
    const columns = c.columns.map((col) =>
      [
        `"${col.name}"`,
        col.getSQLType(),
        col.primary && 'PRIMARY KEY',
        col.notNull && 'NOT NULL',
        col.default !== undefined && `DEFAULT ${quote(col.default)}`,
      ]
        .filter(Boolean)
        .join(' '),
    );
    const indexes = c.indexes.map((i) => {
      const cols = i.config.columns.map((x) => `"${(x as { name: string }).name}"`).join(', ');
      return `CREATE ${i.config.unique ? 'UNIQUE ' : ''}INDEX IF NOT EXISTS "${i.config.name}" ON "${c.name}" (${cols})`;
    });
    return [`CREATE TABLE IF NOT EXISTS "${c.name}" (${columns.join(', ')})`, ...indexes];
  });
}

const ITEM_BODY = (r: string) =>
  `${r}.category || ' ' || ${r}.color || ' ' || ${r}.brand || ' ' || ${r}.tags || ' ' || ${r}.notes || ' ' || ${r}.keywords`;
const PLACE_BODY = (r: string) => `${r}.code || ' ' || ${r}.color || ' ' || ${r}.notes`;

/** Full-text index and the triggers that keep it current. Used on server and phone. */ // FND-1
export const searchSql: string[] = [
  `CREATE TABLE IF NOT EXISTS search_docs (n INTEGER PRIMARY KEY, kind TEXT NOT NULL, id TEXT NOT NULL UNIQUE)`,
  `CREATE VIRTUAL TABLE IF NOT EXISTS search_fts USING fts5(name, body, tokenize = 'trigram')`,
  ...(
    [
      ['items', 'item', ITEM_BODY, 'name, category, color, brand, tags, notes, keywords, deleted_at'],
      ['places', 'place', PLACE_BODY, 'name, code, color, notes, deleted_at'],
    ] as const
  ).flatMap(([table, kind, body, columns]) => {
    const add = `INSERT INTO search_docs (kind, id) SELECT '${kind}', NEW.id WHERE NEW.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM search_docs WHERE id = NEW.id);
      INSERT INTO search_fts (rowid, name, body) SELECT n, NEW.name, ${body('NEW')} FROM search_docs WHERE id = NEW.id AND NEW.deleted_at IS NULL;`;
    const drop = (r: string) => `DELETE FROM search_fts WHERE rowid = (SELECT n FROM search_docs WHERE id = ${r}.id);`;
    return [
      `DROP TRIGGER IF EXISTS ${table}_search_add`,
      `DROP TRIGGER IF EXISTS ${table}_search_edit`,
      `DROP TRIGGER IF EXISTS ${table}_search_drop`,
      `CREATE TRIGGER ${table}_search_add AFTER INSERT ON ${table} BEGIN ${add} END`,
      `CREATE TRIGGER ${table}_search_edit AFTER UPDATE OF ${columns} ON ${table} BEGIN ${drop('OLD')} ${add} END`,
      `CREATE TRIGGER ${table}_search_drop AFTER DELETE ON ${table} BEGIN ${drop('OLD')} DELETE FROM search_docs WHERE id = OLD.id; END`,
    ];
  }),
];

/** Server only: numbers every change, remembers what left a workspace, and keeps history unchangeable. */
export function serverTriggersSql(): string[] {
  const out: string[] = [
    `CREATE TABLE IF NOT EXISTS sync_counter (id INTEGER PRIMARY KEY CHECK (id = 1), rev INTEGER NOT NULL)`,
    `INSERT OR IGNORE INTO sync_counter (id, rev) VALUES (1, 0)`,
  ];
  const next = `UPDATE sync_counter SET rev = rev + 1;`;
  const trigger = (name: string, body: string) => out.push(`DROP TRIGGER IF EXISTS ${name}`, `CREATE TRIGGER ${name} ${body}`);
  for (const table of syncedTables) {
    const c = getTableConfig(table);
    const stamp = `${next} UPDATE ${c.name} SET rev = (SELECT rev FROM sync_counter) WHERE id = NEW.id;`;
    trigger(`${c.name}_rev_add`, `AFTER INSERT ON ${c.name} BEGIN ${stamp} END`);
    trigger(`${c.name}_rev_edit`, `AFTER UPDATE ON ${c.name} WHEN NEW.rev = OLD.rev BEGIN ${stamp} END`);
    if (c.columns.some((x) => x.name === 'workspace_id') && c.name !== 'notices' && c.name !== 'conflicts') {
      const gone = `${next} INSERT OR REPLACE INTO tombstones (workspace_id, table_name, row_id, rev) VALUES (OLD.workspace_id, '${c.name}', OLD.id, (SELECT rev FROM sync_counter));`;
      trigger(
        `${c.name}_left`,
        `AFTER UPDATE OF workspace_id ON ${c.name} WHEN NEW.workspace_id <> OLD.workspace_id BEGIN ${gone}
         DELETE FROM tombstones WHERE workspace_id = NEW.workspace_id AND table_name = '${c.name}' AND row_id = NEW.id; END`,
      );
      if (c.name !== 'events') trigger(`${c.name}_gone`, `AFTER DELETE ON ${c.name} BEGIN ${gone} END`);
    }
  }
  // AUD-8: entries may follow their item to another workspace, but what they say never changes.
  trigger(
    'events_fixed',
    `BEFORE UPDATE OF id, item_id, actor_id, type, at, received_at, from_place_id, to_place_id, data ON events
     BEGIN SELECT RAISE(ABORT, 'history cannot be edited'); END`,
  );
  return out;
}

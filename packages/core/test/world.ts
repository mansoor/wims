import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { execute, type Db } from '../src/engine';
import { registry, type ArgsOf, type CommandName, type QueryName, type ResultOf } from '../src/registry';
import { createTablesSql, searchSql, serverTriggersSql } from '../src/ddl';
import { schema as s } from '../src/index';

let n = 0;
export const newId = (hint = 'id') => `${hint}-${String(++n).padStart(8, '0')}`;

export function emptyDb(server = true): Db {
  const raw = new Database(':memory:');
  raw.pragma('foreign_keys = ON');
  for (const q of [...createTablesSql(), ...searchSql]) raw.exec(q);
  if (server) {
    raw.exec(
      `CREATE TABLE tombstones (workspace_id TEXT, table_name TEXT, row_id TEXT, rev INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (workspace_id, table_name, row_id))`,
    );
    for (const q of serverTriggersSql()) raw.exec(q);
  }
  return drizzle(raw) as unknown as Db;
}

export class World {
  now = new Date(2026, 11, 25, 12, 0).getTime();
  constructor(readonly db = emptyDb()) {}
  user(id: string, name: string) {
    this.db.insert(s.profiles).values({ id, name }).run();
    return id;
  }
  as(userId: string) {
    return <N extends CommandName | QueryName>(name: N, args: ArgsOf<N>, at = this.now, opId = newId('op')): ResultOf<N> =>
      execute(registry[name]!, { db: this.db, userId, opId, at, now: Math.max(at, this.now), server: true }, args) as ResultOf<N>;
  }
}

/** House with owner Maya, member Sam and viewer Kid; cabin with owner Leena and member Maya; Nosy belongs nowhere. */
export function family() {
  const w = new World();
  for (const [id, name] of [
    ['user-maya', 'Maya'],
    ['user-sam0', 'Sam'],
    ['user-kid0', 'Kid'],
    ['user-leena', 'Aunt Leena'],
    ['user-nosy', 'Nosy'],
  ] as const)
    w.user(id, name);
  const maya = w.as('user-maya');
  const leena = w.as('user-leena');
  maya('workspace.create', { id: 'ws-house0', name: 'Primary house', type: 'house' });
  leena('workspace.create', { id: 'ws-cabin0', name: 'Vacation home', type: 'vacation_home' });
  const join = (ws: string, userId: string, role: 'member' | 'viewer' | 'owner') =>
    w.db
      .insert(s.memberships)
      .values({ id: newId('m'), workspaceId: ws, userId, role, createdAt: w.now })
      .run();
  join('ws-house0', 'user-sam0', 'member');
  join('ws-house0', 'user-kid0', 'viewer');
  join('ws-cabin0', 'user-maya', 'member');
  const place = (id: string, parentId: string | null, type: 'room' | 'unit' | 'section' | 'container', name: string, extra: object = {}) =>
    maya('place.add', { id, workspaceId: 'ws-house0', parentId, type, name, ...extra });
  place('pl-garage', null, 'room', 'Garage', { kind: 'garage' });
  place('pl-rack01', 'pl-garage', 'unit', 'Metal rack 1', { kind: 'metal rack', landmark: 'left of the water heater', wall: 'left wall' });
  for (let i = 1; i <= 4; i++) place(`pl-shelf${i}`, 'pl-rack01', 'section', `Shelf ${i}`, { kind: 'shelf' });
  place('pl-drills', 'pl-shelf2', 'container', 'Drills bin', { kind: 'bin', color: 'blue', side: 'on the right' });
  place('pl-kitchen', null, 'room', 'Kitchen', { kind: 'kitchen' });
  maya('item.add', {
    id: 'it-drill0',
    workspaceId: 'ws-house0',
    placeId: 'pl-drills',
    name: 'Cordless drill',
    category: 'Tools',
    tags: ['power tool'],
  });
  return { w, maya, leena, sam: w.as('user-sam0'), kid: w.as('user-kid0'), nosy: w.as('user-nosy') };
}
export function code(run: () => unknown): string {
  try {
    run();
    return 'ok';
  } catch (e) {
    return (e as { code?: string }).code ?? `crash: ${(e as Error).message}`;
  }
}

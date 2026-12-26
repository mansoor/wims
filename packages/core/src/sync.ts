import { and, eq, getTableColumns, gt, inArray, isNull, or, sql } from 'drizzle-orm';
import { getTableConfig, type SQLiteTable } from 'drizzle-orm/sqlite-core';
import type { Role } from './config';
import type { Db } from './engine';
import * as s from './schema';
import { Tree } from './tree';

export type Op = { id: string; name: string; args: Record<string, unknown>; at: number };
export type OpResult = { id: string; ok: boolean; code?: string; message?: string; result?: unknown };
type Row = Record<string, unknown> & { id: string };
export type WorkspacePull = { id: string; cursor: string; reset: boolean; rows: Record<string, Row[]>; removed: Record<string, string[]> };
export type Pull = { workspaces: WorkspacePull[]; mine: string[]; me: { cursor: string; rows: Record<string, Row[]> } };

const synced: Record<string, SQLiteTable> = {
  ...s.workspaceTables,
  workspaces: s.workspaces,
  profiles: s.profiles,
  transfers: s.transfers,
  transferEntries: s.transferEntries,
  notices: s.notices,
  conflicts: s.conflicts,
};
const sqlNames = Object.fromEntries(Object.entries(synced).map(([key, table]) => [getTableConfig(table).name, key]));
const currentRev = (db: Db) => db.get<{ rev: number }>(sql`SELECT rev FROM sync_counter`).rev;

/** What changed for this person since their last visit, already limited to what they may see. */
export function collectChanges(db: Db, userId: string, cursors: Record<string, string>, only?: string[]): Pull {
  const rev = currentRev(db);
  const memberships = db
    .select({ w: s.workspaces, role: s.memberships.role })
    .from(s.memberships)
    .innerJoin(s.workspaces, eq(s.workspaces.id, s.memberships.workspaceId))
    .where(and(eq(s.memberships.userId, userId), isNull(s.memberships.removedAt), isNull(s.workspaces.deletedAt)))
    .all();
  const since = Number(cursors.me ?? 0);
  const mine = <T extends typeof s.notices | typeof s.conflicts>(table: T) =>
    db
      .select()
      .from(table as typeof s.notices)
      .where(and(eq((table as typeof s.notices).userId, userId), gt((table as typeof s.notices).rev, since)))
      .all() as unknown as Row[];
  return {
    workspaces: memberships
      .filter((m) => !only || only.includes(m.w.id))
      .map((m) => workspaceChanges(db, userId, m.w, m.role, cursors[m.w.id], rev)),
    mine: memberships.map((m) => m.w.id),
    me: { cursor: String(rev), rows: { notices: mine(s.notices), conflicts: mine(s.conflicts) } },
  };
}

function workspaceChanges(db: Db, userId: string, w: s.Workspace, role: Role, cursor: string | undefined, rev: number): WorkspacePull {
  const [epoch, oldRole, at] = (cursor ?? '').split('.');
  // A new role or new private places change what may be seen, so everything is sent again.
  const reset = epoch !== String(w.epoch) || oldRole !== role || !at || Number(at) > rev;
  const since = reset ? 0 : Number(at);
  const rows: Record<string, Row[]> = {};
  const removed: Record<string, string[]> = {};

  for (const [key, table] of Object.entries(s.workspaceTables)) {
    const x = table as typeof s.items;
    if (key === 'scans' && role === 'viewer') continue;
    const where = [eq(x.workspaceId, w.id), gt(x.rev, since)];
    if (key === 'events' && role === 'viewer') where.push(eq(s.events.actorId, userId)); // AUD-7
    if (reset && (key === 'photos' || key === 'outlines')) where.push(isNull(x.deletedAt));
    rows[key] = db
      .select()
      .from(x)
      .where(and(...where))
      .all() as unknown as Row[];
  }
  if (role === 'viewer') rows.people = rows.people!.map((p) => ({ ...p, phone: '', email: '' }));
  // After a full reset the phone starts empty, so there is nothing to take away.
  hidePrivate(db, w.id, userId, rows, reset ? {} : removed);

  const involved = or(eq(s.transfers.sourceId, w.id), eq(s.transfers.destId, w.id));
  rows.transfers = db
    .select()
    .from(s.transfers)
    .where(and(involved, gt(s.transfers.rev, since)))
    .all();
  rows.transferEntries = db
    .select({ e: s.transferEntries })
    .from(s.transferEntries)
    .innerJoin(s.transfers, eq(s.transfers.id, s.transferEntries.transferId))
    .where(and(involved, gt(s.transferEntries.rev, since)))
    .all()
    .map((r) => r.e);
  rows.workspaces = w.rev > since ? [w] : [];
  rows.profiles = db
    .select({ p: s.profiles, joined: s.memberships.rev })
    .from(s.profiles)
    .innerJoin(s.memberships, eq(s.memberships.userId, s.profiles.id))
    .where(and(eq(s.memberships.workspaceId, w.id), or(gt(s.profiles.rev, since), gt(s.memberships.rev, since))))
    .all()
    .map((r) => r.p);

  if (!reset) {
    for (const x of db
      .select()
      .from(s.tombstones)
      .where(and(eq(s.tombstones.workspaceId, w.id), gt(s.tombstones.rev, since)))
      .all()) {
      const key = sqlNames[x.tableName];
      if (key) (removed[key] ??= []).push(x.rowId);
    }
  }
  return { id: w.id, cursor: `${w.epoch}.${role}.${rev}`, reset, rows, removed };
}

/** Takes out everything in private places this person wasn't chosen for. */ // LOC-8
function hidePrivate(db: Db, workspaceId: string, userId: string, rows: Record<string, Row[]>, removed: Record<string, string[]>) {
  const tree = new Tree(db.select().from(s.places).where(eq(s.places.workspaceId, workspaceId)).all());
  const hidden = new Set(tree.hasPrivate ? [...tree.byId.keys()].filter((id) => !tree.canSee(id, userId)) : []);
  // Private places that were sent on to another workspace are still named in the history here.
  const sides = db
    .select({ a: s.transfers.sourceId, b: s.transfers.destId })
    .from(s.transfers)
    .where(or(eq(s.transfers.sourceId, workspaceId), eq(s.transfers.destId, workspaceId)))
    .all();
  for (const id of new Set(sides.flatMap((x) => [x.a, x.b]))) {
    if (id === workspaceId) continue;
    const other = new Tree(db.select().from(s.places).where(eq(s.places.workspaceId, id)).all());
    if (other.hasPrivate) for (const p of other.byId.keys()) if (!other.canSee(p, userId)) hidden.add(p);
  }
  if (!hidden.size) return;
  const items = new Set(
    db
      .select({ id: s.items.id, placeId: s.items.placeId })
      .from(s.items)
      .where(eq(s.items.workspaceId, workspaceId))
      .all()
      .filter((i) => i.placeId && hidden.has(i.placeId))
      .map((i) => i.id),
  );
  const loans = new Set(
    db
      .select({ id: s.loans.id, itemId: s.loans.itemId })
      .from(s.loans)
      .where(eq(s.loans.workspaceId, workspaceId))
      .all()
      .filter((l) => items.has(l.itemId))
      .map((l) => l.id),
  );
  const scans = new Set(
    db
      .select()
      .from(s.scans)
      .where(eq(s.scans.workspaceId, workspaceId))
      .all()
      .filter(
        (x) =>
          hidden.has(x.placeId!) ||
          (x.createdBy !== userId &&
            (x.suggestions.items.some((i) => hidden.has(i.placeId!) || (i.duplicateOf && items.has(i.duplicateOf.id))) ||
              x.suggestions.places.some((p) => hidden.has(p.matchId!)))),
      )
      .map((x) => x.id),
  );
  const bad = (r: Row) =>
    hidden.has(r.id) ||
    items.has(r.id) ||
    loans.has(r.id) ||
    scans.has(r.id) ||
    [r.placeId, r.fromPlaceId, r.toPlaceId, r.parentId].some((x) => hidden.has(x as string)) ||
    items.has(r.itemId as string) ||
    loans.has(r.loanId as string) ||
    scans.has(r.scanId as string);
  for (const key of Object.keys(rows)) {
    const gone = rows[key]!.filter(bad);
    if (!gone.length) continue;
    rows[key] = rows[key]!.filter((r) => !bad(r));
    (removed[key] ??= []).push(...gone.map((r) => r.id));
  }
}

const upsert = (db: Db, table: SQLiteTable, rows: Row[]) => {
  const columns = getTableColumns(table);
  const set = Object.fromEntries(
    Object.entries(columns)
      .filter(([key]) => key !== 'id')
      .map(([key, c]) => [key, sql.raw(`excluded."${c.name}"`)]),
  );
  const size = Math.max(1, Math.floor(900 / Object.keys(columns).length));
  for (let i = 0; i < rows.length; i += size) {
    db.insert(table)
      .values(rows.slice(i, i + size))
      .onConflictDoUpdate({ target: (table as typeof s.items).id, set })
      .run();
  }
};
/** Removes every trace of a workspace from a phone. */ // MEM-2
export function clearWorkspace(db: Db, id: string) {
  for (const table of Object.values(s.workspaceTables))
    db.delete(table)
      .where(eq((table as typeof s.items).workspaceId, id))
      .run();
  db.delete(s.conflicts).where(eq(s.conflicts.workspaceId, id)).run();
}
/** Writes a reply from the server into the phone's copy, in one step. */
export function applyChanges(db: Db, pull: Pull) {
  db.transaction((tx) => {
    const d = tx as unknown as Db;
    for (const { id } of d.select({ id: s.workspaces.id }).from(s.workspaces).all()) {
      if (pull.mine.includes(id)) continue;
      clearWorkspace(d, id);
      d.delete(s.workspaces).where(eq(s.workspaces.id, id)).run();
      d.delete(s.transfers)
        .where(
          or(
            and(eq(s.transfers.sourceId, id), sql`${s.transfers.destId} NOT IN (SELECT id FROM workspaces)`),
            and(eq(s.transfers.destId, id), sql`${s.transfers.sourceId} NOT IN (SELECT id FROM workspaces)`),
          ),
        )
        .run();
    }
    for (const w of pull.workspaces) {
      if (w.reset) clearWorkspace(d, w.id);
      for (const [key, ids] of Object.entries(w.removed)) {
        const table = synced[key] as typeof s.items | undefined;
        // It may have moved to another of this person's workspaces, whose copy must stay.
        if (table)
          for (let i = 0; i < ids.length; i += 400)
            d.delete(table)
              .where(and(inArray(table.id, ids.slice(i, i + 400)), eq(table.workspaceId, w.id)))
              .run();
      }
    }
    for (const w of pull.workspaces)
      for (const [key, rows] of Object.entries(w.rows)) if (rows.length && synced[key]) upsert(d, synced[key], rows);
    for (const [key, rows] of Object.entries(pull.me.rows)) if (rows.length && synced[key]) upsert(d, synced[key], rows);
  });
}

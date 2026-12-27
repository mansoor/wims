import { and, eq, inArray, isNotNull, isNull, lt, notInArray, or, sql } from 'drizzle-orm';
import { LIMITS, Tree } from '@wims/core';
import { newId } from './auth';
import type { ServerDb } from './db';
import type { Deps } from './deps';
import * as s from './schema';

const DAY = 86_400_000;

/** Removes what has been deleted for 30 days, and history past its period. */ // ITM-9, WS-6, AUD-8
export function purge(db: ServerDb, historyMonths: number, now = Date.now()) {
  const old = now - LIMITS.restoreDays * DAY;
  db.transaction((tx) => {
    const gone = tx
      .select({ id: s.workspaces.id })
      .from(s.workspaces)
      .where(lt(s.workspaces.deletedAt, old))
      .all()
      .map((w) => w.id);
    for (const id of gone) {
      for (const table of Object.values(s.workspaceTables))
        tx.delete(table)
          .where(eq((table as typeof s.items).workspaceId, id))
          .run();
      tx.delete(s.tombstones).where(eq(s.tombstones.workspaceId, id)).run();
      tx.delete(s.conflicts).where(eq(s.conflicts.workspaceId, id)).run();
      tx.delete(s.workspaces).where(eq(s.workspaces.id, id)).run();
    }
    // What happened in a private place must not come to light when the place itself is gone. (LOC-8)
    for (const { id } of tx.selectDistinct({ id: s.places.workspaceId }).from(s.places).where(eq(s.places.private, true)).all()) {
      const all = tx.select().from(s.places).where(eq(s.places.workspaceId, id)).all();
      const tree = new Tree(all);
      const secret = (place: string | null) => tree.chain(place).some((p) => p.private);
      const goingPlaces = all.filter((p) => p.deletedAt && p.deletedAt < old && secret(p.id)).map((p) => p.id);
      const goingItems = tx
        .select()
        .from(s.items)
        .where(and(eq(s.items.workspaceId, id), lt(s.items.deletedAt, old)))
        .all()
        .filter((i) => secret(i.placeId))
        .map((i) => i.id);
      for (const x of goingItems) tx.delete(s.events).where(eq(s.events.itemId, x)).run();
      for (const x of goingPlaces)
        tx.delete(s.events)
          .where(or(eq(s.events.placeId, x), eq(s.events.fromPlaceId, x), eq(s.events.toPlaceId, x)))
          .run();
    }
    // An item someone lent or borrowed keeps its record, because the loan history names it.
    tx.delete(s.items)
      .where(and(lt(s.items.deletedAt, old), notInArray(s.items.id, tx.select({ id: s.loans.itemId }).from(s.loans))))
      .run();
    tx.delete(s.places).where(lt(s.places.deletedAt, old)).run();
    // Nobody can reach what was said about something that is gone.
    tx.delete(s.comments)
      .where(
        or(
          and(isNotNull(s.comments.itemId), notInArray(s.comments.itemId, tx.select({ id: s.items.id }).from(s.items))),
          and(isNotNull(s.comments.placeId), notInArray(s.comments.placeId, tx.select({ id: s.places.id }).from(s.places))),
        ),
      )
      .run();
    for (const table of [s.photos, s.outlines, s.packingLists, s.packingEntries, s.people, s.comments] as const)
      tx.delete(table).where(lt(table.deletedAt, old)).run();
    const orphans = tx
      .select({ id: s.photos.id })
      .from(s.photos)
      .where(and(eq(s.photos.kind, 'item'), notInArray(s.photos.itemId, tx.select({ id: s.items.id }).from(s.items))))
      .all()
      .map((p) => p.id);
    for (let i = 0; i < orphans.length; i += 500)
      tx.delete(s.photos)
        .where(inArray(s.photos.id, orphans.slice(i, i + 500)))
        .run();
    tx.delete(s.scans)
      .where(and(inArray(s.scans.status, ['accepted', 'discarded']), lt(s.scans.updatedAt, old)))
      .run();
    // Drafts nobody came back to for three months.
    tx.delete(s.scans)
      .where(lt(s.scans.updatedAt, now - 90 * DAY))
      .run();
    if (historyMonths > 0) {
      const from = new Date(now);
      from.setMonth(from.getMonth() - historyMonths);
      tx.delete(s.events).where(lt(s.events.receivedAt, +from)).run();
    }
    tx.delete(s.notices)
      .where(and(isNotNull(s.notices.readAt), lt(s.notices.createdAt, now - 180 * DAY)))
      .run();
    tx.delete(s.session)
      .where(lt(s.session.expiresAt, new Date(now)))
      .run();
    tx.delete(s.oneTimeTokens)
      .where(lt(s.oneTimeTokens.expiresAt, now - 7 * DAY))
      .run();
    tx.delete(s.invitations)
      .where(lt(s.invitations.expiresAt, now - 30 * DAY))
      .run();
    tx.delete(s.appliedOps)
      .where(lt(s.appliedOps.at, now - 180 * DAY))
      .run();
  });
  db.run(sql`PRAGMA optimize`);
}
/** Tells the admins, once a week, when there has been no backup for a month. */
function warnAboutBackups(d: Deps) {
  const first = d.db.select({ at: s.accounts.createdAt }).from(s.accounts).orderBy(s.accounts.createdAt).get()?.at;
  if (!first || !d.backups.tooOld(first)) return;
  for (const a of d.db
    .select()
    .from(s.accounts)
    .where(and(eq(s.accounts.isAdmin, true), eq(s.accounts.disabled, false)))
    .all()) {
    const open = d.db
      .select()
      .from(s.notices)
      .where(and(eq(s.notices.userId, a.userId), eq(s.notices.type, 'backup_old'), isNull(s.notices.readAt)))
      .get();
    if (!open) d.db.insert(s.notices).values({ id: newId(), userId: a.userId, type: 'backup_old', data: {}, createdAt: Date.now() }).run();
  }
}
export function nextNight(hour: number, now = new Date()) {
  const at = new Date(now);
  at.setHours(hour, 0, 0, 0);
  if (at <= now) at.setDate(at.getDate() + 1);
  return +at;
}
export async function nightly(d: Deps) {
  purge(d.db, d.settings.get('historyMonths'));
  d.jobs.tidy(Date.now() - 7 * DAY);
  await d.photos.fillCrops();
  await d.photos.sweep();
  if (d.settings.get('backups').on) await d.backups.create();
  warnAboutBackups(d);
}
/** Keeps exactly one nightly run waiting. */
export function scheduleNightly(d: Deps) {
  const waiting = d.db
    .select()
    .from(s.jobs)
    .where(and(eq(s.jobs.kind, 'nightly'), isNull(s.jobs.doneAt)))
    .get();
  if (!waiting) d.jobs.add('nightly', {}, nextNight(d.config.backupHour));
}

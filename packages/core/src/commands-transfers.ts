import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { type Ctx, command, invalid, notFound } from './engine';
import * as f from './fields';
import { t } from './i18n';
import { quantityOut } from './commands-items';
import { warnIfBorrowed } from './commands-loans';
import { bumpEpoch, recode, siblingNames } from './commands-places';
import { uniqueName } from './naming';
import * as s from './schema';

const chunks = <T>(list: T[], size = 400) =>
  Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, i * size + size));
export const inChunks = <T, R>(list: T[], run: (part: T[]) => R[]): R[] => chunks(list).flatMap(run);

/** Everything that travels: chosen bins and units with all they hold, and loose items not already in one of them. */ // MOV-5
export function gather(ctx: Ctx, sourceId: string, placeIds: string[], itemIds: string[], role: 'viewer' | 'member' = 'member') {
  const tree = ctx.tree(sourceId);
  const roots = [...new Set(placeIds)]
    .map((id) => ctx.placeIn(id, sourceId, role))
    .filter((p, _, all) => !all.some((o) => o.id !== p.id && tree.isInside(p.id, o.id)));
  for (const p of roots)
    if (p.type === 'area' || p.type === 'room') throw invalid(t('A room can’t be sent. Choose a bin, a unit or items.'));
  const branch = roots.flatMap((p) => tree.subtree(p.id));
  if (branch.some((p) => !ctx.canSee(sourceId, p.id))) throw invalid(t('Something in it can’t be moved by you.')); // LOC-8
  const inside = inChunks(
    branch.map((p) => p.id),
    (ids) =>
      ctx.db
        .select()
        .from(s.items)
        .where(and(inArray(s.items.placeId, ids), isNull(s.items.deletedAt)))
        .all(),
  );
  const insideIds = new Set(inside.map((i) => i.id));
  const loose = [...new Set(itemIds)].filter((id) => !insideIds.has(id)).map((id) => ctx.item(id, role));
  if (loose.some((i) => i.workspaceId !== sourceId)) throw notFound();
  return { roots, branch, inside, loose };
}

function copyPerson(ctx: Ctx, personId: string, destId: string): string {
  const p = ctx.db.select().from(s.people).where(eq(s.people.id, personId)).get();
  if (!p) return personId;
  const same = ctx.db
    .select()
    .from(s.people)
    .where(
      and(
        eq(s.people.workspaceId, destId),
        eq(s.people.name, p.name),
        eq(s.people.phone, p.phone),
        eq(s.people.email, p.email),
        isNull(s.people.deletedAt),
      ),
    )
    .get();
  if (same) return same.id;
  const id = ctx.id(`person.${personId}`);
  ctx.db.insert(s.people).values({ id, workspaceId: destId, name: p.name, phone: p.phone, email: p.email }).run();
  return id;
}

/** Hands everything over to the destination in one transaction. */ // MOV-4, MOV-6
function complete(ctx: Ctx, transfer: s.Transfer, placeId: string | null) {
  const entries = ctx.db.select().from(s.transferEntries).where(eq(s.transferEntries.transferId, transfer.id)).all();
  const { sourceId, destId } = transfer;
  const sourceTree = ctx.tree(sourceId);
  const roots = entries
    .filter((e) => e.kind === 'place')
    .map((e) => sourceTree.get(e.targetId))
    .filter((p) => !!p);
  const branch = roots.flatMap((p) => sourceTree.subtree(p.id));
  const branchIds = branch.map((p) => p.id);
  const looseIds = entries.filter((e) => e.kind === 'item').map((e) => e.targetId);
  const inside = inChunks(branchIds, (ids) => ctx.db.select().from(s.items).where(inArray(s.items.placeId, ids)).all());
  const loose = inChunks(looseIds, (ids) =>
    ctx.db
      .select()
      .from(s.items)
      .where(and(inArray(s.items.id, ids), isNull(s.items.deletedAt)))
      .all(),
  );
  const itemIds = [...inside, ...loose].map((i) => i.id);
  const fromPaths = new Map([
    ...roots.map((p) => [p.id, sourceTree.path(p.parentId)] as const),
    ...loose.map((i) => [i.id, sourceTree.path(i.placeId)] as const),
  ]);
  const to = { workspaceId: destId };
  const names = { from: workspaceName(ctx, sourceId), to: workspaceName(ctx, destId) };

  for (const ids of chunks(branchIds)) {
    ctx.db
      .update(s.places)
      .set({ ...to, transferId: null })
      .where(inArray(s.places.id, ids))
      .run();
    ctx.db.update(s.photos).set(to).where(inArray(s.photos.placeId, ids)).run();
    ctx.db.update(s.outlines).set(to).where(inArray(s.outlines.placeId, ids)).run();
    ctx.db.update(s.comments).set(to).where(inArray(s.comments.placeId, ids)).run(); // MEM-7
    ctx.db
      .update(s.events)
      .set(to)
      .where(and(inArray(s.events.placeId, ids), isNull(s.events.itemId)))
      .run();
  }
  ctx.placesChanged(sourceId);
  ctx.placesChanged(destId);
  for (const root of roots) {
    const name = uniqueName(root.name, siblingNames(ctx, destId, placeId, root.id));
    ctx.db
      .update(s.places)
      .set({ parentId: placeId, name, wall: '', side: '', landmark: '', sort: ctx.at % 1e9 })
      .where(eq(s.places.id, root.id))
      .run();
    ctx.db
      .update(s.outlines)
      .set({ deletedAt: ctx.now })
      .where(and(eq(s.outlines.placeId, root.id), isNull(s.outlines.deletedAt)))
      .run();
    ctx.placesChanged(destId);
  }
  recode(ctx, destId, branch, new Set());
  const destMembers = new Set(ctx.membersOf(destId).map((m) => m.userId));
  for (const p of branch)
    if (p.private)
      ctx.db
        .update(s.places)
        .set({ allowedUserIds: p.allowedUserIds.filter((u) => destMembers.has(u)) })
        .where(eq(s.places.id, p.id))
        .run();
  if (branch.some((p) => p.private)) bumpEpoch(ctx, destId);

  for (const ids of chunks(itemIds)) {
    ctx.db
      .update(s.items)
      .set({ ...to, transferId: null, scanId: null })
      .where(inArray(s.items.id, ids))
      .run();
    ctx.db.update(s.photos).set(to).where(inArray(s.photos.itemId, ids)).run();
    ctx.db.update(s.events).set(to).where(inArray(s.events.itemId, ids)).run();
    ctx.db.update(s.comments).set(to).where(inArray(s.comments.itemId, ids)).run(); // MEM-7
    ctx.db.update(s.packingEntries).set({ deletedAt: ctx.now }).where(inArray(s.packingEntries.itemId, ids)).run();
    const loans = ctx.db.select().from(s.loans).where(inArray(s.loans.itemId, ids)).all();
    for (const loan of loans)
      ctx.db
        .update(s.loans)
        .set({ ...to, personId: copyPerson(ctx, loan.personId, destId), fromPlaceId: null })
        .where(eq(s.loans.id, loan.id))
        .run();
    if (loans.length)
      ctx.db
        .update(s.photos)
        .set(to)
        .where(
          inArray(
            s.photos.loanId,
            loans.map((l) => l.id),
          ),
        )
        .run();
  }
  for (const ids of chunks(loose.map((i) => i.id)))
    ctx.db
      .update(s.items)
      .set({ placeId, inUseBy: null, inUseSince: null, missingBy: null, missingSince: null })
      .where(inArray(s.items.id, ids))
      .run();
  const path = ctx.tree(destId).path(placeId) || t('Unsorted');
  const log = (id: string, kind: 'item' | 'place', name: string, fromPlaceId: string | null) =>
    ctx.log(
      {
        ...to,
        ...(kind === 'item' ? { itemId: id, placeId } : { placeId: id }),
        type: 'arrived',
        fromPlaceId,
        toPlaceId: placeId,
        data: { name, from: [names.from, fromPaths.get(id)].filter(Boolean).join(' › '), to: `${names.to} › ${path}` },
      },
      `arrived.${id}`,
    );
  for (const p of roots) log(p.id, 'place', p.name, p.parentId);
  for (const i of loose) log(i.id, 'item', i.name, i.placeId);
  ctx.db
    .update(s.transfers)
    .set({ status: 'arrived', destPlaceId: placeId, closedAt: ctx.at, closedBy: ctx.userId })
    .where(eq(s.transfers.id, transfer.id))
    .run();
}
export const workspaceName = (ctx: Ctx, id: string) => ctx.db.select().from(s.workspaces).where(eq(s.workspaces.id, id)).get()?.name ?? '';

function theTransfer(ctx: Ctx, id: string, side: 'source' | 'dest') {
  const transfer = ctx.db.select().from(s.transfers).where(eq(s.transfers.id, id)).get();
  if (!transfer) throw (ctx.ownRecordsOnly(), notFound());
  ctx.need(side === 'source' ? transfer.sourceId : transfer.destId, 'member');
  if (transfer.status !== 'in_transit')
    throw invalid(transfer.status === 'arrived' ? t('It has already arrived.') : t('It was already canceled.'));
  return transfer;
}

export const transferCommands = {
  'transfer.create': command({
    role: 'member',
    route: 'POST /transfers',
    args: z.object({
      id: f.id,
      sourceId: f.id,
      destId: f.id,
      placeIds: z.array(f.id).max(200).default([]),
      items: z
        .array(z.object({ id: f.id, quantity: f.quantity.optional() }))
        .max(1000)
        .default([]),
      destPlaceId: f.id.nullable().default(null),
      mode: z.enum(['transit', 'now']),
      returnOn: f.day.nullable().default(null),
      temporary: z.boolean().default(false),
      /** The earlier temporary transfer that this one brings back. */
      returnOf: f.id.optional(),
      confirmBorrowed: z.boolean().default(false),
    }),
    run(ctx, a) {
      ctx.need(a.sourceId, 'member');
      ctx.need(a.destId, 'member'); // MOV-2
      if (a.sourceId === a.destId) throw invalid(t('Choose a different workspace.'));
      if (a.destPlaceId) ctx.placeIn(a.destPlaceId, a.destId, 'member');
      const parts = new Map(a.items.map((i) => [i.id, i.quantity]));
      const { roots, branch, inside, loose } = gather(ctx, a.sourceId, a.placeIds, [...parts.keys()]);
      if (!roots.length && !loose.length) throw invalid(t('Choose something to send.'));
      if (branch.some((p) => p.transferId) || [...inside, ...loose].some((i) => i.transferId))
        throw invalid(t('Some of it is already on its way.'));
      warnIfBorrowed(ctx, [...inside, ...loose], a.confirmBorrowed);

      const entries: Omit<typeof s.transferEntries.$inferInsert, 'id' | 'transferId'>[] = roots.map((p) => ({
        kind: 'place',
        targetId: p.id,
        originalPlaceId: p.parentId,
      }));
      const sent: { id: string; name: string }[] = [];
      for (const item of loose) {
        const part = parts.get(item.id);
        if (part !== undefined && part > item.quantity) throw invalid(t('There are only {n}.', { n: item.quantity }));
        if (part === undefined || part === item.quantity) {
          entries.push({ kind: 'item', targetId: item.id, originalPlaceId: item.placeId });
          sent.push(item);
          continue;
        }
        if (part > item.quantity - quantityOut(ctx, item.id))
          throw invalid(t('Some of them are lent out, so only {n} can go.', { n: item.quantity - quantityOut(ctx, item.id) }));
        sent.push({ id: splitItem(ctx, item, part), name: item.name });
        entries.push({ kind: 'item', targetId: sent[sent.length - 1]!.id, originalPlaceId: item.placeId, splitFromId: item.id });
      }
      const first = roots[0]?.name ?? sent[0]!.name;
      const more = roots.length + sent.length - 1;
      // Everyone in both workspaces sees the title, so it says nothing about private places. (LOC-8)
      const secret =
        branch.some((p) => p.private) ||
        [...roots.map((p) => p.id), ...loose.map((i) => i.placeId)].some((id) =>
          ctx
            .tree(a.sourceId)
            .chain(id)
            .some((p) => p.private),
        );
      const transfer = ctx.db
        .insert(s.transfers)
        .values({
          id: a.id,
          sourceId: a.sourceId,
          destId: a.destId,
          destPlaceId: a.destPlaceId,
          status: 'in_transit',
          temporary: a.temporary,
          returnOn: a.temporary ? a.returnOn : null,
          summary: {
            title: secret ? t('Private things') : more ? t('{first} and {more} more', { first, more }) : first,
            itemCount: inside.length + sent.length,
            names: secret ? [] : [...roots.map((p) => p.name), ...sent.map((i) => i.name), ...inside.map((i) => i.name)].slice(0, 30),
            ...(roots.length === 1 && !sent.length && !secret ? { code: roots[0]!.code } : {}),
          },
          createdBy: ctx.userId,
          createdAt: ctx.at,
        })
        .returning()
        .get();
      for (const e of entries)
        ctx.db
          .insert(s.transferEntries)
          .values({ id: ctx.id(`t.${e.targetId}`), transferId: a.id, ...e })
          .run();
      if (a.returnOf)
        ctx.db
          .update(s.transfers)
          .set({ temporary: false })
          .where(and(eq(s.transfers.id, a.returnOf), or(eq(s.transfers.sourceId, a.destId), eq(s.transfers.destId, a.sourceId))))
          .run();
      const to = workspaceName(ctx, a.destId);
      for (const p of roots)
        ctx.log(
          { workspaceId: a.sourceId, placeId: p.id, type: 'sent', data: { name: p.name, from: ctx.tree(a.sourceId).path(p.parentId), to } },
          `sent.${p.id}`,
        );
      const cameFrom = new Map(entries.map((e) => [e.targetId, e.originalPlaceId]));
      for (const i of sent)
        ctx.log(
          { workspaceId: a.sourceId, itemId: i.id, fromPlaceId: cameFrom.get(i.id), type: 'sent', data: { name: i.name, to } },
          `sent.${i.id}`,
        );
      if (a.mode === 'now') complete(ctx, transfer, a.destPlaceId);
      else {
        for (const ids of chunks(branch.map((p) => p.id)))
          ctx.db.update(s.places).set({ transferId: a.id }).where(inArray(s.places.id, ids)).run();
        for (const ids of chunks([...inside, ...sent].map((i) => i.id)))
          ctx.db.update(s.items).set({ transferId: a.id }).where(inArray(s.items.id, ids)).run();
      }
      for (const m of ctx.membersOf(a.destId)) {
        if (m.userId !== ctx.userId)
          ctx.notify(
            m.userId,
            {
              type: a.mode === 'now' ? 'transfer_arrived' : 'transfer_arriving',
              workspaceId: a.destId,
              data: { transferId: a.id, itemName: transfer.summary.title, workspace: to, fromName: ctx.userName(ctx.userId) },
            },
            'transfer',
          );
      }
      return { id: a.id, itemCount: transfer.summary.itemCount };
    },
  }),

  'transfer.arrive': command({
    role: 'member',
    route: 'POST /transfers/:id/arrive',
    args: z.object({ id: f.id, placeId: f.id.nullable().default(null) }),
    run(ctx, a) {
      const transfer = theTransfer(ctx, a.id, 'dest');
      if (a.placeId) ctx.placeIn(a.placeId, transfer.destId, 'member');
      complete(ctx, transfer, a.placeId);
      if (transfer.createdBy !== ctx.userId)
        ctx.notify(
          transfer.createdBy,
          {
            type: 'transfer_arrived',
            workspaceId: null,
            data: {
              transferId: a.id,
              itemName: transfer.summary.title,
              workspace: workspaceName(ctx, transfer.destId),
              fromName: ctx.userName(ctx.userId),
            },
          },
          'arrived',
        );
      return { ok: true };
    },
  }),

  'transfer.cancel': command({
    role: 'member',
    route: 'POST /transfers/:id/cancel',
    args: z.object({ id: f.id }),
    run(ctx, a) {
      const transfer = theTransfer(ctx, a.id, 'source'); // MOV-9
      ctx.db.update(s.items).set({ transferId: null }).where(eq(s.items.transferId, a.id)).run();
      ctx.db.update(s.places).set({ transferId: null }).where(eq(s.places.transferId, a.id)).run();
      ctx.placesChanged(transfer.sourceId);
      for (const e of ctx.db.select().from(s.transferEntries).where(eq(s.transferEntries.transferId, a.id)).all()) {
        const item = e.kind === 'item' ? ctx.db.select().from(s.items).where(eq(s.items.id, e.targetId)).get() : null;
        const whole = e.splitFromId
          ? ctx.db
              .select()
              .from(s.items)
              .where(and(eq(s.items.id, e.splitFromId), isNull(s.items.deletedAt)))
              .get()
          : null;
        if (item && whole && whole.workspaceId === item.workspaceId && !whole.transferId) {
          ctx.db
            .update(s.items)
            .set({ quantity: whole.quantity + item.quantity })
            .where(eq(s.items.id, whole.id))
            .run();
          ctx.db.delete(s.items).where(eq(s.items.id, item.id)).run();
          ctx.db.delete(s.photos).where(eq(s.photos.itemId, item.id)).run();
        }
        const target = whole ?? item;
        ctx.log(
          {
            workspaceId: transfer.sourceId,
            ...(e.kind === 'place' ? { placeId: e.targetId } : { itemId: target?.id ?? e.targetId }),
            type: 'send_canceled',
            data: { name: target?.name ?? transfer.summary.title },
          },
          `canceled.${e.targetId}`,
        );
      }
      ctx.db.update(s.transfers).set({ status: 'canceled', closedAt: ctx.at, closedBy: ctx.userId }).where(eq(s.transfers.id, a.id)).run();
      return { ok: true };
    },
  }),
};

/** Makes a second record for part of a quantity, with the same pictures and past. */ // MOV-7
export function splitItem(ctx: Ctx, item: s.Item, quantity: number): string {
  const id = ctx.id(`split.${item.id}`);
  const { rev: _rev, ...copy } = item;
  ctx.db
    .insert(s.items)
    .values({ ...copy, id, quantity, inUseBy: null, inUseSince: null })
    .run();
  ctx.db
    .update(s.items)
    .set({ quantity: item.quantity - quantity })
    .where(eq(s.items.id, item.id))
    .run();
  for (const p of ctx.db
    .select()
    .from(s.photos)
    .where(and(eq(s.photos.itemId, item.id), isNull(s.photos.deletedAt)))
    .all()) {
    const { rev: _r, ...photo } = p;
    ctx.db
      .insert(s.photos)
      .values({ ...photo, id: ctx.id(`splitphoto.${p.id}`), itemId: id })
      .run();
  }
  for (const e of ctx.db.select().from(s.events).where(eq(s.events.itemId, item.id)).all()) {
    const { rev: _r, ...event } = e;
    ctx.db
      .insert(s.events)
      .values({ ...event, id: ctx.id(`splitevent.${e.id}`), itemId: id })
      .run();
  }
  return id;
}

import { and, desc, eq, gte, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { type Ctx, command, invalid, mergeEdit, notFound } from './engine';
import * as f from './fields';
import { t } from './i18n';
import { recordConflict, reparent } from './commands-places';
import * as s from './schema';

const LOOK_AGAIN_MS = 10 * 60_000;

export function openLoans(ctx: Ctx, itemId: string) {
  return ctx.db
    .select()
    .from(s.loans)
    .where(and(eq(s.loans.itemId, itemId), isNull(s.loans.closedAt), isNull(s.loans.deletedAt)))
    .all();
}
export const quantityOut = (ctx: Ctx, itemId: string) =>
  openLoans(ctx, itemId)
    .filter((l) => l.direction === 'lent')
    .reduce((n, l) => n + l.quantity - l.returnedQuantity, 0);

/** Puts items in a place and writes down the move. Finding something again also ends "missing" and "in use". */ // MOV-10
export function placeItem(ctx: Ctx, item: s.Item, placeId: string | null) {
  const tree = ctx.tree(item.workspaceId);
  ctx.db
    .update(s.items)
    .set({ placeId, inUseBy: null, inUseSince: null, missingBy: null, missingSince: null })
    .where(eq(s.items.id, item.id))
    .run();
  ctx.log(
    {
      workspaceId: item.workspaceId,
      itemId: item.id,
      placeId,
      type: 'moved',
      fromPlaceId: item.placeId,
      toPlaceId: placeId,
      data: { name: item.name, from: tree.path(item.placeId) || t('Unsorted'), to: tree.path(placeId) || t('Unsorted') },
    },
    `moved.${item.id}`,
  );
  if (item.missingSince) tellReporters(ctx, item, placeId);
}
/** Tells everyone who reported it missing where it turned up. */ // AUD-11
function tellReporters(ctx: Ctx, item: s.Item, placeId: string | null) {
  const members = new Set(ctx.membersOf(item.workspaceId).map((m) => m.userId));
  const place = ctx.tree(item.workspaceId).path(placeId);
  const events = ctx.db.select().from(s.events).where(eq(s.events.itemId, item.id)).orderBy(desc(s.events.at)).limit(300).all();
  const people = new Set<string>();
  for (const e of events) {
    if (e.type === 'found' && e.at < (item.missingSince ?? 0)) break;
    if (e.type === 'missing' || e.type === 'not_here') people.add(e.actorId);
  }
  if (item.missingBy) people.add(item.missingBy);
  people.delete(ctx.userId);
  for (const userId of people) {
    if (!members.has(userId)) continue;
    ctx.notify(
      userId,
      {
        type: 'item_found',
        workspaceId: item.workspaceId,
        data: {
          itemId: item.id,
          itemName: item.name,
          place: ctx.canSee(item.workspaceId, placeId, userId) ? place || t('Unsorted') : t('a private place'), // LOC-8
          fromUserId: ctx.userId,
          fromName: ctx.userName(ctx.userId),
        },
      },
      `found.${item.id}`,
    );
  }
}
const movable = (item: s.Item) => {
  if (item.transferId) throw invalid(t('{item} is on its way to another property.', { item: item.name }));
};

export const itemCommands = {
  'item.add': command({
    role: 'member',
    route: 'POST /workspaces/:workspaceId/items',
    args: z.object({
      id: f.id,
      workspaceId: f.id,
      placeId: f.id.nullable().default(null),
      name: f.name,
      ...f.optional(f.itemFields),
      /** Everyday words that also find it. They come from AI and are not shown. */ // FND-8
      keywords: z.string().max(400).optional(),
    }),
    run(ctx, a) {
      ctx.need(a.workspaceId, 'member');
      if (a.placeId) ctx.placeIn(a.placeId, a.workspaceId, 'member');
      if (ctx.db.select().from(s.items).where(eq(s.items.id, a.id)).get()) throw invalid(t('That was already added.'));
      const item = ctx.db
        .insert(s.items)
        .values({ ...a, createdBy: ctx.userId, createdAt: ctx.at })
        .returning()
        .get();
      ctx.log({
        workspaceId: a.workspaceId,
        itemId: a.id,
        placeId: a.placeId,
        type: 'added',
        data: { name: a.name, to: ctx.tree(a.workspaceId).path(a.placeId) || t('Unsorted') },
      });
      return item;
    },
  }),

  'item.edit': command({
    role: 'member',
    route: 'PATCH /items/:id',
    args: z.object({ id: f.id, ...f.optional({ name: f.name, ...f.itemFields }) }),
    run(ctx, { id, ...patch }) {
      const item = ctx.item(id, 'member');
      if (patch.quantity !== undefined && patch.quantity < quantityOut(ctx, id)) throw invalid(t('More than that are lent out right now.'));
      const edit = mergeEdit(item, patch as Partial<s.Item>, ctx.at);
      if (edit.changed) ctx.db.update(s.items).set(edit.set).where(eq(s.items.id, id)).run();
      if (edit.noted)
        ctx.log({
          workspaceId: item.workspaceId,
          itemId: id,
          placeId: item.placeId,
          type: 'edited',
          data: { name: item.name, changes: edit.changes },
        });
      return { ...item, ...edit.set };
    },
  }),

  'item.move': command({
    role: 'member',
    route: 'POST /items/move',
    args: z.object({
      ids: z.array(f.id).min(1).max(1000),
      placeId: f.id.nullable(),
      /** Where each item was when the person decided. A different answer now means someone else moved it. */
      from: z.record(z.string(), f.id.nullable()).optional(),
      force: z.boolean().default(false),
    }),
    run(ctx, a) {
      const conflicts: string[] = [];
      let moved = 0;
      for (const id of new Set(a.ids)) {
        const item = ctx.item(id, 'member');
        movable(item);
        if (a.placeId) ctx.placeIn(a.placeId, item.workspaceId, 'member');
        const expected = a.from?.[id];
        if (!a.force && expected !== undefined && expected !== item.placeId && item.placeId !== a.placeId) {
          recordConflict(ctx, { workspaceId: item.workspaceId, kind: 'item', targetId: id, mine: a.placeId, theirs: item.placeId });
          conflicts.push(id);
          continue;
        }
        if (item.placeId === a.placeId && !item.missingSince && !item.inUseBy) continue;
        placeItem(ctx, item, a.placeId);
        moved++;
      }
      return { moved, conflicts };
    },
  }),

  'item.tag': command({
    role: 'member',
    route: 'POST /items/tag',
    args: z.object({ ids: z.array(f.id).min(1).max(1000), tags: f.tags.min(1) }),
    run(ctx, a) {
      for (const id of new Set(a.ids)) {
        const item = ctx.item(id, 'member');
        const tags = [...new Set([...item.tags, ...a.tags])].slice(0, 30);
        const edit = mergeEdit(item, { tags }, ctx.at);
        if (!edit.changed) continue;
        ctx.db.update(s.items).set(edit.set).where(eq(s.items.id, id)).run();
        ctx.log(
          {
            workspaceId: item.workspaceId,
            itemId: id,
            placeId: item.placeId,
            type: 'edited',
            data: { name: item.name, changes: edit.changes },
          },
          `edited.${id}`,
        );
      }
      return { ok: true };
    },
  }),

  'item.delete': command({
    role: 'member',
    route: 'POST /items/delete',
    args: z.object({ ids: z.array(f.id).min(1).max(1000) }),
    run(ctx, a) {
      for (const id of new Set(a.ids)) {
        const item = ctx.item(id, 'member');
        movable(item);
        if (openLoans(ctx, id).length) throw invalid(t('{item} has an open loan. Close the loan first.', { item: item.name }));
        ctx.db.update(s.items).set({ deletedAt: ctx.now }).where(eq(s.items.id, id)).run();
        ctx.log(
          { workspaceId: item.workspaceId, itemId: id, placeId: item.placeId, type: 'deleted', data: { name: item.name } },
          `deleted.${id}`,
        );
      }
      return { ok: true };
    },
  }),

  'item.restore': command({
    role: 'member',
    route: 'POST /items/:id/restore',
    args: z.object({ id: f.id }),
    run(ctx, { id }) {
      const item = ctx.item(id, 'member', true);
      if (!item.deletedAt) return { ok: true };
      if (item.ownership === 'borrowed') throw invalid(t('It was given back, so it can’t be restored.'));
      const placeId = ctx.tree(item.workspaceId).get(item.placeId) ? item.placeId : null;
      ctx.db.update(s.items).set({ deletedAt: null, placeId, transferId: null }).where(eq(s.items.id, id)).run();
      ctx.log({ workspaceId: item.workspaceId, itemId: id, placeId, type: 'restored', data: { name: item.name } });
      return { ok: true };
    },
  }),

  /** Looked for, found, took, put back, not here, missing. */ // AUD-1, AUD-4, FND-7
  'item.event': command({
    role: 'viewer',
    route: 'POST /items/:id/events',
    args: z.object({ id: f.id, type: z.enum(['looked', 'found', 'took', 'put_back', 'not_here', 'missing']), note: f.note.optional() }),
    run(ctx, a) {
      const item = ctx.item(a.id, a.type === 'looked' ? 'viewer' : 'member');
      const at = { workspaceId: item.workspaceId, itemId: item.id, placeId: item.placeId, type: a.type } as const;
      const data: s.EventData = { name: item.name, ...(a.note ? { note: a.note } : {}) };
      if (a.type === 'looked') {
        const again = ctx.db
          .select({ id: s.events.id })
          .from(s.events)
          .where(
            and(
              eq(s.events.itemId, a.id),
              eq(s.events.actorId, ctx.userId),
              eq(s.events.type, 'looked'),
              gte(s.events.at, ctx.at - LOOK_AGAIN_MS),
            ),
          )
          .all();
        if (again.length) return { ok: true };
      }
      if (a.type === 'put_back' && item.inUseSince) data.note ??= String(ctx.at - item.inUseSince);
      const set: Partial<s.Item> =
        a.type === 'found'
          ? { missingBy: null, missingSince: null, inUseBy: null, inUseSince: null }
          : a.type === 'took'
            ? { inUseBy: ctx.userId, inUseSince: ctx.at, missingBy: null, missingSince: null }
            : a.type === 'put_back'
              ? { inUseBy: null, inUseSince: null, missingBy: null, missingSince: null }
              : a.type === 'missing'
                ? { missingBy: ctx.userId, missingSince: ctx.at }
                : {};
      if (Object.keys(set).length) ctx.db.update(s.items).set(set).where(eq(s.items.id, a.id)).run();
      ctx.log({ ...at, data: { ...data, to: ctx.tree(item.workspaceId).path(item.placeId) } });
      if (item.missingSince && (a.type === 'found' || a.type === 'put_back'))
        tellReporters(ctx, item, ctx.tree(item.workspaceId).path(item.placeId));
      return { ok: true };
    },
  }),

  'place.looked': command({
    role: 'viewer',
    route: 'POST /places/:id/looked',
    args: z.object({ id: f.id }),
    run(ctx, { id }) {
      const place = ctx.place(id, 'viewer');
      const again = ctx.db
        .select({ id: s.events.id })
        .from(s.events)
        .where(
          and(
            eq(s.events.placeId, id),
            isNull(s.events.itemId),
            eq(s.events.actorId, ctx.userId),
            eq(s.events.type, 'looked'),
            gte(s.events.at, ctx.at - LOOK_AGAIN_MS),
          ),
        )
        .all();
      if (!again.length) ctx.log({ workspaceId: place.workspaceId, placeId: id, type: 'looked', data: { name: place.name } });
      return { ok: true };
    },
  }),

  /** "Do you have this?" */ // AUD-10
  'ask.send': command({
    role: 'member',
    route: 'POST /items/:itemId/ask',
    args: z.object({ itemId: f.id, userId: f.id }),
    run(ctx, a) {
      const item = ctx.item(a.itemId, 'member');
      if (!ctx.membersOf(item.workspaceId).some((m) => m.userId === a.userId) || a.userId === ctx.userId)
        throw invalid(t('That person isn’t in this workspace.'));
      if (!ctx.canSee(item.workspaceId, item.placeId, a.userId)) throw invalid(t('It is in a private place that they can’t see.')); // LOC-8
      const waiting = ctx.db
        .select()
        .from(s.notices)
        .where(and(eq(s.notices.userId, a.userId), eq(s.notices.type, 'ask'), isNull(s.notices.reply)))
        .all();
      if (waiting.some((n) => n.data.itemId === a.itemId && n.data.fromUserId === ctx.userId)) return { ok: true };
      ctx.notify(
        a.userId,
        {
          type: 'ask',
          workspaceId: item.workspaceId,
          data: { itemId: item.id, itemName: item.name, fromUserId: ctx.userId, fromName: ctx.userName(ctx.userId) },
        },
        'ask',
      );
      return { ok: true };
    },
  }),
  'ask.reply': command({
    role: 'user',
    route: 'POST /notices/:id/reply',
    args: z.object({ id: f.id, answer: z.enum(['yes', 'no']) }),
    run(ctx, a) {
      ctx.ownRecordsOnly();
      const notice = ctx.db
        .select()
        .from(s.notices)
        .where(and(eq(s.notices.id, a.id), eq(s.notices.userId, ctx.userId)))
        .get();
      if (!notice || notice.type !== 'ask') throw notFound();
      if (notice.reply) return { ok: true };
      ctx.db.update(s.notices).set({ reply: a.answer, readAt: ctx.now }).where(eq(s.notices.id, a.id)).run();
      const { itemId, fromUserId, itemName } = notice.data;
      const item = itemId
        ? ctx.db
            .select()
            .from(s.items)
            .where(and(eq(s.items.id, itemId), isNull(s.items.deletedAt)))
            .get()
        : undefined;
      if (item && a.answer === 'yes' && ctx.roleIn(item.workspaceId) && ctx.canSee(item.workspaceId, item.placeId)) {
        ctx.db
          .update(s.items)
          .set({ inUseBy: ctx.userId, inUseSince: ctx.at, missingBy: null, missingSince: null })
          .where(eq(s.items.id, item.id))
          .run();
        ctx.log({ workspaceId: item.workspaceId, itemId: item.id, placeId: item.placeId, type: 'took', data: { name: item.name } });
      }
      if (fromUserId)
        ctx.notify(
          fromUserId,
          {
            type: 'ask_reply',
            workspaceId: notice.workspaceId,
            data: { itemId, itemName, answer: a.answer, fromUserId: ctx.userId, fromName: ctx.userName(ctx.userId) },
          },
          'reply',
        );
      return { ok: true };
    },
  }),
  'notice.read': command({
    role: 'user',
    route: 'POST /notices/read',
    args: z.object({ ids: z.array(f.id).max(500) }),
    run(ctx, a) {
      ctx.ownRecordsOnly();
      if (a.ids.length)
        ctx.db
          .update(s.notices)
          .set({ readAt: ctx.now })
          .where(and(inArray(s.notices.id, a.ids), eq(s.notices.userId, ctx.userId), isNull(s.notices.readAt)))
          .run();
      return { ok: true };
    },
  }),

  'conflict.resolve': command({
    role: 'user',
    route: 'POST /conflicts/:id/resolve',
    args: z.object({ id: f.id, keep: z.enum(['mine', 'theirs']) }),
    run(ctx, a) {
      ctx.ownRecordsOnly();
      const c = ctx.db
        .select()
        .from(s.conflicts)
        .where(and(eq(s.conflicts.id, a.id), eq(s.conflicts.userId, ctx.userId)))
        .get();
      if (!c) throw notFound();
      if (c.resolvedAt) return { ok: true };
      if (a.keep === 'mine') {
        const target = c.minePlaceId;
        if (c.kind === 'item') {
          const item = ctx.item(c.targetId, 'member');
          movable(item);
          if (target) ctx.placeIn(target, item.workspaceId, 'member');
          if (item.placeId !== target) placeItem(ctx, item, target);
        } else {
          const place = ctx.place(c.targetId, 'member');
          if (place.transferId) throw invalid(t('It’s on its way to another property.'));
          if (target) ctx.placeIn(target, place.workspaceId, 'member');
          const from = ctx.tree(place.workspaceId).path(place.parentId);
          if (place.parentId !== target) {
            reparent(ctx, place, target);
            ctx.log({
              workspaceId: place.workspaceId,
              placeId: place.id,
              type: 'moved',
              fromPlaceId: place.parentId,
              toPlaceId: target,
              data: { name: place.name, from, to: ctx.tree(place.workspaceId).path(target) },
            });
          }
        }
      }
      ctx.db.update(s.conflicts).set({ resolvedAt: ctx.now }).where(eq(s.conflicts.id, a.id)).run();
      return { ok: true };
    },
  }),

  'packing.create': command({
    role: 'member',
    route: 'POST /workspaces/:workspaceId/packing-lists',
    args: z.object({ id: f.id, workspaceId: f.id, name: f.name }),
    run(ctx, a) {
      ctx.need(a.workspaceId, 'member');
      ctx.db
        .insert(s.packingLists)
        .values({ ...a, createdBy: ctx.userId, createdAt: ctx.at })
        .run();
      return { id: a.id };
    },
  }),
  'packing.add': command({
    role: 'member',
    route: 'POST /packing-lists/:listId/items',
    args: z.object({ listId: f.id, itemIds: z.array(f.id).min(1).max(500) }),
    run(ctx, a) {
      const list = packingList(ctx, a.listId);
      const have = new Set(
        ctx.db
          .select()
          .from(s.packingEntries)
          .where(and(eq(s.packingEntries.listId, a.listId), isNull(s.packingEntries.deletedAt)))
          .all()
          .map((e) => e.itemId),
      );
      for (const itemId of new Set(a.itemIds)) {
        if (ctx.item(itemId, 'member').workspaceId !== list.workspaceId) throw notFound();
        if (!have.has(itemId))
          ctx.db
            .insert(s.packingEntries)
            .values({ id: ctx.id(`pack.${itemId}`), workspaceId: list.workspaceId, listId: a.listId, itemId })
            .run();
      }
      return { ok: true };
    },
  }),
  'packing.tick': command({
    role: 'member',
    route: 'POST /packing-entries/:id/tick',
    args: z.object({ id: f.id, step: z.enum(['packed', 'arrived']), on: z.boolean() }),
    run(ctx, a) {
      const e = ctx.db.select().from(s.packingEntries).where(eq(s.packingEntries.id, a.id)).get();
      if (!e) throw (ctx.ownRecordsOnly(), notFound());
      ctx.need(e.workspaceId, 'member');
      ctx.db
        .update(s.packingEntries)
        .set({ [a.step === 'packed' ? 'packedAt' : 'arrivedAt']: a.on ? ctx.at : null })
        .where(eq(s.packingEntries.id, a.id))
        .run();
      return { ok: true };
    },
  }),
  'packing.remove': command({
    role: 'member',
    route: 'DELETE /packing-lists/:listId',
    args: z.object({ listId: f.id, entryId: f.id.optional() }),
    run(ctx, a) {
      packingList(ctx, a.listId);
      if (a.entryId)
        ctx.db
          .update(s.packingEntries)
          .set({ deletedAt: ctx.now })
          .where(and(eq(s.packingEntries.id, a.entryId), eq(s.packingEntries.listId, a.listId)))
          .run();
      else ctx.db.update(s.packingLists).set({ deletedAt: ctx.now }).where(eq(s.packingLists.id, a.listId)).run();
      return { ok: true };
    },
  }),
};
export function packingList(ctx: Ctx, id: string, role: 'viewer' | 'member' = 'member') {
  const list = ctx.db
    .select()
    .from(s.packingLists)
    .where(and(eq(s.packingLists.id, id), isNull(s.packingLists.deletedAt)))
    .get();
  if (!list) throw (ctx.ownRecordsOnly(), notFound());
  ctx.need(list.workspaceId, role);
  return list;
}

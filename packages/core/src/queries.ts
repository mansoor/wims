import { and, desc, eq, gt, gte, inArray, isNull, lt, ne, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { LIMITS } from './config';
import { type Ctx, notFound, query } from './engine';
import { commentTarget } from './commands-comments';
import { packingList, quantityOut } from './commands-items';
import { theScan } from './commands-scans';
import { gather, inChunks, workspaceName } from './commands-transfers';
import { buildDirections, positionText } from './directions';
import * as f from './fields';
import { t } from './i18n';
import { itemStatus, type Status } from './status';
import { searchIds } from './search';
import { seesScan } from './commands-places';
import * as s from './schema';
import { findDuplicate } from './suggestions';
import { PATH_MARK } from './tree';

const DAY = 86_400_000;
export type ItemRow = {
  id: string;
  name: string;
  category: string;
  quantity: number;
  tags: string[];
  workspaceId: string;
  workspace: string;
  workspaceColor: string;
  placeId: string | null;
  path: string;
  code: string;
  photoId: string | null;
  status: Status;
  ownership: s.Item['ownership'];
  lastLooked: { name: string; at: number } | null;
  transferId: string | null;
};
export type PlaceRow = {
  id: string;
  name: string;
  type: s.Place['type'];
  kind: string;
  code: string;
  path: string;
  parentPath: string;
  workspaceId: string;
  workspace: string;
  items: number;
  photoId: string | null;
};

const live = <T extends { deletedAt: unknown }>(table: T) => isNull((table as unknown as typeof s.items).deletedAt);

/** The rows every list of items shows: path, status in words, picture. */ // FND-2
export function itemRows(ctx: Ctx, items: s.Item[], withLooks = false): ItemRow[] {
  const ids = items.map((i) => i.id);
  const wsIds = [...new Set(items.map((i) => i.workspaceId))];
  const spaces = new Map(
    (wsIds.length ? ctx.db.select().from(s.workspaces).where(inArray(s.workspaces.id, wsIds)).all() : []).map((w) => [w.id, w]),
  );
  const loans = inChunks(ids, (part) =>
    ctx.db
      .select({ loan: s.loans, person: s.people.name })
      .from(s.loans)
      .leftJoin(s.people, eq(s.people.id, s.loans.personId))
      .where(and(inArray(s.loans.itemId, part), isNull(s.loans.closedAt), live(s.loans)))
      .all(),
  );
  const photos = new Map<string, s.Photo>();
  for (const p of inChunks(ids, (part) =>
    ctx.db
      .select()
      .from(s.photos)
      .where(and(inArray(s.photos.itemId, part), eq(s.photos.kind, 'item'), live(s.photos)))
      .all(),
  )) {
    const old = photos.get(p.itemId!);
    if (!old || p.sort < old.sort) photos.set(p.itemId!, p);
  }
  const moving = [...new Set(items.map((i) => i.transferId).filter((x) => x !== null))];
  const going = new Map(
    (moving.length ? ctx.db.select().from(s.transfers).where(inArray(s.transfers.id, moving)).all() : []).map((x) => [x.id, x.destId]),
  );
  // AUD-7: viewers don't see who looked for things.
  const looks = new Map<string, { actorId: string; at: number }>();
  if (withLooks) {
    for (const e of inChunks(ids, (part) =>
      ctx.db
        .select({ itemId: s.events.itemId, actorId: s.events.actorId, at: s.events.at, workspaceId: s.events.workspaceId })
        .from(s.events)
        .where(and(inArray(s.events.itemId, part), eq(s.events.type, 'looked')))
        .all(),
    )) {
      if (ctx.roleIn(e.workspaceId) === 'viewer') continue;
      const old = looks.get(e.itemId!);
      if (!old || e.at > old.at) looks.set(e.itemId!, e);
    }
  }
  return items.map((i) => {
    const tree = ctx.tree(i.workspaceId);
    const mine = loans.filter((l) => l.loan.itemId === i.id);
    const lent = mine.filter((l) => l.loan.direction === 'lent');
    const from = mine.find((l) => l.loan.direction === 'borrowed');
    const names = [...new Set(lent.map((l) => l.person ?? t('someone')))].join(', ');
    const looked = looks.get(i.id);
    const chain = tree.chain(i.placeId);
    return {
      id: i.id,
      name: i.name,
      category: i.category,
      quantity: i.quantity,
      tags: i.tags,
      workspaceId: i.workspaceId,
      workspace: spaces.get(i.workspaceId)?.name ?? '',
      workspaceColor: spaces.get(i.workspaceId)?.color ?? '#55645D',
      placeId: i.placeId,
      path: chain.length ? chain.map((p) => p.name).join(PATH_MARK) : t('Unsorted'),
      code: chain[chain.length - 1]?.code ?? '',
      photoId: photos.get(i.id)?.id ?? null,
      ownership: i.ownership,
      transferId: i.transferId,
      status: itemStatus(i, {
        lent: lent.map((l) => l.loan),
        personName: names || (from?.person ?? t('someone')),
        userName: i.inUseBy ? ctx.userName(i.inUseBy) : '',
        to: going.has(i.transferId ?? '') ? workspaceName(ctx, going.get(i.transferId!)!) || t('another property') : t('another property'),
        now: ctx.now,
      }),
      lastLooked: looked ? { name: ctx.userName(looked.actorId), at: looked.at } : null,
    };
  });
}
function placeRows(ctx: Ctx, places: s.Place[], counts?: Map<string, number>): PlaceRow[] {
  const photos = new Map<string, string>();
  for (const p of inChunks(
    places.map((p) => p.id),
    (ids) =>
      ctx.db
        .select()
        .from(s.photos)
        .where(and(inArray(s.photos.placeId, ids), eq(s.photos.kind, 'place'), live(s.photos)))
        .orderBy(desc(s.photos.sort))
        .all(),
  ))
    photos.set(p.placeId!, p.id);
  return places.map((p) => {
    const tree = ctx.tree(p.workspaceId);
    return {
      id: p.id,
      name: p.name,
      type: p.type,
      kind: p.kind,
      code: p.code,
      path: tree.path(p.id),
      parentPath: tree.path(p.parentId),
      workspaceId: p.workspaceId,
      workspace: workspaceName(ctx, p.workspaceId),
      items: counts?.get(p.id) ?? 0,
      photoId: photos.get(p.id) ?? null,
    };
  });
}
/** Items in each place, counting everything further inside. */
function countsIn(ctx: Ctx, workspaceId: string): Map<string, number> {
  const tree = ctx.tree(workspaceId);
  const own = ctx.db
    .select({ placeId: s.items.placeId, n: sql<number>`count(*)` })
    .from(s.items)
    .where(and(eq(s.items.workspaceId, workspaceId), live(s.items)))
    .groupBy(s.items.placeId)
    .all();
  const total = new Map<string, number>();
  for (const { placeId, n } of own)
    if (tree.canSee(placeId, ctx.userId)) for (const p of tree.chain(placeId)) total.set(p.id, (total.get(p.id) ?? 0) + n);
  return total;
}
const visibleItems = (ctx: Ctx, items: s.Item[]) => items.filter((i) => ctx.canSee(i.workspaceId, i.placeId));
/** One workspace, or all of mine. */ // WS-5
function scope(ctx: Ctx, workspaceId: string | undefined): string[] {
  if (!workspaceId) return ctx.myWorkspaceIds();
  ctx.need(workspaceId, 'viewer');
  return [workspaceId];
}

export type HistoryEntry = {
  id: string;
  actorId: string;
  actor: string;
  type: s.EventType;
  at: number;
  itemId: string | null;
  placeId: string | null;
  subject: string;
  data: s.EventData;
  offline: boolean;
};
const history = (ctx: Ctx, list: s.Event[]): HistoryEntry[] =>
  list
    .filter(
      (e) =>
        ctx.canSee(
          e.workspaceId,
          e.itemId ? (ctx.db.select({ p: s.items.placeId }).from(s.items).where(eq(s.items.id, e.itemId)).get()?.p ?? null) : e.placeId,
        ) &&
        ctx.canSee(e.workspaceId, e.placeId) &&
        ctx.canSee(e.workspaceId, e.toPlaceId) &&
        ctx.canSee(e.workspaceId, e.fromPlaceId),
    )
    .map((e) => ({
      id: e.id,
      actorId: e.actorId,
      actor: e.actorId === ctx.userId ? t('You') : ctx.userName(e.actorId),
      type: e.type,
      at: e.at,
      itemId: e.itemId,
      placeId: e.placeId,
      subject: e.data.name ?? '',
      data: e.data,
      offline: e.receivedAt - e.at > 120_000,
    }));

const loanRow = (ctx: Ctx, r: { loan: s.Loan; item: s.Item; person: s.Person }) => ({
  ...r.loan,
  itemName: r.item.name,
  itemCategory: r.item.category,
  // Viewers see who has it, not how to reach them.
  person: ctx.roleIn(r.loan.workspaceId) === 'viewer' ? { ...r.person, phone: '', email: '' } : r.person,
  workspace: workspaceName(ctx, r.loan.workspaceId),
  path: ctx.tree(r.item.workspaceId).path(r.item.placeId) || t('Unsorted'),
  out: r.loan.quantity - r.loan.returnedQuantity,
  placeId: r.item.placeId,
  photoId:
    ctx.db
      .select()
      .from(s.photos)
      .where(and(eq(s.photos.itemId, r.item.id), eq(s.photos.kind, 'item'), live(s.photos)))
      .orderBy(s.photos.sort)
      .get()?.id ?? null,
  conditionPhotos: ctx.db
    .select({ id: s.photos.id })
    .from(s.photos)
    .where(and(eq(s.photos.loanId, r.loan.id), live(s.photos)))
    .all()
    .map((p) => p.id),
});
export type LoanRow = ReturnType<typeof loanRow>;
const loanSource = (ctx: Ctx) =>
  ctx.db
    .select({ loan: s.loans, item: s.items, person: s.people })
    .from(s.loans)
    .innerJoin(s.items, eq(s.items.id, s.loans.itemId))
    .innerJoin(s.people, eq(s.people.id, s.loans.personId));

const wsArg = z.object({ workspaceId: f.id });
const maybeWs = z.object({ workspaceId: f.id.optional() });
const byId = z.object({ id: f.id });
const page = { limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0) };

export const queries = {
  'workspace.list': query({
    role: 'user',
    route: 'GET /workspaces',
    args: z.object({}),
    run(ctx) {
      ctx.ownRecordsOnly();
      const rows = ctx.db
        .select({ w: s.workspaces, role: s.memberships.role })
        .from(s.memberships)
        .innerJoin(s.workspaces, eq(s.workspaces.id, s.memberships.workspaceId))
        .where(and(eq(s.memberships.userId, ctx.userId), isNull(s.memberships.removedAt)))
        .orderBy(s.workspaces.createdAt)
        .all();
      return {
        workspaces: rows.filter((r) => !r.w.deletedAt).map((r) => ({ ...r.w, role: r.role })),
        deleted: rows
          .filter((r) => r.w.deletedAt && r.role === 'owner' && r.w.deletedAt > ctx.now - LIMITS.restoreDays * DAY)
          .map((r) => ({ id: r.w.id, name: r.w.name, deletedAt: r.w.deletedAt! })),
      };
    },
  }),
  /** What the warning before deleting a workspace lists. */ // WS-6
  'workspace.summary': query({
    role: 'owner',
    route: 'GET /workspaces/:workspaceId/summary',
    args: wsArg,
    run(ctx, { workspaceId }) {
      ctx.need(workspaceId, 'owner');
      const n = (table: typeof s.items | typeof s.loans | typeof s.transfers, where: ReturnType<typeof and>) =>
        ctx.db
          .select({ n: sql<number>`count(*)` })
          .from(table)
          .where(where)
          .get()?.n ?? 0;
      return {
        items: n(s.items, and(eq(s.items.workspaceId, workspaceId), live(s.items))),
        openLoans: n(s.loans, and(eq(s.loans.workspaceId, workspaceId), isNull(s.loans.closedAt), live(s.loans))),
        arriving: n(s.transfers, and(eq(s.transfers.destId, workspaceId), eq(s.transfers.status, 'in_transit'))),
      };
    },
  }),
  'member.list': query({
    role: 'viewer',
    route: 'GET /workspaces/:workspaceId/members',
    args: wsArg,
    run(ctx, { workspaceId }) {
      ctx.need(workspaceId, 'viewer');
      return ctx
        .membersOf(workspaceId)
        .map((m) => ({ userId: m.userId, name: ctx.userName(m.userId), role: m.role, me: m.userId === ctx.userId }))
        .sort((a, b) => a.name.localeCompare(b.name));
    },
  }),

  'place.tree': query({
    role: 'viewer',
    route: 'GET /workspaces/:workspaceId/places',
    args: wsArg,
    run(ctx, { workspaceId }) {
      ctx.need(workspaceId, 'viewer');
      const tree = ctx.tree(workspaceId);
      const counts = countsIn(ctx, workspaceId);
      const out: {
        id: string;
        parentId: string | null;
        name: string;
        type: s.Place['type'];
        kind: string;
        code: string;
        depth: number;
        items: number;
        private: boolean;
        inTransit: boolean;
      }[] = [];
      const walk = (parent: string | null, depth: number) => {
        for (const p of tree.children(parent)) {
          if (!tree.canSee(p.id, ctx.userId)) continue;
          out.push({
            id: p.id,
            parentId: p.parentId,
            name: p.name,
            type: p.type,
            kind: p.kind,
            code: p.code,
            depth,
            items: counts.get(p.id) ?? 0,
            private: p.private,
            inTransit: !!p.transferId,
          });
          walk(p.id, depth + 1);
        }
      };
      walk(null, 0);
      const unsorted =
        ctx.db
          .select({ n: sql<number>`count(*)` })
          .from(s.items)
          .where(and(eq(s.items.workspaceId, workspaceId), isNull(s.items.placeId), live(s.items)))
          .get()?.n ?? 0;
      return { places: out, unsorted };
    },
  }),
  'place.get': query({
    role: 'viewer',
    route: 'GET /places/:id',
    args: byId,
    run(ctx, { id }) {
      const place = ctx.place(id, 'viewer');
      const ws = place.workspaceId;
      const tree = ctx.tree(ws);
      const counts = countsIn(ctx, ws);
      const kids = tree.children(id).filter((p) => tree.canSee(p.id, ctx.userId));
      const photos = ctx.db
        .select()
        .from(s.photos)
        .where(and(eq(s.photos.placeId, id), eq(s.photos.kind, 'place'), live(s.photos)))
        .orderBy(s.photos.sort)
        .all();
      const kidIds = kids.map((k) => k.id);
      const outlines = kidIds.length
        ? ctx.db
            .select()
            .from(s.outlines)
            .where(and(inArray(s.outlines.placeId, kidIds), live(s.outlines)))
            .all()
        : [];
      const items = ctx.db
        .select()
        .from(s.items)
        .where(and(inArray(s.items.placeId, [id, ...kidIds]), live(s.items)))
        .orderBy(s.items.name)
        .all();
      const rows = itemRows(ctx, items.filter((i) => i.placeId === id).slice(0, 500));
      return {
        ...place,
        path: tree.path(id),
        chain: tree.chain(id).map((p) => ({ id: p.id, name: p.name })),
        position: positionText(place),
        itemCount: counts.get(id) ?? 0,
        photos: photos.map((p) => ({ id: p.id, width: p.width, height: p.height })),
        outlines: outlines.map((o) => ({ placeId: o.placeId, photoId: o.photoId, points: o.points })),
        children: kids.map((k) => ({
          id: k.id,
          name: k.name,
          type: k.type,
          kind: k.kind,
          code: k.code,
          color: k.color,
          position: positionText(k),
          itemCount: counts.get(k.id) ?? 0,
          private: k.private,
          contents: [
            ...tree
              .children(k.id)
              .filter((c) => tree.canSee(c.id, ctx.userId))
              .map((c) => ({ kind: 'place' as const, id: c.id, name: c.name })),
            ...items.filter((i) => i.placeId === k.id).map((i) => ({ kind: 'item' as const, id: i.id, name: i.name })),
          ].slice(0, 12),
        })),
        items: rows,
        workspace: workspaceName(ctx, ws),
        directions: directionsTo(ctx, ws, null, id),
      };
    },
  }),
  /** Recently used places first, for quick choosing. */ // ITM-3
  'place.recent': query({
    role: 'viewer',
    route: 'GET /workspaces/:workspaceId/recent-places',
    args: wsArg,
    run(ctx, { workspaceId }) {
      ctx.need(workspaceId, 'viewer');
      const tree = ctx.tree(workspaceId);
      const seen = new Set<string>();
      for (const e of ctx.db
        .select({ placeId: s.events.placeId })
        .from(s.events)
        .where(and(eq(s.events.workspaceId, workspaceId), eq(s.events.actorId, ctx.userId), inArray(s.events.type, ['added', 'moved'])))
        .orderBy(desc(s.events.at))
        .limit(200)
        .all()) {
        if (e.placeId && tree.get(e.placeId) && tree.canSee(e.placeId, ctx.userId)) seen.add(e.placeId);
        if (seen.size >= 6) break;
      }
      return placeRows(
        ctx,
        [...seen].map((id) => tree.get(id)!),
      );
    },
  }),
  'place.history': query({
    role: 'member',
    route: 'GET /places/:id/history',
    args: byId,
    run(ctx, { id }) {
      const place = ctx.place(id, 'member');
      const branch = ctx
        .tree(place.workspaceId)
        .subtree(id)
        .map((p) => p.id);
      const items = inChunks(branch, (ids) =>
        ctx.db
          .select({ id: s.items.id })
          .from(s.items)
          .where(and(inArray(s.items.placeId, ids), live(s.items)))
          .all(),
      ).map((i) => i.id);
      const list = [
        ...inChunks(branch, (ids) =>
          ctx.db
            .select()
            .from(s.events)
            .where(or(inArray(s.events.placeId, ids), inArray(s.events.fromPlaceId, ids)))
            .orderBy(desc(s.events.at))
            .limit(200)
            .all(),
        ),
        ...inChunks(items, (ids) =>
          ctx.db.select().from(s.events).where(inArray(s.events.itemId, ids)).orderBy(desc(s.events.at)).limit(200).all(),
        ),
      ];
      // Opening a place's own page says nothing about the things in it.
      const told = list.filter((e) => e.itemId || e.type !== 'looked');
      return history(ctx, [...new Map(told.map((e) => [e.id, e])).values()].sort((a, b) => b.at - a.at).slice(0, 200));
    },
  }),

  'item.list': query({
    role: 'viewer',
    route: 'GET /workspaces/:workspaceId/items',
    args: z.object({
      workspaceId: f.id,
      q: z.string().max(200).optional(),
      placeId: f.id.optional(),
      category: f.short.optional(),
      status: z.enum(['missing', 'in_use', 'lent', 'borrowed', 'in_transit', 'unsorted']).optional(),
      sort: z.enum(['name', 'newest', 'place']).default('name'),
      ...page,
    }),
    run(ctx, a) {
      ctx.need(a.workspaceId, 'viewer');
      const tree = ctx.tree(a.workspaceId);
      const lent = sql`EXISTS (SELECT 1 FROM loans l WHERE l.item_id = ${s.items.id} AND l.direction = 'lent' AND l.closed_at IS NULL AND l.deleted_at IS NULL)`;
      const where = [
        eq(s.items.workspaceId, a.workspaceId),
        live(s.items),
        a.category ? eq(s.items.category, a.category) : undefined,
        a.placeId
          ? inArray(
              s.items.placeId,
              tree.subtree(a.placeId).map((p) => p.id),
            )
          : undefined,
        {
          missing: sql`${s.items.missingSince} IS NOT NULL`,
          in_use: sql`${s.items.inUseBy} IS NOT NULL`,
          lent,
          borrowed: eq(s.items.ownership, 'borrowed'),
          in_transit: sql`${s.items.transferId} IS NOT NULL`,
          unsorted: isNull(s.items.placeId),
        }[a.status!],
      ];
      let list: s.Item[];
      if (a.q?.trim()) {
        const hits = searchIds(ctx.db, [a.workspaceId], a.q, (p) => tree.chain(p).map((x) => x.name), 500).filter((h) => h.kind === 'item');
        const found = new Map(
          inChunks(
            hits.map((h) => h.id),
            (ids) =>
              ctx.db
                .select()
                .from(s.items)
                .where(and(...where, inArray(s.items.id, ids)))
                .all(),
          ).map((i) => [i.id, i]),
        );
        list = hits.map((h) => found.get(h.id)).filter((i) => !!i);
      } else {
        list = ctx.db
          .select()
          .from(s.items)
          .where(and(...where))
          .orderBy(a.sort === 'newest' ? desc(s.items.createdAt) : sql`${s.items.name} COLLATE NOCASE`, s.items.id)
          .all();
        if (a.sort === 'place') list.sort((x, y) => tree.path(x.placeId).localeCompare(tree.path(y.placeId), undefined, { numeric: true }));
      }
      if (tree.hasPrivate) list = visibleItems(ctx, list);
      return { total: list.length, items: itemRows(ctx, list.slice(a.offset, a.offset + a.limit), true) };
    },
  }),
  'item.get': query({
    role: 'viewer',
    route: 'GET /items/:id',
    args: byId,
    run(ctx, { id }) {
      const item = ctx.item(id, 'viewer');
      const role = ctx.roleIn(item.workspaceId)!;
      const seesHistory = role !== 'viewer';
      const events = ctx.db
        .select()
        .from(s.events)
        .where(and(eq(s.events.itemId, id), inArray(s.events.type, ['found', 'put_back'])))
        .orderBy(desc(s.events.at))
        .limit(1)
        .all();
      const loans = loanSource(ctx)
        .where(and(eq(s.loans.itemId, id), live(s.loans)))
        .orderBy(desc(s.loans.createdAt))
        .all()
        .map((r) => loanRow(ctx, r));
      return {
        ...item,
        row: itemRows(ctx, [item], true)[0]!,
        role,
        photos: ctx.db
          .select({ id: s.photos.id, width: s.photos.width, height: s.photos.height })
          .from(s.photos)
          .where(and(eq(s.photos.itemId, id), eq(s.photos.kind, 'item'), live(s.photos)))
          .orderBy(s.photos.sort)
          .all(),
        directions: directionsTo(ctx, item.workspaceId, item, item.placeId),
        openLoans: loans.filter((l) => !l.closedAt),
        loanHistory: seesHistory ? loans.filter((l) => l.closedAt) : [],
        free: item.quantity - quantityOut(ctx, id),
        lastFound:
          seesHistory && events[0]
            ? { actor: events[0].actorId === ctx.userId ? t('You') : ctx.userName(events[0].actorId), at: events[0].at }
            : null,
        inUseByMe: item.inUseBy === ctx.userId,
      };
    },
  }),
  'item.history': query({
    role: 'member',
    route: 'GET /items/:id/history',
    args: byId,
    run(ctx, { id }) {
      const item = ctx.item(id, 'member', true);
      const bins = ctx
        .tree(item.workspaceId)
        .chain(item.placeId)
        .filter((p) => p.type === 'container')
        .map((p) => p.id);
      const own = ctx.db.select().from(s.events).where(eq(s.events.itemId, id)).orderBy(desc(s.events.at)).limit(300).all();
      const since = own.find((e) => ['moved', 'added', 'arrived'].includes(e.type))?.at ?? item.createdAt;
      const carried = bins.length
        ? ctx.db
            .select()
            .from(s.events)
            .where(and(inArray(s.events.placeId, bins), isNull(s.events.itemId), eq(s.events.type, 'moved'), gte(s.events.at, since)))
            .all()
        : [];
      return history(
        ctx,
        [...own, ...carried].sort((a, b) => b.at - a.at || b.receivedAt - a.receivedAt),
      ); // AUD-6
    },
  }),
  /** Everything known about where a missing item might be. */ // AUD-2, AUD-3
  'item.missing': query({
    role: 'member',
    route: 'GET /items/:id/missing',
    args: byId,
    run(ctx, { id }) {
      const item = ctx.item(id, 'member');
      const tree = ctx.tree(item.workspaceId);
      const events = ctx.db.select().from(s.events).where(eq(s.events.itemId, id)).orderBy(desc(s.events.at)).limit(500).all();
      const who = (e: s.Event) => ({ userId: e.actorId, name: e.actorId === ctx.userId ? t('You') : ctx.userName(e.actorId), at: e.at });
      const lookTypes: s.EventType[] = ['looked', 'found', 'took', 'put_back', 'not_here', 'missing'];
      const last = events.find((e) => e.actorId !== ctx.userId && lookTypes.includes(e.type)); // the person's own searches are left out
      const after =
        last &&
        events
          .filter((e) => e.actorId === last.actorId && lookTypes.includes(e.type) && last.at - e.at < 12 * 3_600_000)
          .find((e) => e.type !== 'looked');
      const found = events.find((e) => e.type === 'found' || e.type === 'put_back');
      const moved = events.find((e) => ['moved', 'arrived', 'added'].includes(e.type));
      const oldPlaces = [
        ...new Map(
          events
            .filter(
              (e) =>
                e.type === 'moved' &&
                e.fromPlaceId &&
                e.fromPlaceId !== item.placeId &&
                tree.get(e.fromPlaceId) &&
                tree.canSee(e.fromPlaceId, ctx.userId),
            )
            .map((e) => [e.fromPlaceId!, { id: e.fromPlaceId!, path: tree.path(e.fromPlaceId), at: e.at }]),
        ).values(),
      ];
      const row = itemRows(ctx, [item])[0]!;
      return {
        row,
        placeName: tree.get(item.placeId)?.name ?? t('Unsorted'),
        lastLooker: last
          ? { ...who(last), did: (after ?? last).type, stillMember: ctx.membersOf(item.workspaceId).some((m) => m.userId === last.actorId) }
          : null,
        lastFound: found ? who(found) : null,
        lastMoved: moved
          ? {
              ...who(moved),
              type: moved.type,
              from: ctx.canSee(item.workspaceId, moved.fromPlaceId) ? (moved.data.from ?? '') : t('A private place'),
            }
          : null,
        oldPlaces: oldPlaces.slice(0, 5),
        openLoan:
          loanSource(ctx)
            .where(and(eq(s.loans.itemId, id), isNull(s.loans.closedAt), live(s.loans)))
            .all()
            .map((r) => loanRow(ctx, r))[0] ?? null,
        asked:
          ctx.db
            .select()
            .from(s.notices)
            .where(and(eq(s.notices.userId, ctx.userId), eq(s.notices.type, 'ask_reply'), gt(s.notices.createdAt, ctx.now - 7 * DAY)))
            .orderBy(desc(s.notices.createdAt))
            .all()
            .find((n) => n.data.itemId === id)?.data ?? null,
      };
    },
  }),
  'item.recent': query({
    role: 'user',
    route: 'GET /recent',
    args: maybeWs,
    run(ctx, a) {
      const ids = scope(ctx, a.workspaceId);
      if (!ids.length) return { recent: [], missing: [] };
      const looked = ctx.db
        .select({ itemId: s.events.itemId })
        .from(s.events)
        .where(
          and(inArray(s.events.workspaceId, ids), eq(s.events.actorId, ctx.userId), inArray(s.events.type, ['looked', 'took', 'added'])),
        )
        .orderBy(desc(s.events.at))
        .limit(100)
        .all();
      const order = [...new Set(looked.map((e) => e.itemId).filter((x) => x !== null))].slice(0, 30);
      const found = new Map(
        (order.length
          ? ctx.db
              .select()
              .from(s.items)
              .where(and(inArray(s.items.id, order), live(s.items)))
              .all()
          : []
        ).map((i) => [i.id, i]),
      );
      const missing = ctx.db
        .select()
        .from(s.items)
        .where(and(inArray(s.items.workspaceId, ids), live(s.items), sql`${s.items.missingSince} IS NOT NULL`))
        .orderBy(desc(s.items.missingSince))
        .limit(20)
        .all();
      return {
        recent: itemRows(
          ctx,
          visibleItems(
            ctx,
            order.map((i) => found.get(i)).filter((i) => !!i),
          ).slice(0, 10),
        ),
        missing: itemRows(ctx, visibleItems(ctx, missing)),
      };
    },
  }),
  'item.trash': query({
    role: 'member',
    route: 'GET /workspaces/:workspaceId/trash',
    args: wsArg,
    run(ctx, { workspaceId }) {
      ctx.need(workspaceId, 'member');
      const list = ctx.db
        .select()
        .from(s.items)
        .where(
          and(
            eq(s.items.workspaceId, workspaceId),
            gt(s.items.deletedAt, ctx.now - LIMITS.restoreDays * DAY),
            ne(s.items.ownership, 'borrowed'),
          ),
        )
        .orderBy(desc(s.items.deletedAt))
        .all();
      return visibleItems(ctx, list).map((i) => ({
        id: i.id,
        name: i.name,
        deletedAt: i.deletedAt!,
        path: ctx.tree(workspaceId).path(i.placeId) || t('Unsorted'),
      }));
    },
  }),
  /** Warns before adding something that looks like it is already saved. */ // ITM-8
  'item.similar': query({
    role: 'member',
    route: 'GET /workspaces/:workspaceId/similar',
    args: z.object({ workspaceId: f.id, name: z.string().max(200) }),
    run(ctx, a) {
      ctx.need(a.workspaceId, 'member');
      return findDuplicate(a.name, knownItems(ctx, a.workspaceId), ctx.tree(a.workspaceId));
    },
  }),

  search: query({
    role: 'user',
    route: 'GET /search',
    args: z.object({ q: z.string().max(200), workspaceId: f.id.optional() }),
    run(ctx, a) {
      const ids = scope(ctx, a.workspaceId);
      const names = (placeId: string | null) => {
        for (const w of ids)
          if (placeId && ctx.tree(w).get(placeId))
            return ctx
              .tree(w)
              .chain(placeId)
              .map((p) => p.name);
        return [];
      };
      const hits = searchIds(ctx.db, ids, a.q, names, 80);
      const itemIds = hits.filter((h) => h.kind === 'item').map((h) => h.id);
      const items = new Map(
        inChunks(itemIds, (part) =>
          ctx.db
            .select()
            .from(s.items)
            .where(and(inArray(s.items.id, part), live(s.items)))
            .all(),
        ).map((i) => [i.id, i]),
      );
      const found = visibleItems(
        ctx,
        itemIds.map((id) => items.get(id)).filter((i) => !!i),
      ).slice(0, 50);
      const places = hits
        .filter((h) => h.kind === 'place')
        .map((h) => ids.map((w) => ctx.tree(w).get(h.id)).find(Boolean))
        .filter((p) => !!p && ctx.canSee(p.workspaceId, p.id))
        .slice(0, 8) as s.Place[];
      return { items: itemRows(ctx, found), places: placeRows(ctx, places) };
    },
  }),

  'loan.list': query({
    role: 'user',
    route: 'GET /loans',
    args: maybeWs,
    run(ctx, a) {
      const ids = scope(ctx, a.workspaceId);
      if (!ids.length) return { lent: [], borrowed: [] };
      const rows = loanSource(ctx)
        .where(and(inArray(s.loans.workspaceId, ids), isNull(s.loans.closedAt), live(s.loans)))
        .all()
        .filter((r) => ctx.canSee(r.item.workspaceId, r.item.placeId))
        .map((r) => loanRow(ctx, r));
      rows.sort((x, y) => (x.dueOn ?? '9999').localeCompare(y.dueOn ?? '9999') || x.startOn.localeCompare(y.startOn)); // LON-4: overdue first
      return { lent: rows.filter((r) => r.direction === 'lent'), borrowed: rows.filter((r) => r.direction === 'borrowed') };
    },
  }),
  'person.list': query({
    role: 'member',
    route: 'GET /workspaces/:workspaceId/people',
    args: wsArg,
    run(ctx, { workspaceId }) {
      ctx.need(workspaceId, 'member');
      return ctx.db
        .select()
        .from(s.people)
        .where(and(eq(s.people.workspaceId, workspaceId), live(s.people)))
        .orderBy(sql`${s.people.name} COLLATE NOCASE`)
        .all();
    },
  }),
  'person.loans': query({
    role: 'member',
    route: 'GET /people/:id/loans',
    args: byId,
    run(ctx, { id }) {
      const person = ctx.db.select().from(s.people).where(eq(s.people.id, id)).get();
      if (!person) throw (ctx.ownRecordsOnly(), notFound());
      ctx.need(person.workspaceId, 'member');
      const loans = loanSource(ctx)
        .where(and(eq(s.loans.personId, id), live(s.loans)))
        .orderBy(desc(s.loans.startOn))
        .all()
        .filter((r) => ctx.canSee(r.item.workspaceId, r.item.placeId))
        .map((r) => loanRow(ctx, r)); // LON-8
      return { person, loans };
    },
  }),

  'transfer.list': query({
    role: 'viewer',
    route: 'GET /workspaces/:workspaceId/transfers',
    args: wsArg,
    run(ctx, { workspaceId }) {
      ctx.need(workspaceId, 'viewer');
      const rows = ctx.db
        .select()
        .from(s.transfers)
        .where(or(eq(s.transfers.sourceId, workspaceId), eq(s.transfers.destId, workspaceId)))
        .orderBy(desc(s.transfers.createdAt))
        .limit(300)
        .all()
        .map((x) => ({
          ...x,
          source: workspaceName(ctx, x.sourceId) || t('Another property'),
          dest: workspaceName(ctx, x.destId) || t('Another property'),
          sender: ctx.userName(x.createdBy),
          closer: x.closedBy ? ctx.userName(x.closedBy) : null,
          entries: ctx.db
            .select({ kind: s.transferEntries.kind, id: s.transferEntries.targetId })
            .from(s.transferEntries)
            .where(eq(s.transferEntries.transferId, x.id))
            .all(),
        }));
      const role = ctx.roleIn(workspaceId);
      return {
        incoming: rows.filter((x) => x.status === 'in_transit' && x.destId === workspaceId),
        outgoing: rows.filter((x) => x.status === 'in_transit' && x.sourceId === workspaceId),
        toReturn: rows.filter((x) => x.status === 'arrived' && x.temporary),
        done: rows.filter((x) => x.status !== 'in_transit' && !(x.status === 'arrived' && x.temporary)).slice(0, 50),
        canConfirm: role !== 'viewer',
      };
    },
  }),
  /** Who gains and who loses sight of it, before anything is sent. */ // MOV-8
  'transfer.preview': query({
    role: 'member',
    route: 'POST /transfers/preview' as 'GET /transfers/preview',
    args: z.object({ sourceId: f.id, destId: f.id, placeIds: z.array(f.id).default([]), itemIds: z.array(f.id).default([]) }),
    run(ctx, a) {
      ctx.need(a.sourceId, 'member');
      ctx.need(a.destId, 'member');
      const { roots, inside, loose } = gather(ctx, a.sourceId, a.placeIds, a.itemIds);
      const from = ctx.membersOf(a.sourceId);
      const to = ctx.membersOf(a.destId);
      const names = (list: s.Membership[], others: s.Membership[]) =>
        list
          .filter((m) => !others.some((o) => o.userId === m.userId))
          .map((m) => ctx.userName(m.userId))
          .sort();
      const borrowed = [...inside, ...loose].filter((i) => i.ownership === 'borrowed');
      return {
        gain: names(to, from),
        lose: names(from, to),
        itemCount: inside.length + loose.length,
        title: roots[0]?.name ?? loose[0]?.name ?? '',
        borrowed: borrowed.map((i) => i.name),
      };
    },
  }),

  'activity.list': query({
    role: 'member',
    route: 'GET /workspaces/:workspaceId/activity',
    args: z.object({ workspaceId: f.id, before: z.coerce.number().optional(), limit: page.limit }),
    run(ctx, a) {
      ctx.need(a.workspaceId, 'member');
      const list = ctx.db
        .select()
        .from(s.events)
        .where(
          and(
            eq(s.events.workspaceId, a.workspaceId),
            sql`${s.events.type} NOT IN ('looked', 'found', 'not_here')`,
            a.before ? lt(s.events.at, a.before) : undefined,
          ),
        )
        .orderBy(desc(s.events.at), desc(s.events.receivedAt))
        .limit(a.limit)
        .all();
      return { entries: history(ctx, list), next: list.length === a.limit ? list[list.length - 1]!.at : null }; // MEM-4
    },
  }),

  'scan.get': query({
    role: 'member',
    route: 'GET /scans/:id',
    args: byId,
    run(ctx, { id }) {
      const scan = theScan(ctx, id);
      const tree = ctx.tree(scan.workspaceId);
      const gone = scan.suggestions.goneItemIds
        .map((x) => ctx.db.select().from(s.items).where(eq(s.items.id, x)).get())
        .filter((i) => !!i && !i.deletedAt && i.workspaceId === scan.workspaceId && ctx.canSee(i.workspaceId, i.placeId)) as s.Item[];
      return {
        ...scan,
        workspace: workspaceName(ctx, scan.workspaceId),
        path: tree.path(scan.placeId),
        placeName: tree.get(scan.placeId)?.name ?? '',
        photos: ctx.db
          .select({ id: s.photos.id, width: s.photos.width, height: s.photos.height })
          .from(s.photos)
          .where(and(eq(s.photos.scanId, id), eq(s.photos.kind, 'scan'), live(s.photos)))
          .orderBy(s.photos.sort)
          .all(),
        shelves: scan.placeId
          ? tree
              .children(scan.placeId)
              .filter((p) => p.type === 'section')
              .map((p) => ({ id: p.id, name: p.name }))
          : [],
        gone: gone.map((i) => ({ id: i.id, name: i.name })),
      };
    },
  }),
  'scan.list': query({
    role: 'member',
    route: 'GET /workspaces/:workspaceId/scans',
    args: wsArg,
    run(ctx, { workspaceId }) {
      ctx.need(workspaceId, 'member');
      const tree = ctx.tree(workspaceId);
      return ctx.db
        .select()
        .from(s.scans)
        .where(and(eq(s.scans.workspaceId, workspaceId), inArray(s.scans.status, ['draft', 'queued', 'working', 'ready', 'failed'])))
        .orderBy(desc(s.scans.updatedAt))
        .limit(50)
        .all()
        .filter((x) => seesScan(ctx, x))
        .map((x) => ({
          id: x.id,
          purpose: x.purpose,
          status: x.status,
          title: x.title,
          path: tree.path(x.placeId),
          updatedAt: x.updatedAt,
          by: ctx.userName(x.createdBy),
          mine: x.createdBy === ctx.userId,
          found: x.suggestions.items.length + x.suggestions.places.length,
          photoId:
            ctx.db
              .select()
              .from(s.photos)
              .where(and(eq(s.photos.scanId, x.id), live(s.photos)))
              .orderBy(s.photos.sort)
              .get()?.id ?? null,
        }));
    },
  }),

  /** Oldest first, as a conversation reads. */ // MEM-7
  'comment.list': query({
    role: 'viewer',
    route: 'GET /comments',
    args: z.object({ itemId: f.id.optional(), placeId: f.id.optional() }),
    run(ctx, a) {
      const on = commentTarget(ctx, a, 'viewer');
      const owns = ctx.roleIn(on.workspaceId) === 'owner';
      const members = ctx.membersOf(on.workspaceId);
      return {
        comments: ctx.db
          .select()
          .from(s.comments)
          .where(and(on.itemId ? eq(s.comments.itemId, on.itemId) : eq(s.comments.placeId, on.placeId!), live(s.comments)))
          .orderBy(desc(s.comments.createdAt), desc(s.comments.id))
          .limit(200)
          .all()
          .reverse()
          .map((c) => ({
            id: c.id,
            text: c.text,
            at: c.createdAt,
            by: c.createdBy === ctx.userId ? t('You') : ctx.userName(c.createdBy),
            to: c.toUserIds.map((id) => (id === ctx.userId ? t('you') : ctx.userName(id))),
            canDelete: c.createdBy === ctx.userId || owns,
          })),
        /** Who can be named: everyone else who sees it. */
        people: members
          .filter((m) => m.userId !== ctx.userId && ctx.canSee(on.workspaceId, on.seenIn, m.userId))
          .map((m) => ({ id: m.userId, name: ctx.userName(m.userId) })),
      };
    },
  }),

  'notice.list': query({
    role: 'user',
    route: 'GET /notices',
    args: z.object({}),
    run(ctx) {
      ctx.ownRecordsOnly();
      return ctx.db.select().from(s.notices).where(eq(s.notices.userId, ctx.userId)).orderBy(desc(s.notices.createdAt)).limit(100).all();
    },
  }),
  'conflict.list': query({
    role: 'user',
    route: 'GET /conflicts',
    args: z.object({}),
    run(ctx) {
      ctx.ownRecordsOnly();
      return ctx.db
        .select()
        .from(s.conflicts)
        .where(and(eq(s.conflicts.userId, ctx.userId), isNull(s.conflicts.resolvedAt)))
        .all()
        .filter((c) => ctx.roleIn(c.workspaceId))
        .map((c) => {
          const tree = ctx.tree(c.workspaceId);
          const item = c.kind === 'item' ? ctx.db.select().from(s.items).where(eq(s.items.id, c.targetId)).get() : undefined;
          const seen = item ? ctx.canSee(item.workspaceId, item.placeId) : ctx.canSee(c.workspaceId, c.targetId);
          const name = seen ? (item ?? tree.get(c.targetId))?.name : '';
          const path = (id: string | null) => (ctx.canSee(c.workspaceId, id) ? tree.path(id) || t('Unsorted') : t('A private place')); // LOC-8
          return {
            ...c,
            name: name ?? '',
            mine: path(c.minePlaceId),
            theirs: path(c.theirsPlaceId),
            other: ctx.userName(c.theirsBy),
          };
        });
    },
  }),

  'packing.list': query({
    role: 'viewer',
    route: 'GET /workspaces/:workspaceId/packing-lists',
    args: wsArg,
    run(ctx, { workspaceId }) {
      ctx.need(workspaceId, 'viewer');
      return ctx.db
        .select()
        .from(s.packingLists)
        .where(and(eq(s.packingLists.workspaceId, workspaceId), live(s.packingLists)))
        .orderBy(desc(s.packingLists.createdAt))
        .all()
        .map((l) => {
          const entries = ctx.db
            .select({ e: s.packingEntries, item: s.items })
            .from(s.packingEntries)
            .innerJoin(s.items, eq(s.items.id, s.packingEntries.itemId))
            .where(and(eq(s.packingEntries.listId, l.id), live(s.packingEntries), live(s.items)))
            .all()
            .filter((r) => ctx.canSee(r.item.workspaceId, r.item.placeId))
            .map((r) => r.e);
          return {
            id: l.id,
            name: l.name,
            total: entries.length,
            packed: entries.filter((e) => e.packedAt).length,
            arrived: entries.filter((e) => e.arrivedAt).length,
          };
        });
    },
  }),
  'packing.get': query({
    role: 'viewer',
    route: 'GET /packing-lists/:id',
    args: byId,
    run(ctx, { id }) {
      const list = packingList(ctx, id, 'viewer');
      const entries = ctx.db
        .select({ e: s.packingEntries, item: s.items })
        .from(s.packingEntries)
        .innerJoin(s.items, eq(s.items.id, s.packingEntries.itemId))
        .where(and(eq(s.packingEntries.listId, id), live(s.packingEntries), live(s.items)))
        .all()
        .filter((r) => ctx.canSee(r.item.workspaceId, r.item.placeId));
      const rows = itemRows(
        ctx,
        entries.map((r) => r.item),
      );
      return {
        ...list,
        entries: entries.map((r, i) => ({ id: r.e.id, packedAt: r.e.packedAt, arrivedAt: r.e.arrivedAt, item: rows[i]! })),
      };
    },
  }),
};

export const knownItems = (ctx: Ctx, workspaceId: string) =>
  visibleItems(
    ctx,
    ctx.db
      .select()
      .from(s.items)
      .where(and(eq(s.items.workspaceId, workspaceId), live(s.items)))
      .all(),
  );

export function directionsTo(ctx: Ctx, workspaceId: string, item: { name: string } | null, placeId: string | null) {
  const tree = ctx.tree(workspaceId);
  const chain = tree.chain(placeId).map((p) => p.id);
  const photos = chain.length
    ? ctx.db
        .select()
        .from(s.photos)
        .where(and(inArray(s.photos.placeId, chain), eq(s.photos.kind, 'place'), live(s.photos)))
        .all()
    : [];
  const outlines = chain.length
    ? ctx.db
        .select()
        .from(s.outlines)
        .where(and(inArray(s.outlines.placeId, chain), live(s.outlines)))
        .all()
    : [];
  return buildDirections(item, placeId, tree, photos, outlines);
}

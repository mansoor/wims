import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { LIMITS } from './config';
import { type Ctx, AppError, command, invalid, mergeEdit, notFound } from './engine';
import * as f from './fields';
import { t, tn } from './i18n';
import { placeCode, suggestPlaceName, uniqueName } from './naming';
import * as s from './schema';

export const takenCodes = (ctx: Ctx, workspaceId: string, except: string[] = []) =>
  new Set(
    ctx.db
      .select({ id: s.places.id, code: s.places.code })
      .from(s.places)
      .where(eq(s.places.workspaceId, workspaceId))
      .all()
      .filter((p) => !except.includes(p.id))
      .map((p) => p.code),
  );
export const siblingNames = (ctx: Ctx, workspaceId: string, parentId: string | null, except?: string) =>
  ctx
    .tree(workspaceId)
    .children(parentId)
    .filter((p) => p.id !== except)
    .map((p) => p.name);
const nextSort = (ctx: Ctx, workspaceId: string, parentId: string | null) =>
  Math.max(
    0,
    ...ctx
      .tree(workspaceId)
      .children(parentId)
      .map((p) => p.sort),
  ) + 1;

export type NewPlace = { id: string; workspaceId: string; parentId: string | null; type: s.Place['type']; name?: string } & Partial<
  Pick<s.Place, 'kind' | 'color' | 'wall' | 'side' | 'landmark' | 'notes' | 'private' | 'allowedUserIds' | 'sort' | 'nameEdited'>
> & { label?: string };

/** Adds one place with a free name and a new code. The caller has already checked access. */
export function insertPlace(ctx: Ctx, p: NewPlace): s.Place {
  const tree = ctx.tree(p.workspaceId);
  if (tree.chain(p.parentId).length >= LIMITS.placeDepth)
    throw invalid(t('Places can be at most {n} levels deep.', { n: LIMITS.placeDepth })); // LOC-3
  const siblings = siblingNames(ctx, p.workspaceId, p.parentId);
  const kind = p.kind ?? '';
  const name = p.name ? uniqueName(p.name, siblings) : suggestPlaceName({ type: p.type, kind, color: p.color, label: p.label }, siblings);
  const { label: _label, ...rest } = p;
  const row = {
    ...rest,
    name,
    kind,
    nameEdited: p.nameEdited ?? !!p.name,
    code: placeCode({ type: p.type, name, kind }, tree.get(p.parentId)?.code ?? null, takenCodes(ctx, p.workspaceId)),
    sort: p.sort ?? nextSort(ctx, p.workspaceId, p.parentId),
    createdBy: ctx.userId,
    createdAt: ctx.at,
  };
  if (ctx.db.select().from(s.places).where(eq(s.places.id, p.id)).get()) throw invalid(t('That was already added.'));
  const saved = ctx.db.insert(s.places).values(row).returning().get();
  ctx.placesChanged(p.workspaceId);
  return saved;
}

/** Moves a branch: checks loops and depth, frees the name, and gives fixed places new codes. */ // LOC-3, LOC-6
export function reparent(ctx: Ctx, place: s.Place, parentId: string | null, sort?: number) {
  const ws = place.workspaceId;
  const tree = ctx.tree(ws);
  if (parentId && tree.isInside(parentId, place.id)) throw invalid(t('A place can’t be moved inside itself.'));
  if (tree.chain(parentId).length + tree.height(place.id) > LIMITS.placeDepth)
    throw invalid(t('Places can be at most {n} levels deep.', { n: LIMITS.placeDepth }));
  const branch = tree.subtree(place.id);
  const hidden = (id: string | null) => tree.chain(id).some((p) => p.private);
  if (hidden(parentId) !== hidden(place.parentId)) bumpEpoch(ctx, ws);
  ctx.db
    .update(s.places)
    .set({
      parentId,
      name: uniqueName(place.name, siblingNames(ctx, ws, parentId, place.id)),
      sort: sort ?? nextSort(ctx, ws, parentId),
      ...(parentId === place.parentId ? {} : { wall: '', side: '', landmark: '' }),
    })
    .where(eq(s.places.id, place.id))
    .run();
  if (parentId !== place.parentId)
    ctx.db
      .update(s.outlines)
      .set({ deletedAt: ctx.now })
      .where(and(eq(s.outlines.placeId, place.id), isNull(s.outlines.deletedAt)))
      .run();
  ctx.placesChanged(ws);
  recode(ctx, ws, branch, new Set());
}
/** Containers keep their code unless it is taken; fixed places follow their parent. */
export function recode(ctx: Ctx, workspaceId: string, branch: s.Place[], force: Set<string>) {
  const taken = takenCodes(
    ctx,
    workspaceId,
    branch.map((p) => p.id),
  );
  const fresh = new Map<string, string>();
  for (const old of branch) {
    const parent = ctx.tree(workspaceId).get(ctx.tree(workspaceId).get(old.id)?.parentId);
    const keep = old.type === 'container' && !taken.has(old.code) && !force.has(old.id);
    const code = keep ? old.code : placeCode(old, parent ? (fresh.get(parent.id) ?? parent.code) : null, taken);
    taken.add(code);
    fresh.set(old.id, code);
    if (code !== old.code) ctx.db.update(s.places).set({ code }).where(eq(s.places.id, old.id)).run();
  }
  ctx.placesChanged(workspaceId);
}
export function bumpEpoch(ctx: Ctx, workspaceId: string) {
  const w = ctx.db.select().from(s.workspaces).where(eq(s.workspaces.id, workspaceId)).get();
  if (w)
    ctx.db
      .update(s.workspaces)
      .set({ epoch: w.epoch + 1 })
      .where(eq(s.workspaces.id, workspaceId))
      .run();
}
export function recordConflict(
  ctx: Ctx,
  c: { workspaceId: string; kind: 'item' | 'place'; targetId: string; mine: string | null; theirs: string | null },
) {
  const last = ctx.db
    .select()
    .from(s.events)
    .where(and(c.kind === 'item' ? eq(s.events.itemId, c.targetId) : eq(s.events.placeId, c.targetId), eq(s.events.type, 'moved')))
    .all()
    .sort((a, b) => b.receivedAt - a.receivedAt)[0];
  const open = ctx.db
    .select()
    .from(s.conflicts)
    .where(and(eq(s.conflicts.userId, ctx.userId), eq(s.conflicts.targetId, c.targetId), isNull(s.conflicts.resolvedAt)))
    .get();
  const values = { minePlaceId: c.mine, theirsPlaceId: c.theirs, theirsBy: last?.actorId ?? null, at: ctx.at };
  if (open) ctx.db.update(s.conflicts).set(values).where(eq(s.conflicts.id, open.id)).run();
  else
    ctx.db
      .insert(s.conflicts)
      .values({
        id: ctx.id(`c.${c.targetId}`),
        workspaceId: c.workspaceId,
        userId: ctx.userId,
        kind: c.kind,
        targetId: c.targetId,
        ...values,
      })
      .run();
}

const visibility = { private: z.boolean(), allowedUserIds: z.array(f.id).max(50) };

export const placeCommands = {
  'place.add': command({
    role: 'member',
    route: 'POST /workspaces/:workspaceId/places',
    args: z.object({
      id: f.id,
      workspaceId: f.id,
      parentId: f.id.nullable().default(null),
      type: f.placeType,
      name: f.name.optional(),
      label: f.short.optional(),
      /** Adds shelves, drawers or doors inside at the same time. */
      sections: z.object({ kind: f.short, count: z.number().int().min(0).max(30) }).optional(),
      ...f.optional({ ...f.placeFields, ...visibility }),
    }),
    run(ctx, { sections, ...a }) {
      ctx.need(a.workspaceId, 'member');
      if (a.parentId) ctx.placeIn(a.parentId, a.workspaceId, 'member');
      const place = insertPlace(ctx, a);
      for (let i = 0; i < (sections?.count ?? 0); i++)
        insertPlace(ctx, {
          id: ctx.id(`section.${i}`),
          workspaceId: a.workspaceId,
          parentId: a.id,
          type: 'section',
          kind: sections!.kind,
          sort: i + 1,
        });
      ctx.log({
        workspaceId: a.workspaceId,
        placeId: place.id,
        type: 'added',
        data: { name: place.name, to: ctx.tree(a.workspaceId).path(place.parentId) },
      });
      return place;
    },
  }),

  'place.edit': command({
    role: 'member',
    route: 'PATCH /places/:id',
    args: z.object({ id: f.id, ...f.optional({ name: f.name, type: f.placeType, sort: z.number(), ...f.placeFields, ...visibility }) }),
    run(ctx, { id, ...patch }) {
      const place = ctx.place(id, 'member');
      if (
        (patch.private !== undefined || patch.allowedUserIds) &&
        place.private &&
        place.createdBy !== ctx.userId &&
        !place.allowedUserIds.includes(ctx.userId)
      )
        throw notFound();
      if (patch.name) patch.name = uniqueName(patch.name, siblingNames(ctx, place.workspaceId, place.parentId, id));
      const edit = mergeEdit(place, patch as Partial<s.Place>, ctx.at);
      if (edit.set.name) edit.set.nameEdited = true;
      if (edit.changed) ctx.db.update(s.places).set(edit.set).where(eq(s.places.id, id)).run();
      ctx.placesChanged(place.workspaceId);
      if ('private' in edit.set || 'allowedUserIds' in edit.set) bumpEpoch(ctx, place.workspaceId); // LOC-8
      if (edit.noted)
        ctx.log({ workspaceId: place.workspaceId, placeId: id, type: 'edited', data: { name: place.name, changes: edit.changes } });
      return ctx.tree(place.workspaceId).get(id)!;
    },
  }),

  'place.move': command({
    role: 'member',
    route: 'POST /places/:id/move',
    args: z.object({
      id: f.id,
      parentId: f.id.nullable(),
      sort: z.number().optional(),
      from: f.id.nullable().optional(),
      force: z.boolean().default(false),
    }),
    run(ctx, a) {
      const place = ctx.place(a.id, 'member');
      const ws = place.workspaceId;
      if (a.parentId) ctx.placeIn(a.parentId, ws, 'member');
      if (place.transferId) throw invalid(t('It’s on its way to another property.'));
      if (!a.force && a.from !== undefined && place.parentId !== a.from && place.parentId !== a.parentId) {
        recordConflict(ctx, { workspaceId: ws, kind: 'place', targetId: a.id, mine: a.parentId, theirs: place.parentId });
        return { conflict: true };
      }
      const from = ctx.tree(ws).path(place.parentId);
      if (a.parentId === place.parentId && a.sort !== undefined) {
        ctx.db.update(s.places).set({ sort: a.sort }).where(eq(s.places.id, a.id)).run();
        ctx.placesChanged(ws);
        return { conflict: false };
      }
      reparent(ctx, place, a.parentId, a.sort);
      ctx.log({
        workspaceId: ws,
        placeId: a.id,
        type: 'moved',
        fromPlaceId: place.parentId,
        toPlaceId: a.parentId,
        data: { name: place.name, from, to: ctx.tree(ws).path(a.parentId) },
      });
      return { conflict: false };
    },
  }),

  'place.delete': command({
    role: 'member',
    route: 'DELETE /places/:id',
    args: z.object({ id: f.id, contents: z.union([z.literal('refuse'), z.literal('unsorted'), f.id]).default('refuse') }),
    run(ctx, { id, contents }) {
      const place = ctx.place(id, 'member');
      const ws = place.workspaceId;
      const branch = ctx.tree(ws).subtree(id);
      if (branch.some((p) => !ctx.canSee(ws, p.id))) throw invalid(t('Something in it can’t be moved by you.')); // LOC-8
      if (branch.some((p) => p.transferId)) throw invalid(t('Something in it is on its way to another property.'));
      const fixed = branch.filter((p) => p.id === id || p.type !== 'container');
      const bins = branch.filter(
        (p) =>
          p.id !== id &&
          p.type === 'container' &&
          !ctx
            .tree(ws)
            .chain(p.parentId)
            .some((x) => x.id !== id && x.type === 'container' && branch.includes(x)),
      );
      const inBins = new Set(
        bins.flatMap((b) =>
          ctx
            .tree(ws)
            .subtree(b.id)
            .map((p) => p.id),
        ),
      );
      const doomed = fixed.filter((p) => !inBins.has(p.id)).map((p) => p.id);
      const items = ctx.db
        .select()
        .from(s.items)
        .where(and(inArray(s.items.placeId, doomed), isNull(s.items.deletedAt)))
        .all();
      if ((items.length || bins.length) && contents === 'refuse') {
        throw new AppError(
          'needs_confirmation',
          tn(
            items.length + bins.length,
            'There is {count} thing in {place}. Move it first, or send it to Unsorted.',
            'There are {count} things in {place}. Move them first, or send them to Unsorted.',
            { place: place.name },
          ),
          { items: items.length, bins: bins.length },
        ); // LOC-5
      }
      const target = contents === 'unsorted' || contents === 'refuse' ? null : ctx.placeIn(contents, ws, 'member').id;
      if (target && doomed.includes(target)) throw invalid(t('Choose a place outside the one you’re deleting.'));
      const to = target ? ctx.tree(ws).path(target) : t('Unsorted');
      for (const item of items) {
        ctx.db.update(s.items).set({ placeId: target }).where(eq(s.items.id, item.id)).run();
        ctx.log(
          {
            workspaceId: ws,
            itemId: item.id,
            placeId: target,
            type: 'moved',
            fromPlaceId: item.placeId,
            toPlaceId: target,
            data: { name: item.name, from: ctx.tree(ws).path(item.placeId), to },
          },
          `moved.${item.id}`,
        );
      }
      for (const bin of bins) {
        const from = ctx.tree(ws).path(bin.parentId);
        reparent(ctx, bin, target);
        ctx.log(
          {
            workspaceId: ws,
            placeId: bin.id,
            type: 'moved',
            fromPlaceId: bin.parentId,
            toPlaceId: target,
            data: { name: bin.name, from, to },
          },
          `moved.${bin.id}`,
        );
      }
      ctx.db.update(s.places).set({ deletedAt: ctx.now }).where(inArray(s.places.id, doomed)).run();
      ctx.db
        .update(s.outlines)
        .set({ deletedAt: ctx.now })
        .where(and(inArray(s.outlines.placeId, doomed), isNull(s.outlines.deletedAt)))
        .run();
      ctx.placesChanged(ws);
      ctx.log({ workspaceId: ws, placeId: id, type: 'deleted', data: { name: place.name } });
      return { moved: items.length + bins.length };
    },
  }),

  'outline.set': command({
    role: 'member',
    route: 'POST /places/:placeId/outline',
    args: z.object({ placeId: f.id, photoId: f.id, points: f.points.nullable() }),
    run(ctx, a) {
      const place = ctx.place(a.placeId, 'member');
      const photo = ctx.db
        .select()
        .from(s.photos)
        .where(and(eq(s.photos.id, a.photoId), isNull(s.photos.deletedAt)))
        .get();
      if (!photo || photo.workspaceId !== place.workspaceId || photo.kind !== 'place' || photo.placeId !== place.parentId)
        throw invalid(t('Choose a photo of the place it’s in.'));
      const old = ctx.db
        .select()
        .from(s.outlines)
        .where(and(eq(s.outlines.placeId, a.placeId), eq(s.outlines.photoId, a.photoId)))
        .get();
      if (old)
        ctx.db
          .update(s.outlines)
          .set(a.points ? { points: a.points, deletedAt: null } : { deletedAt: ctx.now })
          .where(eq(s.outlines.id, old.id))
          .run();
      else if (a.points)
        ctx.db
          .insert(s.outlines)
          .values({ id: ctx.id('outline'), workspaceId: place.workspaceId, placeId: a.placeId, photoId: a.photoId, points: a.points })
          .run();
      return { ok: true };
    },
  }),

  /** Saves the record of a photo. The picture itself is uploaded to the same ID afterwards. */
  'photo.add': command({
    role: 'member',
    route: 'POST /workspaces/:workspaceId/photos',
    args: z.object({
      id: f.id,
      workspaceId: f.id,
      kind: z.enum(['place', 'item', 'loan', 'scan', 'cover']),
      ownerId: f.id,
      width: z.number().int().min(0).max(20_000).default(0),
      height: z.number().int().min(0).max(20_000).default(0),
      sort: z.number().optional(),
    }),
    run(ctx, a) {
      ctx.need(a.workspaceId, a.kind === 'cover' ? 'owner' : 'member');
      const columns = {
        place: s.photos.placeId,
        item: s.photos.itemId,
        loan: s.photos.loanId,
        scan: s.photos.scanId,
        cover: s.photos.workspaceId,
      };
      let owner: Partial<s.Photo>;
      let most = Infinity;
      if (a.kind === 'place') {
        owner = { placeId: ctx.placeIn(a.ownerId, a.workspaceId, 'member').id };
        most = 20;
      } else if (a.kind === 'item') {
        if (ctx.item(a.ownerId, 'member').workspaceId !== a.workspaceId) throw notFound();
        owner = { itemId: a.ownerId };
        most = LIMITS.itemPhotos; // ITM-6
      } else if (a.kind === 'loan') {
        const loan = ctx.db.select().from(s.loans).where(eq(s.loans.id, a.ownerId)).get();
        if (loan?.workspaceId !== a.workspaceId) throw notFound();
        ctx.item(loan.itemId, 'member', true);
        owner = { loanId: a.ownerId };
        most = 10;
      } else if (a.kind === 'scan') {
        const scan = ctx.db.select().from(s.scans).where(eq(s.scans.id, a.ownerId)).get();
        if (scan?.workspaceId !== a.workspaceId || !ctx.canSee(scan.workspaceId, scan.placeId)) throw notFound();
        owner = { scanId: a.ownerId };
        most = scan.purpose === 'room' ? 20 : LIMITS.scanPhotos; // BLK-2
      } else {
        if (a.ownerId !== a.workspaceId) throw notFound();
        owner = {};
      }
      const others = ctx.db
        .select()
        .from(s.photos)
        .where(and(eq(columns[a.kind], a.ownerId), eq(s.photos.kind, a.kind), isNull(s.photos.deletedAt)))
        .all();
      if (others.length >= most) throw invalid(t('That’s the most photos it can have: {n}.', { n: most }));
      ctx.db
        .insert(s.photos)
        .values({
          id: a.id,
          workspaceId: a.workspaceId,
          kind: a.kind,
          ...owner,
          width: a.width,
          height: a.height,
          sort: a.sort ?? Math.max(0, ...others.map((p) => p.sort)) + 1,
          takenBy: ctx.userId,
          createdAt: ctx.at,
        })
        .run();
      if (a.kind === 'cover') ctx.db.update(s.workspaces).set({ coverPhotoId: a.id }).where(eq(s.workspaces.id, a.workspaceId)).run();
      return { id: a.id };
    },
  }),

  'photo.delete': command({
    role: 'member',
    route: 'DELETE /photos/:id',
    args: z.object({ id: f.id }),
    run(ctx, { id }) {
      const photo = visiblePhoto(ctx, id, 'member');
      ctx.db.update(s.photos).set({ deletedAt: ctx.now }).where(eq(s.photos.id, id)).run();
      ctx.db.update(s.outlines).set({ deletedAt: ctx.now }).where(eq(s.outlines.photoId, id)).run();
      return { workspaceId: photo.workspaceId };
    },
  }),
};

/** A photo is as private as the thing it shows. */
/** A review names places and things, so it is only for people who may see all of them. */ // LOC-8
export function seesScan(ctx: Ctx, scan: s.Scan): boolean {
  if (scan.createdBy === ctx.userId) return ctx.canSee(scan.workspaceId, scan.placeId);
  const { items, places } = scan.suggestions;
  const things = items.map((i) => i.duplicateOf?.id).filter((x) => !!x) as string[];
  const kept = things.map((id) =>
    ctx.db.select({ p: s.items.placeId, w: s.items.workspaceId }).from(s.items).where(eq(s.items.id, id)).get(),
  );
  return (
    [scan.placeId, ...items.map((i) => i.placeId), ...places.map((p) => p.matchId)].every((id) => ctx.canSee(scan.workspaceId, id)) &&
    kept.every((i) => !i || ctx.canSee(i.w, i.p))
  );
}
export function visiblePhoto(ctx: Ctx, id: string, role: 'viewer' | 'member'): s.Photo {
  const photo = ctx.db
    .select()
    .from(s.photos)
    .where(and(eq(s.photos.id, id), isNull(s.photos.deletedAt)))
    .get();
  if (!photo) {
    ctx.ownRecordsOnly();
    throw notFound();
  }
  ctx.need(photo.workspaceId, role);
  const itemId = photo.itemId ?? (photo.loanId ? ctx.db.select().from(s.loans).where(eq(s.loans.id, photo.loanId)).get()?.itemId : null);
  const placeId =
    photo.placeId ??
    (itemId ? ctx.db.select().from(s.items).where(eq(s.items.id, itemId)).get()?.placeId : null) ??
    (photo.scanId ? ctx.db.select().from(s.scans).where(eq(s.scans.id, photo.scanId)).get()?.placeId : null);
  if (!ctx.canSee(photo.workspaceId, placeId ?? null)) throw notFound();
  const scan = photo.scanId && ctx.db.select().from(s.scans).where(eq(s.scans.id, photo.scanId)).get();
  if (scan && !seesScan(ctx, scan)) throw notFound();
  return photo;
}

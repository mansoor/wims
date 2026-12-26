import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { type Ctx, command, invalid, notFound } from './engine';
import * as f from './fields';
import { bands, boxPoints, cleanBox, compose, padded, within } from './geometry';
import { t, tn } from './i18n';
import { insertPlace } from './commands-places';
import * as s from './schema';
import { emptySuggestions, shelfFor, suggestionsSchema } from './suggestions';

const WHOLE: s.Box = { x: 0, y: 0, w: 1, h: 1 };
export function theScan(ctx: Ctx, id: string, role: 'viewer' | 'member' = 'member'): s.Scan {
  const scan = ctx.db.select().from(s.scans).where(eq(s.scans.id, id)).get();
  if (!scan) throw (ctx.ownRecordsOnly(), notFound());
  ctx.need(scan.workspaceId, role);
  if (!ctx.canSee(scan.workspaceId, scan.placeId)) throw notFound();
  return scan;
}
const photosOf = (ctx: Ctx, scanId: string) =>
  ctx.db
    .select()
    .from(s.photos)
    .where(and(eq(s.photos.scanId, scanId), eq(s.photos.kind, 'scan'), isNull(s.photos.deletedAt)))
    .all();
const open = (scan: s.Scan) => {
  if (scan.status === 'accepted' || scan.status === 'discarded') throw invalid(t('That review is already finished.'));
  return scan;
};

function copyPhoto(ctx: Ctx, from: s.Photo, id: string, to: Partial<s.Photo>, crop: s.Box) {
  const whole = crop.w === 1 && crop.h === 1 && !from.sourcePhotoId;
  ctx.db
    .insert(s.photos)
    .values({
      id,
      workspaceId: from.workspaceId,
      kind: 'item',
      ...to,
      sort: 1,
      takenBy: ctx.userId,
      createdAt: ctx.at,
      fileKey: whole ? from.fileKey : null,
      width: Math.round(from.width * crop.w),
      height: Math.round(from.height * crop.h),
      sourcePhotoId: from.sourcePhotoId ?? from.id,
      crop: from.crop ? compose(from.crop, crop) : crop,
    })
    .run();
  return id;
}
const outline = (ctx: Ctx, workspaceId: string, placeId: string, photoId: string, box: s.Box) =>
  ctx.db
    .insert(s.outlines)
    .values({ id: ctx.id(`o.${placeId}.${photoId}`), workspaceId, placeId, photoId, points: boxPoints(cleanBox(box)) })
    .run();

/** Saves every ticked item, each with its own part of the photo. */ // BLK-10, BLK-11
function acceptItems(ctx: Ctx, scan: s.Scan, list: s.ItemSuggestion[], photos: Map<string, s.Photo>) {
  const ws = scan.workspaceId;
  let added = 0;
  const applied: Record<string, number> = {};
  const containers: { id: string; name: string }[] = [];
  for (const i of list.filter((x) => x.on)) {
    if (i.flag === 'gone') continue;
    if (!i.name.trim()) throw invalid(t('Item {n} needs a name.', { n: i.n }));
    if (i.duplicateOf && i.duplicateChoice === 'skip') continue;
    if (i.placeId) ctx.placeIn(i.placeId, ws, 'member');
    if (i.duplicateOf && i.duplicateChoice === 'add') {
      const old = ctx.item(i.duplicateOf.id, 'member');
      if (old.workspaceId !== ws) throw notFound();
      ctx.db
        .update(s.items)
        .set({ quantity: old.quantity + i.quantity })
        .where(eq(s.items.id, old.id))
        .run();
      ctx.log(
        {
          workspaceId: ws,
          itemId: old.id,
          placeId: old.placeId,
          type: 'edited',
          data: { name: old.name, changes: { quantity: { from: old.quantity, to: old.quantity + i.quantity } } },
        },
        `more.${i.id}`,
      );
      applied[old.id] = (applied[old.id] ?? 0) + i.quantity;
      added++;
      continue;
    }
    const photo = photos.get(i.photoId);
    if (i.container) {
      // BLK-16: a closed box becomes a place that can hold things.
      const place = insertPlace(ctx, {
        id: ctx.id(`bin.${i.id}`),
        workspaceId: ws,
        parentId: i.placeId,
        type: 'container',
        kind: /box|bag|case/i.exec(i.name)?.[0]?.toLowerCase() ?? 'bin',
        name: i.name,
        color: i.color,
        nameEdited: false,
      });
      containers.push({ id: place.id, name: place.name });
      if (photo) copyPhoto(ctx, photo, ctx.id(`p.${i.id}`), { kind: 'place', placeId: place.id }, i.box ? padded(i.box) : WHOLE);
      ctx.log(
        { workspaceId: ws, placeId: place.id, type: 'added', data: { name: place.name, to: ctx.tree(ws).path(i.placeId) } },
        `added.${i.id}`,
      );
    } else {
      const itemId = ctx.id(`item.${i.id}`);
      ctx.db
        .insert(s.items)
        .values({
          id: itemId,
          workspaceId: ws,
          placeId: i.placeId,
          name: i.name.trim(),
          category: i.category,
          color: i.color,
          brand: i.brand,
          tags: i.tags,
          keywords: i.keywords,
          quantity: i.quantity,
          scanId: scan.id,
          createdBy: ctx.userId,
          createdAt: ctx.at,
        })
        .run();
      if (photo) copyPhoto(ctx, photo, ctx.id(`p.${i.id}`), { itemId }, i.box ? padded(i.box) : WHOLE);
      ctx.log(
        {
          workspaceId: ws,
          itemId,
          placeId: i.placeId,
          type: 'added',
          data: { name: i.name, to: ctx.tree(ws).path(i.placeId) || t('Unsorted') },
        },
        `added.${i.id}`,
      );
    }
    added++;
  }
  // The shelf photo also becomes the picture people see in directions, if there is none yet.
  if (scan.purpose === 'shelf' && scan.placeId) {
    const place = ctx.tree(ws).get(scan.placeId);
    const has = ctx.db
      .select()
      .from(s.photos)
      .where(and(eq(s.photos.placeId, scan.placeId), eq(s.photos.kind, 'place'), isNull(s.photos.deletedAt)))
      .get();
    const first = photos.values().next().value;
    if (place && !has && first) copyPhoto(ctx, first, ctx.id('placephoto'), { kind: 'place', placeId: place.id }, WHOLE);
  }
  return { added, applied, containers };
}

/** Saves the places found in a room, with outlines on its photos. */ // SCN-4, SCN-5, LOC-1
function acceptPlaces(ctx: Ctx, scan: s.Scan, list: s.PlaceSuggestion[], photos: Map<string, s.Photo>, roomName: string) {
  const ws = scan.workspaceId;
  const roomId =
    scan.placeId ??
    insertPlace(ctx, { id: ctx.id('room'), workspaceId: ws, parentId: null, type: 'room', kind: roomName, nameEdited: false }).id;
  if (!scan.placeId)
    ctx.log({ workspaceId: ws, placeId: roomId, type: 'added', data: { name: ctx.tree(ws).get(roomId)!.name } }, 'added.room');
  const roomPhotos = new Map<string, s.Photo>();
  for (const p of photos.values()) {
    const id = copyPhoto(ctx, p, ctx.id(`room.${p.id}`), { kind: 'place', placeId: roomId, sort: p.sort }, WHOLE);
    ctx.db.update(s.photos).set({ sort: p.sort }).where(eq(s.photos.id, id)).run();
    roomPhotos.set(p.id, { ...p, id });
  }
  const chosen = list.filter((p) => p.accepted);
  const units = chosen.filter((p) => p.type !== 'container');
  const saved = new Map<string, { id: string; sections: string[]; ownPhoto: string | null }>();
  let added = 0;
  for (const p of [...units, ...chosen.filter((x) => x.type === 'container')]) {
    const spot = p.type === 'container' ? shelfFor(p, units) : null;
    const home = spot && saved.get(spot.unit.id);
    const parentId = home ? (home.sections[spot.section] ?? home.id) : roomId;
    const source = photos.get(p.photoId);
    let placeId = p.matchId && ctx.tree(ws).get(p.matchId) ? ctx.placeIn(p.matchId, ws, 'member').id : null;
    if (placeId) {
      const old = ctx.tree(ws).get(placeId)!;
      // Auto-naming rule 5: a rescan never changes a name a person has edited.
      if (p.name && p.name !== old.name)
        ctx.db.update(s.places).set({ name: p.name, nameEdited: true }).where(eq(s.places.id, placeId)).run();
      ctx.placesChanged(ws);
    } else {
      placeId = insertPlace(ctx, {
        id: ctx.id(`place.${p.id}`),
        workspaceId: ws,
        parentId,
        type: p.type,
        kind: p.kind,
        name: p.name || undefined,
        nameEdited: p.drawn,
        color: p.color,
        label: p.label,
        wall: p.wall,
        side: p.side,
        landmark: p.landmark,
      }).id;
      ctx.log(
        { workspaceId: ws, placeId, type: 'added', data: { name: ctx.tree(ws).get(placeId)!.name, to: ctx.tree(ws).path(parentId) } },
        `added.${p.id}`,
      );
      added++;
    }
    const sections = ctx
      .tree(ws)
      .children(placeId)
      .filter((c) => c.type === 'section')
      .map((c) => c.id);
    for (let i = sections.length; i < p.sections.count; i++)
      sections.push(
        insertPlace(ctx, {
          id: ctx.id(`section.${p.id}.${i}`),
          workspaceId: ws,
          parentId: placeId,
          type: 'section',
          kind: p.sections.kind || 'shelf',
          sort: i + 1,
        }).id,
      );
    let ownPhoto: string | null = null;
    if (source && p.box) {
      if (parentId === roomId) outline(ctx, ws, placeId, roomPhotos.get(p.photoId)!.id, p.box);
      else if (home?.ownPhoto && parentId === home.id) outline(ctx, ws, placeId, home.ownPhoto, within(p.box, spot!.unit.box!));
      const hasPhoto = ctx.db
        .select()
        .from(s.photos)
        .where(and(eq(s.photos.placeId, placeId), eq(s.photos.kind, 'place'), isNull(s.photos.deletedAt)))
        .get();
      if (!hasPhoto) {
        ownPhoto = copyPhoto(ctx, source, ctx.id(`own.${p.id}`), { kind: 'place', placeId }, p.box);
        const even = bands(sections.length, /door/.test(p.sections.kind));
        sections.forEach((id, i) => {
          const b = p.sections.boxes[i];
          outline(ctx, ws, id, ownPhoto!, b ? within(b, p.box!) : even[i]!);
        });
        // A picture of each shelf, so a bin on it can be outlined too.
        if (home && spot!.section >= 0 && parentId === home.sections[spot!.section])
          shelfPicture(ctx, source, spot!, parentId, placeId, p.box);
      }
    }
    saved.set(p.id, { id: placeId, sections, ownPhoto });
  }
  return { added, roomId };
}
function shelfPicture(
  ctx: Ctx,
  source: s.Photo,
  spot: NonNullable<ReturnType<typeof shelfFor>>,
  sectionId: string,
  binId: string,
  binBox: s.Box,
) {
  const unitBox = spot.unit.box!;
  const shelfBox = spot.unit.sections.boxes[spot.section] ?? compose(unitBox, bands(spot.unit.sections.count)[spot.section]!);
  const photoId = ctx.id(`shelf.${sectionId}`);
  if (!ctx.db.select().from(s.photos).where(eq(s.photos.id, photoId)).get()) {
    if (
      ctx.db
        .select()
        .from(s.photos)
        .where(and(eq(s.photos.placeId, sectionId), isNull(s.photos.deletedAt)))
        .get()
    )
      return;
    copyPhoto(ctx, source, photoId, { kind: 'place', placeId: sectionId }, shelfBox);
  }
  outline(ctx, source.workspaceId, binId, photoId, within(binBox, shelfBox));
}

export const scanCommands = {
  'scan.create': command({
    role: 'member',
    route: 'POST /workspaces/:workspaceId/scans',
    args: z.object({
      id: f.id,
      workspaceId: f.id,
      purpose: z.enum(['room', 'shelf', 'one']),
      placeId: f.id.nullable().default(null),
      title: f.short.default(''),
    }),
    run(ctx, a) {
      ctx.need(a.workspaceId, 'member');
      if (a.placeId) ctx.placeIn(a.placeId, a.workspaceId, 'member');
      ctx.db
        .insert(s.scans)
        .values({ ...a, status: 'draft', suggestions: emptySuggestions(), createdBy: ctx.userId, createdAt: ctx.at, updatedAt: ctx.at })
        .run();
      return { id: a.id };
    },
  }),
  /** Keeps an unfinished review as a draft. */ // BLK-13, SCN-7
  'scan.save': command({
    role: 'member',
    route: 'PATCH /scans/:id',
    args: z.object({ id: f.id, placeId: f.id.nullable().optional(), title: f.short.optional(), suggestions: suggestionsSchema.optional() }),
    run(ctx, { id, ...set }) {
      const scan = open(theScan(ctx, id));
      if (set.placeId) ctx.placeIn(set.placeId, scan.workspaceId, 'member');
      ctx.db
        .update(s.scans)
        .set({ ...set, updatedAt: ctx.at })
        .where(eq(s.scans.id, id))
        .run();
      return { ok: true };
    },
  }),
  'scan.discard': command({
    role: 'member',
    route: 'DELETE /scans/:id',
    args: z.object({ id: f.id }),
    run(ctx, { id }) {
      open(theScan(ctx, id));
      ctx.db.update(s.scans).set({ status: 'discarded', updatedAt: ctx.at }).where(eq(s.scans.id, id)).run();
      ctx.db
        .update(s.photos)
        .set({ deletedAt: ctx.now })
        .where(and(eq(s.photos.scanId, id), isNull(s.photos.deletedAt)))
        .run();
      return { ok: true };
    },
  }),
  /** The only way suggestions become saved records. */ // BLK-4
  'scan.accept': command({
    role: 'member',
    route: 'POST /scans/:id/accept',
    args: z.object({ id: f.id, suggestions: suggestionsSchema }),
    run(ctx, { id, suggestions }) {
      const scan = open(theScan(ctx, id));
      const photos = new Map(
        photosOf(ctx, id)
          .sort((a, b) => a.sort - b.sort)
          .map((p) => [p.id, p]),
      );
      for (const x of [...suggestions.items, ...suggestions.places])
        if (!photos.has(x.photoId)) throw invalid(t('A photo is missing from this review.'));
      let result: { added: number; roomId?: string; containers?: { id: string; name: string }[] };
      let applied: Record<string, number> = {};
      if (scan.purpose === 'room')
        result = acceptPlaces(ctx, scan, suggestions.places, photos, suggestions.roomType || scan.title || t('room'));
      else {
        const done = acceptItems(ctx, scan, suggestions.items, photos);
        applied = done.applied;
        result = { added: done.added, containers: done.containers };
        for (const itemId of suggestions.goneItemIds) {
          const item = ctx.item(itemId, 'member');
          if (item.missingSince) continue;
          ctx.db.update(s.items).set({ missingBy: ctx.userId, missingSince: ctx.at }).where(eq(s.items.id, itemId)).run();
          ctx.log(
            { workspaceId: scan.workspaceId, itemId, placeId: item.placeId, type: 'missing', data: { name: item.name } },
            `gone.${itemId}`,
          );
        }
      }
      ctx.db
        .update(s.scans)
        .set({ status: 'accepted', suggestions, placeId: result.roomId ?? scan.placeId, error: '', applied, updatedAt: ctx.at })
        .where(eq(s.scans.id, id))
        .run();
      return result;
    },
  }),
  /** Takes back a group just after adding it. */ // BLK-15
  'scan.undo': command({
    role: 'member',
    route: 'POST /scans/:id/undo',
    args: z.object({ id: f.id }),
    run(ctx, { id }) {
      const scan = theScan(ctx, id);
      if (scan.status !== 'accepted' || scan.purpose === 'room') throw invalid(t('There is nothing to undo.'));
      if (scan.createdBy !== ctx.userId || ctx.now - scan.updatedAt > 3_600_000)
        throw invalid(t('It’s too late to undo that. You can still delete the items.'));
      const items = ctx.db
        .select()
        .from(s.items)
        .where(and(eq(s.items.scanId, id), isNull(s.items.deletedAt)))
        .all();
      for (const i of items)
        if (
          i.transferId ||
          ctx.db
            .select()
            .from(s.loans)
            .where(and(eq(s.loans.itemId, i.id), isNull(s.loans.closedAt)))
            .get()
        )
          throw invalid(t('{item} has been lent or sent since then.', { item: i.name }));
      if (items.length)
        ctx.db
          .update(s.items)
          .set({ deletedAt: ctx.now, scanId: null })
          .where(
            inArray(
              s.items.id,
              items.map((i) => i.id),
            ),
          )
          .run();
      for (const [itemId, more] of Object.entries(scan.applied)) {
        const item = ctx.db.select().from(s.items).where(eq(s.items.id, itemId)).get();
        if (item)
          ctx.db
            .update(s.items)
            .set({ quantity: Math.max(1, item.quantity - more) })
            .where(eq(s.items.id, itemId))
            .run();
      }
      const bins = ctx.db
        .select()
        .from(s.events)
        .where(
          and(
            eq(s.events.workspaceId, scan.workspaceId),
            eq(s.events.at, scan.updatedAt),
            eq(s.events.type, 'added'),
            isNull(s.events.itemId),
          ),
        )
        .all();
      for (const b of bins)
        if (
          b.placeId &&
          !ctx.db
            .select()
            .from(s.items)
            .where(and(eq(s.items.placeId, b.placeId), isNull(s.items.deletedAt)))
            .get()
        )
          ctx.db.update(s.places).set({ deletedAt: ctx.now }).where(eq(s.places.id, b.placeId)).run();
      ctx.placesChanged(scan.workspaceId);
      ctx.db.update(s.scans).set({ status: 'ready', applied: {}, updatedAt: ctx.at }).where(eq(s.scans.id, id)).run();
      ctx.log({
        workspaceId: scan.workspaceId,
        type: 'deleted',
        data: { name: tn(items.length, '{count} item just added', '{count} items just added'), count: items.length },
      });
      return { ok: true };
    },
  }),
};

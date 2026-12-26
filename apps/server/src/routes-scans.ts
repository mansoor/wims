import { and, eq, isNull } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import {
  AppError,
  emptySuggestions,
  findDuplicate,
  knownItems,
  reviewItems,
  reviewPlaces,
  t,
  theScan,
  type ScanSuggestions,
} from '@wims/core';
import { personMessage } from './ai';
import { newId } from './auth';
import { ctxFor, type Deps, type Req } from './deps';
import { cleanPicture } from './photos';
import * as s from './schema';

export function scanRoutes(app: FastifyInstance, d: Deps) {
  /** Nothing leaves this server until the person has agreed to who gets it. */ // AI-6
  const mayAsk = (userId: string, kind: 'rooms' | 'items') => {
    const about = d.ai.about();
    if (!about[kind]) throw new AppError('invalid', t('AI is off on this server.'));
    if (d.auth.info(userId)!.prefs.aiConsent !== about.consent)
      throw new AppError(
        'needs_confirmation',
        t('Please agree first. Your photos would go to {names}.', { names: about.names.join(', ') }),
        {
          names: about.names,
          consent: about.consent,
        },
      );
  };
  const photosOf = (scanId: string) =>
    d.db
      .select()
      .from(s.photos)
      .where(and(eq(s.photos.scanId, scanId), eq(s.photos.kind, 'scan'), isNull(s.photos.deletedAt)))
      .orderBy(s.photos.sort, s.photos.createdAt)
      .all();

  /** Puts the photos in the queue. The answer arrives on the scan itself, so the person can leave and come back. */ // BLK-13, SCN-7
  app.post('/api/scans/:id/identify', (req: Req) => {
    const { userId } = d.auth.requireUser(req);
    const scan = theScan(ctxFor(d.db, userId), req.params.id!, 'member');
    if (scan.status === 'queued' || scan.status === 'working') return { ok: true };
    if (scan.status === 'accepted' || scan.status === 'discarded') throw new AppError('invalid', t('That review is already finished.'));
    mayAsk(userId, scan.purpose === 'room' ? 'rooms' : 'items');
    const photos = photosOf(scan.id);
    if (!photos.length) throw new AppError('invalid', t('Take a photo first.'));
    if (photos.some((p) => !p.fileKey)) throw new AppError('conflict', t('Some photos haven’t arrived yet.'));
    d.db.transaction((tx) => {
      tx.update(s.scans).set({ status: 'queued', error: '', updatedAt: Date.now() }).where(eq(s.scans.id, scan.id)).run();
    });
    d.jobs.add('identify', { scanId: scan.id, userId });
    return { ok: true };
  });

  d.jobs.handle('identify', async (payload) => {
    const { scanId, userId } = payload as { scanId: string; userId: string };
    const now = () => d.db.select().from(s.scans).where(eq(s.scans.id, scanId)).get();
    const waiting = (x: s.Scan | undefined): x is s.Scan => x?.status === 'queued' || x?.status === 'working';
    const scan = now();
    if (!waiting(scan)) return;
    const set = (values: Partial<s.Scan>) => {
      // The person may have thrown the scan away in the meantime.
      if (waiting(now()))
        d.db
          .update(s.scans)
          .set({ ...values, updatedAt: Date.now() })
          .where(eq(s.scans.id, scanId))
          .run();
    };
    set({ status: 'working' });
    try {
      const photos = photosOf(scanId);
      const files = await Promise.all(photos.map((p) => d.photos.file(p, 'full')));
      const photoIds = photos.map((p) => p.id);
      const id = () => newId();
      let found: ScanSuggestions;
      if (scan.purpose === 'room') {
        const { roomType, places } = await d.ai.mapRoom(files);
        const tree = ctxFor(d.db, userId).tree(scan.workspaceId);
        found = reviewPlaces(places, { photoIds, roomId: scan.placeId, roomType, tree, id });
      } else {
        const shelves = ctxFor(d.db, userId)
          .tree(scan.workspaceId)
          .children(scan.placeId ?? '')
          .filter((p) => p.type === 'section').length;
        const items = await d.ai.findItems(files, { shelves });
        const ctx = ctxFor(d.db, userId);
        // Only things this person can see count as possible duplicates.
        found = reviewItems(items, {
          photoIds,
          placeId: scan.placeId,
          tree: ctx.tree(scan.workspaceId),
          known: knownItems(ctx, scan.workspaceId),
          id,
        });
      }
      // What the person drew while waiting stays.
      const mine = now()?.suggestions ?? emptySuggestions();
      const all = <T extends { n: number; drawn: boolean }>(a: T[], b: T[]) =>
        [...a, ...b.filter((x) => x.drawn)].map((x, i) => ({ ...x, n: i + 1 }));
      set({
        status: 'ready',
        error: '',
        suggestions: { ...found, items: all(found.items, mine.items), places: all(found.places, mine.places) },
      });
    } catch (e) {
      app.log.warn(`Identifying photos failed: ${(e as Error).message}`);
      set({ status: 'failed', error: personMessage(e) });
    }
  });

  /** Suggests the details of one item. Nothing is kept, not even the photo. */ // ITM-1
  app.post('/api/workspaces/:workspaceId/identify-item', { bodyLimit: 40 * 1024 * 1024 }, async (req: Req) => {
    const { userId } = d.auth.requireUser(req);
    const ws = req.params.workspaceId!;
    ctxFor(d.db, userId).need(ws, 'member');
    mayAsk(userId, 'items');
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new AppError('invalid', t('No picture was sent.'));
    const picture = await cleanPicture(req.body);
    try {
      const best = (await d.ai.findItems([picture], { one: true })).sort((a, b) => b.confidence - a.confidence)[0];
      if (!best) return { item: null };
      const { name, category, quantity, color, brand, tags, keywords } = best;
      const ctx = ctxFor(d.db, userId);
      return {
        item: { name, category, quantity, color, brand, tags, keywords },
        duplicateOf: findDuplicate(name, knownItems(ctx, ws), ctx.tree(ws)), // ITM-8
      };
    } catch (e) {
      throw e instanceof AppError ? e : new AppError('unavailable', personMessage(e));
    }
  });
}

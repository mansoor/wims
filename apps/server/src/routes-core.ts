import { createReadStream } from 'node:fs';
import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError, collectChanges, commands, execute, fields as f, registry, t, visiblePhoto, type Op, type OpResult } from '@wims/core';
import { newId } from './auth';
import { coreDb } from './db';
import { ctxFor, type Deps, type Req } from './deps';
import { parse } from './parse';
import { SIZES, type Size } from './photos';
import * as s from './schema';

/** Runs a change once. Sending it again gives the first answer and changes nothing. */
export function applyOp(d: Pick<Deps, 'db'>, userId: string, op: Op): unknown {
  const def = Object.hasOwn(commands, op.name) ? registry[op.name] : undefined;
  if (!def) throw new AppError('invalid', t('This server doesn’t know how to do that. Please update it.'));
  return d.db.transaction((tx) => {
    const earlier = tx.select().from(s.appliedOps).where(eq(s.appliedOps.opId, op.id)).get();
    if (earlier) {
      if (earlier.userId !== userId) throw new AppError('conflict', t('That change was already made by someone else.'));
      return JSON.parse(earlier.result) as unknown;
    }
    const result = execute(def, { db: coreDb(tx as unknown as Deps['db']), userId, opId: op.id, at: op.at, server: true }, op.args);
    tx.insert(s.appliedOps)
      .values({ opId: op.id, userId, result: JSON.stringify(result ?? null), at: Date.now() })
      .run();
    return result;
  });
}

export function coreRoutes(app: FastifyInstance, d: Deps) {
  /** Work that follows a change, but must not hold it up. */
  const after = (name: string) => {
    if (name === 'scan.accept') void d.photos.fillCrops();
  };
  // One route for every command and query, all through the same check.
  for (const [name, def] of Object.entries(registry)) {
    const [method, path] = def.route.split(' ') as ['GET' | 'POST' | 'PATCH' | 'DELETE', string];
    app.route({
      method,
      url: `/api${path}`,
      handler: (req: Req) => {
        const { userId } = d.auth.requireUser(req);
        const args = { ...(req.query as object), ...((req.body as object | undefined) ?? {}), ...(req.params as object) };
        if (def.kind === 'query') return execute(def, { db: coreDb(d.db), userId, opId: '', server: true }, args);
        const id = req.headers['x-op-id'] === undefined ? newId() : parse(f.id, req.headers['x-op-id']);
        const result = applyOp(d, userId, { id, name, args: args as Record<string, unknown>, at: Date.now() });
        after(name);
        return result ?? { ok: true };
      },
    });
  }

  const syncBody = z.object({
    cursors: z.record(z.string().max(200), z.string().max(80)).default({}),
    ops: z
      .array(z.object({ id: f.id, name: z.string().max(60), args: z.record(z.string(), z.unknown()), at: z.number().int().positive() }))
      .max(200)
      .default([]),
    /** Ask only for these workspaces. */
    only: z.array(f.id).max(50).optional(),
  });
  // NET-8, AUD-9
  app.post('/api/sync', { bodyLimit: 16 * 1024 * 1024 }, (req: Req) => {
    const { userId } = d.auth.requireUser(req);
    const a = parse(syncBody, req.body);
    const results: OpResult[] = a.ops.map((op) => {
      try {
        const result = applyOp(d, userId, op);
        after(op.name);
        return { id: op.id, ok: true, result };
      } catch (e) {
        if (!(e instanceof AppError)) throw e;
        return { id: op.id, ok: false, code: e.code, message: e.message };
      }
    });
    return {
      results,
      pull: collectChanges(coreDb(d.db), userId, a.cursors, a.only),
      // NET-3: a changed address reaches every phone that can still connect.
      addresses: d.settings.get('addresses'),
      historyMonths: d.settings.get('historyMonths'),
      now: Date.now(),
    };
  });

  app.addContentTypeParser(/^(image\/|application\/octet-stream)/, { parseAs: 'buffer', bodyLimit: 40 * 1024 * 1024 }, (_req, body, done) =>
    done(null, body),
  );
  app.put('/api/photos/:id/file', { bodyLimit: 40 * 1024 * 1024 }, async (req: Req) => {
    const { userId } = d.auth.requireUser(req);
    const photo = visiblePhoto(ctxFor(d.db, userId), req.params.id!, 'member');
    if (photo.fileKey) return { ok: true };
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw new AppError('invalid', t('No picture was sent.'));
    await d.photos.save(photo.id, req.body);
    return { ok: true };
  });
  app.get('/api/photos/:id/:size', async (req: Req, reply) => {
    const { userId } = d.auth.requireUser(req);
    const size = req.params.size as Size;
    if (!Object.hasOwn(SIZES, size)) throw new AppError('not_found', t('There is nothing at that address.'));
    // Membership is checked every time, so a link is useless to anyone else.
    const photo = visiblePhoto(ctxFor(d.db, userId), req.params.id!, 'viewer');
    const path = await d.photos.file(photo, size);
    void reply.header('cache-control', 'private, max-age=86400').type('image/jpeg');
    return reply.send(createReadStream(path));
  });
}

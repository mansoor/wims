import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { LIMITS, WORKSPACE_COLORS } from './config';
import { type Ctx, AppError, command, invalid, notFound } from './engine';
import * as f from './fields';
import { t } from './i18n';
import * as s from './schema';

const DAY = 86_400_000;
const looks = { address: f.note, color: f.color, icon: z.string().max(30) };

/** Every workspace keeps at least one owner. */ // MEM-3
function keepAnOwner(ctx: Ctx, workspaceId: string, leaving: string) {
  if (!ctx.membersOf(workspaceId).some((m) => m.role === 'owner' && m.userId !== leaving)) {
    throw new AppError('conflict', t('A workspace needs at least one owner. Make someone else an owner first.'));
  }
}
export function memberRow(ctx: Ctx, workspaceId: string, userId: string) {
  return ctx.db
    .select()
    .from(s.memberships)
    .where(and(eq(s.memberships.workspaceId, workspaceId), eq(s.memberships.userId, userId)))
    .get();
}
/** Adds someone, or raises the role of someone already there. */
export function addMember(ctx: Ctx, workspaceId: string, userId: string, role: s.Membership['role']) {
  const old = memberRow(ctx, workspaceId, userId);
  if (old && !old.removedAt) return;
  if (old) ctx.db.update(s.memberships).set({ role, removedAt: null }).where(eq(s.memberships.id, old.id)).run();
  else
    ctx.db
      .insert(s.memberships)
      .values({ id: ctx.id(`member.${workspaceId}.${userId}`), workspaceId, userId, role, createdAt: ctx.now })
      .run();
}

export const workspaceCommands = {
  'workspace.create': command({
    role: 'user',
    online: true,
    route: 'POST /workspaces',
    args: z.object({ id: f.id, name: f.name, type: f.workspaceType, ...f.optional(looks) }),
    run(ctx, a) {
      ctx.ownRecordsOnly();
      const count = ctx.myWorkspaceIds().length;
      ctx.db
        .insert(s.workspaces)
        .values({ ...a, color: a.color ?? WORKSPACE_COLORS[count % WORKSPACE_COLORS.length]!, createdAt: ctx.now })
        .run();
      addMember(ctx, a.id, ctx.userId, 'owner');
      return { id: a.id };
    },
  }),
  'workspace.edit': command({
    role: 'owner',
    online: true,
    route: 'PATCH /workspaces/:id',
    args: z.object({ id: f.id, ...f.optional({ name: f.name, type: f.workspaceType, ...looks }) }),
    run(ctx, { id, ...set }) {
      ctx.need(id, 'owner');
      const old = ctx.db.select().from(s.workspaces).where(eq(s.workspaces.id, id)).get()!;
      ctx.db
        .update(s.workspaces)
        .set({ ...set, name: set.name ?? old.name })
        .where(eq(s.workspaces.id, id))
        .run();
      ctx.log({ workspaceId: id, type: 'workspace_edited', data: { name: set.name ?? old.name } });
      return { ok: true };
    },
  }),
  'workspace.delete': command({
    role: 'owner',
    online: true,
    route: 'DELETE /workspaces/:id',
    args: z.object({ id: f.id }),
    run(ctx, { id }) {
      ctx.need(id, 'owner');
      const leaving = ctx.db
        .select()
        .from(s.transfers)
        .where(and(eq(s.transfers.sourceId, id), eq(s.transfers.status, 'in_transit')))
        .get();
      if (leaving) throw invalid(t('Things from here are still on their way. Finish or cancel those transfers first.'));
      ctx.db.update(s.workspaces).set({ deletedAt: ctx.now }).where(eq(s.workspaces.id, id)).run(); // WS-6
      return { ok: true };
    },
  }),
  'workspace.restore': command({
    role: 'owner',
    online: true,
    route: 'POST /workspaces/:id/restore',
    args: z.object({ id: f.id }),
    run(ctx, { id }) {
      ctx.need(id, 'owner', true);
      const w = ctx.db.select().from(s.workspaces).where(eq(s.workspaces.id, id)).get()!;
      if (w.deletedAt && w.deletedAt < ctx.now - LIMITS.restoreDays * DAY) throw notFound();
      ctx.db
        .update(s.workspaces)
        .set({ deletedAt: null, epoch: w.epoch + 1 })
        .where(eq(s.workspaces.id, id))
        .run();
      return { ok: true };
    },
  }),
  'member.role': command({
    role: 'owner',
    online: true,
    route: 'PATCH /workspaces/:workspaceId/members/:userId',
    args: z.object({ workspaceId: f.id, userId: f.id, role: f.role }),
    run(ctx, a) {
      ctx.need(a.workspaceId, 'owner');
      const m = memberRow(ctx, a.workspaceId, a.userId);
      if (!m || m.removedAt) throw notFound();
      if (m.role === 'owner' && a.role !== 'owner') keepAnOwner(ctx, a.workspaceId, a.userId);
      ctx.db.update(s.memberships).set({ role: a.role }).where(eq(s.memberships.id, m.id)).run();
      ctx.log({ workspaceId: a.workspaceId, type: 'member_changed', data: { person: ctx.userName(a.userId), role: a.role } });
      return { ok: true };
    },
  }),
  /** An owner removes someone, or anyone leaves. */ // MEM-2
  'member.remove': command({
    role: 'viewer',
    online: true,
    route: 'DELETE /workspaces/:workspaceId/members/:userId',
    args: z.object({ workspaceId: f.id, userId: f.id }),
    run(ctx, a) {
      ctx.need(a.workspaceId, a.userId === ctx.userId ? 'viewer' : 'owner');
      const m = memberRow(ctx, a.workspaceId, a.userId);
      if (!m || m.removedAt) throw notFound();
      if (m.role === 'owner') keepAnOwner(ctx, a.workspaceId, a.userId);
      ctx.db.update(s.memberships).set({ removedAt: ctx.now }).where(eq(s.memberships.id, m.id)).run();
      ctx.db
        .update(s.conflicts)
        .set({ resolvedAt: ctx.now })
        .where(and(eq(s.conflicts.userId, a.userId), eq(s.conflicts.workspaceId, a.workspaceId), isNull(s.conflicts.resolvedAt)))
        .run();
      ctx.log({ workspaceId: a.workspaceId, type: 'member_removed', data: { person: ctx.userName(a.userId) } });
      return { ok: true };
    },
  }),
};

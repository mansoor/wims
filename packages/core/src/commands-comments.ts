import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import type { Role } from './config';
import { AppError, command, type Ctx, invalid, notFound } from './engine';
import * as f from './fields';
import { t } from './i18n';
import * as s from './schema';

/** The item or place a comment is about. A comment is seen by exactly the people who see that. */ // MEM-7, LOC-8
export function commentTarget(ctx: Ctx, on: { itemId?: string | null; placeId?: string | null }, role: Role) {
  if (!on.itemId === !on.placeId) throw new AppError('invalid', t('Choose one item or place.'));
  if (on.itemId) {
    const { id, name, workspaceId, placeId } = ctx.item(on.itemId, role);
    return { itemId: id, placeId: null, name, workspaceId, seenIn: placeId };
  }
  const { id, name, workspaceId } = ctx.place(on.placeId!, role);
  return { itemId: null, placeId: id, name, workspaceId, seenIn: id };
}

export const commentCommands = {
  'comment.add': command({
    role: 'member',
    route: 'POST /comments',
    args: z.object({
      id: f.id,
      itemId: f.id.optional(),
      placeId: f.id.optional(),
      text: z.string().trim().min(1).max(2000),
      /** People who get a message about it. */
      to: z.array(f.id).max(50).default([]),
    }),
    run(ctx, a) {
      const on = commentTarget(ctx, a, 'member');
      const to = [...new Set(a.to)].filter((id) => id !== ctx.userId);
      const members = new Set(ctx.membersOf(on.workspaceId).map((m) => m.userId));
      if (to.some((id) => !members.has(id))) throw invalid(t('That person isn’t in this workspace.'));
      if (to.some((id) => !ctx.canSee(on.workspaceId, on.seenIn, id))) throw invalid(t('It is in a private place that they can’t see.')); // LOC-8
      ctx.db
        .insert(s.comments)
        .values({
          id: a.id,
          workspaceId: on.workspaceId,
          itemId: on.itemId,
          placeId: on.placeId,
          text: a.text,
          toUserIds: to,
          createdBy: ctx.userId,
          createdAt: ctx.at,
        })
        .run();
      // The message leads to the comment but doesn't repeat it, so deleting the comment is enough.
      for (const userId of to)
        ctx.notify(
          userId,
          {
            type: 'comment',
            workspaceId: on.workspaceId,
            data: {
              ...(on.itemId ? { itemId: on.itemId } : { placeId: on.placeId! }),
              itemName: on.name,
              fromUserId: ctx.userId,
              fromName: ctx.userName(ctx.userId),
            },
          },
          'comment',
        );
      return { id: a.id };
    },
  }),
  'comment.delete': command({
    role: 'member',
    route: 'DELETE /comments/:id',
    args: z.object({ id: f.id }),
    run(ctx, { id }) {
      const c = ctx.db
        .select()
        .from(s.comments)
        .where(and(eq(s.comments.id, id), isNull(s.comments.deletedAt)))
        .get();
      if (!c) {
        ctx.checked = true;
        throw notFound();
      }
      const on = commentTarget(ctx, c, 'member');
      if (c.createdBy !== ctx.userId) ctx.need(on.workspaceId, 'owner');
      ctx.db.update(s.comments).set({ deletedAt: ctx.now, text: '' }).where(eq(s.comments.id, id)).run();
      return { ok: true };
    },
  }),
};

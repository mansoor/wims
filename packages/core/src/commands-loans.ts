import { and, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { type Ctx, AppError, command, invalid, notFound } from './engine';
import * as f from './fields';
import { t } from './i18n';
import { openLoans, placeItem, quantityOut } from './commands-items';
import * as s from './schema';

const person = z.object({ id: f.id, name: f.name.optional(), phone: f.short.optional(), email: f.short.optional() });
const remind = z.object({ on: z.boolean(), daysBefore: z.number().int().min(0).max(60) });
const terms = {
  startOn: f.day,
  dueOn: f.day.nullable().default(null),
  condition: f.note.default(''),
  note: f.note.default(''),
  remind: remind.default({ on: true, daysBefore: 1 }),
};

/** Uses a saved person, or saves a new one. */ // LON-3
function usePerson(ctx: Ctx, workspaceId: string, p: z.output<typeof person>): s.Person {
  const known = ctx.db.select().from(s.people).where(eq(s.people.id, p.id)).get();
  if (known) {
    if (known.workspaceId !== workspaceId || known.deletedAt) throw notFound();
    return known;
  }
  if (!p.name) throw invalid(t('Please choose a person.'));
  return ctx.db
    .insert(s.people)
    .values({ id: p.id, workspaceId, name: p.name, phone: p.phone ?? '', email: p.email ?? '' })
    .returning()
    .get();
}
const checkDates = (a: { startOn: string; dueOn: string | null }) => {
  if (a.dueOn && a.dueOn < a.startOn) throw invalid(t('The due date is before the start date.'));
};
function openLoan(ctx: Ctx, id: string, direction?: 'lent' | 'borrowed') {
  const loan = ctx.db
    .select()
    .from(s.loans)
    .where(and(eq(s.loans.id, id), isNull(s.loans.deletedAt)))
    .get();
  if (!loan) throw (ctx.ownRecordsOnly(), notFound());
  const item = ctx.item(loan.itemId, 'member', true);
  if (direction && loan.direction !== direction) throw invalid(t('That’s the other kind of loan.'));
  if (loan.closedAt) throw invalid(t('That loan is already closed.'));
  return { loan, item };
}
/** Names the owner before a borrowed thing goes any further. */ // LON-11
export function warnIfBorrowed(ctx: Ctx, items: s.Item[], confirmed: boolean) {
  const borrowed = items.filter((i) => i.ownership === 'borrowed');
  if (!borrowed.length || confirmed) return;
  const owners = ctx.db
    .select({ item: s.loans.itemId, name: s.people.name })
    .from(s.loans)
    .innerJoin(s.people, eq(s.people.id, s.loans.personId))
    .where(
      and(
        inArray(
          s.loans.itemId,
          borrowed.map((i) => i.id),
        ),
        eq(s.loans.direction, 'borrowed'),
        isNull(s.loans.closedAt),
      ),
    )
    .all();
  const names = [...new Set(owners.map((o) => o.name))].join(', ') || t('someone else');
  throw new AppError(
    'needs_confirmation',
    t('{item} belongs to {owner}. Go ahead anyway?', { item: borrowed.map((i) => i.name).join(', '), owner: names }),
    { borrowed: true, owners: names },
  );
}

export const loanCommands = {
  'loan.lend': command({
    role: 'member',
    route: 'POST /items/:itemId/loans',
    args: z.object({
      id: f.id,
      itemId: f.id,
      person,
      quantity: f.quantity.default(1),
      confirmBorrowed: z.boolean().default(false),
      ...terms,
    }),
    run(ctx, a) {
      const item = ctx.item(a.itemId, 'member');
      if (item.transferId) throw invalid(t('It’s on its way to another property.'));
      warnIfBorrowed(ctx, [item], a.confirmBorrowed);
      checkDates(a);
      const free = item.quantity - quantityOut(ctx, item.id);
      if (a.quantity > free)
        throw invalid(free ? t('Only {free} of {all} are free to lend.', { free, all: item.quantity }) : t('It’s already lent out.'));
      const who = usePerson(ctx, item.workspaceId, a.person);
      ctx.db
        .insert(s.loans)
        .values({
          id: a.id,
          workspaceId: item.workspaceId,
          itemId: item.id,
          personId: who.id,
          direction: 'lent',
          quantity: a.quantity,
          startOn: a.startOn,
          dueOn: a.dueOn,
          conditionOut: a.condition,
          note: a.note,
          remind: a.remind,
          fromPlaceId: item.placeId,
          createdBy: ctx.userId,
          createdAt: ctx.at,
        })
        .run();
      if (item.inUseBy || item.missingSince)
        ctx.db
          .update(s.items)
          .set({ inUseBy: null, inUseSince: null, missingBy: null, missingSince: null })
          .where(eq(s.items.id, item.id))
          .run();
      ctx.log({
        workspaceId: item.workspaceId,
        itemId: item.id,
        placeId: item.placeId,
        type: 'lent',
        data: { name: item.name, person: who.name, quantity: a.quantity },
      });
      return { id: a.id };
    },
  }),

  'loan.borrow': command({
    role: 'member',
    route: 'POST /workspaces/:workspaceId/borrowed',
    args: z.object({
      id: f.id,
      workspaceId: f.id,
      item: z.object({ id: f.id, name: f.name, placeId: f.id.nullable().default(null), ...f.optional(f.itemFields) }),
      person,
      ...terms,
    }),
    run(ctx, a) {
      ctx.need(a.workspaceId, 'member');
      if (a.item.placeId) ctx.placeIn(a.item.placeId, a.workspaceId, 'member');
      checkDates(a);
      const who = usePerson(ctx, a.workspaceId, a.person);
      const item = ctx.db
        .insert(s.items)
        .values({ ...a.item, workspaceId: a.workspaceId, ownership: 'borrowed', createdBy: ctx.userId, createdAt: ctx.at })
        .returning()
        .get();
      ctx.db
        .insert(s.loans)
        .values({
          id: a.id,
          workspaceId: a.workspaceId,
          itemId: item.id,
          personId: who.id,
          direction: 'borrowed',
          quantity: item.quantity,
          startOn: a.startOn,
          dueOn: a.dueOn,
          conditionOut: a.condition,
          note: a.note,
          remind: a.remind,
          createdBy: ctx.userId,
          createdAt: ctx.at,
        })
        .run();
      ctx.log({
        workspaceId: a.workspaceId,
        itemId: item.id,
        placeId: item.placeId,
        type: 'borrowed',
        data: { name: item.name, person: who.name },
      });
      return { id: a.id, itemId: item.id };
    },
  }),

  /** A lent item comes back, all of it or a part. */ // LON-5, LON-9
  'loan.return': command({
    role: 'member',
    route: 'POST /loans/:id/return',
    args: z.object({ id: f.id, quantity: f.quantity.optional(), condition: f.note.default(''), placeId: f.id.nullable().optional() }),
    run(ctx, a) {
      const { loan, item } = openLoan(ctx, a.id, 'lent');
      const out = loan.quantity - loan.returnedQuantity;
      const back = a.quantity ?? out;
      if (back > out) throw invalid(t('Only {out} are out.', { out }));
      const done = back === out;
      ctx.db
        .update(s.loans)
        .set({
          returnedQuantity: loan.returnedQuantity + back,
          conditionBack: [loan.conditionBack, a.condition].filter(Boolean).join('\n'),
          ...(done ? { closedAt: ctx.at } : {}),
        })
        .where(eq(s.loans.id, a.id))
        .run();
      if (a.placeId !== undefined && a.placeId !== item.placeId) {
        if (a.placeId) ctx.placeIn(a.placeId, item.workspaceId, 'member');
        placeItem(ctx, item, a.placeId);
      }
      const who = ctx.db.select().from(s.people).where(eq(s.people.id, loan.personId)).get();
      ctx.log({
        workspaceId: item.workspaceId,
        itemId: item.id,
        placeId: a.placeId === undefined ? item.placeId : a.placeId,
        type: 'returned',
        data: { name: item.name, person: who?.name, quantity: back, note: a.condition || undefined },
      });
      return { closed: done };
    },
  }),

  'loan.give_back': command({
    role: 'member',
    route: 'POST /loans/:id/give-back',
    args: z.object({ id: f.id, condition: f.note.default('') }),
    run(ctx, a) {
      const { loan, item } = openLoan(ctx, a.id, 'borrowed');
      if (item.transferId) throw invalid(t('It’s on its way to another property.'));
      if (openLoans(ctx, item.id).some((l) => l.direction === 'lent'))
        throw invalid(t('It’s lent to someone else right now. Get it back first.'));
      ctx.db
        .update(s.loans)
        .set({ closedAt: ctx.at, returnedQuantity: loan.quantity, conditionBack: a.condition })
        .where(eq(s.loans.id, a.id))
        .run();
      ctx.db.update(s.items).set({ deletedAt: ctx.now }).where(eq(s.items.id, item.id)).run(); // LON-6
      const who = ctx.db.select().from(s.people).where(eq(s.people.id, loan.personId)).get();
      ctx.log({
        workspaceId: item.workspaceId,
        itemId: item.id,
        placeId: item.placeId,
        type: 'gave_back',
        data: { name: item.name, person: who?.name, note: a.condition || undefined },
      });
      return { ok: true };
    },
  }),

  'loan.edit': command({
    role: 'member',
    route: 'PATCH /loans/:id',
    args: z.object({ id: f.id, dueOn: f.day.nullable().optional(), note: f.note.optional(), remind: remind.optional() }),
    run(ctx, { id, ...set }) {
      const { loan } = openLoan(ctx, id);
      checkDates({ startOn: loan.startOn, dueOn: set.dueOn ?? null });
      if (Object.values(set).some((v) => v !== undefined)) ctx.db.update(s.loans).set(set).where(eq(s.loans.id, id)).run();
      return { ok: true };
    },
  }),

  'person.save': command({
    role: 'member',
    route: 'POST /workspaces/:workspaceId/people',
    args: z.object({ id: f.id, workspaceId: f.id, name: f.name, phone: f.short.default(''), email: f.short.default('') }),
    run(ctx, a) {
      ctx.need(a.workspaceId, 'member');
      const known = ctx.db.select().from(s.people).where(eq(s.people.id, a.id)).get();
      if (known && known.workspaceId !== a.workspaceId) throw notFound();
      if (known) ctx.db.update(s.people).set({ name: a.name, phone: a.phone, email: a.email }).where(eq(s.people.id, a.id)).run();
      else ctx.db.insert(s.people).values(a).run();
      return { id: a.id };
    },
  }),
  'person.delete': command({
    role: 'member',
    route: 'DELETE /people/:id',
    args: z.object({ id: f.id }),
    run(ctx, { id }) {
      const p = ctx.db.select().from(s.people).where(eq(s.people.id, id)).get();
      if (!p) throw (ctx.ownRecordsOnly(), notFound());
      ctx.need(p.workspaceId, 'member');
      if (
        ctx.db
          .select()
          .from(s.loans)
          .where(and(eq(s.loans.personId, id), isNull(s.loans.closedAt)))
          .get()
      )
        throw invalid(t('{person} has an open loan.', { person: p.name }));
      ctx.db.update(s.people).set({ deletedAt: ctx.now }).where(eq(s.people.id, id)).run();
      return { ok: true };
    },
  }),
};

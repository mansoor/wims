import { dayText, daysUntil } from './dates';
import { t, tn } from './i18n';
import type { Item, Loan } from './schema';

export type StatusKind = 'in_place' | 'unsorted' | 'in_use' | 'missing' | 'in_transit' | 'lent' | 'borrowed';
export type Status = { kind: StatusKind; text: string; tone: 'plain' | 'good' | 'alert' };

/** Says in words where an item stands. Every list uses this. */ // FND-2, FND-6, AUD-5
export function itemStatus(
  item: Pick<Item, 'placeId' | 'missingSince' | 'inUseBy' | 'inUseSince' | 'transferId' | 'ownership' | 'quantity'>,
  o: { lent: Pick<Loan, 'quantity' | 'returnedQuantity' | 'dueOn'>[]; personName: string; userName: string; to: string; now?: number },
): Status {
  const now = o.now ?? Date.now();
  if (item.missingSince)
    return { kind: 'missing', tone: 'alert', text: t('Missing since {day}', { day: dayText(item.missingSince, now) }) };
  if (item.transferId) return { kind: 'in_transit', tone: 'good', text: t('On its way to {place}', { place: o.to }) };
  if (o.lent.length) {
    const out = o.lent.reduce((n, l) => n + l.quantity - l.returnedQuantity, 0);
    const due =
      o.lent
        .map((l) => l.dueOn)
        .filter(Boolean)
        .sort()[0] ?? null;
    const late = due ? -daysUntil(due, now) : 0;
    const who =
      out < item.quantity
        ? t('{out} of {all} lent to {person}', { out, all: item.quantity, person: o.personName })
        : t('Lent to {person}', { person: o.personName });
    if (late > 0) return { kind: 'lent', tone: 'alert', text: `${who}, ${tn(late, '{count} day overdue', '{count} days overdue')}` };
    return { kind: 'lent', tone: 'plain', text: who };
  }
  if (item.inUseBy)
    return {
      kind: 'in_use',
      tone: 'good',
      text: t('In use by {person} since {day}', { person: o.userName, day: dayText(item.inUseSince ?? now, now) }),
    };
  if (item.ownership === 'borrowed')
    return { kind: 'borrowed', tone: 'plain', text: t('Borrowed from {person}', { person: o.personName }) };
  if (!item.placeId) return { kind: 'unsorted', tone: 'plain', text: t('Not placed yet') };
  return { kind: 'in_place', tone: 'plain', text: t('In place') };
}

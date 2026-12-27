import { dayToDate, daysUntil, dateText } from './dates';
import { t, tn } from './i18n';
import type { LoanRow } from './queries';
import type { Transfer } from './schema';

export type Reminder = { id: string; at: number; title: string; body: string; url: string };
export type NotificationPrefs = { loans: boolean; transfers: boolean; invitations: boolean; comments: boolean };
export const defaultPrefs: NotificationPrefs = { loans: true, transfers: true, invitations: true, comments: true };
/** Messages of a kind this person turned off are left out. */ // MEM-5
export const wantedNotices = <N extends { type: string }>(list: N[], prefs: NotificationPrefs): N[] =>
  list.filter((n) =>
    n.type.startsWith('transfer_')
      ? prefs.transfers
      : n.type === 'invited'
        ? prefs.invitations
        : n.type === 'comment'
          ? (prefs.comments ?? true)
          : true,
  );
const HOUR = 9;
/** iPhones hold at most 64 waiting notifications for an app. */
const MOST = 60;

/** Before the due date, on the day, and weekly while overdue. */ // LON-7, MEM-5
export function planReminders(
  loans: LoanRow[],
  transfers: Pick<Transfer, 'id' | 'returnOn' | 'summary' | 'temporary' | 'status'>[],
  prefs: NotificationPrefs,
  now = Date.now(),
): Reminder[] {
  const out: Reminder[] = [];
  const on = (iso: string, plus: number) => {
    const d = dayToDate(iso);
    d.setDate(d.getDate() + plus);
    d.setHours(HOUR, 0, 0, 0);
    return d.getTime();
  };
  if (prefs.loans) {
    for (const l of loans) {
      if (!l.dueOn || !l.remind.on || l.closedAt) continue;
      const v = { item: l.itemName, person: l.person.name, date: dateText(l.dueOn) };
      const lent = l.direction === 'lent';
      const url = `/item/${l.itemId}`;
      if (l.remind.daysBefore > 0)
        out.push({
          id: `${l.id}.before`,
          at: on(l.dueOn, -l.remind.daysBefore),
          url,
          title: lent ? t('{item} is due back soon', v) : t('Give back {item} soon', v),
          body: lent ? t('{person} has it until {date}.', v) : t('{person} expects it by {date}.', v),
        });
      out.push({
        id: `${l.id}.day`,
        at: on(l.dueOn, 0),
        url,
        title: lent ? t('{item} is due back today', v) : t('Give back {item} today', v),
        body: lent ? t('{person} has it.', v) : t('It belongs to {person}.', v),
      });
      const weeksLate = Math.max(1, Math.ceil(-daysUntil(l.dueOn, now) / 7));
      for (let w = weeksLate; w < weeksLate + 6; w++)
        out.push({
          id: `${l.id}.week${w}`,
          at: on(l.dueOn, 7 * w),
          url,
          title: t('{item} is overdue', v),
          body: tn(w, '{person} was due to return it {count} week ago.', '{person} was due to return it {count} weeks ago.', v).replace(
            /^.*$/,
            (text) => (lent ? text : t('It should have gone back to {person} on {date}.', v)),
          ),
        });
    }
  }
  if (prefs.transfers) {
    for (const x of transfers)
      if (x.temporary && x.returnOn && x.status === 'arrived')
        out.push({
          id: `${x.id}.return`,
          at: on(x.returnOn, 0),
          url: '/transfer',
          title: t('Time to bring back {item}', { item: x.summary.title }),
          body: t('You asked to be reminded today.'),
        });
  }
  return out
    .filter((r) => r.at > now)
    .sort((a, b) => a.at - b.at)
    .slice(0, MOST);
}

/** A ready-written message to send from the person's own app. */ // LON-10
export const reminderMessage = (l: Pick<LoanRow, 'itemName' | 'dueOn' | 'out'>, name: string) =>
  l.dueOn
    ? t('Hi {name}, a friendly reminder about the {item} you borrowed. It was due back on {date}. When is a good time to return it?', {
        name,
        item: l.itemName.toLowerCase(),
        date: dateText(l.dueOn),
      })
    : t('Hi {name}, a friendly reminder about the {item} you borrowed. When is a good time to return it?', {
        name,
        item: l.itemName.toLowerCase(),
      });

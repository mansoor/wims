import { currentLocale, t, tn } from './i18n';

const DAY = 86_400_000;
const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(currentLocale(), o).format(d);
const midnight = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Calendar date on this device as YYYY-MM-DD. */
export const isoDay = (at: number | Date = Date.now()) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const dayToDate = (iso: string) => {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d);
};
export const daysUntil = (iso: string, now = Date.now()) => Math.round((midnight(dayToDate(iso)) - midnight(new Date(now))) / DAY);
const daysAgo = (at: number, now: number) => Math.round((midnight(new Date(now)) - midnight(new Date(at))) / DAY);

/** "Today", "Tuesday", "Dec 2" or "Dec 2, 2025". */
export function dayText(at: number, now = Date.now(), long = false): string {
  const d = new Date(at);
  const ago = daysAgo(at, now);
  if (ago === 0) return t('today');
  if (ago === 1) return t('yesterday');
  if (ago > 1 && ago < 7) return fmt(d, { weekday: 'long' });
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return fmt(d, { month: long ? 'long' : 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
}
export const capitalized = (s: string) => (s ? s[0]!.toLocaleUpperCase(currentLocale()) + s.slice(1) : s);
export const timeText = (at: number) => fmt(new Date(at), { hour: 'numeric', minute: '2-digit' });
/** "Tuesday, 4:10 PM" */
export const whenText = (at: number, now = Date.now()) => `${capitalized(dayText(at, now))}, ${timeText(at)}`;
/** The same inside a sentence: "last synced today, 4:10 PM" */
export const whenInText = (at: number, now = Date.now()) => `${dayText(at, now)}, ${timeText(at)}`;
/** Always names the date as well: "Tuesday, Dec 22, 4:10 PM". */ // AUD-2
export const fullWhenText = (at: number) =>
  `${fmt(new Date(at), { weekday: 'long' })}, ${fmt(new Date(at), { month: 'short', day: 'numeric' })}, ${timeText(at)}`;
/** "December" */
export const monthText = (at: number) => fmt(new Date(at), { month: 'long' });
export const dateText = (iso: string, long = true, now = Date.now()) => {
  const d = dayToDate(iso);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  const near = Math.abs(daysUntil(iso, now)) < 60;
  return fmt(d, { month: long ? 'long' : 'short', day: 'numeric', ...(sameYear || near ? {} : { year: 'numeric' }) });
};

/** "Due 3 days ago", "Due today", "Due January 2". */
export function dueText(dueOn: string | null, now = Date.now()): { text: string; overdue: boolean } {
  if (!dueOn) return { text: t('No due date'), overdue: false };
  const left = daysUntil(dueOn, now);
  if (left < 0) return { text: tn(-left, 'Due {count} day ago', 'Due {count} days ago'), overdue: true };
  if (left === 0) return { text: t('Due today'), overdue: false };
  if (left === 1) return { text: t('Due tomorrow'), overdue: false };
  return { text: t('Due {date}', { date: dateText(dueOn, true, now) }), overdue: false };
}
export function durationText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return tn(minutes, '{count} minute', '{count} minutes');
  const hours = Math.round(minutes / 60);
  if (hours < 24) return tn(hours, '{count} hour', '{count} hours');
  return tn(Math.round(hours / 24), '{count} day', '{count} days');
}

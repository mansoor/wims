import { durationText } from './dates';
import { t, tn } from './i18n';
import type { HistoryEntry } from './queries';
import type { EventType } from './schema';
import { midSentence } from './words';

const FIELD_NAMES: Record<string, string> = {
  name: 'name',
  category: 'category',
  color: 'color',
  brand: 'brand',
  tags: 'tags',
  quantity: 'quantity',
  notes: 'notes',
  serial: 'serial number',
  purchasedOn: 'purchase date',
  value: 'value',
  keywords: 'search words',
  type: 'type',
  kind: 'kind',
  wall: 'wall',
  side: 'position',
  landmark: 'landmark',
  sort: 'order',
  private: 'privacy',
  allowedUserIds: 'who can see it',
};
const show = (v: unknown) =>
  Array.isArray(v)
    ? v.join(', ')
    : v === true
      ? t('yes')
      : v === false
        ? t('no')
        : v === null || v === '' || v === undefined
          ? t('nothing')
          : String(v);

/** "looked for it", "found it", as in "Sam looked for it". */
export function didText(type: EventType): string {
  const map: Record<EventType, string> = {
    looked: t('looked for it'),
    found: t('found it'),
    took: t('took it'),
    put_back: t('put it back'),
    not_here: t('said it wasn’t there'),
    missing: t('marked it missing'),
    moved: t('moved it'),
    added: t('added it'),
    edited: t('changed it'),
    deleted: t('deleted it'),
    restored: t('restored it'),
    lent: t('lent it'),
    returned: t('got it back'),
    borrowed: t('borrowed it'),
    gave_back: t('gave it back'),
    sent: t('sent it'),
    arrived: t('confirmed it arrived'),
    send_canceled: t('canceled sending it'),
    member_added: t('added a member'),
    member_changed: t('changed a role'),
    member_removed: t('removed a member'),
    workspace_edited: t('changed the workspace'),
  };
  return map[type];
}
/** The details column of a history table. */
export function detailText(e: Pick<HistoryEntry, 'type' | 'data'>): string {
  const d = e.data;
  switch (e.type) {
    case 'looked':
      return t('Didn’t say if it was there');
    case 'put_back':
      return Number(d.note) ? t('In use for {time}', { time: durationText(Number(d.note)) }) : (d.to ?? '');
    case 'found':
    case 'not_here':
    case 'missing':
      return d.to ?? '';
    case 'took':
      return d.note || t('No note');
    case 'moved':
    case 'arrived':
      return t('From {from} to {to}', { from: d.from || t('the top level'), to: d.to || t('the top level') });
    case 'added':
      return d.to ? t('To {place}', { place: d.to }) : '';
    case 'sent':
      return t('To {place}', { place: d.to ?? '' });
    case 'lent':
      return t('To {person}', { person: d.person ?? '' }) + ((d.quantity ?? 1) > 1 ? `, ${d.quantity}` : '');
    case 'returned':
    case 'borrowed':
      return [t('From {person}', { person: d.person ?? '' }), d.note].filter(Boolean).join('. ');
    case 'gave_back':
      return [t('To {person}', { person: d.person ?? '' }), d.note].filter(Boolean).join('. ');
    case 'edited':
      return Object.entries(d.changes ?? {})
        .map(([key, c]) =>
          c.kept === 'from'
            ? t('Kept {field} “{from}” instead of “{to}”', { field: t(FIELD_NAMES[key] ?? key), from: show(c.from), to: show(c.to) })
            : t('{field}: “{from}” to “{to}”', { field: t(FIELD_NAMES[key] ?? key), from: show(c.from), to: show(c.to) }),
        )
        .join('; ');
    case 'member_changed':
      return t('{person} is now {role}', { person: d.person ?? '', role: roleName(d.role ?? '') });
    case 'member_added':
      return t('{person} joined as {role}', { person: d.person ?? '', role: roleName(d.role ?? '') });
    case 'member_removed':
      return d.person ?? '';
    default:
      return '';
  }
}
export const roleName = (role: string) => ({ owner: t('owner'), member: t('member'), viewer: t('viewer') })[role] ?? role;
export const roleSentence = (role: string) =>
  ({ owner: t('You are the owner'), member: t('You are a member'), viewer: t('You can look') })[role] ?? '';

/** One sentence for the activity list. */ // MEM-4
export function activitySentence(e: HistoryEntry): string {
  const v = { who: e.actor, what: e.subject, person: e.data.person ?? '', to: e.data.to ?? '', from: e.data.from ?? '' };
  switch (e.type) {
    case 'moved':
      return t('{who} moved {what}', v);
    case 'added':
      return t('{who} added {what}', v);
    case 'edited':
      return t('{who} changed {what}', v);
    case 'deleted':
      return t('{who} deleted {what}', v);
    case 'restored':
      return t('{who} restored {what}', v);
    case 'took':
      return t('{who} took {what}', v);
    case 'put_back':
      return t('{who} put back {what}', v);
    case 'missing':
      return t('{who} marked {what} missing', v);
    case 'lent':
      return t('{who} lent {what} to {person}', v);
    case 'returned':
      return t('{who} got {what} back from {person}', v);
    case 'borrowed':
      return t('{who} borrowed {what} from {person}', v);
    case 'gave_back':
      return t('{who} gave {what} back to {person}', v);
    case 'sent':
      return t('{who} sent {what} to {to}', v);
    case 'arrived':
      return t('{who} confirmed that {what} arrived', v);
    case 'send_canceled':
      return t('{who} canceled sending {what}', v);
    default:
      return `${e.actor} ${didText(e.type)}`;
  }
}
/** What the last person did, without claiming they took it unless they said so. */
export function lastLookSentence(name: string, did: EventType, item: string): string {
  const v = { name, item: midSentence(item) };
  switch (did) {
    case 'took':
      return t('{name} looked for this and tapped Took it.', v);
    case 'found':
      return t('{name} found the {item} in its place.', v);
    case 'put_back':
      return t('{name} put the {item} back.', v);
    case 'not_here':
      return t('{name} couldn’t find the {item} either.', v);
    case 'missing':
      return t('{name} marked the {item} missing.', v);
    default:
      return t('{name} opened the directions but didn’t say whether the {item} was there.', v);
  }
}
export const countItems = (n: number) => tn(n, '{count} item', '{count} items');
export const thingsCount = (n: number) => tn(n, '{count} thing', '{count} things');

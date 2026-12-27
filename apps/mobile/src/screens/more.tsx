import {
  API_LEVEL,
  AppError,
  LIMITS,
  VERSION,
  activitySentence,
  capitalized,
  checkServer,
  cleanAddress,
  dayText,
  detailText,
  nItems,
  noticeText,
  t,
  timeText,
  tn,
  whenInText,
  type HistoryEntry,
  type IconName,
  type Notice,
} from '@wims/core';
import { useRouter, type Href } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { newId } from '../ids';
import { ItemLine, TopBar } from '../parts';
import { app, useAction, useApp, useNotices, useRead, useSpace } from '../state';
import {
  Btn,
  Card,
  Empty,
  Field,
  Foot,
  Icon,
  Line,
  Muted,
  Note,
  Outcome,
  Row,
  Rows,
  Screen,
  Search,
  Section,
  Sheet,
  Txt,
  useForm,
} from '../ui';
import { MaybeOld } from './item';
import { LocalNetwork } from './start';

export function More() {
  const { edits } = useSpace();
  const router = useRouter();
  const a = useApp();
  const unread = useNotices().filter((n) => !n.readAt).length;
  const waiting = a.store!.waiting();
  const links: [Href, IconName, string, string?][] = [
    ['/messages', 'bell', t('Messages'), unread ? t('{n} new', { n: unread }) : ''],
    ['/items', 'list', t('All items')],
    ['/transfer', 'truck', t('Transfers')],
    ['/packing', 'box', t('Packing lists')],
    ...(edits
      ? ([
          ['/activity', 'clock', t('Activity')],
          ['/deleted', 'trash', t('Deleted items')],
        ] as [Href, IconName, string][])
      : []),
    ['/workspace', 'user', t('Workspace and members')],
    ['/account', 'lock', t('Your account')],
    [
      '/connection',
      'settings',
      t('Connection'),
      waiting ? t('{n} waiting to be sent', { n: waiting }) : a.lastSync ? t('Last synced {when}', { when: whenInText(a.lastSync) }) : '',
    ],
  ];
  return (
    <Screen title={t('More')} back={false} top={<TopBar />}>
      <Rows>
        {links.map(([to, icon, label, line]) => (
          <Row key={label} left={<Icon name={icon} />} title={label} lines={line} onPress={() => router.push(to)} />
        ))}
      </Rows>
      <SignOut />
      <Muted center size={13.5}>
        {t('Version {v}', { v: VERSION })}
      </Muted>
    </Screen>
  );
}
/** Signing out clears this phone, so changes that were never sent would be lost. */
export function SignOut() {
  const waiting = useApp().store?.waiting() ?? 0;
  const [ask, setAsk] = useState(false);
  const act = useAction();
  return (
    <>
      <Btn busy={act.busy} onPress={() => (waiting ? setAsk(true) : void act.run(() => app.signOut()))}>
        {t('Sign out')}
      </Btn>
      {ask && (
        <Sheet title={t('Sign out?')} onClose={() => setAsk(false)}>
          <Txt>
            {tn(
              waiting,
              '1 change hasn’t reached the server yet. Signing out deletes it.',
              '{count} changes haven’t reached the server yet. Signing out deletes them.',
            )}
          </Txt>
          <Btn
            kind="primary"
            busy={act.busy}
            onPress={() =>
              void act.run(async () => void ((await app.sync()) && app.store?.waiting() === 0 && (setAsk(false), await app.signOut())))
            }
          >
            {t('Send them first')}
          </Btn>
          <Btn kind="danger" onPress={() => (setAsk(false), void app.signOut())}>
            {t('Sign out anyway')}
          </Btn>
        </Sheet>
      )}
    </>
  );
}
/** Two people moved the same thing, and this person decides. */ // AUD-9
export function ConflictSheet() {
  const c = useRead('conflict.list', {}).data?.[0];
  const [later, setLater] = useState('');
  const act = useAction();
  if (!c || later === c.id) return null;
  const keep = (which: 'mine' | 'theirs') => () => void act.run(() => app.change('conflict.resolve', { id: c.id, keep: which }));
  return (
    <Sheet title={t('Where should it be?')} onClose={() => setLater(c.id)}>
      <Txt>{t('You and {name} both moved this: {item}', { name: c.other, item: c.name })}</Txt>
      <Outcome act={act} />
      <Btn busy={act.busy} onPress={keep('theirs')}>
        {t('{name}’s choice: {place}', { name: c.other, place: c.theirs })}
      </Btn>
      <Btn busy={act.busy} onPress={keep('mine')}>
        {t('Your choice: {place}', { place: c.mine })}
      </Btn>
    </Sheet>
  );
}
const leadsTo = (n: Notice): Href | null =>
  n.type === 'transfer_arriving' || n.type === 'transfer_arrived'
    ? '/transfer'
    : n.data.itemId
      ? `/item/${n.data.itemId as string}`
      : n.data.placeId
        ? `/place/${n.data.placeId}`
        : null;

// MEM-5, AUD-10
export function Messages() {
  const list = useNotices();
  const act = useAction();
  const router = useRouter();
  const unread = list
    .filter((n) => !n.readAt && n.type !== 'ask' && n.type !== 'invited')
    .map((n) => n.id)
    .join();
  useEffect(() => {
    if (!unread) return;
    const timer = setTimeout(() => void app.change('notice.read', { ids: unread.split(',') }).catch(() => undefined), 2500);
    return () => clearTimeout(timer);
  }, [unread]);
  const answer = (id: string, yes: boolean) => void act.run(() => app.change('ask.reply', { id, answer: yes ? 'yes' : 'no' }));
  return (
    <Screen title={t('Messages')}>
      <Outcome act={act} />
      {list.length ? (
        <Rows>
          {list.map((n) => {
            const to = leadsTo(n);
            const asks = n.type === 'ask' && !n.reply;
            const invites = n.type === 'invited' && !n.readAt && !!n.data.invitationId;
            return (
              <Row
                key={n.id}
                left={<Icon name="bell" />}
                title={<Txt w={n.readAt ? 400 : 700}>{noticeText(n)}</Txt>}
                lines={
                  <>
                    <Muted>{capitalized(dayText(n.createdAt))}</Muted>
                    {n.reply ? <Muted>{n.reply === 'yes' ? t('You answered yes') : t('You answered no')}</Muted> : null}
                    {asks && (
                      <Line style={{ marginTop: 8 }}>
                        <Btn small kind="primary" busy={act.busy} onPress={() => answer(n.id, true)}>
                          {t('Yes')}
                        </Btn>
                        <Btn small busy={act.busy} onPress={() => answer(n.id, false)}>
                          {t('No')}
                        </Btn>
                      </Line>
                    )}
                    {invites && (
                      <Line style={{ marginTop: 8 }}>
                        <Btn
                          small
                          kind="primary"
                          busy={act.busy}
                          onPress={() =>
                            void act.run(async () => {
                              const r = await app.net!.call<{ workspaceId: string | null }>('POST', '/invitations/accept', {
                                id: n.data.invitationId,
                              });
                              await app.change('notice.read', { ids: [n.id] });
                              await app.sync();
                              if (r.workspaceId) app.switchTo(r.workspaceId);
                              router.dismissTo('/');
                            })
                          }
                        >
                          {t('Join')}
                        </Btn>
                      </Line>
                    )}
                  </>
                }
                onPress={to && !asks && !invites ? () => router.push(to) : undefined}
              />
            );
          })}
        </Rows>
      ) : (
        <Empty>{t('No messages.')}</Empty>
      )}
    </Screen>
  );
}
// MEM-4
export function Activity() {
  const { space, me } = useSpace();
  const [limit, setLimit] = useState(50);
  const page = useRead('activity.list', { workspaceId: space.id, limit }).data;
  const router = useRouter();
  const days = new Map<string, HistoryEntry[]>();
  for (const e of page?.entries ?? []) {
    const day = capitalized(dayText(e.at, undefined, true));
    days.set(day, [...(days.get(day) ?? []), e]);
  }
  return (
    <Screen
      title={t('Activity')}
      sub={
        me.historyMonths
          ? t('Who changed what in {name}. Kept for {n} months.', { name: space.name, n: me.historyMonths })
          : t('Who changed what in {name}.', { name: space.name })
      }
    >
      <MaybeOld />
      {!days.size && <Empty>{t('Nothing has happened yet.')}</Empty>}
      {[...days].map(([day, list]) => (
        <Section key={day} title={day}>
          <Rows>
            {list.map((e) => {
              const to: Href | null =
                e.type === 'deleted' ? null : e.itemId ? `/item/${e.itemId}` : e.placeId ? `/place/${e.placeId}` : null;
              return (
                <Row
                  key={e.id}
                  title={<Txt>{activitySentence(e)}</Txt>}
                  lines={[timeText(e.at), detailText(e)].filter(Boolean).join(' · ')}
                  onPress={to ? () => router.push(to) : undefined}
                />
              );
            })}
          </Rows>
        </Section>
      ))}
      {page?.next && limit < 200 && <Btn onPress={() => setLimit(200)}>{t('Show earlier')}</Btn>}
    </Screen>
  );
}
export function Items() {
  const { space } = useSpace();
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(50);
  const d = useRead('item.list', { workspaceId: space.id, q, limit }).data;
  return (
    <Screen title={t('All items')} sub={d && nItems(d.total)}>
      <Search label={t('Search items')} placeholder={t('Search items')} value={q} onChangeText={setQ} />
      {d?.items.length ? (
        <Rows>
          {d.items.map((i) => (
            <ItemLine key={i.id} row={i} />
          ))}
        </Rows>
      ) : (
        <Empty>{t('Nothing matches.')}</Empty>
      )}
      {d && d.total > d.items.length && limit < 200 && <Btn onPress={() => setLimit(200)}>{t('Show more')}</Btn>}
      {d && d.total > d.items.length && limit >= 200 && <Muted center>{t('Search to see the rest.')}</Muted>}
    </Screen>
  );
}
// ITM-9
export function Deleted() {
  const { space } = useSpace();
  const list = useRead('item.trash', { workspaceId: space.id }).data ?? [];
  const act = useAction();
  return (
    <Screen title={t('Deleted items')} sub={t('Kept for {n} days', { n: LIMITS.restoreDays })}>
      <Outcome act={act} />
      {list.length ? (
        <Rows>
          {list.map((i) => (
            <Row
              key={i.id}
              title={i.name}
              lines={`${i.path} · ${t('deleted {day}', { day: dayText(i.deletedAt) })}`}
              right={
                <Btn
                  small
                  label={t('Restore {item}', { item: i.name })}
                  busy={act.busy}
                  onPress={() => void act.run(() => app.change('item.restore', { id: i.id }))}
                >
                  {t('Restore')}
                </Btn>
              }
            />
          ))}
        </Rows>
      ) : (
        <Empty>{t('Nothing was deleted lately.')}</Empty>
      )}
    </Screen>
  );
}
type Tested = { ok: boolean; text: string };
/** Both addresses, whether each works from here, and a way to correct them by hand. */ // NET-2, NET-3
export function Connection() {
  const a = useApp();
  const server = a.server!;
  const { home, public: open } = server.addresses;
  const f = useForm({ home, public: open });
  const [tested, setTested] = useState<Record<string, Tested>>({});
  const [edit, setEdit] = useState(false);
  const act = useAction();
  const test = useCallback(
    (address: string) =>
      checkServer(address, { fetch, nonce: newId(), knownKey: server.key }).then(
        (i): Tested => ({ ok: true, text: t('Works from here. Server version {v}.', { v: i.version }) }),
        (e: Error): Tested => ({ ok: false, text: e.message }),
      ),
    [server.key],
  );
  useEffect(() => {
    let stop = false;
    for (const address of [home, open, server.typed].filter(Boolean))
      void test(address).then((r) => !stop && setTested((old) => ({ ...old, [address]: r })));
    return () => {
      stop = true;
    };
  }, [home, open, server.typed, test]);
  const line = (label: string, address: string) =>
    address ? (
      <Row
        left={<Icon name={tested[address]?.ok === false ? 'x' : tested[address] ? 'check' : 'clock'} />}
        title={label}
        lines={
          <>
            <Txt size={15}>{address}</Txt>
            <Muted>{tested[address]?.text ?? t('Checking…')}</Muted>
          </>
        }
      />
    ) : (
      <Row left={<Icon name="minus" />} title={label} lines={t('Not set')} />
    );
  const waiting = a.store!.waiting();
  return (
    <Screen title={t('Connection')}>
      <Card pad>
        <Txt w={700}>
          {a.net!.which === 'home' ? t('Connected at home') : a.net!.which ? t('Connected from outside') : t('Not connected')}
        </Txt>
        <Muted>
          {[
            a.lastSync ? t('Last synced {when}', { when: whenInText(a.lastSync) }) : t('Never synced'),
            waiting ? t('{n} waiting to be sent', { n: waiting }) : t('Everything is sent'),
          ].join(' · ')}
        </Muted>
        {a.problem && <Note kind="alert">{a.problemText}</Note>}
        <Btn kind="primary" busy={a.syncing} onPress={() => (a.net!.forget(), void a.sync())}>
          {t('Sync now')}
        </Btn>
      </Card>
      <Section title={t('Server addresses')}>
        <Rows>
          {line(t('At home'), home)}
          {line(t('Away'), open)}
          {server.typed && ![home, open].includes(server.typed) ? line(t('First used on this phone'), server.typed) : null}
        </Rows>
        <Muted>
          {t('The home address is tried first, then the other one. They change by themselves when the server’s settings change.')}
        </Muted>
        {!edit && <Btn onPress={() => setEdit(true)}>{t('Change them by hand')}</Btn>}
      </Section>
      {edit && (
        <Card pad>
          <Field label={t('At home')} keyboardType="url" autoCapitalize="none" autoCorrect={false} {...f.bind('home')} />
          <Field label={t('Away')} keyboardType="url" autoCapitalize="none" autoCorrect={false} {...f.bind('public')} />
          <Outcome act={act} />
          <Foot>
            <Btn kind="quiet" onPress={() => setEdit(false)}>
              {t('Cancel')}
            </Btn>
            <Btn
              kind="primary"
              busy={act.busy}
              onPress={() =>
                void act.run(async () => {
                  const next = { home: cleanAddress(f.values.home), public: cleanAddress(f.values.public) };
                  const list = [next.home, next.public].filter(Boolean);
                  if (!list.length) throw new AppError('invalid', t('At least one address is needed.'));
                  // One of them must lead to this same server, or the phone would be cut off.
                  const results = await Promise.all(list.map(test));
                  if (!results.some((r) => r.ok)) throw new AppError('unavailable', results[0]!.text);
                  app.setAddresses(next);
                  setEdit(false);
                  void app.sync();
                })
              }
            >
              {t('Save')}
            </Btn>
          </Foot>
        </Card>
      )}
      <LocalNetwork failed={!!home && tested[home]?.ok === false} />
      <Muted size={13.5}>{t('App version {v}, API {api}', { v: VERSION, api: API_LEVEL })}</Muted>
    </Screen>
  );
}

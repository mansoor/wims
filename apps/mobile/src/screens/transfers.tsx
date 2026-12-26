import { capitalized, dateText, dayText, isoDay, nItems, t, tn, type ResultOf } from '@wims/core';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { newId } from '../ids';
import { ChooseItem, PlaceField, Select, type Picked } from '../parts';
import { app, canEdit, useAction, useRead, useSpace } from '../state';
import {
  Btn,
  Check,
  Choice,
  Code,
  DateField,
  Dot,
  Empty,
  H2,
  Line,
  Muted,
  Outcome,
  Row,
  Rows,
  Screen,
  Section,
  Sheet,
  Stepper,
  Tile,
  Txt,
} from '../ui';

type Transfer = ResultOf<'transfer.list'>['incoming'][number];
export function Transfers() {
  const { space, edits, spaces } = useSpace();
  const d = useRead('transfer.list', { workspaceId: space.id }).data;
  const [arriving, setArriving] = useState<Transfer | null>(null);
  const [choose, setChoose] = useState(false);
  const act = useAction();
  const router = useRouter();
  const canSend = edits && spaces.filter((s) => canEdit(s.role)).length > 1;
  const group = (title: string, rows: Transfer[], button?: (x: Transfer) => ReactNode) =>
    rows.length > 0 && (
      <Section title={title}>
        <Rows>
          {rows.map((x) => (
            <Row
              key={x.id}
              left={<Tile name={x.summary.title} />}
              title={x.summary.title}
              lines={
                <>
                  <Muted>
                    {nItems(x.summary.itemCount)} · {t('{from} to {to}', { from: x.source, to: x.dest })}
                  </Muted>
                  <Muted>
                    {x.status === 'in_transit'
                      ? t('Sent by {name}, {day}', { name: x.sender, day: dayText(x.createdAt) })
                      : x.status === 'canceled'
                        ? t('Canceled by {name}, {day}', { name: x.closer ?? '', day: dayText(x.closedAt ?? x.createdAt) })
                        : t('Arrived {day}', { day: dayText(x.closedAt ?? x.createdAt) })}
                    {x.temporary && x.returnOn ? ` · ${t('bring back by {date}', { date: dateText(x.returnOn) })}` : ''}
                  </Muted>
                </>
              }
              right={button?.(x)}
            />
          ))}
        </Rows>
      </Section>
    );
  return (
    <Screen
      title={t('Transfers')}
      sub={t('Things moving between your properties')}
      foot={
        canSend && (
          <Btn kind="primary" onPress={() => setChoose(true)}>
            {t('Send something')}
          </Btn>
        )
      }
    >
      <Outcome act={act} />
      {d && (
        <>
          {group(
            t('Arriving here'),
            d.incoming,
            (x) =>
              d.canConfirm && (
                <Btn small kind="primary" label={t('Arrived: {item}', { item: x.summary.title })} onPress={() => setArriving(x)}>
                  {t('Arrived')}
                </Btn>
              ),
          )}
          {group(
            t('On the way from here'),
            d.outgoing,
            (x) =>
              d.canConfirm && (
                <Btn
                  small
                  busy={act.busy}
                  label={t('Cancel sending {item}', { item: x.summary.title })}
                  onPress={() =>
                    void act.run(
                      async () => (await app.change('transfer.cancel', { id: x.id }), app.say(t('Canceled. It’s back in its old place.'))),
                    )
                  }
                >
                  {t('Cancel')}
                </Btn>
              ),
          )}
          {group(t('To bring back'), d.toReturn, (x) => {
            const ids = (kind: 'place' | 'item') =>
              x.entries
                .filter((e) => e.kind === kind)
                .map((e) => e.id)
                .join(',');
            return canSend && x.destId === space.id ? (
              <Btn
                small
                to={{
                  pathname: '/transfer/new',
                  params: { from: x.destId, to: x.sourceId, places: ids('place'), items: ids('item'), return: x.id },
                }}
              >
                {t('Send back')}
              </Btn>
            ) : null;
          })}
          {group(t('Earlier'), d.done)}
          {d.incoming.length + d.outgoing.length + d.toReturn.length + d.done.length === 0 && (
            <Empty>{t('Nothing has been sent between properties yet.')}</Empty>
          )}
        </>
      )}
      {arriving && <Arrive transfer={arriving} onClose={() => setArriving(null)} />}
      {choose && (
        <ChooseItem
          workspaceId={space.id}
          title={t('What are you sending?')}
          onClose={() => setChoose(false)}
          onPick={(i) => {
            setChoose(false);
            router.push({ pathname: '/transfer/new', params: { items: i.id, from: space.id } });
          }}
        />
      )}
    </Screen>
  );
}
// MOV-3, MOV-4
function Arrive({ transfer, onClose }: { transfer: Transfer; onClose: () => void }) {
  const [place, setPlace] = useState<Picked | null>(null);
  const act = useAction();
  return (
    <Sheet title={t('{item} arrived', { item: transfer.summary.title })} onClose={onClose}>
      <PlaceField label={t('Where does it go?')} workspaceId={transfer.destId} value={place} onChange={setPlace} none={t('Unsorted')} />
      <Outcome act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(async () => {
            await app.change('transfer.arrive', { id: transfer.id, placeId: place?.id ?? null });
            onClose();
            app.say(t('Saved that it arrived.'));
          })
        }
      >
        {t('Confirm it arrived')}
      </Btn>
    </Sheet>
  );
}
/** "Ana, Ben and Cleo". Some phone engines have no list formatter. */
const listOf = (names: string[]) =>
  names.length < 2 ? (names[0] ?? '') : t('{names} and {last}', { names: names.slice(0, -1).join(', '), last: names.at(-1)! });

// MOV-2, MOV-3, MOV-4, MOV-7, MOV-8, MOV-12
export function SendPage() {
  const params = useLocalSearchParams<{ items?: string; places?: string; from?: string; to?: string; return?: string }>();
  const { space, spaces } = useSpace();
  const itemIds = (params.items ?? '').split(',').filter(Boolean);
  const placeIds = (params.places ?? '').split(',').filter(Boolean);
  const source = spaces.find((s) => s.id === params.from) ?? space;
  const others = spaces.filter((s) => s.id !== source.id && canEdit(s.role));
  const [to, setTo] = useState(params.to || others[0]?.id || '');
  const [mode, setMode] = useState<'transit' | 'now'>('transit');
  const [place, setPlace] = useState<Picked | null>(null);
  const [temporary, setTemporary] = useState(false);
  const [returnOn, setReturnOn] = useState('');
  const [quantity, setQuantity] = useState<number | null>(null);
  const single = itemIds.length === 1 && !placeIds.length;
  const item = useRead('item.get', { id: itemIds[0] ?? '' }, single).data;
  const one = useRead('place.get', { id: placeIds[0] ?? '' }, placeIds.length === 1 && !itemIds.length).data;
  const preview = useRead('transfer.preview', { sourceId: source.id, destId: to, placeIds, itemIds }, !!to);
  const act = useAction();
  const router = useRouter();
  const dest = spaces.find((s) => s.id === to);
  const p = preview.data;
  if (!others.length || !p)
    return (
      <Screen title={t('Send to another place')}>
        <Empty>{others.length ? (preview.error?.message ?? '') : t('You need to be an owner or member of another workspace first.')}</Empty>
      </Screen>
    );
  const all = item?.quantity ?? 1;
  const sending = quantity ?? all;
  const count = p.itemCount;
  const picked = itemIds.length + placeIds.length;
  return (
    <Screen
      title={t('Send to another place')}
      foot={
        <Btn
          kind="primary"
          busy={act.busy}
          onPress={() =>
            void act.run(async (confirmBorrowed) => {
              await app.change('transfer.create', {
                id: newId(),
                sourceId: source.id,
                destId: to,
                placeIds,
                items: itemIds.map((id) => (single && sending < all ? { id, quantity: sending } : { id })),
                destPlaceId: place?.id ?? null,
                mode,
                temporary,
                returnOn: temporary && returnOn ? returnOn : null,
                ...(params.return ? { returnOf: params.return } : {}),
                confirmBorrowed,
              });
              app.say(mode === 'now' ? t('Moved to {place}.', { place: dest!.name }) : t('On its way to {place}.', { place: dest!.name }));
              router.dismissTo('/more');
              router.push('/transfer');
            })
          }
        >
          {placeIds.length || itemIds.length > 1
            ? tn(count, 'Send 1 item', 'Send {count} items')
            : sending > 1
              ? t('Send {n}', { n: sending })
              : capitalized(t('send it'))}
        </Btn>
      }
    >
      <Line wrap={false} gap={14}>
        <Tile photoId={item?.row.photoId} name={p.title} size={60} />
        <View style={{ flex: 1 }}>
          <H2>{picked > 1 ? t('{item} and {n} more', { item: p.title, n: picked - 1 }) : p.title}</H2>
          <Muted>{placeIds.length ? tn(count, '1 item inside goes with it', '{count} items inside go with it') : nItems(count)}</Muted>
        </View>
        <Code>{one?.code ?? ''}</Code>
      </Line>
      <Rows>
        <Row
          left={<Dot color={source.color} size={16} />}
          title={
            <>
              <Muted>{t('From')}</Muted>
              <Txt w={700}>{source.name}</Txt>
            </>
          }
          lines={
            item?.row.path ??
            one?.chain
              .slice(0, -1)
              .map((c) => c.name)
              .join(' › ')
          }
        />
        <Row
          left={<Dot color={dest?.color ?? '#55645D'} size={16} />}
          title={
            <Select
              label={t('To')}
              value={to}
              options={others.map((s) => ({ value: s.id, label: s.name }))}
              onChange={(x) => (setTo(x), setPlace(null))}
            />
          }
        />
      </Rows>
      {single && all > 1 && <Stepper label={t('How many of {n}?', { n: all })} value={sending} max={all} onChange={setQuantity} />}
      <Choice
        big
        label={t('When?')}
        value={mode}
        onChange={setMode}
        options={[
          { value: 'transit', label: t('In transit'), hint: t('Someone confirms when it arrives') },
          { value: 'now', label: t('Already there'), hint: t('Moves right away') },
        ]}
      />
      <PlaceField
        label={t('Where in {name}?', { name: dest?.name ?? '' })}
        workspaceId={to}
        value={place}
        onChange={setPlace}
        none={t('Place it when it arrives')}
      />
      <Section title={t('Who can see it after this')}>
        <Txt>
          {p.gain.length + p.lose.length === 0
            ? t('The same people as now.')
            : [
                p.gain.length > 0 && t('{names} will see these items.', { names: listOf(p.gain) }),
                p.lose.length > 0 &&
                  t('{names} won’t, because they aren’t in {place}.', { names: listOf(p.lose), place: dest?.name ?? '' }),
              ]
                .filter(Boolean)
                .join(' ')}
        </Txt>
      </Section>
      <Check label={t('Remind me to bring it back')} checked={temporary} onChange={setTemporary} />
      {temporary && <DateField label={t('Bring back by')} min={isoDay()} value={returnOn} onChange={setReturnOn} />}
      <Outcome act={act} yes={t('Send it anyway')} />
    </Screen>
  );
}

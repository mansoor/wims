import { capitalized, dateText, dayText, isoDay, t, type ResultOf } from '@wims/core';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { canEdit, change, newId, useAction, useRead } from '../api';
import { Page } from '../page';
import { PlaceField, type Picked } from '../picker';
import { useSpace } from '../space';
import { Button, Check, Choice, Code, Dialog, Dot, Empty, Field, Form, Load, Outcome, Select, Stepper, Tile, toast } from '../ui';
import { ChooseItem } from './loans';

type Row = ResultOf<'transfer.list'>['incoming'][number];

export function Transfers() {
  const { space, edits, spaces } = useSpace();
  const list = useRead('transfer.list', { workspaceId: space.id });
  const [arriving, setArriving] = useState<Row | null>(null);
  const [choose, setChoose] = useState(false);
  const act = useAction();
  const navigate = useNavigate();
  const canSend = edits && spaces.filter((s) => canEdit(s.role)).length > 1;
  const group = (title: string, rows: Row[], button?: (x: Row) => ReactNode) =>
    rows.length > 0 && (
      <section>
        <div className="section-head">
          <h2>{title}</h2>
        </div>
        <ul className="card rows">
          {rows.map((x) => (
            <li key={x.id} className="row">
              <Tile name={x.summary.title} />
              <span className="body">
                <b>{x.summary.title}</b>
                <small>
                  {x.summary.itemCount === 1 ? t('1 item') : t('{n} items', { n: x.summary.itemCount })} ·{' '}
                  {t('{from} to {to}', { from: x.source, to: x.dest })}
                </small>
                <small>
                  {x.status === 'in_transit'
                    ? t('Sent by {name}, {day}', { name: x.sender, day: dayText(x.createdAt) })
                    : x.status === 'canceled'
                      ? t('Canceled by {name}, {day}', { name: x.closer ?? '', day: dayText(x.closedAt ?? x.createdAt) })
                      : t('Arrived {day}', { day: dayText(x.closedAt ?? x.createdAt) })}
                  {x.temporary && x.returnOn && ` · ${t('bring back by {date}', { date: dateText(x.returnOn) })}`}
                </small>
              </span>
              {button?.(x)}
            </li>
          ))}
        </ul>
      </section>
    );
  return (
    <Page
      title={t('Transfers')}
      sub={t('Things moving between your properties')}
      actions={
        canSend && (
          <Button kind="primary" saves onClick={() => setChoose(true)}>
            {t('Send something')}
          </Button>
        )
      }
    >
      <Outcome act={act} />
      <Load q={list}>
        {(d) => (
          <>
            {group(
              t('Arriving here'),
              d.incoming,
              (x) =>
                d.canConfirm && (
                  <Button kind="primary" saves aria-label={t('Arrived: {item}', { item: x.summary.title })} onClick={() => setArriving(x)}>
                    {t('Arrived')}
                  </Button>
                ),
            )}
            {group(
              t('On the way from here'),
              d.outgoing,
              (x) =>
                d.canConfirm && (
                  <Button
                    saves
                    busy={act.busy}
                    aria-label={t('Cancel sending {item}', { item: x.summary.title })}
                    onClick={() =>
                      void act.run(async () => {
                        await change('transfer.cancel', { id: x.id });
                        toast(t('Canceled. It’s back in its old place.'));
                      })
                    }
                  >
                    {t('Cancel')}
                  </Button>
                ),
            )}
            {group(t('To bring back'), d.toReturn, (x) =>
              canSend && x.destId === space.id ? (
                <Button
                  saves
                  onClick={() => {
                    const ids = (kind: 'place' | 'item') =>
                      x.entries
                        .filter((e) => e.kind === kind)
                        .map((e) => e.id)
                        .join(',');
                    void navigate(
                      `/transfers/new?from=${x.destId}&to=${x.sourceId}&places=${ids('place')}&items=${ids('item')}&return=${x.id}`,
                    );
                  }}
                >
                  {t('Send back')}
                </Button>
              ) : null,
            )}
            {group(t('Earlier'), d.done)}
            {d.incoming.length + d.outgoing.length + d.toReturn.length + d.done.length === 0 && (
              <div className="card">
                <Empty>{t('Nothing has been sent between properties yet.')}</Empty>
              </div>
            )}
          </>
        )}
      </Load>
      {arriving && <Arrive transfer={arriving} onClose={() => setArriving(null)} />}
      {choose && (
        <ChooseItem
          workspaceId={space.id}
          title={t('What are you sending?')}
          onClose={() => setChoose(false)}
          onPick={(i) => void navigate(`/transfers/new?items=${i.id}&from=${space.id}`)}
        />
      )}
      <p style={{ marginTop: 24 }}>
        <Link to="/packing">{t('Packing lists for trips')}</Link>
      </p>
    </Page>
  );
}
// MOV-3, MOV-4
function Arrive({ transfer, onClose }: { transfer: Row; onClose: () => void }) {
  const [place, setPlace] = useState<Picked | null>(null);
  const act = useAction();
  return (
    <Dialog title={t('{item} arrived', { item: transfer.summary.title })} onClose={onClose}>
      <PlaceField label={t('Where does it go?')} workspaceId={transfer.destId} value={place} onChange={setPlace} none={t('Unsorted')} />
      <Outcome act={act} />
      <Button
        kind="primary"
        saves
        busy={act.busy}
        onClick={() =>
          void act.run(async () => {
            await change('transfer.arrive', { id: transfer.id, placeId: place?.id ?? null });
            toast(t('Saved that it arrived.'));
            onClose();
          })
        }
      >
        {t('Confirm it arrived')}
      </Button>
    </Dialog>
  );
}

const listOf = (names: string[]) => new Intl.ListFormat(undefined, { type: 'conjunction' }).format(names);

// MOV-2, MOV-3, MOV-4, MOV-7, MOV-8, MOV-12
export function SendPage() {
  const { space, spaces } = useSpace();
  const [params] = useSearchParams();
  const ids = (k: string) => (params.get(k) ?? '').split(',').filter(Boolean);
  const [itemIds] = useState(() => ids('items'));
  const [placeIds] = useState(() => ids('places'));
  const source = spaces.find((s) => s.id === params.get('from')) ?? space;
  const others = spaces.filter((s) => s.id !== source.id && canEdit(s.role));
  const [to, setTo] = useState(params.get('to') ?? others[0]?.id ?? '');
  const [mode, setMode] = useState<'transit' | 'now'>('transit');
  const [place, setPlace] = useState<Picked | null>(null);
  const [temporary, setTemporary] = useState(false);
  const [returnOn, setReturnOn] = useState('');
  const single = itemIds.length === 1 && !placeIds.length;
  const item = useRead('item.get', { id: itemIds[0] ?? '' }, { enabled: single });
  const one = useRead('place.get', { id: placeIds[0] ?? '' }, { enabled: placeIds.length === 1 && !itemIds.length });
  const [quantity, setQuantity] = useState<number | null>(null);
  const preview = useRead('transfer.preview', { sourceId: source.id, destId: to, placeIds, itemIds }, { enabled: !!to });
  const act = useAction();
  const navigate = useNavigate();
  const dest = spaces.find((s) => s.id === to);
  const all = item.data?.quantity ?? 1;
  const sending = quantity ?? all;
  if (!others.length)
    return (
      <Page title={t('Send to another place')}>
        <Empty>{t('You need to be an owner or member of another workspace first.')}</Empty>
      </Page>
    );
  return (
    <Page title={t('Send to another place')} className="narrow-page">
      <Load q={preview}>
        {(p) => {
          const count = p.itemCount;
          return (
            <Form
              className="stack"
              onSubmit={() =>
                void act.run(async (confirmBorrowed) => {
                  await change('transfer.create', {
                    id: newId(),
                    sourceId: source.id,
                    destId: to,
                    placeIds,
                    items: itemIds.map((id) => (single && sending < all ? { id, quantity: sending } : { id })),
                    destPlaceId: place?.id ?? null,
                    mode,
                    temporary,
                    returnOn: temporary && returnOn ? returnOn : null,
                    ...(params.get('return') ? { returnOf: params.get('return')! } : {}),
                    confirmBorrowed,
                  });
                  toast(
                    mode === 'now' ? t('Moved to {place}.', { place: dest!.name }) : t('On its way to {place}.', { place: dest!.name }),
                  );
                  await navigate('/transfers', { replace: true });
                })
              }
            >
              <div className="line" style={{ flexWrap: 'nowrap' }}>
                <Tile photoId={item.data?.row.photoId} name={p.title} />
                <div className="grow">
                  <h2>
                    {itemIds.length + placeIds.length > 1
                      ? t('{item} and {n} more', { item: p.title, n: itemIds.length + placeIds.length - 1 })
                      : p.title}
                  </h2>
                  <p className="muted">
                    {placeIds.length
                      ? count === 1
                        ? t('1 item inside goes with it')
                        : t('{n} items inside go with it', { n: count })
                      : count === 1
                        ? t('1 item')
                        : t('{n} items', { n: count })}
                  </p>
                </div>
                <Code>{one.data?.code ?? ''}</Code>
              </div>
              <div className="card rows">
                <div className="row">
                  <Dot color={source.color} />
                  <span className="body">
                    <small>{t('From')}</small>
                    <b>{source.name}</b>
                    <small>
                      {item.data?.row.path ??
                        one.data?.chain
                          .slice(0, -1)
                          .map((c) => c.name)
                          .join(' › ')}
                    </small>
                  </span>
                </div>
                <div className="row">
                  <Dot color={dest?.color ?? '#55645D'} />
                  <span className="body">
                    <Select label={t('To')} value={to} onChange={(e) => (setTo(e.target.value), setPlace(null))}>
                      {others.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </Select>
                  </span>
                </div>
              </div>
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
              <section>
                <h3>{t('Who can see it after this')}</h3>
                {p.gain.length + p.lose.length === 0 ? (
                  <p>{t('The same people as now.')}</p>
                ) : (
                  <p>
                    {p.gain.length > 0 && t('{names} will see these items.', { names: listOf(p.gain) })}{' '}
                    {p.lose.length > 0 &&
                      t('{names} won’t, because they aren’t in {place}.', { names: listOf(p.lose), place: dest?.name ?? '' })}
                  </p>
                )}
              </section>
              <Check label={t('Remind me to bring it back')} checked={temporary} onChange={(e) => setTemporary(e.target.checked)} />
              {temporary && (
                <Field
                  label={t('Bring back by')}
                  type="date"
                  min={isoDay()}
                  value={returnOn}
                  onChange={(e) => setReturnOn(e.target.value)}
                />
              )}
              <Outcome act={act} yes={t('Send it anyway')} />
              <Button type="submit" kind="primary" saves busy={act.busy}>
                {placeIds.length || itemIds.length > 1
                  ? count === 1
                    ? t('Send 1 item')
                    : t('Send {n} items', { n: count })
                  : sending > 1
                    ? t('Send {n}', { n: sending })
                    : capitalized(t('send it'))}
              </Button>
            </Form>
          );
        }}
      </Load>
    </Page>
  );
}

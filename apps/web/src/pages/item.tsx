import {
  CATEGORIES,
  LIMITS,
  capitalized,
  dateText,
  dayText,
  detailText,
  didText,
  dueText,
  fullWhenText,
  lastLookSentence,
  t,
  whenInText,
  whenText,
  type ArgsOf,
  type ResultOf,
} from '@wims/core';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { addPhoto, canEdit, change, photoUrl, useAction, useRead } from '../api';
import { Comments } from '../comments';
import { OutlineDialog } from '../outlines';
import { Page } from '../page';
import { LendDialog } from '../people';
import { PlacePicker } from '../picker';
import { useSpace } from '../space';
import {
  Button,
  Code,
  Dialog,
  Empty,
  Field,
  Form,
  Icon,
  LinkButton,
  Load,
  Outcome,
  Outlined,
  PhotoInput,
  StatusText,
  TextArea,
  toast,
  useForm,
  useNarrow,
} from '../ui';

type Item = ResultOf<'item.get'>;
type EventName = ArgsOf<'item.event'>['type'];

/** Writes down that this person looked, once per visit. */ // AUD-1
function useLooked(id: string, ready: boolean) {
  useEffect(() => {
    if (ready) void change('item.event', { id, type: 'looked' }).catch(() => undefined);
  }, [id, ready]);
}
export function ItemPage() {
  const id = useParams().id!;
  const item = useRead('item.get', { id });
  useLooked(id, item.data?.id === id);
  return <Load q={item}>{(data) => <ItemView key={data.id} item={data} />}</Load>;
}

function ItemView({ item }: { item: Item }) {
  const { spaces } = useSpace();
  const act = useAction();
  const navigate = useNavigate();
  const narrow = useNarrow();
  const edits = canEdit(item.role);
  const [open, setOpen] = useState<'move' | 'lend' | 'edit' | null>(null);
  const did = (type: EventName, text: string) =>
    void act.run(async () => {
      await change('item.event', { id: item.id, type });
      toast(text);
    });
  // AUD-4, FND-7
  const main = edits && !item.transferId && (
    <>
      <Button kind="outline" saves busy={act.busy} onClick={() => did('found', t('Good. Saved that it’s in its place.'))}>
        {t('Found it')}
      </Button>
      {item.inUseBy ? (
        <Button kind="primary" saves busy={act.busy} onClick={() => did('put_back', t('Saved that it’s back.'))}>
          {t('Put back')}
        </Button>
      ) : (
        <Button kind="primary" saves busy={act.busy} onClick={() => did('took', t('Saved that you have it.'))}>
          {t('Took it')}
        </Button>
      )}
    </>
  );
  const notHere = edits && !item.transferId && (
    <Button
      kind={narrow ? 'text' : 'danger'}
      className="alert-text"
      saves
      onClick={() =>
        void act.run(async () => {
          await change('item.event', { id: item.id, type: 'not_here' });
          await navigate(`/items/${item.id}/missing`);
        })
      }
    >
      {t('It’s not here')}
    </Button>
  );
  const rest = edits && !item.transferId && (
    <>
      <Button saves onClick={() => setOpen('move')}>
        {t('Move')}
      </Button>
      {item.free > 0 && (
        <Button saves onClick={() => setOpen('lend')}>
          {t('Lend')}
        </Button>
      )}
    </>
  );
  return (
    <Page title={item.name} sub={`${item.row.workspace} › ${item.row.path}`}>
      <div className="stack">
        <div className="line apart">
          <div className="line">
            <Code>{item.row.code}</Code>
            <StatusText status={item.row.status} />
          </div>
          {!narrow && (
            <div className="line">
              {main}
              {notHere}
              {rest}
            </div>
          )}
        </div>
        <Outcome act={act} />
        <OpenLoans item={item} />
        <Directions item={item} narrow={narrow} edits={edits} />
        {item.lastFound && (
          <p className="line muted">
            <Icon name="check" />
            {t('{name} found it here, {when}', { name: item.lastFound.actor, when: dayText(item.lastFound.at, undefined, true) })}
          </p>
        )}
        {narrow && edits && (
          <>
            <div className="foot">{main}</div>
            <div style={{ textAlign: 'center' }}>{notHere}</div>
            <div className="foot">{rest}</div>
          </>
        )}
        <Comments on={{ itemId: item.id }} edits={edits} />
        {edits && <History item={item} />}
        <Details item={item} edits={edits} onEdit={() => setOpen('edit')} />
        {edits && (
          <div className="line">
            {!item.transferId && spaces.filter((s) => canEdit(s.role)).length > 1 && (
              <LinkButton to={`/transfers/new?items=${item.id}&from=${item.workspaceId}`}>{t('Send to another property')}</LinkButton>
            )}
            {!item.transferId && (
              <Button
                kind="danger"
                saves
                busy={act.busy}
                onClick={() =>
                  void act.run(async () => {
                    await change('item.delete', { ids: [item.id] });
                    toast(
                      t('Deleted. You can restore it for {n} days.', { n: LIMITS.restoreDays }),
                      () => void change('item.restore', { id: item.id }),
                    );
                    await navigate('/items', { replace: true });
                  })
                }
              >
                {t('Delete')}
              </Button>
            )}
          </div>
        )}
      </div>
      {open === 'move' && <MoveItems items={[item]} workspaceId={item.workspaceId} onClose={() => setOpen(null)} />}
      {open === 'lend' && <LendDialog workspaceId={item.workspaceId} item={item} onClose={() => setOpen(null)} />}
      {open === 'edit' && <EditItem item={item} onClose={() => setOpen(null)} />}
    </Page>
  );
}

// FND-6
const OpenLoans = ({ item }: { item: Item }) =>
  item.openLoans.length > 0 && (
    <ul className="card rows">
      {item.openLoans.map((l) => {
        const due = dueText(l.dueOn);
        return (
          <li key={l.id} className="row">
            <Icon name="swap" />
            <span className="body">
              <b>
                {l.direction === 'lent'
                  ? l.out < item.quantity
                    ? t('{n} lent to {name}', { n: l.out, name: l.person.name })
                    : t('Lent to {name}', { name: l.person.name })
                  : t('Borrowed from {name}', { name: l.person.name })}
              </b>
              <small>{t('Since {date}', { date: dateText(l.startOn) })}</small>
              <small className={due.overdue ? 'alert-text' : ''}>{due.text}</small>
            </span>
            <LinkButton to="/loans">{t('See loans')}</LinkButton>
          </li>
        );
      })}
    </ul>
  );

/** A photo and one sentence for each step, with the target outlined. */ // FND-3, FND-4, FND-5
function Directions({ item, narrow, edits }: { item: Item; narrow: boolean; edits: boolean }) {
  const { steps } = item.directions;
  const [at, setAt] = useState(0);
  const [outline, setOutline] = useState<{ photoId: string; placeId: string; name: string } | null>(null);
  const act = useAction();
  if (!steps.length)
    return (
      <div className="card">
        <Empty>{t('It has no place yet, so there are no directions.')}</Empty>
      </div>
    );
  const picture = (s: Item['directions']['steps'][number]) =>
    s.photo ? (
      <Outlined photoId={s.photo.id} alt={s.words} marks={s.photo.points ? [{ id: s.placeId, points: s.photo.points }] : []} />
    ) : (
      <div className="no-photo">
        <p className="muted">{t('No photo for this step yet.')}</p>
        {edits && (
          <PhotoInput
            label={t('Add a photo')}
            busy={act.busy}
            onFiles={([file]) =>
              void act.run(async () => {
                const photoId = await addPhoto(item.workspaceId, 'place', s.photoPlaceId, file!);
                if (s.photoPlaceId !== s.placeId) setOutline({ photoId, placeId: s.placeId, name: s.label });
              })
            }
          />
        )}
      </div>
    );
  const now = steps[Math.min(at, steps.length - 1)]!;
  return (
    <section aria-label={t('Directions')}>
      {narrow ? (
        <div className="stack">
          {picture(now)}
          <p className="step-words" aria-live="polite">
            {now.words}
          </p>
          {steps.length > 1 && (
            <div className="step-buttons" role="group" aria-label={t('Steps')}>
              {steps.map((s, i) => (
                <button key={s.placeId} type="button" aria-pressed={s === now} onClick={() => setAt(i)}>
                  {i + 1}. {s.label}
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <ol className="steps">
          {steps.map((s, i) => (
            <li key={s.placeId}>
              {picture(s)}
              <p>
                {i + 1}. {s.caption}
              </p>
              <span className="sr">{s.words}</span>
            </li>
          ))}
        </ol>
      )}
      <Outcome act={act} />
      {outline && <OutlineDialog {...outline} onClose={() => setOutline(null)} />}
    </section>
  );
}

// AUD-6, AUD-8: shown to owners and members, never editable.
function History({ item }: { item: Item }) {
  const history = useRead('item.history', { id: item.id });
  const [all, setAll] = useState(false);
  return (
    <Load q={history}>
      {(list) => {
        const last = list.find((e) => ['looked', 'found', 'took', 'put_back', 'not_here', 'missing'].includes(e.type));
        const shown = all ? list : list.slice(0, 8);
        return (
          <section>
            <div className="section-head">
              <h2>
                {t('Who has looked for it')}{' '}
                {last && (
                  <span className="muted" style={{ fontWeight: 400, fontSize: '1rem' }}>
                    {t('{name} last, {when}', { name: last.actor, when: whenInText(last.at) })}
                  </span>
                )}
              </h2>
            </div>
            <div className="card table-wrap">
              <table className="cards">
                <thead>
                  <tr>
                    <th scope="col">{t('Person')}</th>
                    <th scope="col">{t('What happened')}</th>
                    <th scope="col">{t('When')}</th>
                    <th scope="col">{t('Details')}</th>
                  </tr>
                </thead>
                <tbody>
                  {shown.map((e) => (
                    <tr key={e.id} className={e === last ? 'on' : ''}>
                      <td>
                        <b>{e.actor}</b>
                      </td>
                      <td>{e.itemId ? didText(e.type) : t('moved {place}, with this inside', { place: e.subject })}</td>
                      <td title={fullWhenText(e.at)}>{whenText(e.at)}</td>
                      <td className="muted">{detailText(e)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {list.length > shown.length && (
              <Button kind="text" onClick={() => setAll(true)}>
                {t('Show all {n}', { n: list.length })}
              </Button>
            )}
          </section>
        );
      }}
    </Load>
  );
}
function Details({ item, edits, onEdit }: { item: Item; edits: boolean; onEdit: () => void }) {
  const act = useAction();
  const [big, setBig] = useState<string | null>(null);
  const facts: [string, string][] = [
    [t('Category'), item.category],
    [t('Quantity'), String(item.quantity)],
    [t('Color'), item.color],
    [t('Brand'), item.brand],
    [t('Tags'), item.tags.join(', ')],
    [t('Notes'), item.notes],
    [t('Serial number'), item.serial],
    [t('Bought on'), item.purchasedOn ? dateText(item.purchasedOn) : ''],
    [t('Value'), item.value === null ? '' : String(item.value)],
  ];
  return (
    <section className="stack">
      <div className="section-head" style={{ marginBottom: 0 }}>
        <h2>{t('Details')}</h2>
        {edits && (
          <Button saves icon="pencil" onClick={onEdit}>
            {t('Edit')}
          </Button>
        )}
      </div>
      <div className="photos">
        {item.photos.map((p, i) => (
          <figure key={p.id}>
            <button
              type="button"
              className="plain"
              onClick={() => setBig(p.id)}
              aria-label={t('See photo {n} of {item}', { n: i + 1, item: item.name })}
            >
              <img src={photoUrl(p.id)} alt="" />
            </button>
            {edits && (
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Delete photo {n}', { n: i + 1 })}
                onClick={() => void act.run(() => change('photo.delete', { id: p.id }))}
              >
                <Icon name="x" size={18} />
              </button>
            )}
          </figure>
        ))}
        {edits && item.photos.length < LIMITS.itemPhotos && (
          <PhotoInput
            many
            busy={act.busy}
            label={item.photos.length ? t('Add photos') : t('Add a photo')}
            onFiles={(files) =>
              void act.run(async () => {
                for (const f of files) await addPhoto(item.workspaceId, 'item', item.id, f);
              })
            }
          />
        )}
      </div>
      <Outcome act={act} />
      <div className="card pad">
        <dl className="facts">
          {facts
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k} style={{ display: 'contents' }}>
                <dt>{k}</dt>
                <dd style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{v}</dd>
              </div>
            ))}
        </dl>
      </div>
      {/* LON-8 */}
      {item.loanHistory.length > 0 && (
        <>
          <h2>{t('Earlier loans')}</h2>
          <ul className="card rows">
            {item.loanHistory.map((l) => (
              <li key={l.id} className="row">
                <span className="body">
                  <b>
                    {l.direction === 'lent'
                      ? t('Lent to {name}', { name: l.person.name })
                      : t('Borrowed from {name}', { name: l.person.name })}
                  </b>
                  <small>
                    {t('{from} to {to}', { from: dateText(l.startOn), to: dayText(l.closedAt!, undefined, true) })}
                    {l.conditionBack && ` · ${l.conditionBack}`}
                  </small>
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
      {big && (
        <Dialog wide title={item.name} onClose={() => setBig(null)}>
          <Outlined free photoId={big} size="full" alt={item.name} />
        </Dialog>
      )}
    </section>
  );
}

export function ItemFields({
  bind,
  className,
}: {
  bind: ReturnType<
    typeof useForm<Record<'category' | 'color' | 'brand' | 'tags' | 'quantity' | 'notes' | 'serial' | 'purchasedOn' | 'value', string>>
  >['bind'];
  className?: string;
}) {
  return (
    <div className={className ?? 'form'}>
      <div className="cols">
        <Field label={t('Category')} list="categories" {...bind('category')} />
        <Field label={t('Quantity')} type="number" min={1} inputMode="numeric" {...bind('quantity')} />
        <Field label={t('Color')} {...bind('color')} />
        <Field label={t('Brand')} {...bind('brand')} />
      </div>
      <datalist id="categories">
        {CATEGORIES.map((c) => (
          <option key={c} value={t(c)} />
        ))}
      </datalist>
      <Field label={t('Tags')} hint={t('Separate them with commas.')} {...bind('tags')} />
      <TextArea label={t('Notes')} {...bind('notes')} />
      <details>
        <summary>{t('Serial number, purchase date and value')}</summary>
        <div className="form" style={{ marginTop: 12 }}>
          <Field label={t('Serial number')} {...bind('serial')} />
          <div className="cols">
            <Field label={t('Bought on')} type="date" {...bind('purchasedOn')} />
            <Field label={t('Value')} type="number" min={0} step="0.01" inputMode="decimal" {...bind('value')} />
          </div>
        </div>
      </details>
    </div>
  );
}
export const blankFields = {
  category: '',
  color: '',
  brand: '',
  tags: '',
  quantity: '1',
  notes: '',
  serial: '',
  purchasedOn: '',
  value: '',
};
export const splitTags = (text: string) => [
  ...new Set(
    text
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean),
  ),
];
export const fieldsToArgs = (v: typeof blankFields) => ({
  category: v.category,
  color: v.color,
  brand: v.brand,
  notes: v.notes,
  serial: v.serial,
  purchasedOn: v.purchasedOn,
  tags: splitTags(v.tags),
  quantity: Math.max(1, Math.round(Number(v.quantity) || 1)),
  value: v.value === '' ? null : Number(v.value),
});
function EditItem({ item, onClose }: { item: Item; onClose: () => void }) {
  const f = useForm({
    ...blankFields,
    name: item.name,
    category: item.category,
    color: item.color,
    brand: item.brand,
    tags: item.tags.join(', '),
    quantity: String(item.quantity),
    notes: item.notes,
    serial: item.serial,
    purchasedOn: item.purchasedOn,
    value: item.value === null ? '' : String(item.value),
  });
  const act = useAction();
  return (
    <Dialog title={t('Edit {item}', { item: item.name })} onClose={onClose}>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            const next = { name: f.values.name.trim(), ...fieldsToArgs(f.values) };
            // Only what this person changed is sent, so others' edits to the rest stay.
            const changed = Object.fromEntries(
              Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(item[k as keyof Item])),
            );
            if (Object.keys(changed).length) await change('item.edit', { id: item.id, ...changed });
            onClose();
          })
        }
      >
        <Field label={t('Name')} maxLength={LIMITS.name} {...f.bind('name')} />
        <ItemFields bind={f.bind as never} />
        <Outcome act={act} />
        <div className="foot">
          <Button kind="quiet" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" kind="primary" saves busy={act.busy}>
            {t('Save')}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
/** One item or many to another place here. */ // MOV-1
export function MoveItems({
  items,
  workspaceId,
  onClose,
  onDone,
}: {
  items: { id: string; name: string; placeId: string | null }[];
  workspaceId: string;
  onClose: () => void;
  onDone?: () => void;
}) {
  const act = useAction();
  if (act.error)
    return (
      <Dialog title={t('Move')} onClose={onClose}>
        <Outcome act={act} />
      </Dialog>
    );
  return (
    <PlacePicker
      workspaceId={workspaceId}
      title={
        items.length === 1 ? t('Where is {item} going?', { item: items[0]!.name }) : t('Where are {n} items going?', { n: items.length })
      }
      none={t('Unsorted')}
      onClose={onClose}
      onPick={(place) =>
        void act.run(async () => {
          const r = await change('item.move', {
            ids: items.map((i) => i.id),
            placeId: place.id,
            from: Object.fromEntries(items.map((i) => [i.id, i.placeId])),
          });
          onClose();
          onDone?.();
          if (!r.conflicts) toast(t('Moved to {place}.', { place: place.name }));
        })
      }
    />
  );
}

/** Who looked last, what else is known, and what to do now. */ // AUD-2, AUD-3, FND-7
export function ItemMissing() {
  const id = useParams().id!;
  const q = useRead('item.missing', { id });
  const act = useAction();
  const navigate = useNavigate();
  const [move, setMove] = useState(false);
  const [asked, setAsked] = useState(false);
  return (
    <Load q={q}>
      {(m) => {
        const { row, lastLooker: last } = m;
        return (
          <Page
            title={t('{item} is not in {place}', { item: row.name, place: m.placeName })}
            sub={`${row.workspace} › ${row.path}`}
            className="narrow-page"
          >
            <div className="stack">
              {last ? (
                <div className="dark-card">
                  <div className="line" style={{ flexWrap: 'nowrap', alignItems: 'center' }}>
                    <span className="face">{last.name[0]?.toUpperCase()}</span>
                    <div>
                      <p className="muted">{t('Last person to look for it')}</p>
                      <h2 style={{ fontSize: '1.625rem' }}>{last.name}</h2>
                      <p>
                        <b>{fullWhenText(last.at)}</b>
                      </p>
                    </div>
                  </div>
                  <p>{lastLookSentence(last.name, last.did, row.name)}</p>
                  {/* AUD-10 */}
                  {m.asked ? (
                    <p>
                      <b>
                        {m.asked.answer === 'yes'
                          ? t('{name} answered: yes, I have it.', { name: m.asked.fromName ?? '' })
                          : t('{name} answered: no.', { name: m.asked.fromName ?? '' })}
                      </b>
                    </p>
                  ) : asked ? (
                    <p role="status">
                      <b>{t('Asked. The question is in {name}’s app now.', { name: last.name })}</b>
                    </p>
                  ) : (
                    last.stillMember && (
                      <Button
                        kind="highlight"
                        saves
                        busy={act.busy}
                        onClick={() =>
                          void act.run(async () => {
                            await change('ask.send', { itemId: id, userId: last.userId });
                            setAsked(true);
                          })
                        }
                      >
                        {t('Ask {name} “Do you have this?”', { name: last.name })}
                      </Button>
                    )
                  )}
                </div>
              ) : (
                <div className="card">
                  <Empty>{t('Nobody else has looked for this.')}</Empty>
                </div>
              )}
              <h2>{t('What else we know')}</h2>
              <ul className="card rows">
                {m.lastFound && (
                  <li className="row">
                    <Icon name="check" />
                    <span className="body">
                      <b>{t('{name} found it here', { name: m.lastFound.name })}</b>
                      <small>{whenText(m.lastFound.at)}</small>
                    </span>
                  </li>
                )}
                {m.lastMoved && (
                  <li className="row">
                    <Icon name="truck" />
                    <span className="body">
                      <b>
                        {m.lastMoved.type === 'added'
                          ? t('{name} added it here', { name: m.lastMoved.name })
                          : t('{name} moved it here', { name: m.lastMoved.name })}
                      </b>
                      <small>
                        {capitalized(dayText(m.lastMoved.at, undefined, true))}
                        {m.lastMoved.from && `, ${t('from {place}', { place: m.lastMoved.from })}`}
                      </small>
                    </span>
                  </li>
                )}
                <li className="row">
                  <Icon name="swap" />
                  <span className="body">
                    {m.openLoan ? (
                      <>
                        <b>{t('Lent to {name}', { name: m.openLoan.person.name })}</b>
                        <small>{dueText(m.openLoan.dueOn).text}</small>
                      </>
                    ) : row.transferId ? (
                      <b>{row.status.text}</b>
                    ) : (
                      <>
                        <b>{t('Not lent or in transit')}</b>
                        <small>{t('No open loan or transfer')}</small>
                      </>
                    )}
                  </span>
                </li>
              </ul>
              {m.oldPlaces[0] && (
                <div className="note">
                  <p>
                    <b>{t('Try its old place next.')}</b>
                    <br />
                    {m.oldPlaces[0].path}
                  </p>
                  <LinkButton kind="primary" to={`/places/${m.oldPlaces[0].id}`}>
                    {t('Show me')}
                  </LinkButton>
                </div>
              )}
              {m.oldPlaces.length > 1 && (
                <p className="muted">
                  {t('It has also been in:')}{' '}
                  {m.oldPlaces.slice(1).map((p, i) => (
                    <span key={p.id}>
                      {i > 0 && ', '}
                      <Link to={`/places/${p.id}`}>{p.path}</Link>
                    </span>
                  ))}
                </p>
              )}
              <Outcome act={act} />
              <div className="foot">
                <Button
                  kind="quiet"
                  saves
                  busy={act.busy}
                  disabled={row.status.kind === 'missing'}
                  onClick={() =>
                    void act.run(async () => {
                      await change('item.event', { id, type: 'missing' });
                      toast(t('Marked missing. You’ll be told when someone finds it.'));
                      await navigate(`/items/${id}`);
                    })
                  }
                >
                  {row.status.kind === 'missing' ? t('Marked missing') : t('Mark missing')}
                </Button>
                <Button saves onClick={() => setMove(true)}>
                  {t('Found it elsewhere')}
                </Button>
              </div>
            </div>
            {move && (
              <MoveItems
                items={[row]}
                workspaceId={row.workspaceId}
                onClose={() => setMove(false)}
                onDone={() => void navigate(`/items/${id}`)}
              />
            )}
          </Page>
        );
      }}
    </Load>
  );
}

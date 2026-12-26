import { capitalized, dateText, dayText, dueText, reminderMessage, t, type LoanRow } from '@wims/core';
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { addPhoto, canEdit, change, photoUrl, useAction, useRead } from '../api';
import { Page } from '../page';
import { BorrowDialog, LendDialog } from '../people';
import { PlaceField, type Picked } from '../picker';
import { useSpace } from '../space';
import {
  Button,
  Check,
  Dialog,
  Empty,
  Field,
  Form,
  Icon,
  Load,
  Outcome,
  PhotoInput,
  Select,
  Stepper,
  Tabs,
  Tile,
  toast,
  useForm,
} from '../ui';

// LON-4, WS-5
export function Loans() {
  const { space, spaces, edits } = useSpace();
  const [tab, setTab] = useState<'lent' | 'borrowed'>('lent');
  const [all, setAll] = useState(false);
  const [open, setOpen] = useState<'choose' | 'borrow' | 'lend' | LoanRow | null>(null);
  const [close, setClose] = useState<LoanRow | null>(null);
  const [item, setItem] = useState<{ id: string; name: string } | null>(null);
  const list = useRead('loan.list', { workspaceId: all ? undefined : space.id });
  const start = edits && (
    <Button kind="primary" saves onClick={() => setOpen('choose')}>
      {t('Lend or borrow something')}
    </Button>
  );
  const rows = (loans: LoanRow[]) => (
    <ul className="card rows">
      {loans.map((l) => {
        const due = dueText(l.dueOn);
        const mine = canEdit(spaces.find((s) => s.id === l.workspaceId)?.role);
        return (
          <li key={l.id} className="row fold">
            <Tile photoId={l.photoId} name={l.itemName} category={l.itemCategory} />
            <span className="body">
              <Link to={`/items/${l.itemId}`} className="rowlink">
                <b>{l.out > 1 ? `${l.out} × ${l.itemName}` : l.itemName}</b>
              </Link>
              <small>
                {all && `${l.workspace} · `}
                {l.direction === 'lent'
                  ? t('{name}, since {date}', { name: l.person.name, date: dateText(l.startOn, false) })
                  : t('From {name}, stored in {place}', { name: l.person.name, place: l.path })}
              </small>
              <small style={{ fontWeight: 700, color: due.overdue ? 'var(--alert)' : 'var(--ink)' }}>
                {l.direction === 'borrowed' && l.dueOn && !due.overdue ? t('Give back by {date}', { date: dateText(l.dueOn) }) : due.text}
              </small>
            </span>
            {mine && (
              <span className="line">
                <button
                  type="button"
                  className="icon-btn"
                  aria-label={t('Details of the loan of {item}', { item: l.itemName })}
                  onClick={() => setOpen(l)}
                >
                  <Icon name="more" />
                </button>
                <Button
                  saves
                  aria-label={
                    l.direction === 'lent' ? t('Returned: {item}', { item: l.itemName }) : t('Gave back: {item}', { item: l.itemName })
                  }
                  onClick={() => setClose(l)}
                >
                  {l.direction === 'lent' ? t('Returned') : t('Gave back')}
                </Button>
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
  return (
    <Page title={t('Loans')} actions={start} className="narrow-page wide-ok">
      <Load q={list}>
        {(d) => {
          const now = d[tab];
          const late = now.filter((l) => dueText(l.dueOn).overdue);
          const rest = now.filter((l) => !dueText(l.dueOn).overdue);
          return (
            <div className="stack">
              <div className="line apart">
                <div className="grow">
                  <Tabs
                    label={t('Which loans')}
                    value={tab}
                    onChange={setTab}
                    options={[
                      { value: 'lent', label: t('Lent out, {n}', { n: d.lent.length }) },
                      { value: 'borrowed', label: t('Borrowed, {n}', { n: d.borrowed.length }) },
                    ]}
                  />
                </div>
                {spaces.length > 1 && <Check label={t('All workspaces')} checked={all} onChange={(e) => setAll(e.target.checked)} />}
              </div>
              {late.length > 0 && (
                <>
                  <h2 className="alert-text">{t('Overdue')}</h2>
                  {rows(late)}
                </>
              )}
              {rest.length > 0 && (
                <>
                  {late.length > 0 && <h2>{tab === 'lent' ? t('Still out') : t('Still here')}</h2>}
                  {rows(rest)}
                </>
              )}
              {!now.length && (
                <div className="card">
                  <Empty>{tab === 'lent' ? t('Nothing is lent out.') : t('Nothing is borrowed.')}</Empty>
                </div>
              )}
              {tab === 'borrowed' && (
                <p className="muted">{t('Borrowed things show up in search like your own, with the owner’s name.')}</p>
              )}
              {edits && <People workspaceId={space.id} />}
            </div>
          );
        }}
      </Load>
      {open === 'choose' && (
        <Dialog title={t('Lend or borrow something')} onClose={() => setOpen(null)}>
          <div className="foot">
            <Button kind="primary" onClick={() => setOpen('lend')}>
              {t('Lend')}
            </Button>
            <Button onClick={() => setOpen('borrow')}>{t('Borrow')}</Button>
          </div>
        </Dialog>
      )}
      {open === 'borrow' && <BorrowDialog workspaceId={space.id} onClose={() => (setOpen(null), setTab('borrowed'))} />}
      {open === 'lend' && !item && (
        <ChooseItem workspaceId={space.id} title={t('What are you lending?')} onClose={() => setOpen(null)} onPick={setItem} />
      )}
      {open === 'lend' && item && <LendChosen workspaceId={space.id} id={item.id} onClose={() => (setOpen(null), setItem(null))} />}
      {open && typeof open === 'object' && <LoanDetails loan={open} onClose={() => setOpen(null)} />}
      {close &&
        (close.direction === 'lent' ? (
          <Returned loan={close} onClose={() => setClose(null)} />
        ) : (
          <GaveBack loan={close} onClose={() => setClose(null)} />
        ))}
    </Page>
  );
}
function LendChosen({ workspaceId, id, onClose }: { workspaceId: string; id: string; onClose: () => void }) {
  const item = useRead('item.get', { id });
  return item.data ? <LendDialog workspaceId={workspaceId} item={item.data} onClose={onClose} /> : null;
}
export function ChooseItem({
  workspaceId,
  title,
  onPick,
  onClose,
}: {
  workspaceId: string;
  title: string;
  onPick: (i: { id: string; name: string }) => void;
  onClose: () => void;
}) {
  const [q, setQ] = useState('');
  const list = useRead('item.list', { workspaceId, q, limit: 30 }, { keep: true });
  return (
    <Dialog title={title} onClose={onClose}>
      <label className="search">
        <span className="sr">{t('Search items')}</span>
        <Icon name="search" />
        <input type="search" autoFocus placeholder={t('Search items')} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <Load q={list}>
        {({ items }) =>
          items.length ? (
            <ul className="card rows">
              {items.map((i) => (
                <li key={i.id}>
                  <button type="button" className="row btn-row" onClick={() => onPick(i)}>
                    <Tile photoId={i.photoId} name={i.name} category={i.category} />
                    <span className="body">
                      <b>{i.name}</b>
                      <small>{i.path}</small>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{t('Nothing matches.')}</Empty>
          )
        }
      </Load>
    </Dialog>
  );
}
// LON-5, LON-9
function Returned({ loan, onClose }: { loan: LoanRow; onClose: () => void }) {
  const [quantity, setQuantity] = useState(loan.out);
  const [place, setPlace] = useState<Picked>({ id: loan.placeId, name: loan.path.split(' › ').pop()!, path: loan.path });
  const [photos, setPhotos] = useState<File[]>([]);
  const f = useForm({ condition: '' });
  const act = useAction();
  return (
    <Dialog title={t('{item} is back', { item: loan.itemName })} onClose={onClose}>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            await change('loan.return', { id: loan.id, quantity, condition: f.values.condition, placeId: place.id });
            onClose();
            toast(t('Saved that it’s back.'));
            for (const file of photos) await addPhoto(loan.workspaceId, 'loan', loan.id, file);
          })
        }
      >
        {loan.out > 1 && <Stepper label={t('How many came back?')} value={quantity} max={loan.out} onChange={setQuantity} />}
        <Field
          label={t('What condition is it in?')}
          placeholder={loan.conditionOut || t('Good')}
          hint={loan.conditionOut ? t('When it left: {text}', { text: loan.conditionOut }) : undefined}
          {...f.bind('condition')}
        />
        <PhotoInput
          kind="quiet"
          many
          label={photos.length ? t('{n} photos of its condition', { n: photos.length }) : t('Add a photo of its condition')}
          onFiles={(x) => setPhotos([...photos, ...x])}
        />
        <PlaceField label={t('Where does it go?')} workspaceId={loan.workspaceId} value={place} onChange={setPlace} none={t('Unsorted')} />
        <Outcome act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {t('Save')}
        </Button>
      </Form>
    </Dialog>
  );
}
// LON-6
function GaveBack({ loan, onClose }: { loan: LoanRow; onClose: () => void }) {
  const f = useForm({ condition: '' });
  const act = useAction();
  return (
    <Dialog title={t('Gave back {item}?', { item: loan.itemName })} onClose={onClose}>
      <p>{t('It leaves your items. The loan stays in the history of {name}.', { name: loan.person.name })}</p>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            await change('loan.give_back', { id: loan.id, condition: f.values.condition });
            toast(t('Saved that you gave it back.'));
            onClose();
          })
        }
      >
        <Field label={t('Condition (optional)')} {...f.bind('condition')} />
        <Outcome act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {t('Yes, I gave it back')}
        </Button>
      </Form>
    </Dialog>
  );
}
// LON-7, LON-10
function LoanDetails({ loan, onClose }: { loan: LoanRow; onClose: () => void }) {
  const f = useForm({ dueOn: loan.dueOn ?? '', note: loan.note, daysBefore: String(loan.remind.daysBefore) });
  const [remind, setRemind] = useState(loan.remind.on);
  const act = useAction();
  const text = reminderMessage(loan, loan.person.name);
  return (
    <Dialog title={loan.itemName} onClose={onClose}>
      <p>
        {loan.direction === 'lent'
          ? t('Lent to {name}', { name: loan.person.name })
          : t('Borrowed from {name}', { name: loan.person.name })}
        , {t('since {date}', { date: dateText(loan.startOn) })}
      </p>
      {loan.conditionOut && <p>{t('Condition: {text}', { text: loan.conditionOut })}</p>}
      {loan.conditionPhotos.length > 0 && (
        <div className="photos">
          {loan.conditionPhotos.map((id) => (
            <a key={id} href={photoUrl(id, 'full')} target="_blank" rel="noreferrer">
              <img src={photoUrl(id)} alt={t('Its condition')} />
            </a>
          ))}
        </div>
      )}
      {loan.direction === 'lent' && (
        <div className="line">
          {loan.person.phone && (
            <a className="btn quiet" href={`sms:${loan.person.phone.replace(/[^\d+]/g, '')}?&body=${encodeURIComponent(text)}`}>
              {t('Send a reminder by message')}
            </a>
          )}
          {loan.person.email && (
            <a
              className="btn quiet"
              href={`mailto:${encodeURIComponent(loan.person.email)}?subject=${encodeURIComponent(loan.itemName)}&body=${encodeURIComponent(text)}`}
            >
              {t('Send a reminder by email')}
            </a>
          )}
          <Button
            kind="quiet"
            onClick={() =>
              void navigator.clipboard?.writeText(text).then(
                () => toast(t('Copied. Paste it into any app.')),
                () => toast(text),
              )
            }
          >
            {t('Copy a reminder')}
          </Button>
        </div>
      )}
      <Form
        onSubmit={() =>
          void act.run(async () => {
            await change('loan.edit', {
              id: loan.id,
              dueOn: f.values.dueOn || null,
              note: f.values.note,
              remind: { on: remind, daysBefore: Number(f.values.daysBefore) },
            });
            onClose();
          })
        }
      >
        <Field label={t('Due back')} type="date" min={loan.startOn} {...f.bind('dueOn')} />
        <Check label={t('Reminders on phones')} checked={remind} onChange={(e) => setRemind(e.target.checked)} />
        {remind && (
          <Select label={t('First reminder')} {...f.bind('daysBefore')}>
            {[...new Set([0, 1, 3, 7, loan.remind.daysBefore])]
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n === 0 ? t('On the day') : n === 1 ? t('1 day before') : t('{n} days before', { n })}
                </option>
              ))}
          </Select>
        )}
        <Field label={t('Note')} {...f.bind('note')} />
        <Outcome act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {t('Save')}
        </Button>
      </Form>
    </Dialog>
  );
}
const People = ({ workspaceId }: { workspaceId: string }) => {
  const list = useRead('person.list', { workspaceId });
  return list.data?.length ? (
    <section>
      <div className="section-head">
        <h2>{t('People')}</h2>
      </div>
      <div className="chips">
        {list.data.map((p) => (
          <Link key={p.id} className="chip" to={`/people/${p.id}`}>
            {p.name}
          </Link>
        ))}
      </div>
    </section>
  ) : null;
};
// LON-8
export function PersonPage() {
  const id = useParams().id!;
  const q = useRead('person.loans', { id });
  const [edit, setEdit] = useState(false);
  return (
    <Load q={q}>
      {({ person, loans }) => (
        <Page
          title={person.name}
          sub={[person.phone, person.email].filter(Boolean).join(' · ')}
          className="narrow-page"
          actions={
            <Button saves onClick={() => setEdit(true)}>
              {t('Edit')}
            </Button>
          }
        >
          {loans.length ? (
            <ul className="card rows">
              {loans.map((l) => (
                <li key={l.id} className="row">
                  <Tile photoId={l.photoId} name={l.itemName} category={l.itemCategory} />
                  <span className="body">
                    <b>{l.itemName}</b>
                    <small>
                      {l.direction === 'lent' ? t('Lent') : t('Borrowed')} · {t('since {date}', { date: dateText(l.startOn) })}
                    </small>
                    <small className={!l.closedAt && dueText(l.dueOn).overdue ? 'alert-text' : ''}>
                      {l.closedAt ? t('Back {day}', { day: dayText(l.closedAt, undefined, true) }) : dueText(l.dueOn).text}
                      {l.conditionBack && ` · ${capitalized(l.conditionBack)}`}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="card">
              <Empty>{t('No loans yet.')}</Empty>
            </div>
          )}
          {edit && <EditPerson person={person} onClose={() => setEdit(false)} />}
        </Page>
      )}
    </Load>
  );
}
function EditPerson({ person, onClose }: { person: LoanRow['person']; onClose: () => void }) {
  const f = useForm({ name: person.name, phone: person.phone, email: person.email });
  const act = useAction();
  return (
    <Dialog title={t('Edit {item}', { item: person.name })} onClose={onClose}>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            await change('person.save', { id: person.id, workspaceId: person.workspaceId, ...f.values });
            onClose();
          })
        }
      >
        <Field label={t('Name')} {...f.bind('name')} />
        <Field label={t('Phone')} type="tel" {...f.bind('phone')} />
        <Field label={t('Email')} type="email" {...f.bind('email')} />
        <Outcome act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {t('Save')}
        </Button>
      </Form>
    </Dialog>
  );
}

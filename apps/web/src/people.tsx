import { LIMITS, isoDay, t } from '@wims/core';
import { useState } from 'react';
import { addPhoto, change, newId, useAction, useRead } from './api';
import { PlaceField, type Picked } from './picker';
import { Button, Check, Dialog, Field, Form, Outcome, PhotoInput, Select, Stepper, TextArea, toast, useForm } from './ui';

type Who = { id: string; name?: string; phone?: string; email?: string };
/** A saved person, or a new one. */ // LON-3
function usePersonField(workspaceId: string, label: string) {
  const list = useRead('person.list', { workspaceId });
  const [chosen, setChosen] = useState<string | null>(null);
  const [id] = useState(newId);
  const f = useForm({ name: '', phone: '', email: '' });
  const known = list.data ?? [];
  const value = chosen ?? known[0]?.id ?? 'new';
  const field = (
    <>
      {known.length > 0 && (
        <Select label={label} value={value} onChange={(e) => setChosen(e.target.value)}>
          {known.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
          <option value="new">{t('Someone new')}</option>
        </Select>
      )}
      {value === 'new' && (
        <>
          <Field label={known.length ? t('Name') : label} maxLength={LIMITS.name} autoComplete="off" {...f.bind('name')} />
          <div className="cols fold">
            <Field label={t('Phone (optional)')} type="tel" autoComplete="off" {...f.bind('phone')} />
            <Field label={t('Email (optional)')} type="email" autoComplete="off" {...f.bind('email')} />
          </div>
        </>
      )}
    </>
  );
  const person = (): Who => (value === 'new' ? { id, ...f.values } : { id: value });
  return { field, person };
}
const useTerms = () => {
  const f = useForm({ startOn: isoDay(), dueOn: '', condition: '', note: '', daysBefore: '1' });
  const [remind, setRemind] = useState(true);
  const [photos, setPhotos] = useState<File[]>([]);
  const fields = (
    <>
      <div className="cols fold">
        <Field label={t('Since')} type="date" {...f.bind('startOn')} />
        <Field label={t('Due back (optional)')} type="date" min={f.values.startOn} {...f.bind('dueOn')} />
      </div>
      {f.values.dueOn && (
        <>
          {/* LON-7 */}
          <Check label={t('Remind me on my phone')} checked={remind} onChange={(e) => setRemind(e.target.checked)} />
          {remind && (
            <Select label={t('First reminder')} {...f.bind('daysBefore')}>
              <option value="0">{t('On the day')}</option>
              <option value="1">{t('1 day before')}</option>
              <option value="3">{t('3 days before')}</option>
              <option value="7">{t('A week before')}</option>
            </Select>
          )}
        </>
      )}
      <Field label={t('Condition (optional)')} placeholder={t('Small scratch on the side')} {...f.bind('condition')} />
      <TextArea label={t('Note (optional)')} {...f.bind('note')} />
      <PhotoInput
        kind="quiet"
        label={photos.length ? t('{n} photos of its condition', { n: photos.length }) : t('Add a photo of its condition')}
        many
        onFiles={(x) => setPhotos([...photos, ...x])}
      />
    </>
  );
  const terms = () => ({
    startOn: f.values.startOn,
    dueOn: f.values.dueOn || null,
    condition: f.values.condition,
    note: f.values.note,
    remind: { on: remind, daysBefore: Number(f.values.daysBefore) },
  });
  return { fields, terms, photos };
};

// LON-1, LON-11
export function LendDialog({
  workspaceId,
  item,
  onClose,
}: {
  workspaceId: string;
  item: { id: string; name: string; free: number };
  onClose: () => void;
}) {
  const who = usePersonField(workspaceId, t('Who is borrowing it?'));
  const terms = useTerms();
  const [quantity, setQuantity] = useState(1);
  const act = useAction();
  return (
    <Dialog title={t('Lend {item}', { item: item.name })} onClose={onClose}>
      <Form
        onSubmit={() =>
          void act.run(async (confirmBorrowed) => {
            const id = newId();
            await change('loan.lend', { id, itemId: item.id, person: who.person(), quantity, confirmBorrowed, ...terms.terms() });
            onClose();
            toast(t('Lent.'));
            for (const file of terms.photos) await addPhoto(workspaceId, 'loan', id, file);
          })
        }
      >
        {who.field}
        {item.free > 1 && <Stepper label={t('How many')} value={quantity} max={item.free} onChange={setQuantity} />}
        {terms.fields}
        <Outcome act={act} yes={t('Lend it anyway')} />
        <div className="foot">
          <Button kind="quiet" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" kind="primary" saves busy={act.busy}>
            {t('Lend it')}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
// LON-2
export function BorrowDialog({ workspaceId, onClose }: { workspaceId: string; onClose: () => void }) {
  const who = usePersonField(workspaceId, t('Who does it belong to?'));
  const terms = useTerms();
  const f = useForm({ name: '' });
  const [quantity, setQuantity] = useState(1);
  const [place, setPlace] = useState<Picked | null>(null);
  const act = useAction();
  return (
    <Dialog title={t('Borrow something')} onClose={onClose}>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            const id = newId();
            const item = { id: newId(), name: f.values.name, placeId: place?.id ?? null, quantity };
            await change('loan.borrow', { id, workspaceId, item, person: who.person(), ...terms.terms() });
            onClose();
            toast(t('Saved. It shows up in search with the owner’s name.'));
            for (const file of terms.photos) await addPhoto(workspaceId, 'loan', id, file);
          })
        }
      >
        <Field label={t('What did you borrow?')} autoFocus maxLength={LIMITS.name} {...f.bind('name')} />
        {who.field}
        <Stepper label={t('How many')} value={quantity} onChange={setQuantity} />
        <PlaceField label={t('Where will you keep it?')} workspaceId={workspaceId} value={place} onChange={setPlace} none={t('Unsorted')} />
        {terms.fields}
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

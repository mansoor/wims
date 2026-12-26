import { t } from '@wims/core';
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { addPhoto, change, newId, useAction, useRead } from '../api';
import { Page } from '../page';
import { PlaceField, type Picked } from '../picker';
import { useSpace } from '../space';
import { Button, Empty, Field, Form, Outcome, PhotoInput, toast, useForm } from '../ui';
import { blankFields, fieldsToArgs, ItemFields } from './item';

/** Typing in one item, with or without photos. */ // ITM-2, ITM-5, ITM-6, ITM-7
export function AddItem() {
  const { space, edits } = useSpace();
  const [params] = useSearchParams();
  const start = params.get('place');
  const given = useRead('place.get', { id: start ?? '' }, { enabled: !!start });
  if (!edits)
    return (
      <Page title={t('New item')}>
        <Empty>{t('You can look at {name}, but not add to it.', { name: space.name })}</Empty>
      </Page>
    );
  if (start && !given.data) return null;
  const place =
    given.data && given.data.workspaceId === space.id ? { id: given.data.id, name: given.data.name, path: given.data.path } : null;
  return <NewItem key={space.id} startPlace={place} />;
}
function NewItem({ startPlace }: { startPlace: Picked | null }) {
  const { space } = useSpace();
  const [params] = useSearchParams();
  const blank = { ...blankFields, name: '' };
  const f = useForm({ ...blank, name: params.get('name') ?? '' });
  const [place, setPlace] = useState<Picked | null>(startPlace);
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const act = useAction();
  const navigate = useNavigate();
  const similar = useRead(
    'item.similar',
    { workspaceId: space.id, name: f.values.name },
    { enabled: f.values.name.trim().length > 2, keep: true },
  );
  const save = (next: boolean) =>
    void act.run(async () => {
      const id = newId();
      await change('item.add', { id, workspaceId: space.id, name: f.values.name, placeId: place?.id ?? null, ...fieldsToArgs(f.values) });
      const sent = photos;
      f.set(blank);
      setPhotos([]);
      toast(t('{item} was added.', { item: f.values.name }));
      for (const p of sent) await addPhoto(space.id, 'item', id, p.file);
      if (!next) await navigate(`/items/${id}`);
    });
  const twin = f.values.name.trim().length > 2 ? similar.data : null;
  return (
    <Page title={t('New item')} className="narrow-page" search={false}>
      <Form onSubmit={() => save(false)}>
        <div className="photos">
          {photos.map((p, i) => (
            <figure key={p.url}>
              <img src={p.url} alt={t('Photo {n}', { n: i + 1 })} />
              <button
                type="button"
                className="icon-btn"
                aria-label={t('Remove photo {n}', { n: i + 1 })}
                onClick={() => setPhotos(photos.filter((x) => x !== p))}
              >
                ×
              </button>
            </figure>
          ))}
          <PhotoInput
            many
            label={photos.length ? t('Add another photo') : t('Add a photo')}
            onFiles={(files) => setPhotos([...photos, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, 10))}
          />
        </div>
        <Field label={t('Name')} autoFocus {...f.bind('name')} />
        {/* ITM-8 */}
        {twin && (
          <div className="note" role="status">
            <p>{t('You already have {n} × {item} in {place}.', { n: twin.quantity, item: twin.name, place: twin.place })}</p>
            <a href={`/items/${twin.id}`}>{t('Open it')}</a>
          </div>
        )}
        <PlaceField label={t('Where does it go?')} workspaceId={space.id} value={place} onChange={setPlace} none={t('Unsorted')} />
        <ItemFields bind={f.bind as never} />
        <Outcome act={act} />
        <div className="foot">
          <Button saves busy={act.busy} onClick={() => save(true)}>
            {t('Save, add next')}
          </Button>
          <Button type="submit" kind="primary" saves busy={act.busy}>
            {t('Save item')}
          </Button>
        </div>
      </Form>
    </Page>
  );
}

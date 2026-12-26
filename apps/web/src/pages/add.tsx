import { t } from '@wims/core';
import { useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { useAi } from '../ai';
import { addPhoto, call, change, newId, useAction, useRead } from '../api';
import { Page } from '../page';
import { PlaceField, type Picked } from '../picker';
import { useSpace } from '../space';
import { Button, Empty, ErrorNote, Field, Form, Outcome, PhotoInput, toast, useForm } from '../ui';
import { blankFields, fieldsToArgs, ItemFields } from './item';
import { AddTabs, Drafts } from './scan';

type Suggested = { name: string; category: string; quantity: number; color: string; brand: string; tags: string[]; keywords: string };
/** One item, typed in or suggested from its photo. */ // ITM-1, ITM-2, ITM-5, ITM-6, ITM-7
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
  const ai = useAi('items');
  const look = useAction();
  const [suggested, setSuggested] = useState<'' | 'yes' | 'nothing'>('');
  const keywords = useRef('');
  /** Fills in what the person hasn't typed. Nothing is saved until they press Save. */ // ITM-1
  const suggest = (file: File) =>
    void look.run(async () => {
      if (!(await ai.allow())) return;
      const r = await call<{ item: Suggested | null }>('POST', `/workspaces/${space.id}/identify-item`, file, {
        'content-type': file.type.startsWith('image/') ? file.type : 'application/octet-stream',
      });
      setSuggested(r.item ? 'yes' : 'nothing');
      if (!r.item) return;
      const { tags, quantity, keywords: words, ...rest } = r.item;
      keywords.current = words;
      f.fill({ ...rest, tags: tags.join(', '), quantity: String(quantity) }, blank);
    });
  const navigate = useNavigate();
  const similar = useRead(
    'item.similar',
    { workspaceId: space.id, name: f.values.name },
    { enabled: f.values.name.trim().length > 2, keep: true },
  );
  const save = (next: boolean) =>
    void act.run(async () => {
      const id = newId();
      await change('item.add', {
        id,
        workspaceId: space.id,
        name: f.values.name,
        placeId: place?.id ?? null,
        ...fieldsToArgs(f.values),
        keywords: keywords.current,
      });
      const sent = photos;
      f.set(blank);
      setPhotos([]);
      setSuggested('');
      keywords.current = '';
      toast(t('{item} was added.', { item: f.values.name }));
      for (const p of sent) await addPhoto(space.id, 'item', id, p.file);
      if (!next) await navigate(`/items/${id}`);
    });
  const twin = f.values.name.trim().length > 2 ? similar.data : null;
  return (
    <Page title={t('New item')} className="narrow-page" search={false}>
      <AddTabs now="one" />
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
            onFiles={(files) => {
              if (ai.on && !photos.length) suggest(files[0]!);
              setPhotos([...photos, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, 10));
            }}
          />
        </div>
        {look.busy && !ai.question ? (
          <p className="muted" role="status">
            {t('Looking at your photo…')}
          </p>
        ) : suggested ? (
          <p className="muted" role="status">
            {suggested === 'yes'
              ? t('Suggested from your photo. Please check it.')
              : t('We couldn’t tell what this is. Please type its name.')}
          </p>
        ) : null}
        <ErrorNote error={look.error} />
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
      {ai.question}
      <Drafts />
    </Page>
  );
}

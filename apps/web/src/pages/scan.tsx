import {
  CATEGORIES,
  confirmItem,
  drawnItem,
  drawnPlace,
  boxPoints,
  isContainerKind,
  itemNote,
  LIMITS,
  mergeItems,
  moveAll,
  PLACE_KINDS,
  placeGroups,
  placeNote,
  renumber,
  reviewGroups,
  samePlace,
  splitItemSuggestion,
  t,
  tickAll,
  tickedCount,
  tn,
  whenText,
  type Box,
  type ItemSuggestion,
  type PlaceSuggestion,
  type ResultOf,
  type ScanSuggestions,
} from '@wims/core';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { useAi } from '../ai';
import { addPhoto, cache, call, change, newId, photoUrl, read, useAction, useRead } from '../api';
import { DrawBox } from '../boxes';
import { Page } from '../page';
import { PlaceField, PlacePicker, type Picked } from '../picker';
import { useSpace } from '../space';
import {
  Button,
  Check,
  Choice,
  Dialog,
  Empty,
  ErrorNote,
  Field,
  Form,
  Icon,
  LinkButton,
  Load,
  Outcome,
  Outlined,
  PhotoInput,
  Select,
  Stepper,
  Tile,
  toast,
  type Mark,
} from '../ui';

type Scan = ResultOf<'scan.get'>;
type Done = { added: number; roomId?: string; containers?: { id: string; name: string }[] };

/** Photos of a whole shelf, from a file or, in a phone's browser, from the camera. */ // WEB-6, BLK-2
export function AddShelf() {
  const { space, edits } = useSpace();
  const [params] = useSearchParams();
  const start = params.get('place');
  const given = useRead('place.get', { id: start ?? '' }, { enabled: !!start });
  if (!edits)
    return (
      <Page title={t('Whole shelf')}>
        <Empty>{t('You can look at {name}, but not add to it.', { name: space.name })}</Empty>
      </Page>
    );
  if (start && !given.data) return null;
  const place =
    given.data && given.data.workspaceId === space.id ? { id: given.data.id, name: given.data.name, path: given.data.path } : null;
  return <ShelfPhotos key={space.id} startPlace={place} />;
}
/** The two ways to add things. */ // BLK-1
export const AddTabs = ({ now }: { now: 'one' | 'shelf' }) => {
  const [params] = useSearchParams();
  const place = params.get('place');
  const to = (path: string) => (place ? `${path}?place=${place}` : path);
  return (
    <nav className="tabs" aria-label={t('What to add')} style={{ marginBottom: 20 }}>
      <Link to={to('/add')} aria-current={now === 'one' ? 'page' : undefined}>
        {t('One item')}
      </Link>
      <Link to={to('/add/shelf')} aria-current={now === 'shelf' ? 'page' : undefined}>
        {t('Whole shelf')}
      </Link>
    </nav>
  );
};
function ShelfPhotos({ startPlace }: { startPlace: Picked | null }) {
  const { space } = useSpace();
  const [place, setPlace] = useState<Picked | null>(startPlace);
  const [photos, setPhotos] = useState<{ file: File; url: string }[]>([]);
  const ai = useAi('items');
  const act = useAction();
  const navigate = useNavigate();
  // A second try after a lost connection goes on with the same review instead of starting another.
  const sent = useRef<{ id: string; files: Set<File> }>(undefined);
  const go = () =>
    void act.run(async () => {
      const ask = ai.on && (await ai.allow());
      if (!sent.current) {
        const id = newId();
        await change('scan.create', { id, workspaceId: space.id, purpose: 'shelf', placeId: place?.id ?? null });
        sent.current = { id, files: new Set() };
      }
      const { id, files } = sent.current;
      await change('scan.save', { id, placeId: place?.id ?? null });
      for (const p of photos)
        if (!files.has(p.file)) {
          await addPhoto(space.id, 'scan', id, p.file);
          files.add(p.file);
        }
      if (ask) await call('POST', `/scans/${id}/identify`);
      await navigate(`/scans/${id}`);
    });
  return (
    <Page title={t('Add items')} className="narrow-page" search={false}>
      <AddTabs now="shelf" />
      <Form onSubmit={go}>
        <p className="muted">{t('Fit in as much as you can. For a wide rack, take a few photos.')}</p>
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
          {photos.length < LIMITS.scanPhotos && (
            <PhotoInput
              many
              label={photos.length ? t('Add another photo') : t('Add a photo of the shelf')}
              onFiles={(files) =>
                setPhotos([...photos, ...files.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, LIMITS.scanPhotos))
              }
            />
          )}
        </div>
        <PlaceField label={t('Adding to')} workspaceId={space.id} value={place} onChange={setPlace} none={t('Unsorted')} />
        <Outcome act={act} />
        <div className="foot">
          <Button type="submit" kind="primary" saves busy={act.busy} disabled={!photos.length}>
            {act.busy ? t('Sending…') : ai.on ? t('Find items') : t('Mark the items')}
          </Button>
        </div>
      </Form>
      {ai.question}
      <Drafts />
    </Page>
  );
}
/** Reviews that were started and not finished, by anyone in the workspace. */ // BLK-13, SCN-7
export function Drafts() {
  const { space } = useSpace();
  const list = useRead('scan.list', { workspaceId: space.id });
  if (!list.data?.length) return null;
  return (
    <section className="stack" style={{ marginTop: 32 }}>
      <h2>{t('Not finished yet')}</h2>
      <ul className="card rows">
        {list.data.map((x) => (
          <li key={x.id}>
            <Link to={`/scans/${x.id}`} className="row">
              <Tile photoId={x.photoId} name="" icon="camera" />
              <span className="body">
                <b>{x.path || x.title || (x.purpose === 'room' ? t('A new room') : t('Unsorted'))}</b>
                <small>
                  {x.status === 'queued' || x.status === 'working'
                    ? t('Looking at the photos…')
                    : x.found
                      ? tn(x.found, '{count} thing to check', '{count} things to check')
                      : t('Photos only')}
                  {' · '}
                  {x.by}, {whenText(x.updatedAt)}
                </small>
              </span>
              <Icon name="right" size={20} />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ScanPage() {
  const id = useParams().id!;
  const [busy, setBusy] = useState(true);
  const scan = useRead('scan.get', { id }, { every: busy ? 1500 : 30_000 });
  const status = scan.data?.status;
  const [done, setDone] = useState<Done | null>(null);
  const looking = status === 'queued' || status === 'working';
  useEffect(() => setBusy(looking), [looking]);
  return (
    <Load q={scan}>
      {(s) => {
        if (s.status === 'accepted') return <Added scan={s} done={done} onUndone={() => setDone(null)} />;
        if (s.status === 'discarded')
          return (
            <Page title={t('Nothing here')}>
              <Empty action={<LinkButton to="/add/shelf">{t('Take new photos')}</LinkButton>}>{t('This review was thrown away.')}</Empty>
            </Page>
          );
        if (looking) return <Looking scan={s} />;
        const Review = s.purpose === 'room' ? PlacesReview : ItemsReview;
        return <Review key={`${s.id}${s.status}`} scan={s} onDone={setDone} />;
      }}
    </Load>
  );
}
const Looking = ({ scan }: { scan: Scan }) => (
  <Page title={t('Looking at your photos')} className="narrow-page" search={false}>
    <div className="stack">
      {scan.photos[0] && <Outlined photoId={scan.photos[0].id} alt={t('The photo being looked at')} />}
      <p role="status">{t('This takes up to a minute. You can leave and come back.')}</p>
      <div className="line">
        <LinkButton to="/add/shelf">{t('Photograph the next shelf')}</LinkButton>
      </div>
    </div>
  </Page>
);

// BLK-10, BLK-15, BLK-16
function Added({ scan, done, onUndone }: { scan: Scan; done: Done | null; onUndone: () => void }) {
  const act = useAction();
  if (!done)
    return (
      <Page title={t('This review is finished')}>
        <Empty action={<LinkButton to={scan.placeId ? `/places/${scan.placeId}` : '/items'}>{t('See what was added')}</LinkButton>}>
          {t('Everything in it was saved.')}
        </Empty>
      </Page>
    );
  const room = scan.purpose === 'room';
  return (
    <Page
      title={room ? t('{room} is saved', { room: scan.placeName }) : tn(done.added, '1 item added', '{count} items added')}
      className="narrow-page"
      search={false}
    >
      <div className="stack">
        <p className="muted" role="status">
          {room
            ? tn(done.added, 'It has {count} new place. Now fill it.', 'It has {count} new places. Now fill them.')
            : scan.path
              ? t('They’re in {place}, and your family can find them now.', { place: scan.path })
              : t('They’re in Unsorted. Your family can find them, but not where they are yet.')}
        </p>
        {done.containers?.map((c) => (
          <LinkButton key={c.id} to={`/add/shelf?place=${c.id}`}>
            {t('Photograph what’s inside {place}', { place: c.name })}
          </LinkButton>
        ))}
        <LinkButton kind="primary" to={room ? `/places/${done.roomId}` : '/add/shelf'}>
          {room ? t('Open {place}', { place: scan.placeName }) : t('Photograph the next shelf')}
        </LinkButton>
        {!room && (
          <Button
            saves
            busy={act.busy}
            onClick={() =>
              void act.run(async () => {
                await change('scan.undo', { id: scan.id });
                onUndone();
              })
            }
          >
            {t('Undo all')}
          </Button>
        )}
        <Outcome act={act} />
      </div>
    </Page>
  );
}

/** Keeps the review on the server after every change, so that nothing is lost by closing the page. */ // BLK-13
function useDraft(scan: Scan) {
  const [all, setAll] = useState<ScanSuggestions>(scan.suggestions);
  const saving = useRef<{ next: ScanSuggestions | null; busy: boolean }>({ next: null, busy: false });
  const send = async () => {
    const s = saving.current;
    if (s.busy) return;
    s.busy = true;
    while (s.next) {
      const suggestions = s.next;
      s.next = null;
      // Without a connection the change stays on this page, and goes along with the next one.
      await call('PATCH', `/scans/${scan.id}`, { suggestions }).catch(() => undefined);
    }
    s.busy = false;
  };
  const set = (more: Partial<ScanSuggestions>) => {
    const next = { ...all, ...more };
    setAll(next);
    // Coming back to this page shows the same.
    cache.setQueryData(['scan.get', { id: scan.id }], (old: Scan | undefined) => old && { ...old, suggestions: next });
    saving.current.next = next;
    void send();
  };
  const stop = () => {
    saving.current.next = null;
  };
  return { all, set, stop };
}
/** Several photos: small ones to choose from, and the chosen one large with its outlines. */
function Photos({
  scan,
  photoId,
  onPhoto,
  marks,
  onPick,
}: {
  scan: Scan;
  photoId: string;
  onPhoto: (id: string) => void;
  marks: (Mark & { photoId: string })[];
  onPick: (id: string) => void;
}) {
  return (
    <div className="stack tight">
      <Outlined
        free
        photoId={photoId}
        size="full"
        alt={t('Your photo, with numbered outlines')}
        marks={marks.filter((m) => m.photoId === photoId)}
        onPick={onPick}
      />
      {scan.photos.length > 1 && (
        <div className="line" role="group" aria-label={t('Photos')}>
          {scan.photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              className="thumb"
              aria-pressed={p.id === photoId}
              aria-label={t('Photo {n}', { n: i + 1 })}
              onClick={() => onPhoto(p.id)}
            >
              <img src={photoUrl(p.id)} alt="" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
/** The part of a photo inside a box. */
function Crop({ photoId, box }: { photoId: string; box: Box }) {
  return (
    <span className="crop" aria-hidden="true">
      <svg viewBox="0 0 1 1" preserveAspectRatio="xMidYMid slice">
        <CropImage photoId={photoId} box={box} />
      </svg>
    </span>
  );
}
function CropImage({ photoId, box }: { photoId: string; box: Box }) {
  const [ratio, setRatio] = useState(0);
  const url = photoUrl(photoId, 'full');
  useEffect(() => {
    const i = new Image();
    i.onload = () => setRatio(i.naturalWidth / i.naturalHeight || 1);
    i.src = url;
  }, [url]);
  if (!ratio) return null;
  // The box fills the square, in the photo's own proportions.
  const h = 1 / Math.max(box.w * ratio, box.h);
  const w = h * ratio;
  return (
    <image href={url} width={w} height={h} x={0.5 - (box.x + box.w / 2) * w} y={0.5 - (box.y + box.h / 2) * h} preserveAspectRatio="none" />
  );
}
/** Says why there are no suggestions, and offers to ask (again). */
function AskAgain({ scan, kind }: { scan: Scan; kind: 'items' | 'rooms' }) {
  const ai = useAi(kind);
  const act = useAction();
  const { edits } = useSpace();
  const n = scan.suggestions.items.length + scan.suggestions.places.length;
  if (scan.status === 'ready')
    return n ? null : <p className="note">{t('We found nothing in this photo. Draw around the things yourself.')}</p>;
  return (
    <>
      {scan.status === 'failed' && <ErrorNote error={{ message: scan.error }} />}
      {ai.on && edits ? (
        <div className="line">
          <Button
            kind={scan.status === 'failed' ? 'outline' : 'highlight'}
            saves
            busy={act.busy}
            onClick={() =>
              void act.run(async () => {
                if (!(await ai.allow())) return;
                await call('POST', `/scans/${scan.id}/identify`);
                await cache.invalidateQueries({ queryKey: ['scan.get'] });
              })
            }
          >
            {scan.status === 'failed' ? t('Try again') : t('Suggest names')}
          </Button>
        </div>
      ) : (
        <p className="muted">{t('Draw around each thing and type its name.')}</p>
      )}
      <Outcome act={act} />
      {ai.question}
    </>
  );
}
function Discard({ scan, draft }: { scan: Scan; draft: { stop: () => void } }) {
  const [open, setOpen] = useState(false);
  const act = useAction();
  const navigate = useNavigate();
  return (
    <>
      <Button kind="text" onClick={() => setOpen(true)}>
        {t('Throw away')}
      </Button>
      {open && (
        <Dialog title={t('Throw this review away?')} onClose={() => setOpen(false)}>
          <p>{t('Its photos and suggestions go. Nothing has been added yet.')}</p>
          <Outcome act={act} />
          <div className="foot">
            <Button onClick={() => setOpen(false)}>{t('Keep it')}</Button>
            <Button
              kind="danger"
              saves
              busy={act.busy}
              onClick={() =>
                void act.run(async () => {
                  draft.stop();
                  await change('scan.discard', { id: scan.id });
                  await navigate('/add/shelf', { replace: true });
                })
              }
            >
              {t('Throw away')}
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}

// --- Many items from one photo --- // BLK-3 to BLK-12
function ItemsReview({ scan, onDone }: { scan: Scan; onDone: (d: Done) => void }) {
  const draft = useDraft(scan);
  const list = draft.all.items;
  const setList = (items: ItemSuggestion[]) => draft.set({ items });
  const [photoId, setPhotoId] = useState(scan.photos[0]?.id ?? '');
  const [chosen, setChosen] = useState('');
  const [editing, setEditing] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [several, setSeveral] = useState<string[] | null>(null);
  const [place, setPlace] = useState<Picked>({ id: scan.placeId, name: scan.placeName, path: scan.path });
  const [shelves, setShelves] = useState(scan.shelves);
  const [placing, setPlacing] = useState(false);
  const [gone, setGone] = useState<string[]>([]);
  const act = useAction();
  const count = tickedCount(list);
  const groups = reviewGroups(list);
  const item = list.find((i) => i.id === editing);
  const select = (id: string, scroll: boolean) => {
    setChosen(id);
    const i = list.find((x) => x.id === id);
    if (i && i.photoId !== photoId) setPhotoId(i.photoId);
    if (scroll) document.getElementById(`row-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const add = () =>
    void act.run(async () => {
      draft.stop();
      // Only things the person ticked as gone are marked missing. (BLK-17)
      const r = await change('scan.accept', { id: scan.id, suggestions: { ...draft.all, goneItemIds: gone } });
      onDone(r);
    });
  const moveTo = (p: Picked) =>
    void act.run(async () => {
      await change('scan.save', { id: scan.id, placeId: p.id });
      const inside = p.id ? (await read('place.get', { id: p.id })).children.filter((c) => c.type === 'section') : [];
      setShelves(inside.map((c) => ({ id: c.id, name: c.name })));
      setList(moveAll(list, p.id));
      setPlace(p);
      setPlacing(false);
    });
  const marks = list
    .filter((i) => i.box)
    .map((i) => ({
      id: i.id,
      photoId: i.photoId,
      points: boxPoints(i.box!),
      n: i.n,
      faint: !i.on,
      selected: i.id === chosen,
      label: `${i.n}. ${i.name || t('No name yet')}`,
    }));
  const row = (i: ItemSuggestion) => {
    const note = itemNote(i, shelves);
    const name = i.name || t('Item {n}', { n: i.n });
    return (
      <li key={i.id} id={`row-${i.id}`} className={i.id === chosen ? 'row chosen' : 'row'}>
        <input
          type="checkbox"
          aria-label={several ? t('Choose {item}', { item: name }) : t('Add {item}', { item: name })}
          checked={several ? several.includes(i.id) : i.on}
          disabled={!several && !i.name.trim()}
          onChange={(e) =>
            several
              ? setSeveral(e.target.checked ? [...several, i.id] : several.filter((x) => x !== i.id))
              : setList(
                  list.map((x) =>
                    x.id === i.id
                      ? { ...x, on: e.target.checked, duplicateChoice: x.duplicateChoice === 'skip' ? ('new' as const) : x.duplicateChoice }
                      : x,
                  ),
                )
          }
        />
        <span className={i.on ? 'num' : 'num faint'}>{i.n}</span>
        <button type="button" className="body plain" aria-pressed={i.id === chosen} onClick={() => select(i.id, false)}>
          <b>{name}</b>
          <small className={note.alert ? 'alert-text' : undefined}>{note.text}</small>
        </button>
        {i.quantity > 1 && <b>×{i.quantity}</b>}
        <button type="button" className="icon-btn" aria-label={t('Change {item}', { item: name })} onClick={() => setEditing(i.id)}>
          <Icon name="pencil" size={20} />
        </button>
      </li>
    );
  };
  return (
    <Page
      title={list.length ? tn(list.length, 'We found {count} thing', 'We found {count} things') : t('Mark the items')}
      search={false}
      actions={<Discard scan={scan} draft={draft} />}
    >
      <div className="review">
        <div className="stack">
          {scan.photos.length > 0 && (
            <Photos scan={scan} photoId={photoId} onPhoto={setPhotoId} marks={marks} onPick={(id) => select(id, true)} />
          )}
          <div className="line apart">
            <Button kind="text" onClick={() => setDrawing(true)}>
              {t('Draw one it missed')}
            </Button>
            {list.length > 1 && (
              <Button kind="text" onClick={() => setSeveral(several ? null : [])}>
                {several ? t('Stop choosing') : t('Change several')}
              </Button>
            )}
            {list.length > 0 && !several && (
              <Button kind="text" onClick={() => setList(tickAll(list))}>
                {list.every((i) => i.on || !i.name.trim()) ? t('Untick all') : t('Tick all')}
              </Button>
            )}
          </div>
        </div>
        <div className="stack">
          <AskAgain scan={scan} kind="items" />
          {groups.check.length > 0 && (
            <section className="stack tight">
              <h2 className="alert-text">{t('Check these first')}</h2>
              <ul className="card rows">{groups.check.map(row)}</ul>
            </section>
          )}
          {groups.fine.length > 0 && (
            <section className="stack tight">
              <h2>{t('Looks right')}</h2>
              <ul className="card rows">{groups.fine.map(row)}</ul>
            </section>
          )}
          {scan.gone.length > 0 && (
            <section className="stack tight">
              <h2>{t('Not seen here any more')}</h2>
              <p className="muted">{t('Tick the ones that are really gone. They’ll be marked as missing.')}</p>
              <ul className="card rows">
                {scan.gone.map((g) => (
                  <li key={g.id} className="row">
                    <Check
                      label={g.name}
                      checked={gone.includes(g.id)}
                      onChange={(e) => setGone(e.target.checked ? [...gone, g.id] : gone.filter((x) => x !== g.id))}
                    />
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
      <Outcome act={act} />
      {several ? (
        <SeveralBar
          list={list}
          ids={several}
          shelves={shelves}
          onChange={(next) => {
            setList(next);
            setSeveral(null);
          }}
        />
      ) : (
        <div className="action-bar">
          <p className="grow">
            {place.id ? t('Saving to {place}', { place: place.path }) : t('Saving to Unsorted')}{' '}
            <Button kind="text" onClick={() => setPlacing(true)}>
              {t('Change place')}
            </Button>
          </p>
          <Button kind="primary" saves busy={act.busy} disabled={!count && !gone.length} onClick={add}>
            {count || !gone.length ? tn(count, 'Add 1 item', 'Add {count} items') : t('Save')}
          </Button>
        </div>
      )}
      {placing && (
        <PlacePicker
          workspaceId={scan.workspaceId}
          title={t('Where are these things?')}
          none={t('Unsorted')}
          onClose={() => setPlacing(false)}
          onPick={moveTo}
        />
      )}
      {drawing && (
        <DrawDialog
          title={t('Draw around the item')}
          photoId={photoId}
          others={marks.filter((m) => m.photoId === photoId)}
          onClose={() => setDrawing(false)}
          onSave={(box, name) => {
            const id = newId();
            setList([...list, drawnItem({ id, n: list.length + 1, photoId, box, name, placeId: place.id })]);
            setChosen(id);
            setDrawing(false);
          }}
        />
      )}
      {item && (
        <EditItem
          key={item.id}
          item={item}
          shelves={shelves}
          onClose={() => setEditing('')}
          onChange={(set) => {
            setList(confirmItem(list, item.id, set));
            setEditing('');
          }}
          onSplit={(names) => {
            setList(
              splitItemSuggestion(
                list,
                item.id,
                names.map((name) => ({ id: newId(), name })),
              ),
            );
            setEditing('');
          }}
          onRemove={() => {
            setList(renumber(list.filter((i) => i.id !== item.id)));
            setEditing('');
            toast(t('Taken off the list.'), () => setList(list));
          }}
        />
      )}
    </Page>
  );
}
/** What can be done with several suggestions at once. */ // BLK-8, BLK-9
function SeveralBar({
  list,
  ids,
  shelves,
  onChange,
}: {
  list: ItemSuggestion[];
  ids: string[];
  shelves: Scan['shelves'];
  onChange: (l: ItemSuggestion[]) => void;
}) {
  const [merging, setMerging] = useState<string | null>(null);
  const first = list.find((i) => ids.includes(i.id));
  return (
    <div className="action-bar">
      <p className="grow" role="status">
        {tn(ids.length, '{count} chosen', '{count} chosen')}
      </p>
      {shelves.length > 0 && (
        <Select
          label={t('Shelf')}
          value=""
          disabled={!ids.length}
          onChange={(e) => onChange(list.map((i) => (ids.includes(i.id) ? { ...i, placeId: e.target.value } : i)))}
        >
          <option value="">{t('Put them on…')}</option>
          {shelves.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      )}
      <Button disabled={ids.length < 2} onClick={() => setMerging(first?.name ?? '')}>
        {t('Merge into one')}
      </Button>
      <Button kind="danger" disabled={!ids.length} onClick={() => onChange(renumber(list.filter((i) => !ids.includes(i.id))))}>
        {t('Take off the list')}
      </Button>
      {merging !== null && (
        <Dialog title={t('What is it together?')} onClose={() => setMerging(null)}>
          <Form onSubmit={() => merging.trim() && onChange(mergeItems(list, ids, merging.trim()))}>
            <Field label={t('Name')} value={merging} autoFocus onChange={(e) => setMerging(e.target.value)} />
            <div className="foot">
              <Button type="submit" kind="primary" disabled={!merging.trim()}>
                {t('Merge')}
              </Button>
            </div>
          </Form>
        </Dialog>
      )}
    </div>
  );
}
/** Draw a box, then say what it is. */ // BLK-8, BLK-14
function DrawDialog(p: {
  title: string;
  photoId: string;
  others: Mark[];
  onClose: () => void;
  onSave: (box: Box, name: string) => void;
  children?: ReactNode;
}) {
  const [box, setBox] = useState<Box | null>(null);
  const [name, setName] = useState('');
  return (
    <Dialog wide title={p.title} onClose={p.onClose}>
      <Form onSubmit={() => box && name.trim() && p.onSave(box, name.trim())}>
        <p className="muted">{t('Drag a box around it.')}</p>
        <DrawBox photoId={p.photoId} box={box} onChange={setBox} others={p.others} alt={t('Photo to draw on')} />
        <Field label={t('Name')} value={name} onChange={(e) => setName(e.target.value)} />
        {p.children}
        <div className="foot">
          <Button type="submit" kind="primary" disabled={!box || !name.trim()}>
            {t('Add to the list')}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}
function EditItem(p: {
  item: ItemSuggestion;
  shelves: Scan['shelves'];
  onClose: () => void;
  onChange: (set: Partial<ItemSuggestion>) => void;
  onSplit: (names: string[]) => void;
  onRemove: () => void;
}) {
  const { item } = p;
  const [v, setV] = useState(item);
  const [parts, setParts] = useState<string[] | null>(null);
  const set = (more: Partial<ItemSuggestion>) => setV({ ...v, ...more });
  const names = parts?.map((x) => x.trim()).filter(Boolean) ?? [];
  const dup = item.duplicateOf;
  return (
    <Dialog title={t('Item {n}', { n: item.n })} onClose={p.onClose}>
      <div className="line" style={{ flexWrap: 'nowrap' }}>
        {item.box && <Crop photoId={item.photoId} box={item.box} />}
        <p className={item.flag ? 'grow alert-text' : 'grow muted'}>
          {item.flag === 'unsure'
            ? t('We’re not sure what this is. Please check the name.')
            : dup
              ? t('You already have {n} × {item} in {place}.', { n: dup.quantity, item: dup.name, place: dup.place })
              : t('Change anything that isn’t right.')}
        </p>
      </div>
      {parts ? (
        <Form onSubmit={() => names.length > 1 && p.onSplit(names)}>
          <p className="muted">{t('Name each thing. Each one gets its share of the outline.')}</p>
          {parts.map((x, i) => (
            <Field
              key={i}
              label={t('Thing {n}', { n: i + 1 })}
              value={x}
              autoFocus={i === 0}
              onChange={(e) => setParts(parts.map((y, k) => (k === i ? e.target.value : y)))}
            />
          ))}
          <Button kind="text" onClick={() => setParts([...parts, ''])} disabled={parts.length >= 12}>
            {t('One more')}
          </Button>
          <div className="foot">
            <Button onClick={() => setParts(null)}>{t('Go back')}</Button>
            <Button type="submit" kind="primary" disabled={names.length < 2}>
              {t('Split')}
            </Button>
          </div>
        </Form>
      ) : (
        <Form
          onSubmit={() =>
            v.name.trim() &&
            p.onChange({
              name: v.name.trim(),
              quantity: v.quantity,
              category: v.category,
              placeId: v.placeId,
              container: v.container,
              duplicateChoice: v.duplicateChoice,
            })
          }
        >
          <Field label={t('Name')} value={v.name} autoFocus onChange={(e) => set({ name: e.target.value })} />
          {/* BLK-11 */}
          {dup && (
            <Choice
              label={t('What should we do?')}
              value={v.duplicateChoice}
              options={[
                { value: 'skip', label: t('Skip it') },
                { value: 'add', label: t('Add to the {n} I have', { n: dup.quantity }) },
                { value: 'new', label: t('It’s a different one') },
              ]}
              onChange={(duplicateChoice) => set({ duplicateChoice })}
            />
          )}
          <Stepper label={t('How many')} value={v.quantity} onChange={(quantity) => set({ quantity })} />
          <Select label={t('Category')} value={v.category} onChange={(e) => set({ category: e.target.value })}>
            <option value="">{t('None')}</option>
            {[...new Set([...CATEGORIES, ...(v.category ? [v.category] : [])])].map((c) => (
              <option key={c} value={c}>
                {t(c)}
              </option>
            ))}
          </Select>
          {p.shelves.length > 0 && (
            <Choice
              label={t('Shelf')}
              value={v.placeId ?? ''}
              options={p.shelves.map((s) => ({ value: s.id, label: s.name }))}
              onChange={(placeId) => set({ placeId })}
            />
          )}
          <Check
            label={t('It’s a box or bin that holds other things')}
            checked={v.container}
            onChange={(e) => set({ container: e.target.checked })}
          />
          <div className="cols">
            <Button kind="quiet" onClick={() => setParts([item.name, ''])}>
              {t('Split into several')}
            </Button>
            <Button kind="quiet" className="alert-text" onClick={p.onRemove}>
              {t('Not an item')}
            </Button>
          </div>
          <Button type="submit" kind="primary" disabled={!v.name.trim()}>
            {t('Looks right')}
          </Button>
        </Form>
      )}
    </Dialog>
  );
}

// --- The places in a room --- // SCN-5, WEB-5
function PlacesReview({ scan, onDone }: { scan: Scan; onDone: (d: Done) => void }) {
  const draft = useDraft(scan);
  const list = draft.all.places;
  const setList = (places: PlaceSuggestion[]) => draft.set({ places });
  const [photoId, setPhotoId] = useState(scan.photos[0]?.id ?? '');
  const [chosen, setChosen] = useState('');
  const [editing, setEditing] = useState('');
  const [drawing, setDrawing] = useState(false);
  const [showSame, setShowSame] = useState(false);
  const act = useAction();
  // SCN-8: after a rescan, only what is new or different asks for attention.
  const { news, same } = placeGroups(list);
  const shown = showSame ? list : news;
  const room = scan.placeName || draft.all.roomType || scan.title;
  const place = list.find((p) => p.id === editing);
  const marks = shown
    .filter((p) => p.box)
    .map((p) => ({
      id: p.id,
      photoId: p.photoId,
      points: boxPoints(p.box!),
      n: p.n,
      faint: !p.accepted,
      selected: p.id === chosen,
      label: `${p.n}. ${p.name}`,
    }));
  return (
    <Page
      title={room ? t('Check the {room}', { room: scan.placeId ? room : room.toLowerCase() }) : t('Check the room')}
      sub={
        list.length > 0 &&
        (news.length
          ? tn(
              news.length,
              'We found {count} place. Rename it, or fix its outline.',
              'We found {count} places. Rename any of them, or fix an outline.',
            )
          : t('Nothing new here. Everything we saw is already saved.'))
      }
      search={false}
      actions={<Discard scan={scan} draft={draft} />}
    >
      <div className="review">
        <div className="stack">
          {scan.photos.length > 0 && (
            <Photos
              scan={scan}
              photoId={photoId}
              onPhoto={setPhotoId}
              marks={marks}
              onPick={(id) => {
                setChosen(id);
                document.getElementById(`row-${id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
              }}
            />
          )}
        </div>
        <div className="stack">
          <AskAgain scan={scan} kind="rooms" />
          {!scan.placeId && (
            <Field
              label={t('What room is this?')}
              value={draft.all.roomType || scan.title}
              onChange={(e) => draft.set({ roomType: e.target.value })}
            />
          )}
          {shown.length > 0 && (
            <ul className="card rows">
              {shown.map((p) => {
                const note = placeNote(p);
                return (
                  <li key={p.id} id={`row-${p.id}`} className={p.id === chosen ? 'row chosen' : 'row'}>
                    <span className={p.accepted ? 'num' : 'num faint'}>{p.n}</span>
                    <button
                      type="button"
                      className="body plain"
                      aria-pressed={p.id === chosen}
                      onClick={() => {
                        setChosen(p.id);
                        setPhotoId(p.photoId);
                      }}
                    >
                      <b>{p.name}</b>
                      <small className={note.alert ? 'alert-text' : undefined}>{note.text}</small>
                    </button>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={t('Change {item}', { item: p.name })}
                      onClick={() => setEditing(p.id)}
                    >
                      <Icon name="pencil" size={20} />
                    </button>
                    <button
                      type="button"
                      className={p.accepted ? 'accept on' : 'accept'}
                      aria-pressed={p.accepted}
                      aria-label={t('Accept {item}', { item: p.name })}
                      onClick={() => setList(list.map((x) => (x.id === p.id ? { ...x, accepted: !x.accepted } : x)))}
                    >
                      {p.accepted ? <Icon name="check" /> : t('Accept')}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {same.length > 0 && (
            <Button kind="text" aria-expanded={showSame} onClick={() => setShowSame(!showSame)}>
              {showSame
                ? t('Hide what is already saved')
                : tn(same.length, 'Show {count} place that is already saved', 'Show {count} places that are already saved')}
            </Button>
          )}
        </div>
      </div>
      <Outcome act={act} />
      <div className="action-bar">
        <Button kind="quiet" onClick={() => setDrawing(true)}>
          {t('Add a missed one')}
        </Button>
        <Button
          kind="primary"
          saves
          busy={act.busy}
          onClick={() =>
            void act.run(async () => {
              draft.stop();
              onDone(await change('scan.accept', { id: scan.id, suggestions: draft.all }));
            })
          }
        >
          {room ? t('Save {room}', { room: scan.placeId ? room : room.toLowerCase() }) : t('Save room')}
        </Button>
      </div>
      {drawing && (
        <DrawPlace
          photoId={photoId}
          others={marks.filter((m) => m.photoId === photoId)}
          onClose={() => setDrawing(false)}
          onSave={(p) => {
            setList([...list, { ...p, n: list.length + 1 }]);
            setChosen(p.id);
            setDrawing(false);
          }}
        />
      )}
      {place && (
        <EditPlace
          key={place.id}
          place={place}
          others={list.filter((p) => p.id !== place.id)}
          onClose={() => setEditing('')}
          onChange={(set) => {
            setList(list.map((p) => (p.id === place.id ? { ...p, ...set, accepted: true, flag: p.flag === 'unsure' ? '' : p.flag } : p)));
            setEditing('');
          }}
          onSame={(keep) => {
            setList(samePlace(list, keep, place.id));
            setEditing('');
          }}
          onRemove={() => {
            setList(renumber(list.filter((p) => p.id !== place.id)));
            setEditing('');
            toast(t('Taken off the list.'), () => setList(list));
          }}
        />
      )}
    </Page>
  );
}
const KindSelect = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
  <Select label={t('What is it?')} value={value} onChange={(e) => onChange(e.target.value)}>
    {[...new Set<string>([...PLACE_KINDS, value])].map((k) => (
      <option key={k} value={k}>
        {t(k[0]!.toUpperCase() + k.slice(1))}
      </option>
    ))}
  </Select>
);
function DrawPlace(p: { photoId: string; others: Mark[]; onClose: () => void; onSave: (p: PlaceSuggestion) => void }) {
  const [kind, setKind] = useState<string>('metal rack');
  const [count, setCount] = useState(4);
  const bin = isContainerKind(kind);
  return (
    <DrawDialog
      title={t('Draw around the place')}
      photoId={p.photoId}
      others={p.others}
      onClose={p.onClose}
      onSave={(box, name) =>
        p.onSave(
          drawnPlace({
            id: newId(),
            n: 0,
            photoId: p.photoId,
            box,
            name,
            type: bin ? 'container' : 'unit',
            kind,
            sections: bin ? 0 : count,
          }),
        )
      }
    >
      <KindSelect value={kind} onChange={setKind} />
      {!bin && <Stepper label={t('Shelves or drawers')} value={count} min={0} max={30} onChange={setCount} />}
    </DrawDialog>
  );
}
function EditPlace(p: {
  place: PlaceSuggestion;
  others: PlaceSuggestion[];
  onClose: () => void;
  onChange: (set: Partial<PlaceSuggestion>) => void;
  onSame: (keep: string) => void;
  onRemove: () => void;
}) {
  const [v, setV] = useState(p.place);
  const set = (more: Partial<PlaceSuggestion>) => setV({ ...v, ...more });
  const [fixing, setFixing] = useState(false);
  const bin = isContainerKind(v.kind);
  return (
    <Dialog wide={fixing} title={p.place.name} onClose={p.onClose}>
      <Form
        onSubmit={() =>
          v.name.trim() &&
          p.onChange({
            ...v,
            name: v.name.trim(),
            type: bin ? 'container' : 'unit',
            // The shelves' own outlines only fit while their number and the box stay the same.
            sections: bin
              ? { ...v.sections, count: 0, boxes: [] }
              : { ...v.sections, boxes: v.sections.count === p.place.sections.count && v.box === p.place.box ? v.sections.boxes : [] },
          })
        }
      >
        {fixing ? (
          <DrawBox photoId={v.photoId} box={v.box} onChange={(box) => set({ box })} alt={t('Photo to draw on')} />
        ) : (
          v.box && <Crop photoId={v.photoId} box={v.box} />
        )}
        <Button kind="text" onClick={() => setFixing(!fixing)}>
          {fixing ? t('Done with the outline') : t('Fix the outline')}
        </Button>
        <Field label={t('Name')} value={v.name} onChange={(e) => set({ name: e.target.value })} />
        <KindSelect value={v.kind} onChange={(kind) => set({ kind })} />
        {!bin && (
          <Stepper
            label={t('Shelves or drawers')}
            value={v.sections.count}
            min={0}
            max={30}
            onChange={(count) => set({ sections: { ...v.sections, count } })}
          />
        )}
        <Field
          label={t('Where in the room?')}
          hint={t('Such as “left of the water heater”. It is read out in directions.')}
          value={v.landmark}
          onChange={(e) => set({ landmark: e.target.value })}
        />
        {p.others.length > 0 && (
          <Select label={t('Is it the same as another one?')} value="" onChange={(e) => e.target.value && p.onSame(e.target.value)}>
            <option value="">{t('No')}</option>
            {p.others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.n}. {o.name}
              </option>
            ))}
          </Select>
        )}
        <div className="foot">
          <Button kind="danger" onClick={p.onRemove}>
            {t('Not a place')}
          </Button>
          <Button type="submit" kind="primary" disabled={!v.name.trim()}>
            {t('Looks right')}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

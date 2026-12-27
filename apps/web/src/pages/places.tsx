import {
  LIMITS,
  detailText,
  didText,
  fullWhenText,
  nItems,
  nPlaces,
  suggestPlaceName,
  t,
  whenText,
  type PlaceType,
  type ResultOf,
} from '@wims/core';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { addPhoto, canEdit, change, newId, useAction, useRead } from '../api';
import { Comments } from '../comments';
import { FixOutlines } from '../outlines';
import { Page } from '../page';
import { PlaceField, PlacePicker, type Picked } from '../picker';
import { useSpace } from '../space';
import {
  Button,
  Check,
  Choice,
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
  Select,
  TextArea,
  toast,
  useForm,
} from '../ui';
import { ItemLine } from './find';

type Place = ResultOf<'place.get'>;
type Tree = ResultOf<'place.tree'>;

// LOC-4
export function Places() {
  const { id } = useParams();
  const { space, edits } = useSpace();
  const tree = useRead('place.tree', { workspaceId: space.id });
  const place = useRead('place.get', { id: id ?? '' }, { enabled: !!id && id !== 'unsorted' });
  const [adding, setAdding] = useState(false);
  const add = edits && (
    <Button kind="primary" saves onClick={() => setAdding(true)}>
      {t('Add a place')}
    </Button>
  );
  useEffect(() => {
    if (id && id !== 'unsorted') void change('place.looked', { id }).catch(() => undefined);
  }, [id]);
  const form = adding && (
    <PlaceForm workspaceId={space.id} parent={place.data && id !== 'unsorted' ? place.data : null} onClose={() => setAdding(false)} />
  );
  if (id && id !== 'unsorted')
    return (
      <Load q={place}>
        {(p) => (
          <>
            <PlaceView key={p.id} place={p} tree={tree.data} add={add} />
            {form}
          </>
        )}
      </Load>
    );
  return (
    <Load q={tree}>
      {(all) => {
        const top = all.places.filter((p) => !p.parentId);
        const total = top.reduce((n, p) => n + p.items, all.unsorted);
        return (
          <>
            <Page
              title={id ? t('Unsorted') : t('Places')}
              sub={
                id
                  ? t('{items} without a place', { items: nItems(all.unsorted) })
                  : t('{items} in {places}', { items: nItems(total), places: nPlaces(all.places.length) })
              }
              actions={add}
            >
              {all.places.length + all.unsorted === 0 ? (
                <div className="card">
                  <Empty action={add}>
                    {edits ? t('Add your first room, then the racks, shelves and bins in it.') : t('There are no places yet.')}
                  </Empty>
                </div>
              ) : (
                <div className="places">
                  <TreeList tree={all} at={id ?? null} />
                  {id ? <Unsorted workspaceId={space.id} /> : <TopPlaces tree={all} />}
                </div>
              )}
            </Page>
            {form}
          </>
        );
      }}
    </Load>
  );
}
const TopPlaces = ({ tree }: { tree: Tree }) => (
  <ul className="card rows" style={{ gridColumn: '2 / -1' }}>
    {tree.places
      .filter((p) => !p.parentId)
      .map((p) => (
        <li key={p.id}>
          <Link to={`/places/${p.id}`} className="row">
            <Icon name={p.private ? 'lock' : p.type === 'container' ? 'box' : 'home'} />
            <span className="body">
              <b>{p.name}</b>
              <small>{nItems(p.items)}</small>
            </span>
            <Code>{p.code}</Code>
            <Icon name="right" />
          </Link>
        </li>
      ))}
  </ul>
);
/** Rooms, and everything on the way to the current place. */
function TreeList({ tree, at }: { tree: Tree; at: string | null }) {
  const byId = new Map(tree.places.map((p) => [p.id, p]));
  const open = new Set<string | null>([null]);
  for (let p = at ? byId.get(at) : undefined; p; p = p.parentId ? byId.get(p.parentId) : undefined) open.add(p.id);
  return (
    <nav className="card tree" aria-label={t('All places')}>
      <ul>
        {tree.places
          .filter((p) => open.has(p.parentId))
          .map((p) => (
            <li key={p.id}>
              <Link
                to={`/places/${p.id}`}
                aria-current={p.id === at ? 'page' : undefined}
                className={p.depth ? '' : 'top-level'}
                style={{ paddingLeft: 12 + Math.min(p.depth, 5) * 18 }}
              >
                <span>
                  {p.name}
                  {p.private && <span className="sr"> ({t('private')})</span>}
                </span>
                <span className="muted">{p.items}</span>
              </Link>
            </li>
          ))}
        <li>
          <Link to="/places/unsorted" className="top-level" aria-current={at === 'unsorted' ? 'page' : undefined}>
            {t('Unsorted')}
            <span className="muted">{tree.unsorted}</span>
          </Link>
        </li>
      </ul>
    </nav>
  );
}
// ITM-7
function Unsorted({ workspaceId }: { workspaceId: string }) {
  const list = useRead('item.list', { workspaceId, status: 'unsorted', limit: 200 });
  return (
    <div style={{ gridColumn: '2 / -1' }}>
      <Load q={list}>
        {({ items }) =>
          items.length ? (
            <ul className="card rows">
              {items.map((i) => (
                <li key={i.id}>
                  <ItemLine row={i} />
                </li>
              ))}
            </ul>
          ) : (
            <div className="card">
              <Empty>{t('Everything has a place.')}</Empty>
            </div>
          )
        }
      </Load>
    </div>
  );
}

function PlaceView({ place, tree, add }: { place: Place; tree?: Tree; add: ReactNode }) {
  const { space, edits: here, spaces } = useSpace();
  const edits = here && place.workspaceId === space.id;
  const [photoAt, setPhotoAt] = useState(0);
  const [picked, setPicked] = useState<string | null>(null);
  const [fix, setFix] = useState(false);
  const act = useAction();
  const photo = place.photos[Math.min(photoAt, place.photos.length - 1)];
  const marks = place.outlines
    .filter((o) => o.photoId === photo?.id)
    .map((o) => ({ o, i: place.children.findIndex((c) => c.id === o.placeId) }))
    .filter((x) => x.i >= 0)
    .sort((a, b) => a.i - b.i)
    .map(({ o }, i) => {
      const c = place.children.find((x) => x.id === o.placeId)!;
      return { id: o.placeId, points: o.points, n: i + 1, label: c.name, selected: picked === o.placeId };
    });
  const elsewhere = place.children.filter((c) => !marks.some((m) => m.id === c.id));
  const chosen = place.children.find((c) => c.id === picked);
  return (
    <Page
      title={place.name}
      sub={
        <>
          {place.chain.length > 1 && (
            <nav className="crumbs" aria-label={t('Path')}>
              {place.chain.slice(0, -1).map((c) => (
                <span key={c.id}>
                  <Link to={`/places/${c.id}`}>{c.name}</Link> ›
                </span>
              ))}
              <span>{place.name}</span>
            </nav>
          )}
          {place.children.length
            ? t('{items} in {places}', { items: nItems(place.itemCount), places: nPlaces(place.children.length) })
            : nItems(place.itemCount)}
        </>
      }
      actions={add}
    >
      <div className="places">
        {tree ? <TreeList tree={tree} at={place.id} /> : <div />}
        <div className="stack">
          {photo ? (
            <>
              <Outlined photoId={photo.id} alt={t('Photo of {place}', { place: place.name })} marks={marks} onPick={setPicked} />
              <div className="line apart">
                <p className="muted grow">
                  {marks.length > 0 && t('Select an outline to see what’s stored there.')}{' '}
                  {place.photos.length > 1 && t('Photo {n} of {all}.', { n: photoAt + 1, all: place.photos.length })}{' '}
                  {marks.length > 0 &&
                    elsewhere.length > 0 &&
                    t('Not on this photo: {names}.', { names: elsewhere.map((c) => c.name).join(', ') })}
                </p>
                {place.photos.length > 1 && (
                  <Button onClick={() => setPhotoAt((photoAt + 1) % place.photos.length)}>{t('Next photo')}</Button>
                )}
                {edits && (
                  <Button saves onClick={() => setFix(true)}>
                    {t('Fix outlines')}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <div className="no-photo">
              <p className="muted">{t('No photo of this place yet.')}</p>
            </div>
          )}
          {edits && (
            <div className="line">
              <PhotoInput
                many
                label={t('Add a photo')}
                busy={act.busy}
                onFiles={(files) =>
                  void act.run(async () => {
                    for (const f of files) await addPhoto(place.workspaceId, 'place', place.id, f);
                    setPhotoAt(place.photos.length);
                  })
                }
              />
              {photo && (
                <Button
                  kind="danger"
                  saves
                  busy={act.busy}
                  onClick={() => void act.run(() => change('photo.delete', { id: photo.id }).then(() => setPhotoAt(0)))}
                >
                  {t('Delete photo')}
                </Button>
              )}
            </div>
          )}
          <Outcome act={act} />
          {place.items.length > 0 && (
            <>
              <h2>{t('Directly in here')}</h2>
              <ul className="card rows">
                {place.items.map((i) => (
                  <li key={i.id}>
                    <ItemLine row={i} />
                  </li>
                ))}
              </ul>
            </>
          )}
          {edits && (
            <LinkButton to={`/add/shelf?place=${place.id}`} kind="quiet">
              {t('Add items here')}
            </LinkButton>
          )}
        </div>
        <div className="card">
          {chosen ? (
            <ChosenPlace
              id={chosen.id}
              edits={edits}
              canSend={spaces.filter((s) => canEdit(s.role)).length > 1}
              onBack={() => setPicked(null)}
            />
          ) : (
            <ThisPlace place={place} edits={edits} canSend={spaces.filter((s) => canEdit(s.role)).length > 1} />
          )}
        </div>
      </div>
      {fix && photo && <FixOutlines placeId={place.id} photoId={photo.id} onClose={() => setFix(false)} />}
    </Page>
  );
}
function ChosenPlace(p: { id: string; edits: boolean; canSend: boolean; onBack: () => void }) {
  const q = useRead('place.get', { id: p.id });
  return (
    <>
      <div style={{ padding: '10px 16px 0' }}>
        <Button kind="text" icon="left" onClick={p.onBack}>
          {t('Back')}
        </Button>
        <LinkButton to={`/places/${p.id}`} kind="text" className="opens">
          {t('Open')}
        </LinkButton>
      </div>
      <Load q={q}>{(place) => <ThisPlace place={place} edits={p.edits} canSend={p.canSend} showItems />}</Load>
    </>
  );
}
/** Everything that happened to this place and to what is in it. */ // AUD-6
function PlaceHistory({ place, onClose }: { place: Place; onClose: () => void }) {
  const q = useRead('place.history', { id: place.id });
  return (
    <Dialog wide title={t('What happened in {place}', { place: place.name })} onClose={onClose}>
      <Load q={q}>
        {(list) =>
          list.length ? (
            <ul className="rows">
              {list.map((e) => (
                <li key={e.id} className="row">
                  <span className="body">
                    <b>{e.subject}</b>
                    <small>
                      {e.actor}: {didText(e.type)} · <span title={fullWhenText(e.at)}>{whenText(e.at)}</span>
                      {detailText(e) && ` · ${detailText(e)}`}
                    </small>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <Empty>{t('Nothing has happened here yet.')}</Empty>
          )
        }
      </Load>
    </Dialog>
  );
}
/** Name, code, position, buttons, and what is inside. */
function ThisPlace({ place, edits, canSend, showItems }: { place: Place; edits: boolean; canSend: boolean; showItems?: boolean }) {
  const [open, setOpen] = useState<'edit' | 'move' | 'history' | 'delete' | null>(null);
  const [all, setAll] = useState(false);
  const act = useAction();
  const navigate = useNavigate();
  return (
    <>
      <div className="stack" style={{ padding: 20 }}>
        <div className="line apart">
          <h2 style={{ fontSize: '1.375rem' }}>{place.name}</h2>
          <Code>{place.code}</Code>
        </div>
        {place.position && <p className="muted">{place.position}</p>}
        {place.notes && <p style={{ whiteSpace: 'pre-line' }}>{place.notes}</p>}
        {place.private && (
          <p className="line muted">
            <Icon name="lock" size={18} />
            {t('Private: only chosen people see it')}
          </p>
        )}
        <div className="line">
          {edits && !place.transferId && (
            <>
              <Button saves onClick={() => setOpen('edit')}>
                {t('Rename or edit')}
              </Button>
              <Button saves onClick={() => setOpen('move')}>
                {t('Move')}
              </Button>
            </>
          )}
          <LinkButton to={`/labels?place=${place.id}`}>{t('Print labels')}</LinkButton>
          {edits && <Button onClick={() => setOpen('history')}>{t('History')}</Button>}
          {edits && !place.transferId && canSend && (place.type === 'container' || place.type === 'unit') && (
            <LinkButton to={`/transfers/new?places=${place.id}&from=${place.workspaceId}`}>{t('Send to another property')}</LinkButton>
          )}
          {edits && !place.transferId && (
            <Button kind="danger" saves onClick={() => setOpen('delete')}>
              {t('Delete')}
            </Button>
          )}
        </div>
        <Outcome act={act} />
      </div>
      {open === 'history' && <PlaceHistory place={place} onClose={() => setOpen(null)} />}
      <ul className="rows inside">
        {place.children.map((c) => (
          <li key={c.id}>
            <div className="line apart">
              <Link to={`/places/${c.id}`} className="rowlink">
                <b>{c.name}</b> <span className="muted">{c.itemCount}</span>
              </Link>
              <Code>{c.code}</Code>
            </div>
            {c.contents.length > 0 && (
              <div className="chips">
                {c.contents.map((x) => (
                  <Link key={x.id} className="chip" to={x.kind === 'place' ? `/places/${x.id}` : `/items/${x.id}`}>
                    {x.name}
                  </Link>
                ))}
              </div>
            )}
          </li>
        ))}
        {showItems && place.items.length > 0 && (
          <li>
            <div className="chips">
              {(all ? place.items : place.items.slice(0, 20)).map((i) => (
                <Link key={i.id} className="chip" to={`/items/${i.id}`}>
                  {i.name}
                </Link>
              ))}
              {!all && place.items.length > 20 && (
                <button type="button" className="chip btn-chip" onClick={() => setAll(true)}>
                  {t('{n} more', { n: place.items.length - 20 })}
                </button>
              )}
            </div>
          </li>
        )}
      </ul>
      <div style={{ padding: 20 }}>
        <Comments on={{ placeId: place.id }} edits={edits} />
      </div>
      {open === 'edit' && <PlaceForm workspaceId={place.workspaceId} parent={null} edit={place} onClose={() => setOpen(null)} />}
      {open === 'move' && (
        <PlacePicker
          workspaceId={place.workspaceId}
          title={t('Where is {item} going?', { item: place.name })}
          without={place.id}
          none={t('Top level')}
          onClose={() => setOpen(null)}
          onPick={(to) =>
            void act.run(async () => {
              setOpen(null);
              const r = await change('place.move', { id: place.id, parentId: to.id, from: place.parentId });
              if (!r.conflict) toast(t('Moved to {place}.', { place: to.name }));
            })
          }
        />
      )}
      {open === 'delete' && (
        <DeletePlace
          place={place}
          onClose={() => setOpen(null)}
          onDone={() => void navigate(place.parentId ? `/places/${place.parentId}` : '/places', { replace: true })}
        />
      )}
    </>
  );
}
// LOC-5
function DeletePlace({ place, onClose, onDone }: { place: Place; onClose: () => void; onDone: () => void }) {
  const [where, setWhere] = useState<'unsorted' | 'move'>('unsorted');
  const [to, setTo] = useState<Picked | null>(null);
  const act = useAction();
  const full = place.itemCount > 0 || place.children.length > 0;
  return (
    <Dialog title={t('Delete {place}?', { place: place.name })} onClose={onClose}>
      {full ? (
        <>
          <p>
            {t('The shelves and drawers in it are deleted too. What’s inside ({items}), and any bins, are kept.', {
              items: nItems(place.itemCount),
            })}
          </p>
          <Choice
            label={t('Where should the things in it go?')}
            value={where}
            onChange={setWhere}
            options={[
              { value: 'unsorted', label: t('To Unsorted') },
              { value: 'move', label: t('To another place') },
            ]}
          />
          {where === 'move' && <PlaceField label={t('New place')} workspaceId={place.workspaceId} value={to} onChange={setTo} />}
        </>
      ) : (
        <p>{t('It’s empty.')}</p>
      )}
      <Outcome act={act} />
      <div className="foot">
        <Button kind="quiet" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          kind="danger"
          saves
          busy={act.busy}
          disabled={full && where === 'move' && !to?.id}
          onClick={() =>
            void act.run(async () => {
              await change('place.delete', { id: place.id, contents: where === 'move' ? to!.id! : 'unsorted' });
              toast(t('{place} was deleted.', { place: place.name }));
              onClose();
              onDone();
            })
          }
        >
          {t('Delete')}
        </Button>
      </div>
    </Dialog>
  );
}

export const placeTypes = (): { value: PlaceType; label: string; hint: string; kinds: string[] }[] => [
  { value: 'area', label: t('Area'), hint: t('A floor or the yard'), kinds: ['floor', 'yard', 'shed'] },
  {
    value: 'room',
    label: t('Room'),
    hint: t('Garage, kitchen'),
    kinds: ['garage', 'kitchen', 'bedroom', 'study', 'bathroom', 'closet', 'laundry room', 'hall', 'basement', 'attic'],
  },
  {
    value: 'unit',
    label: t('Furniture'),
    hint: t('Rack, cabinet, desk'),
    kinds: ['metal rack', 'cabinet', 'bookshelf', 'dresser', 'desk', 'closet', 'wall', 'workbench'],
  },
  { value: 'section', label: t('Shelf or drawer'), hint: t('Part of furniture'), kinds: ['shelf', 'drawer', 'door', 'hook'] },
  { value: 'container', label: t('Bin or box'), hint: t('Can be carried'), kinds: ['bin', 'box', 'bag', 'basket', 'case'] },
];
const childType = (type?: PlaceType): PlaceType =>
  type === undefined
    ? 'room'
    : ({ area: 'room', room: 'unit', unit: 'section', section: 'container', container: 'container' } as const)[type];

// LOC-1, LOC-2, LOC-8
function PlaceForm({
  workspaceId,
  parent,
  edit,
  onClose,
}: {
  workspaceId: string;
  parent: Place | null;
  edit?: Place;
  onClose: () => void;
}) {
  const { me } = useSpace();
  const [type, setType] = useState<PlaceType>(edit?.type ?? childType(parent?.type));
  const info = placeTypes().find((x) => x.value === type)!;
  const f = useForm({
    name: edit?.name ?? '',
    kind: edit?.kind ?? info.kinds[0]!,
    color: edit?.color ?? '',
    wall: edit?.wall ?? '',
    side: edit?.side ?? '',
    landmark: edit?.landmark ?? '',
    notes: edit?.notes ?? '',
    sections: '0',
    sectionKind: 'shelf',
  });
  const [hidden, setHidden] = useState(edit?.private ?? false);
  const [allowed, setAllowed] = useState<string[]>(edit?.allowedUserIds ?? []);
  const members = useRead('member.list', { workspaceId }, { enabled: hidden });
  const act = useAction();
  const navigate = useNavigate();
  const v = f.values;
  const others = parent?.children.map((c) => c.name) ?? [];
  const suggested = suggestPlaceName({ type, kind: v.kind, color: v.color }, others);
  return (
    <Dialog
      title={
        edit ? t('Edit {place}', { place: edit.name }) : parent ? t('Add a place in {place}', { place: parent.name }) : t('Add a place')
      }
      onClose={onClose}
    >
      <Form
        onSubmit={() =>
          void act.run(async () => {
            const base = {
              kind: v.kind,
              color: v.color,
              wall: v.wall,
              side: v.side,
              landmark: v.landmark,
              notes: v.notes,
              private: hidden,
              allowedUserIds: hidden ? allowed : [],
            };
            if (edit) {
              const next = { type, name: v.name.trim(), ...base };
              const changed = Object.fromEntries(
                Object.entries(next).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(edit[k as keyof Place])),
              );
              if (Object.keys(changed).length) await change('place.edit', { id: edit.id, ...changed });
            } else {
              const id = newId();
              await change('place.add', {
                id,
                workspaceId,
                parentId: parent?.id ?? null,
                type,
                ...(v.name.trim() ? { name: v.name } : {}),
                ...base,
                ...(type === 'unit' && Number(v.sections) ? { sections: { kind: v.sectionKind, count: Number(v.sections) } } : {}),
              });
              await navigate(`/places/${id}`);
            }
            onClose();
          })
        }
      >
        <Choice
          label={t('What is it?')}
          value={type}
          options={placeTypes()}
          onChange={(x) => {
            setType(x);
            f.set({ kind: placeTypes().find((y) => y.value === x)!.kinds[0]! });
          }}
        />
        <Field label={t('Kind')} list="kinds" {...f.bind('kind')} />
        <datalist id="kinds">
          {info.kinds.map((k) => (
            <option key={k} value={t(k)} />
          ))}
        </datalist>
        <Field
          label={t('Name')}
          maxLength={LIMITS.name}
          placeholder={edit ? '' : suggested}
          hint={edit ? undefined : t('Leave empty to call it “{name}”.', { name: suggested })}
          {...f.bind('name')}
        />
        {type === 'unit' && !edit && (
          <div className="cols">
            <Field label={t('How many inside?')} type="number" min={0} max={30} inputMode="numeric" {...f.bind('sections')} />
            <Select label={t('Of what?')} {...f.bind('sectionKind')}>
              <option value="shelf">{t('Shelves')}</option>
              <option value="drawer">{t('Drawers')}</option>
              <option value="door">{t('Doors')}</option>
            </Select>
          </div>
        )}
        <details open={!!edit}>
          <summary>{t('Help people find it')}</summary>
          <div className="form" style={{ marginTop: 12 }}>
            <div className="cols">
              <Field label={t('Which wall?')} placeholder={t('left wall')} {...f.bind('wall')} />
              <Field label={t('Which side?')} placeholder={t('on the right')} {...f.bind('side')} />
            </div>
            <Field label={t('Next to what?')} placeholder={t('left of the water heater')} {...f.bind('landmark')} />
            <Field label={t('Color')} {...f.bind('color')} />
            <TextArea label={t('Notes')} {...f.bind('notes')} />
          </div>
        </details>
        <Check
          label={t('Private')}
          hint={t('Only you and the people you tick can see it and what’s in it.')}
          checked={hidden}
          onChange={(e) => setHidden(e.target.checked)}
        />
        {hidden &&
          members.data
            ?.filter((m) => m.userId !== me.id && m.userId !== edit?.createdBy)
            .map((m) => (
              <Check
                key={m.userId}
                label={m.name}
                checked={allowed.includes(m.userId)}
                onChange={(e) => setAllowed(e.target.checked ? [...allowed, m.userId] : allowed.filter((x) => x !== m.userId))}
              />
            ))}
        <Outcome act={act} />
        <div className="foot">
          <Button kind="quiet" onClick={onClose}>
            {t('Cancel')}
          </Button>
          <Button type="submit" kind="primary" saves busy={act.busy}>
            {edit ? t('Save') : t('Add')}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

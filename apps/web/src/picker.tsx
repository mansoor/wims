import { t } from '@wims/core';
import { useState } from 'react';
import { useRead } from './api';
import { Button, Dialog, Empty, Icon, Load, Outlined, Tile } from './ui';

type Picked = { id: string | null; name: string; path: string };
/** Choose a place from recent ones, by searching, by browsing, or on a photo. */ // ITM-3, LOC-4
export function PlacePicker(p: {
  workspaceId: string;
  title: string;
  onPick: (place: Picked) => void;
  onClose: () => void;
  /** Offers "Unsorted", or the top level when a place is being moved. */
  none?: string;
  /** A place that can't hold the thing, because it is the thing. */
  without?: string;
}) {
  const [at, setAt] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const tree = useRead('place.tree', { workspaceId: p.workspaceId });
  const recent = useRead('place.recent', { workspaceId: p.workspaceId });
  const here = useRead('place.get', { id: at ?? '' }, { enabled: !!at });
  const found = useRead('search', { q, workspaceId: p.workspaceId }, { enabled: q.trim().length > 0, keep: true });
  return (
    <Dialog title={p.title} onClose={p.onClose}>
      <label className="search">
        <span className="sr">{t('Search places')}</span>
        <Icon name="search" />
        <input type="search" placeholder={t('Search places')} value={q} onChange={(e) => setQ(e.target.value)} />
      </label>
      <Load q={tree}>
        {({ places }) => {
          const blocked = new Set<string>();
          for (const x of places) if (x.id === p.without || (x.parentId && blocked.has(x.parentId))) blocked.add(x.id);
          const ok = (id: string) => !blocked.has(id);
          const pathOf = (id: string): string => {
            const x = places.find((y) => y.id === id);
            return x ? (x.parentId ? `${pathOf(x.parentId)} › ${x.name}` : x.name) : '';
          };
          const pick = (id: string, name: string) => p.onPick({ id, name, path: pathOf(id) });
          if (q.trim())
            return (
              <ul className="card rows">
                {found.data?.places
                  .filter((x) => ok(x.id))
                  .map((x) => (
                    <li key={x.id}>
                      <button type="button" className="row btn-row" onClick={() => pick(x.id, x.name)}>
                        <span className="body">
                          <b>{x.name}</b>
                          <small>{x.parentPath}</small>
                        </span>
                      </button>
                    </li>
                  ))}
                {found.data && !found.data.places.length && <Empty>{t('No place matches that.')}</Empty>}
              </ul>
            );
          const kids = places.filter((x) => x.parentId === at && ok(x.id));
          const chain: typeof places = [];
          for (let x = places.find((y) => y.id === at); x; x = places.find((y) => y.id === x!.parentId)) chain.unshift(x);
          const photo =
            here.data?.id === at ? here.data?.photos.find((f) => here.data!.outlines.some((o) => o.photoId === f.id)) : undefined;
          return (
            <>
              {at ? (
                <nav className="crumbs" aria-label={t('Path')}>
                  <button type="button" onClick={() => setAt(null)}>
                    {t('All places')}
                  </button>
                  {chain.map((x) => (
                    <span key={x.id}>
                      ›{' '}
                      <button type="button" onClick={() => setAt(x.id)}>
                        {x.name}
                      </button>
                    </span>
                  ))}
                </nav>
              ) : (
                <>
                  {!!recent.data?.length && (
                    <section>
                      <h3 style={{ marginBottom: 8 }}>{t('Used recently')}</h3>
                      <div className="chips">
                        {recent.data
                          .filter((x) => ok(x.id))
                          .map((x) => (
                            <button key={x.id} type="button" className="chip btn-chip" title={x.path} onClick={() => pick(x.id, x.name)}>
                              {x.path}
                            </button>
                          ))}
                      </div>
                    </section>
                  )}
                  <h3>{t('All places')}</h3>
                </>
              )}
              {photo && (
                <Outlined
                  photoId={photo.id}
                  alt={t('Photo of {place}', { place: here.data!.name })}
                  marks={here
                    .data!.outlines.filter((o) => o.photoId === photo.id && ok(o.placeId))
                    .map((o, i) => ({
                      id: o.placeId,
                      points: o.points,
                      n: i + 1,
                      label: here.data!.children.find((c) => c.id === o.placeId)?.name ?? '',
                    }))}
                  onPick={setAt}
                />
              )}
              {kids.length > 0 ? (
                <ul className="card rows">
                  {kids.map((x) => {
                    const inside = places.some((y) => y.parentId === x.id && ok(y.id));
                    return (
                      <li key={x.id} className="row">
                        <button type="button" className="body plain" onClick={() => pick(x.id, x.name)}>
                          <b>{x.name}</b>
                          <small>{x.code}</small>
                        </button>
                        {inside && (
                          <Button kind="quiet" onClick={() => setAt(x.id)} aria-label={t('Look inside {place}', { place: x.name })}>
                            {t('Look inside')}
                          </Button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                !at && <Empty>{t('There are no places yet. Add a room first.')}</Empty>
              )}
              <div className="foot">
                {at && (
                  <Button kind="primary" onClick={() => pick(at, chain[chain.length - 1]!.name)}>
                    {t('Choose {place}', { place: chain[chain.length - 1]!.name })}
                  </Button>
                )}
                {!at && p.none && <Button onClick={() => p.onPick({ id: null, name: p.none!, path: p.none! })}>{p.none}</Button>}
              </div>
            </>
          );
        }}
      </Load>
    </Dialog>
  );
}
/** Shows the chosen place and lets the person change it. */
export function PlaceField(p: { label: string; workspaceId: string; value: Picked | null; onChange: (v: Picked) => void; none?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="field">
      <span style={{ fontWeight: 600, fontSize: '.9375rem' }}>{p.label}</span>
      <div className="card row">
        <Tile name="" icon="home" />
        <span className="body">
          <b>{p.value?.id ? p.value.name : (p.none ?? t('Not chosen yet'))}</b>
          {p.value?.id && p.value.path !== p.value.name && <small>{p.value.path}</small>}
        </span>
        <Button kind="quiet" onClick={() => setOpen(true)} aria-label={p.value?.id ? t('Change place') : t('Choose place')}>
          {p.value?.id ? t('Change') : t('Choose')}
        </Button>
      </div>
      {open && (
        <PlacePicker
          workspaceId={p.workspaceId}
          title={p.label}
          none={p.none}
          onClose={() => setOpen(false)}
          onPick={(v) => {
            p.onChange(v);
            setOpen(false);
          }}
        />
      )}
    </div>
  );
}
export type { Picked };

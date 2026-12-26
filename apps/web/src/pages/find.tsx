import { t, type ItemRow, type PlaceRow } from '@wims/core';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useRead } from '../api';
import { Page } from '../page';
import { useSpace } from '../space';
import { Button, Dot, Empty, Icon, LinkButton, Load, StatusText, Tile } from '../ui';

/** One thing in a list: picture, workspace, path and status in words. */ // FND-2
export const ItemLine = ({ row, showSpace }: { row: ItemRow; showSpace?: boolean }) => (
  <Link to={`/items/${row.id}`} className="row">
    <Tile photoId={row.photoId} name={row.name} category={row.category} />
    <span className="body">
      <b>
        {row.name}
        {row.quantity > 1 && <span className="muted"> ×{row.quantity}</span>}
      </b>
      <small>
        {showSpace && (
          <>
            <Dot color={row.workspaceColor} /> {row.workspace} ›{' '}
          </>
        )}
        {row.path}
      </small>
      {row.status.kind !== 'in_place' && row.status.kind !== 'unsorted' && <StatusText status={row.status} />}
    </span>
    <Icon name="right" />
  </Link>
);
export const PlaceLine = ({ row, showSpace }: { row: PlaceRow; showSpace?: boolean }) => (
  <Link to={`/places/${row.id}`} className="row">
    <Tile photoId={row.photoId} name={row.name} icon={row.type === 'container' ? 'box' : 'home'} />
    <span className="body">
      <b>{row.name}</b>
      <small>{[showSpace ? row.workspace : '', row.parentPath || t('Place')].filter(Boolean).join(' › ')}</small>
    </span>
    <Icon name="right" />
  </Link>
);

export function Find() {
  const { space, spaces, edits } = useSpace();
  const [params, setParams] = useSearchParams();
  const q = params.get('q') ?? '';
  const all = params.get('all') === '1';
  const [typed, setTyped] = useState(q);
  const [last, setLast] = useState(q);
  if (last !== q) {
    setLast(q);
    if (typed.trim() !== q) setTyped(q);
  }
  useEffect(() => {
    if (typed.trim() === q) return;
    const timer = setTimeout(
      () =>
        setParams(
          (old) => {
            const next = new URLSearchParams(old);
            if (typed.trim()) next.set('q', typed.trim());
            else next.delete('q');
            return next;
          },
          { replace: true },
        ),
      150,
    );
    return () => clearTimeout(timer);
  }, [typed, q, setParams]);
  const workspaceId = all ? undefined : space.id;
  const found = useRead('search', { q, workspaceId }, { enabled: !!q, keep: true });
  const recent = useRead('item.recent', { workspaceId }, { enabled: !q });
  // WS-5
  const scope = spaces.length > 1 && (
    <Button
      kind="text"
      onClick={() =>
        setParams((old) => {
          const next = new URLSearchParams(old);
          if (all) next.delete('all');
          else next.set('all', '1');
          return next;
        })
      }
    >
      {all ? t('Only {name}', { name: space.name }) : t('All workspaces')}
    </Button>
  );
  return (
    <Page title={t('What are you looking for?')} search={false} className="home narrow-page">
      <form role="search" onSubmit={(e) => e.preventDefault()}>
        <label className="search big">
          <span className="sr">{t('Search items and places')}</span>
          <Icon name="search" />
          <input
            type="search"
            autoFocus={!!q}
            placeholder={t('Drill, passport, blue bin…')}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </label>
      </form>
      {q ? (
        <Load q={found}>
          {({ items, places }) => (
            <div aria-live="polite">
              <div className="section-head">
                <h2>{all ? t('Found in all workspaces') : t('Found in {name}', { name: space.name })}</h2>
                {scope}
              </div>
              {items.length + places.length === 0 ? (
                <Empty
                  action={
                    edits && (
                      <LinkButton to={`/add?name=${encodeURIComponent(q)}`} kind="primary">
                        {t('Add “{name}”', { name: q })}
                      </LinkButton>
                    )
                  }
                >
                  {t('Nothing matches “{q}”.', { q })}
                </Empty>
              ) : (
                <ul className="card rows">
                  {items.map((i) => (
                    <li key={i.id}>
                      <ItemLine row={i} showSpace={all} />
                    </li>
                  ))}
                  {places.map((p) => (
                    <li key={p.id}>
                      <PlaceLine row={p} showSpace={all} />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Load>
      ) : (
        <Load q={recent}>
          {(r) => (
            <>
              {r.missing.length > 0 && (
                <>
                  <div className="section-head">
                    <h2 className="alert-text">{t('Missing')}</h2>
                  </div>
                  <ul className="card rows">
                    {r.missing.map((i) => (
                      <li key={i.id}>
                        <ItemLine row={i} showSpace={all} />
                      </li>
                    ))}
                  </ul>
                </>
              )}
              <div className="section-head">
                <h2>{t('Looked up recently')}</h2>
                {scope}
              </div>
              {r.recent.length ? (
                <ul className="card rows">
                  {r.recent.map((i) => (
                    <li key={i.id}>
                      <ItemLine row={i} showSpace={all} />
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="card">
                  <Empty action={edits && <LinkButton to="/add">{t('Add an item')}</LinkButton>}>{t('Nothing looked up yet.')}</Empty>
                </div>
              )}
            </>
          )}
        </Load>
      )}
    </Page>
  );
}

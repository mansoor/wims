import { CATEGORIES, LIMITS, capitalized, dayText, t, type ArgsOf, type ItemRow, nItems } from '@wims/core';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { canEdit, change, useAction, useRead } from '../api';
import { Page } from '../page';
import { useSpace } from '../space';
import { Button, Dialog, Empty, Field, Form, LinkButton, Load, Outcome, Select, StatusText, Tile, toast, useForm } from '../ui';
import { MoveItems, splitTags } from './item';

const PAGE = 25;
type Filters = Omit<ArgsOf<'item.list'>, 'workspaceId' | 'limit' | 'offset'>;

/** The table where many items are changed at once. */ // WEB-3
export function Items() {
  const { space } = useSpace();
  return <ItemTable key={space.id} />;
}
function ItemTable() {
  const { space, spaces, edits, owns } = useSpace();
  const [params, setParams] = useSearchParams();
  const offset = Number(params.get('from') ?? 0);
  const get = (k: string) => params.get(k) || undefined;
  const list = useRead(
    'item.list',
    {
      workspaceId: space.id,
      limit: PAGE,
      offset,
      q: get('q'),
      category: get('category'),
      status: get('status') as Filters['status'],
      sort: (get('sort') ?? 'name') as Filters['sort'],
    },
    { keep: true },
  );
  const [chosen, setChosen] = useState<Map<string, ItemRow>>(new Map());
  const [open, setOpen] = useState<'move' | 'tags' | 'delete' | null>(null);
  const navigate = useNavigate();
  const set = (k: string, v: string) =>
    setParams(
      (old) => {
        const next = new URLSearchParams(old);
        if (v) next.set(k, v);
        else next.delete(k);
        if (k !== 'from') next.delete('from');
        return next;
      },
      { replace: k !== 'from' },
    );
  const pick = (rows: ItemRow[], on: boolean) => {
    const next = new Map(chosen);
    for (const r of rows)
      if (on) next.set(r.id, r);
      else next.delete(r.id);
    setChosen(next);
  };
  const ids = [...chosen.keys()];
  const done = () => (setOpen(null), setChosen(new Map()));
  return (
    <Page
      title={t('Items')}
      sub={list.data ? t('{items} in {name}', { items: nItems(list.data.total), name: space.name }) : ''}
      actions={
        edits && (
          <LinkButton to="/add" kind="primary">
            {t('Add item')}
          </LinkButton>
        )
      }
    >
      {ids.length > 0 && (
        <div className="bulk" role="region" aria-label={t('Selected items')}>
          <b role="status">{t('{items} selected', { items: nItems(ids.length) })}</b>
          <Button saves onClick={() => setOpen('move')}>
            {t('Move within {name}', { name: space.name })}
          </Button>
          {spaces.filter((s) => canEdit(s.role)).length > 1 && (
            <Button kind="highlight" saves onClick={() => void navigate(`/transfers/new?items=${ids.join(',')}&from=${space.id}`)}>
              {t('Send to another property')}
            </Button>
          )}
          <Button saves onClick={() => setOpen('tags')}>
            {t('Add tags')}
          </Button>
          <Button saves onClick={() => setOpen('delete')}>
            {t('Delete')}
          </Button>
          <Button onClick={() => setChosen(new Map())}>{t('Clear')}</Button>
        </div>
      )}
      <div className="line filters">
        <Field label={t('Filter by words')} type="search" defaultValue={get('q')} onChange={(e) => set('q', e.target.value)} />
        <Select label={t('Status')} value={get('status') ?? ''} onChange={(e) => set('status', e.target.value)}>
          <option value="">{t('Any')}</option>
          <option value="missing">{t('Missing')}</option>
          <option value="in_use">{t('In use')}</option>
          <option value="lent">{t('Lent out')}</option>
          <option value="borrowed">{t('Borrowed')}</option>
          <option value="in_transit">{t('In transit')}</option>
          <option value="unsorted">{t('Unsorted')}</option>
        </Select>
        <Select label={t('Category')} value={get('category') ?? ''} onChange={(e) => set('category', e.target.value)}>
          <option value="">{t('Any')}</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {t(c)}
            </option>
          ))}
        </Select>
        <Select label={t('Sort by')} value={get('sort') ?? 'name'} onChange={(e) => set('sort', e.target.value)}>
          <option value="name">{t('Name')}</option>
          <option value="place">{t('Place')}</option>
          <option value="newest">{t('Newest first')}</option>
        </Select>
      </div>
      <Load q={list}>
        {({ items, total }) =>
          items.length ? (
            <>
              <div className="card table-wrap">
                <table className="cards">
                  <thead>
                    <tr>
                      {edits && (
                        <th scope="col">
                          <input
                            type="checkbox"
                            aria-label={t('Select all on this page')}
                            checked={items.every((i) => chosen.has(i.id))}
                            onChange={(e) => pick(items, e.target.checked)}
                          />
                        </th>
                      )}
                      <th scope="col">{t('Item')}</th>
                      <th scope="col">{t('Qty')}</th>
                      <th scope="col">{t('Place')}</th>
                      <th scope="col">{t('Status')}</th>
                      {edits && <th scope="col">{t('Last looked for by')}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((i) => (
                      <tr key={i.id} className={chosen.has(i.id) ? 'on' : ''}>
                        {edits && (
                          <td className="pick">
                            <input
                              type="checkbox"
                              aria-label={t('Select {item}', { item: i.name })}
                              checked={chosen.has(i.id)}
                              onChange={(e) => pick([i], e.target.checked)}
                            />
                          </td>
                        )}
                        <td>
                          <Link to={`/items/${i.id}`} className="rowlink">
                            <Tile photoId={i.photoId} name={i.name} category={i.category} />
                            <span>
                              <b>{i.name}</b>
                              <small>{i.category}</small>
                            </span>
                          </Link>
                        </td>
                        <td data-label={t('Qty')}>{i.quantity}</td>
                        <td>{i.path}</td>
                        <td>
                          <StatusText status={i.status} />
                        </td>
                        {edits && (
                          <td className="muted">{i.lastLooked ? `${i.lastLooked.name}, ${capitalized(dayText(i.lastLooked.at))}` : ''}</td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="line apart" style={{ marginTop: 16 }}>
                <span className="muted">
                  {t('Showing {from} to {to} of {all}', { from: offset + 1, to: offset + items.length, all: total })}
                </span>
                <div className="line">
                  <Button disabled={offset === 0} onClick={() => set('from', offset > PAGE ? String(offset - PAGE) : '')}>
                    {t('Previous')}
                  </Button>
                  <Button disabled={offset + items.length >= total} onClick={() => set('from', String(offset + PAGE))}>
                    {t('Next')}
                  </Button>
                </div>
              </div>
            </>
          ) : (
            <div className="card">
              <Empty action={edits && <LinkButton to="/add">{t('Add an item')}</LinkButton>}>
                {[...params.keys()].some((k) => k !== 'from') ? t('Nothing matches those choices.') : t('No items yet.')}
              </Empty>
            </div>
          )
        }
      </Load>
      <div className="line" style={{ marginTop: 20 }}>
        {edits && <Link to="/items/deleted">{t('Deleted items')}</Link>}
        {owns && (
          <a href={`/api/workspaces/${space.id}/export`} download>
            {t('Export as a file')}
          </a>
        )}
      </div>
      {open === 'move' && <MoveItems items={[...chosen.values()]} workspaceId={space.id} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'tags' && <TagDialog ids={ids} onClose={() => setOpen(null)} onDone={done} />}
      {open === 'delete' && <DeleteDialog ids={ids} onClose={() => setOpen(null)} onDone={done} />}
    </Page>
  );
}
function TagDialog({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const f = useForm({ tags: '' });
  const act = useAction();
  return (
    <Dialog title={t('Add tags')} onClose={onClose}>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            await change('item.tag', { ids, tags: splitTags(f.values.tags) });
            toast(t('Tags added.'));
            onDone();
          })
        }
      >
        <Field label={t('Tags')} hint={t('Separate them with commas.')} autoFocus {...f.bind('tags')} />
        <Outcome act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy} disabled={!splitTags(f.values.tags).length}>
          {t('Add to {items}', { items: nItems(ids.length) })}
        </Button>
      </Form>
    </Dialog>
  );
}
function DeleteDialog({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const act = useAction();
  return (
    <Dialog title={t('Delete {items}?', { items: nItems(ids.length) })} onClose={onClose}>
      <p>{t('You can restore them for {n} days.', { n: LIMITS.restoreDays })}</p>
      <Outcome act={act} />
      <div className="foot">
        <Button kind="quiet" onClick={onClose}>
          {t('Cancel')}
        </Button>
        <Button
          kind="danger"
          saves
          busy={act.busy}
          onClick={() =>
            void act.run(async () => {
              await change('item.delete', { ids });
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
// ITM-9
export function Trash() {
  const { space } = useSpace();
  const list = useRead('item.trash', { workspaceId: space.id });
  const act = useAction();
  return (
    <Page title={t('Deleted items')} sub={t('Kept for {n} days', { n: LIMITS.restoreDays })} className="narrow-page">
      <Outcome act={act} />
      <Load q={list}>
        {(items) =>
          items.length ? (
            <ul className="card rows">
              {items.map((i) => (
                <li key={i.id} className="row">
                  <span className="body">
                    <b>{i.name}</b>
                    <small>
                      {i.path} · {t('deleted {day}', { day: dayText(i.deletedAt) })}
                    </small>
                  </span>
                  <Button
                    saves
                    busy={act.busy}
                    onClick={() =>
                      void act.run(async () => {
                        await change('item.restore', { id: i.id });
                        toast(t('{item} is back.', { item: i.name }));
                      })
                    }
                  >
                    {t('Restore')}
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="card">
              <Empty>{t('Nothing was deleted lately.')}</Empty>
            </div>
          )
        }
      </Load>
    </Page>
  );
}

import { LIMITS, t } from '@wims/core';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { change, newId, useAction, useRead } from '../api';
import { Page } from '../page';
import { useSpace } from '../space';
import { Button, Check, Choice, Empty, Field, Form, Load, Outcome, Tile, toast, useForm } from '../ui';
import { ChooseItem } from './loans';

// MOV-11
export function PackingLists() {
  const { space, edits } = useSpace();
  const lists = useRead('packing.list', { workspaceId: space.id });
  const f = useForm({ name: '' });
  const act = useAction();
  const navigate = useNavigate();
  return (
    <Page title={t('Packing lists')} sub={t('Group things for a trip, then tick them off')} className="narrow-page">
      {edits && (
        <Form
          onSubmit={() =>
            void act.run(async () => {
              const id = newId();
              await change('packing.create', { id, workspaceId: space.id, name: f.values.name.trim() });
              await navigate(`/packing/${id}`);
            })
          }
        >
          <Field label={t('Name of the trip')} placeholder={t('Lake weekend')} maxLength={LIMITS.name} {...f.bind('name')} />
          <Outcome act={act} />
          <Button type="submit" kind="primary" saves busy={act.busy} disabled={!f.values.name.trim()}>
            {t('Make a list')}
          </Button>
        </Form>
      )}
      <Load q={lists}>
        {(all) =>
          all.length ? (
            <ul className="card rows">
              {all.map((l) => (
                <li key={l.id}>
                  <Link className="row" to={`/packing/${l.id}`}>
                    <Tile name={l.name} />
                    <span className="body">
                      <b>{l.name}</b>
                      <small>{progress(l)}</small>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="card">
              <Empty>{t('No packing lists yet.')}</Empty>
            </div>
          )
        }
      </Load>
    </Page>
  );
}
const progress = (l: { total: number; packed: number; arrived: number }) =>
  !l.total
    ? t('Empty')
    : l.arrived
      ? t('{n} of {all} arrived', { n: l.arrived, all: l.total })
      : t('{n} of {all} packed', { n: l.packed, all: l.total });

export function PackingList() {
  const { id = '' } = useParams();
  const { edits } = useSpace();
  const list = useRead('packing.get', { id });
  const [step, setStep] = useState<'packed' | 'arrived' | null>(null);
  const [adding, setAdding] = useState(false);
  const act = useAction();
  const navigate = useNavigate();
  return (
    <Load q={list}>
      {(l) => {
        const packed = l.entries.filter((e) => e.packedAt).length;
        const arrived = l.entries.filter((e) => e.arrivedAt).length;
        // A list that is all packed opens on the arrival. It never switches while someone is ticking.
        const now = step ?? (l.entries.length > 0 && packed === l.entries.length ? 'arrived' : 'packed');
        return (
          <Page
            title={l.name}
            sub={progress({ total: l.entries.length, packed, arrived })}
            className="narrow-page"
            actions={
              edits && (
                <Button kind="primary" saves onClick={() => setAdding(true)}>
                  {t('Add things')}
                </Button>
              )
            }
          >
            <p>
              <Link to="/packing">{t('All packing lists')}</Link>
            </p>
            <Choice
              label={t('What are you ticking?')}
              value={now}
              onChange={setStep}
              options={[
                { value: 'packed', label: t('Packed') },
                { value: 'arrived', label: t('Arrived') },
              ]}
            />
            <Outcome act={act} />
            {l.entries.length ? (
              <ul className="card rows">
                {l.entries.map((e) => (
                  <li key={e.id} className="row">
                    <span className="body">
                      <Check
                        label={e.item.quantity > 1 ? `${e.item.name} ×${e.item.quantity}` : e.item.name}
                        disabled={!edits}
                        checked={!!(now === 'packed' ? e.packedAt : e.arrivedAt)}
                        onChange={(x) => {
                          const on = x.target.checked;
                          setStep(now);
                          void act.run(() => change('packing.tick', { id: e.id, step: now, on }));
                        }}
                      />
                      <small>
                        <Link to={`/items/${e.item.id}`}>{e.item.path || t('Unsorted')}</Link>
                      </small>
                    </span>
                    {edits && (
                      <Button
                        icon="x"
                        kind="text"
                        saves
                        aria-label={t('Take {item} off the list', { item: e.item.name })}
                        onClick={() => void act.run(() => change('packing.remove', { listId: l.id, entryId: e.id }))}
                      />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <div className="card">
                <Empty>{t('Nothing on this list yet.')}</Empty>
              </div>
            )}
            {edits && (
              <Button
                kind="danger"
                saves
                busy={act.busy}
                onClick={() =>
                  void act.run(async () => {
                    await change('packing.remove', { listId: l.id });
                    toast(t('The list was deleted. Your things stay where they are.'));
                    await navigate('/packing', { replace: true });
                  })
                }
              >
                {t('Delete this list')}
              </Button>
            )}
            {adding && (
              <ChooseItem
                workspaceId={l.workspaceId}
                title={t('What are you taking?')}
                onClose={() => setAdding(false)}
                onPick={(i) =>
                  void act.run(async () => {
                    await change('packing.add', { listId: l.id, itemIds: [i.id] });
                    toast(t('{item} is on the list.', { item: i.name }));
                  })
                }
              />
            )}
          </Page>
        );
      }}
    </Load>
  );
}

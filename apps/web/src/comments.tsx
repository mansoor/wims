import { t, whenText, fullWhenText, type ResultOf } from '@wims/core';
import { useState } from 'react';
import { change, newId, useAction, useRead } from './api';
import { Button, Check, Dialog, Form, Load, Outcome, TextArea, useForm } from './ui';

type Comment = ResultOf<'comment.list'>['comments'][number];

/** What people wrote about an item or a place. */ // MEM-7
export function Comments({ on, edits }: { on: { itemId: string } | { placeId: string }; edits: boolean }) {
  const q = useRead('comment.list', on);
  const [removing, setRemoving] = useState<Comment | null>(null);
  const act = useAction();
  return (
    <section className="stack">
      <h2>{t('Comments')}</h2>
      <Load q={q}>
        {({ comments, people }) => (
          <>
            {comments.length > 0 ? (
              <ul className="card rows">
                {comments.map((c) => (
                  <li key={c.id} className="row">
                    <span className="body">
                      <span>
                        <b>{c.by}</b>
                        {c.to.length > 0 && <span className="muted"> {t('to {names}', { names: c.to.join(', ') })}</span>}
                      </span>
                      <span style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{c.text}</span>
                      <small title={fullWhenText(c.at)}>{whenText(c.at)}</small>
                    </span>
                    {c.canDelete && (
                      <Button
                        kind="quiet"
                        saves
                        aria-label={t('Delete the comment by {name}', { name: c.by })}
                        onClick={() => setRemoving(c)}
                      >
                        {t('Delete')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">{t('No comments yet.')}</p>
            )}
            {edits && <Write on={on} people={people} />}
          </>
        )}
      </Load>
      {removing && (
        <Dialog title={t('Delete this comment?')} onClose={() => setRemoving(null)}>
          <p style={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>{removing.text}</p>
          <Outcome act={act} />
          <Button
            kind="danger"
            saves
            busy={act.busy}
            onClick={() => void act.run(async () => (await change('comment.delete', { id: removing.id }), setRemoving(null)))}
          >
            {t('Delete')}
          </Button>
        </Dialog>
      )}
    </section>
  );
}
function Write({ on, people }: { on: { itemId: string } | { placeId: string }; people: { id: string; name: string }[] }) {
  const f = useForm({ text: '' });
  const [to, setTo] = useState<string[]>([]);
  const act = useAction();
  const some = !!f.values.text.trim();
  return (
    <Form
      onSubmit={() =>
        void act.run(async () => {
          await change('comment.add', { id: newId(), ...on, text: f.values.text, to: to.filter((id) => people.some((p) => p.id === id)) });
          f.set({ text: '' });
          setTo([]);
        })
      }
    >
      <TextArea
        label={t('Write a comment')}
        rows={2}
        maxLength={2000}
        placeholder={t('I took it to Dad’s, back on Sunday')}
        {...f.bind('text')}
      />
      {some && people.length > 0 && (
        <fieldset className="stack tight" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend>{t('Send a message to')}</legend>
          <div className="line" style={{ columnGap: 24 }}>
            {people.map((p) => (
              <Check
                key={p.id}
                label={p.name}
                checked={to.includes(p.id)}
                onChange={(e) => setTo(e.target.checked ? [...to, p.id] : to.filter((x) => x !== p.id))}
              />
            ))}
          </div>
        </fieldset>
      )}
      <Outcome act={act} />
      {some && (
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {t('Add comment')}
        </Button>
      )}
    </Form>
  );
}

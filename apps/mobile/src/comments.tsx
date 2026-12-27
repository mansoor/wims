import { fullWhenText, t, whenText, type ResultOf } from '@wims/core';
import { useState } from 'react';
import { newId } from './ids';
import { app, useAction, useRead } from './state';
import { Btn, Check, Field, Muted, Outcome, Row, Rows, Section, Sheet, Txt, useForm } from './ui';

type Comment = ResultOf<'comment.list'>['comments'][number];

/** What people wrote about an item or a place. Works without a connection too. */ // MEM-7
export function Comments({ on, edits }: { on: { itemId: string } | { placeId: string }; edits: boolean }) {
  const { comments, people } = useRead('comment.list', on).data ?? { comments: [], people: [] };
  const f = useForm({ text: '' });
  const [to, setTo] = useState<string[]>([]);
  const [open, setOpen] = useState<Comment | null>(null);
  const act = useAction();
  const some = !!f.values.text.trim();
  if (!comments.length && !edits) return null;
  return (
    <Section title={t('Comments')}>
      {comments.length > 0 && (
        <Rows>
          {comments.map((c) => (
            <Row
              key={c.id}
              title={c.to.length ? t('{name} to {names}', { name: c.by, names: c.to.join(', ') }) : c.by}
              lines={
                <>
                  <Txt>{c.text}</Txt>
                  <Muted accessibilityLabel={fullWhenText(c.at)}>{whenText(c.at)}</Muted>
                </>
              }
              right={
                c.canDelete && (
                  <Btn small kind="quiet" label={t('Delete the comment by {name}', { name: c.by })} onPress={() => setOpen(c)}>
                    {t('Delete')}
                  </Btn>
                )
              }
            />
          ))}
        </Rows>
      )}
      {edits && (
        <>
          <Field
            label={t('Write a comment')}
            multiline
            maxLength={2000}
            placeholder={t('I took it to Dad’s, back on Sunday')}
            {...f.bind('text')}
          />
          {some && people.length > 0 && (
            <>
              <Muted>{t('Send a message to')}</Muted>
              {people.map((p) => (
                <Check
                  key={p.id}
                  label={p.name}
                  checked={to.includes(p.id)}
                  onChange={(yes) => setTo(yes ? [...to, p.id] : to.filter((x) => x !== p.id))}
                />
              ))}
            </>
          )}
          {!open && <Outcome act={act} />}
          {some && (
            <Btn
              kind="primary"
              busy={act.busy}
              onPress={() =>
                void act.run(async () => {
                  const known = to.filter((id) => people.some((p) => p.id === id));
                  await app.change('comment.add', { id: newId(), ...on, text: f.values.text, to: known });
                  f.set({ text: '' });
                  setTo([]);
                })
              }
            >
              {t('Add comment')}
            </Btn>
          )}
        </>
      )}
      {open && (
        <Sheet title={t('Delete this comment?')} onClose={() => setOpen(null)}>
          <Txt>{open.text}</Txt>
          <Outcome act={act} />
          <Btn
            kind="danger"
            busy={act.busy}
            onPress={() => void act.run(async () => (await app.change('comment.delete', { id: open.id }), setOpen(null)))}
          >
            {t('Delete')}
          </Btn>
        </Sheet>
      )}
    </Section>
  );
}

import { t } from '@wims/core';
import { useRef, useState } from 'react';
import { cache, call, useAction, type Me } from './api';
import { useSpace } from './space';
import { Button, Dialog, Outcome } from './ui';

/** Whether AI can be asked, and the question that comes before the first time. */ // AI-6
export function useAi(kind: 'items' | 'rooms') {
  const { me } = useSpace();
  const [asking, setAsking] = useState(false);
  const answer = useRef<(yes: boolean) => void>(undefined);
  const act = useAction();
  const agreed = me.prefs.aiConsent === me.ai.consent;
  const close = (yes: boolean) => {
    setAsking(false);
    answer.current?.(yes);
  };
  return {
    on: me.ai[kind],
    agreed,
    /** True once the person has agreed. */
    allow: () =>
      agreed
        ? Promise.resolve(true)
        : new Promise<boolean>((done) => {
            answer.current = done;
            setAsking(true);
          }),
    question: asking && (
      <Dialog title={t('Let AI look at your photos?')} onClose={() => close(false)}>
        <p>
          {t('To suggest names, this server sends the photos you take to {names}.', { names: me.ai.names.join(', ') })}{' '}
          {t('Only the photos are sent, never your name or address.')}
        </p>
        <p className="muted">{t('You can change your mind under your account. Without AI, you type the names yourself.')}</p>
        <Outcome act={act} />
        <div className="foot">
          <Button onClick={() => close(false)}>{t('Not now')}</Button>
          <Button
            kind="primary"
            saves
            busy={act.busy}
            onClick={() =>
              void act.run(async () => {
                cache.setQueryData(['me'], await call<Me>('PATCH', '/me', { prefs: { aiConsent: me.ai.consent } }));
                close(true);
              })
            }
          >
            {t('I agree')}
          </Button>
        </div>
      </Dialog>
    ),
  };
}

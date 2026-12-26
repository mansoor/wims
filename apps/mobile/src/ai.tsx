import { t } from '@wims/core';
import { useRef, useState } from 'react';
import { app, useAction, useApp, type Me } from './state';
import { Btn, Foot, Muted, Outcome, Sheet, Txt } from './ui';

/** Whether AI can be asked, and the question that comes before the first time. */ // AI-6
export function useAi(kind: 'items' | 'rooms') {
  const me = useApp().me!;
  const [asking, setAsking] = useState(false);
  const answer = useRef<(yes: boolean) => void>(undefined);
  const act = useAction();
  const agreed = !!me.ai.consent && me.prefs.aiConsent === me.ai.consent;
  const close = (yes: boolean) => {
    setAsking(false);
    act.clear();
    answer.current?.(yes);
  };
  return {
    on: me.ai[kind],
    agreed,
    asking,
    /** True once the person has agreed. */
    allow: () =>
      agreed
        ? Promise.resolve(true)
        : new Promise<boolean>((done) => {
            answer.current = done;
            setAsking(true);
          }),
    question: asking ? (
      <Sheet title={t('Let AI look at your photos?')} onClose={() => close(false)}>
        <Txt>
          {t('To suggest names, this server sends the photos you take to {names}.', { names: me.ai.names.join(', ') })}{' '}
          {t('Only the photos are sent, never your name or address.')}
        </Txt>
        <Muted>{t('You can change your mind under your account. Without AI, you type the names yourself.')}</Muted>
        <Outcome act={act} />
        <Foot>
          <Btn kind="quiet" onPress={() => close(false)}>
            {t('Not now')}
          </Btn>
          <Btn
            kind="primary"
            busy={act.busy}
            onPress={() =>
              void act.run(async () => {
                app.setMe(await app.net!.call<Me>('PATCH', '/me', { prefs: { aiConsent: me.ai.consent } }));
                close(true);
              })
            }
          >
            {t('I agree')}
          </Btn>
        </Foot>
      </Sheet>
    ) : null,
  };
}

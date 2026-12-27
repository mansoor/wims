import { APP_NAME, colors, t } from '@wims/core';
import { useState } from 'react';
import { Linking, Share } from 'react-native';
import { app, useAction, type Action, type Me } from '../state';
import { Btn, Check, Field, Muted, Sheet, Txt, useForm } from '../ui';
import { fieldError, passwordProps, RestOfError } from './start';

const boxed = { backgroundColor: colors.tint, padding: 12, borderRadius: 12 };
const CurrentPassword = ({ me, act, bind }: { me: Me; act: Action; bind: object }) =>
  me.hasPassword ? <Field label={t('Your password')} error={fieldError(act, 'current')} {...passwordProps} {...bind} /> : null;

/** Turning two-step sign-in on or off, and new recovery codes. */ // ACC-13
export function TwoStep({ me, to, onClose }: { me: Me; to: 'on' | 'off' | 'codes'; onClose: () => void }) {
  const f = useForm({ current: '', code: '' });
  const act = useAction();
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(null);
  const [codes, setCodes] = useState<string[] | null>(null);
  const post = <T,>(path: string, body: object) => app.net!.call<T>('POST', `/me/two-step/${path}`, body);
  const refresh = async () => app.setMe(await app.net!.call<Me>('GET', '/me'));
  if (codes)
    return (
      <Sheet title={t('Your recovery codes')} onClose={onClose}>
        <Txt>
          {t(
            'If you lose your phone, one of these gets you in instead of the code. Each works once. They are shown only now, so keep them somewhere safe.',
          )}
        </Txt>
        <Txt selectable size={18} style={boxed}>
          {codes.join('\n')}
        </Txt>
        <Btn onPress={() => void Share.share({ message: codes.join('\n') }).catch(() => undefined)}>{t('Share')}</Btn>
        <Btn kind="primary" onPress={onClose}>
          {t('I have saved them')}
        </Btn>
      </Sheet>
    );
  const title = to === 'on' ? t('Turn on two-step sign-in') : to === 'off' ? t('Turn off two-step sign-in') : t('New recovery codes');
  const submit = async () => {
    if (to === 'on' && !setup) return setSetup(await post('start', { current: f.values.current }));
    if (to === 'off') {
      await post('off', f.values);
      await refresh();
      onClose();
      return app.say(t('Two-step sign-in is off.'));
    }
    const r = await post<{ codes: string[] }>(setup ? 'confirm' : 'codes', setup ? { code: f.values.code } : f.values);
    // The codes come first: they are shown only once, even if the connection drops now.
    setCodes(r.codes);
    await refresh().catch(() => undefined);
  };
  return (
    <Sheet title={title} onClose={onClose}>
      {to === 'on' && !setup && (
        <>
          <Txt>
            {t(
              'After your password, {app} will ask for a code from an app on your phone. Someone who learns your password still can’t get in.',
              { app: APP_NAME },
            )}
          </Txt>
          <Muted>{t('You need an authenticator app, such as Google Authenticator, Microsoft Authenticator or a password manager.')}</Muted>
        </>
      )}
      {to === 'off' && <Txt>{t('After this, your password alone is enough to sign in.')}</Txt>}
      {to === 'codes' && <Txt>{t('Your old recovery codes stop working.')}</Txt>}
      {setup ? (
        <>
          <Txt>{t('Add this key to your authenticator app. Then come back and type the code it shows.')}</Txt>
          <Txt selectable size={18} style={boxed}>
            {setup.secret}
          </Txt>
          <Btn
            onPress={() =>
              void Linking.openURL(setup.url).catch(() => app.say(t('No authenticator app was found. Copy the key into it by hand.')))
            }
          >
            {t('Open my authenticator app')}
          </Btn>
        </>
      ) : (
        <CurrentPassword me={me} act={act} bind={f.bind('current')} />
      )}
      {(setup || to !== 'on') && <CodeField act={act} bind={f.bind('code')} hint={setup ? undefined : t('A recovery code works too.')} />}
      <RestOfError act={act} />
      <Btn kind={to === 'off' ? 'danger' : 'primary'} busy={act.busy} onPress={() => void act.run(submit)}>
        {to === 'on' ? (setup ? t('Turn on') : t('Continue')) : to === 'off' ? t('Turn off') : t('Make new codes')}
      </Btn>
    </Sheet>
  );
}
export const CodeField = ({ act, bind, hint }: { act: Action; bind: object; hint?: string }) => (
  <Field
    label={t('Code from your authenticator app')}
    autoCapitalize="none"
    autoCorrect={false}
    autoComplete="one-time-code"
    textContentType="oneTimeCode"
    hint={hint}
    error={fieldError(act, 'code')}
    {...bind}
  />
);
/** A new password for a member. */ // MEM-6, ACC-14
export function GivePassword({
  me,
  name,
  url,
  blocked,
  onClose,
}: {
  me: Me;
  name: string;
  url: string;
  blocked: boolean;
  onClose: () => void;
}) {
  const f = useForm({ current: '' });
  const [mustChange, setMustChange] = useState(true);
  const [made, setMade] = useState<{ password: string; email: string } | null>(null);
  const act = useAction();
  return (
    <Sheet title={t('New password for {name}', { name })} onClose={onClose}>
      {blocked ? (
        <Txt>
          {t('{name} also belongs to a workspace you don’t own, or runs the server. The server admin can give them a new password.', {
            name,
          })}
        </Txt>
      ) : made ? (
        <>
          <Txt>{t('Read this to them, or write it down. It is shown only now.')}</Txt>
          <Txt selectable size={20} w={700} style={boxed}>
            {made.password}
          </Txt>
          <Muted>
            {mustChange
              ? t('They sign in with {email} and this password, and then choose their own.', { email: made.email })
              : t('They sign in with {email} and this password.', { email: made.email })}
          </Muted>
        </>
      ) : (
        <>
          <Txt>
            {t(
              'Their old password stops working, and they are signed out everywhere. They also get a message that you did this. Two-step sign-in stays as it is.',
            )}
          </Txt>
          <Check
            label={t('{name} must choose their own password at the next sign-in', { name })}
            hint={mustChange ? undefined : t('You will know their password until they change it.')}
            checked={mustChange}
            onChange={setMustChange}
          />
          <CurrentPassword me={me} act={act} bind={f.bind('current')} />
          <RestOfError act={act} />
          <Btn
            kind="primary"
            busy={act.busy}
            onPress={() => void act.run(async () => setMade(await app.net!.call('POST', url, { current: f.values.current, mustChange })))}
          >
            {t('Make a new password')}
          </Btn>
        </>
      )}
    </Sheet>
  );
}

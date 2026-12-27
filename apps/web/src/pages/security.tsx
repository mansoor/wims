import { APP_NAME, t } from '@wims/core';
import QRCode from 'qrcode';
import { useEffect, useState, type ReactNode } from 'react';
import { cache, call, useAction, type Action, type Me } from '../api';
import { Button, Check, Dialog, Field, Form, toast, useForm } from '../ui';
import { fieldError, RestOfError } from './auth';

export function CurrentPassword({ me, act, bind }: { me: Me; act: Action; bind: object }) {
  return me.hasPassword ? (
    <Field label={t('Your password')} type="password" autoComplete="current-password" error={fieldError(act, 'current')} {...bind} />
  ) : null;
}
export const CodeField = ({ act, bind, hint }: { act: Action; bind: object; hint?: string }) => (
  <Field
    label={t('Code from your authenticator app')}
    autoComplete="one-time-code"
    autoCapitalize="none"
    spellCheck={false}
    hint={hint}
    error={fieldError(act, 'code')}
    {...bind}
  />
);
const big = { fontSize: '1.25rem', padding: 16, justifySelf: 'start', whiteSpace: 'normal', overflowWrap: 'anywhere' } as const;

/** Turning two-step sign-in on or off, and new recovery codes. */ // ACC-13
export function TwoStep({ me, to, onClose }: { me: Me; to: 'on' | 'off' | 'codes'; onClose: () => void }) {
  const f = useForm({ current: '', code: '' });
  const act = useAction();
  const [setup, setSetup] = useState<{ secret: string; url: string } | null>(null);
  const [picture, setPicture] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  useEffect(() => {
    if (setup) void QRCode.toDataURL(setup.url, { margin: 2, width: 260 }).then(setPicture);
  }, [setup]);
  const close = () => (void cache.invalidateQueries(), onClose());
  if (codes) return <RecoveryCodes codes={codes} onClose={close} />;
  const title = to === 'on' ? t('Turn on two-step sign-in') : to === 'off' ? t('Turn off two-step sign-in') : t('New recovery codes');
  const submit = async () => {
    if (to === 'off') {
      await call('POST', '/me/two-step/off', f.values);
      toast(t('Two-step sign-in is off.'));
      close();
    } else if (to === 'codes') setCodes((await call<{ codes: string[] }>('POST', '/me/two-step/codes', f.values)).codes);
    else if (setup) setCodes((await call<{ codes: string[] }>('POST', '/me/two-step/confirm', { code: f.values.code })).codes);
    else setSetup(await call('POST', '/me/two-step/start', { current: f.values.current }));
  };
  return (
    <Dialog title={title} onClose={onClose}>
      <Form onSubmit={() => void act.run(submit)}>
        {to === 'on' && !setup && (
          <>
            <p>
              {t(
                'After your password, {app} will ask for a code from an app on your phone. Someone who learns your password still can’t get in.',
                { app: APP_NAME },
              )}
            </p>
            <p className="muted">
              {t('You need an authenticator app, such as Google Authenticator, Microsoft Authenticator or a password manager.')}
            </p>
          </>
        )}
        {to === 'off' && <p>{t('After this, your password alone is enough to sign in.')}</p>}
        {to === 'codes' && <p>{t('Your old recovery codes stop working.')}</p>}
        {setup ? (
          <>
            <p>{t('Scan this with your authenticator app. Then type the code it shows.')}</p>
            {picture && (
              <img src={picture} alt={t('Code for your authenticator app')} width={260} height={260} style={{ justifySelf: 'center' }} />
            )}
            <p className="muted">
              {t('Can’t scan it? Type this key into the app:')}{' '}
              <span className="code" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere' }}>
                {setup.secret}
              </span>
            </p>
          </>
        ) : (
          <CurrentPassword me={me} act={act} bind={f.bind('current')} />
        )}
        {(setup || to !== 'on') && <CodeField act={act} bind={f.bind('code')} hint={setup ? undefined : t('A recovery code works too.')} />}
        <RestOfError act={act} />
        <Button type="submit" kind={to === 'off' ? 'danger' : 'primary'} saves busy={act.busy}>
          {to === 'on' ? (setup ? t('Turn on') : t('Continue')) : to === 'off' ? t('Turn off') : t('Make new codes')}
        </Button>
      </Form>
    </Dialog>
  );
}
function RecoveryCodes({ codes, onClose }: { codes: string[]; onClose: () => void }) {
  const save = () => {
    const url = URL.createObjectURL(new Blob([`${codes.join('\n')}\n`], { type: 'text/plain' }));
    Object.assign(document.createElement('a'), { href: url, download: 'recovery-codes.txt' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <Dialog title={t('Your recovery codes')} onClose={onClose}>
      <p>
        {t(
          'If you lose your phone, one of these gets you in instead of the code. Each works once. They are shown only now, so keep them somewhere safe.',
        )}
      </p>
      <ul className="code" style={{ ...big, listStyle: 'none', margin: 0, justifySelf: 'stretch', columns: 2 }}>
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="foot">
        <Button onClick={save}>{t('Save as a file')}</Button>
        <Button kind="primary" onClick={onClose}>
          {t('I have saved them')}
        </Button>
      </div>
    </Dialog>
  );
}

/** A new password for someone else. Owners and the server admin use the same one. */ // MEM-6, ACC-14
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
  blocked?: boolean;
  onClose: () => void;
}) {
  const f = useForm({ current: '' });
  const [mustChange, setMustChange] = useState(true);
  const [made, setMade] = useState<{ password: string; email: string } | null>(null);
  const act = useAction();
  let body: ReactNode;
  if (blocked)
    body = (
      <p>
        {t('{name} also belongs to a workspace you don’t own, or runs the server. The server admin can give them a new password.', {
          name,
        })}
      </p>
    );
  else if (made)
    body = (
      <>
        <p>{t('Read this to them, or write it down. It is shown only now.')}</p>
        <p className="code" style={big}>
          {made.password}
        </p>
        <p className="muted">
          {mustChange
            ? t('They sign in with {email} and this password, and then choose their own.', { email: made.email })
            : t('They sign in with {email} and this password.', { email: made.email })}
        </p>
      </>
    );
  else
    body = (
      <Form onSubmit={() => void act.run(async () => setMade(await call('POST', url, { current: f.values.current, mustChange })))}>
        <p>
          {t(
            'Their old password stops working, and they are signed out everywhere. They also get a message that you did this. Two-step sign-in stays as it is.',
          )}
        </p>
        <Check
          label={t('{name} must choose their own password at the next sign-in', { name })}
          hint={mustChange ? undefined : t('You will know their password until they change it.')}
          checked={mustChange}
          onChange={(e) => setMustChange(e.target.checked)}
        />
        <CurrentPassword me={me} act={act} bind={f.bind('current')} />
        <RestOfError act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {t('Make a new password')}
        </Button>
      </Form>
    );
  return (
    <Dialog title={t('New password for {name}', { name })} onClose={onClose}>
      {body}
    </Dialog>
  );
}
/** For someone who lost the phone and the recovery codes. */ // ACC-13
export function TurnOffFor({ me, name, url, onClose }: { me: Me; name: string; url: string; onClose: () => void }) {
  const f = useForm({ current: '' });
  const act = useAction();
  return (
    <Dialog title={t('Turn off two-step sign-in for {name}?', { name })} onClose={onClose}>
      <p>
        {t('Do this only if you are sure it is {name} who asks. After this, their password alone is enough. They get a message about it.', {
          name,
        })}
      </p>
      <Form onSubmit={() => void act.run(async () => (await call('POST', url, f.values), onClose()))}>
        <CurrentPassword me={me} act={act} bind={f.bind('current')} />
        <RestOfError act={act} />
        <Button type="submit" kind="danger" saves busy={act.busy}>
          {t('Turn off')}
        </Button>
      </Form>
    </Dialog>
  );
}

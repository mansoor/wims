import { familyProblem, t, tn, whenInText, type AppError } from '@wims/core';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { cache, call, signOut, useAction, useGet, type Me } from '../api';
import { Page } from '../page';
import { Button, Check, Dialog, ErrorNote, Field, Form, Load, Outcome, toast, useForm } from '../ui';
import { fieldError, NewPassword, RestOfError, samePasswords } from './auth';
import { TwoStep } from './security';

type Session = { id: string; device: string; address: string; since: number; lastUsed: number; current: boolean };
/** "Chrome on Windows" from what a browser says about itself. */
export const deviceName = (ua: string) => {
  if (!/Mozilla/.test(ua)) return ua || t('Unknown device');
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /Firefox\//.test(ua)
      ? 'Firefox'
      : /Chrome\//.test(ua)
        ? 'Chrome'
        : /Safari\//.test(ua)
          ? 'Safari'
          : t('Browser');
  const system = /iPhone/.test(ua)
    ? 'iPhone'
    : /iPad/.test(ua)
      ? 'iPad'
      : /Android/.test(ua)
        ? 'Android'
        : /Windows/.test(ua)
          ? 'Windows'
          : /Mac OS/.test(ua)
            ? 'Mac'
            : /Linux/.test(ua)
              ? 'Linux'
              : '';
  return system ? t('{browser} on {system}', { browser, system }) : browser;
};

export function Account({ me: given }: { me?: Me }) {
  const q = useGet<Me>('/me', !given);
  if (given) return <AccountView me={given} />;
  return <Load q={q}>{(me) => <AccountView me={me} />}</Load>;
}
function AccountView({ me }: { me: Me }) {
  const [open, setOpen] = useState<'password' | 'email' | 'family' | 'delete' | null>(null);
  const [twoStep, setTwoStep] = useState<'on' | 'off' | 'codes' | null>(null);
  const f = useForm({ name: me.name });
  const act = useAction();
  const came = useSearchParams()[0].get('family');
  const sessions = useGet<Session[]>('/me/sessions');
  const saveMe = (m: Me) => {
    cache.setQueryData(['me'], m);
    cache.setQueryData(['/me'], m);
  };
  const pref = (key: 'loans' | 'transfers' | 'invitations' | 'comments', on: boolean) =>
    void act.run(async () => saveMe(await call<Me>('PATCH', '/me', { prefs: { [key]: on } })));
  return (
    <Page title={t('Your account')} className="narrow-page" search={false}>
      <div className="stack" style={{ gap: 24 }}>
        <section className="card pad stack">
          <Form
            onSubmit={() =>
              void act.run(async () => {
                saveMe(await call<Me>('PATCH', '/me', { name: f.values.name }));
                toast(t('Saved.'));
              })
            }
          >
            <Field label={t('Your name')} autoComplete="name" {...f.bind('name')} />
            {f.values.name !== me.name && (
              <Button type="submit" kind="primary" saves busy={act.busy}>
                {t('Save name')}
              </Button>
            )}
          </Form>
          <div className="line apart">
            <div>
              <h3>{t('Email')}</h3>
              <p>{me.email}</p>
              {me.emailOn && !me.emailVerified && (
                <p className="muted">
                  {t('Not confirmed yet.')}{' '}
                  <Button
                    kind="text"
                    onClick={() =>
                      void act.run(async () => {
                        await call('POST', '/me/verify');
                        toast(t('Sent. Check your email.'));
                      })
                    }
                  >
                    {t('Send the link again')}
                  </Button>
                </p>
              )}
            </div>
            <Button saves onClick={() => setOpen('email')}>
              {t('Change email')}
            </Button>
          </div>
          <div className="line apart">
            <h3>{t('Password')}</h3>
            <Button saves onClick={() => setOpen('password')}>
              {me.hasPassword ? t('Change password') : t('Set a password')}
            </Button>
          </div>
          {/* ACC-13 */}
          <div className="line apart">
            <div>
              <h3>{t('Two-step sign-in')}</h3>
              <p className="muted">
                {me.twoStep.on
                  ? tn(me.twoStep.codesLeft, 'On. {count} recovery code left.', 'On. {count} recovery codes left.')
                  : t('Off. Your password alone is enough to sign in.')}
              </p>
            </div>
            {me.twoStep.on ? (
              <span className="line">
                <Button saves onClick={() => setTwoStep('codes')}>
                  {t('New recovery codes')}
                </Button>
                <Button saves onClick={() => setTwoStep('off')}>
                  {t('Turn off')}
                </Button>
              </span>
            ) : (
              <Button saves onClick={() => setTwoStep('on')}>
                {t('Turn on')}
              </Button>
            )}
          </div>
          {me.family && (
            <div className="line apart">
              <div>
                <h3>{me.family.label}</h3>
                <p className="muted">
                  {me.family.connected ? t('Connected. You can sign in with it.') : t('Not connected to this account yet.')}
                </p>
              </div>
              {!me.family.connected && (
                <Button saves onClick={() => setOpen('family')}>
                  {t('Connect')}
                </Button>
              )}
            </div>
          )}
          {came && came !== 'connected' && <ErrorNote error={{ message: familyProblem(came) }} />}
          <Outcome act={act} />
        </section>
        <section>
          <div className="section-head">
            <h2>{t('Signed-in devices')}</h2>
          </div>
          <Load q={sessions}>
            {(list) => (
              <ul className="card rows">
                {list.map((x) => (
                  <li key={x.id} className="row">
                    <span className="body">
                      <b>{deviceName(x.device)}</b>
                      <small>
                        {x.current ? t('This device') : t('Last used {when}', { when: whenInText(x.lastUsed) })}
                        {x.address && ` · ${x.address}`}
                      </small>
                    </span>
                    {x.current ? (
                      <Button onClick={() => void signOut()}>{t('Sign out')}</Button>
                    ) : (
                      <Button
                        saves
                        busy={act.busy}
                        aria-label={t('Sign out {device}', { device: deviceName(x.device) })}
                        onClick={() =>
                          void act.run(async () => {
                            await call('DELETE', `/me/sessions/${x.id}`);
                            await sessions.refetch();
                          })
                        }
                      >
                        {t('Sign out')}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Load>
        </section>
        <section className="card pad stack tight">
          <h2>{t('Reminders and messages')}</h2>
          <Check label={t('Loan reminders on my phone')} checked={me.prefs.loans} onChange={(e) => pref('loans', e.target.checked)} />
          <Check
            label={t('Things arriving from another property')}
            checked={me.prefs.transfers}
            onChange={(e) => pref('transfers', e.target.checked)}
          />
          <Check label={t('Invitations')} checked={me.prefs.invitations} onChange={(e) => pref('invitations', e.target.checked)} />
          <Check label={t('Comments that name me')} checked={me.prefs.comments} onChange={(e) => pref('comments', e.target.checked)} />
        </section>
        {me.ai.names.length > 0 && (
          <section className="card pad stack tight">
            <h2>{t('Suggestions from photos')}</h2>
            <Check
              label={t('Send my photos to {names} for name suggestions', { names: me.ai.names.join(', ') })}
              checked={me.prefs.aiConsent === me.ai.consent}
              onChange={(e) =>
                void act.run(async () =>
                  saveMe(await call<Me>('PATCH', '/me', { prefs: { aiConsent: e.target.checked ? me.ai.consent : '' } })),
                )
              }
            />
          </section>
        )}
        <section className="line">
          <Button kind="danger" saves onClick={() => setOpen('delete')}>
            {t('Delete my account')}
          </Button>
        </section>
      </div>
      {twoStep && <TwoStep me={me} to={twoStep} onClose={() => setTwoStep(null)} />}
      {open === 'password' && <ChangePassword me={me} onClose={() => setOpen(null)} />}
      {open === 'email' && <ChangeEmail onDone={saveMe} onClose={() => setOpen(null)} />}
      {open === 'family' && <ConnectFamily me={me} onClose={() => setOpen(null)} />}
      {open === 'delete' && <DeleteAccount onClose={() => setOpen(null)} />}
    </Page>
  );
}
/** Leaves for the family's sign-in page, and comes back here. */ // ACC-11
function ConnectFamily({ me, onClose }: { me: Me; onClose: () => void }) {
  const f = useForm({ current: '' });
  const act = useAction();
  return (
    <Dialog title={t('Connect {name}', { name: me.family?.label ?? '' })} onClose={onClose}>
      <p className="muted">{t('You sign in there once. After that, either way opens this account.')}</p>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            const { url } = await call<{ url: string }>('POST', '/me/family', { current: f.values.current });
            window.location.assign(url);
          })
        }
      >
        {me.hasPassword && (
          <Field
            label={t('Current password')}
            type="password"
            autoComplete="current-password"
            error={fieldError(act, 'current')}
            {...f.bind('current')}
          />
        )}
        <RestOfError act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {t('Continue')}
        </Button>
      </Form>
    </Dialog>
  );
}
// ACC-3, ACC-4
function ChangePassword({ me, onClose }: { me: Me; onClose: () => void }) {
  const f = useForm({ current: '', password: '', again: '' });
  const act = useAction();
  const [sent, setSent] = useState(false);
  return (
    <Dialog title={me.hasPassword ? t('Change password') : t('Set a password')} onClose={onClose}>
      <p className="muted">{t('Your other devices will be signed out.')}</p>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            samePasswords(f.values.password, f.values.again);
            await call('POST', '/me/password', { current: f.values.current, password: f.values.password });
            toast(t('Password changed. Your other devices were signed out.'));
            onClose();
            void cache.invalidateQueries();
          })
        }
      >
        {me.hasPassword && (
          <Field
            label={t('Current password')}
            type="password"
            autoComplete="current-password"
            error={fieldError(act, 'current')}
            {...f.bind('current')}
          />
        )}
        <NewPassword bind={f.bind} act={act} label={t('New password')} />
        <RestOfError act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {me.hasPassword ? t('Change password') : t('Set a password')}
        </Button>
      </Form>
      {!me.hasPassword ? null : sent ? (
        <p role="status">{t('A link is on its way to {email}.', { email: me.email })}</p>
      ) : me.emailOn ? (
        <Button
          kind="text"
          onClick={() =>
            void act.run(async () => {
              await call('POST', '/me/reset-link');
              setSent(true);
            })
          }
        >
          {t('I forgot my current password')}
        </Button>
      ) : (
        <p className="muted">
          {t('Forgot your current password? Ask the person who runs the server for a one-time code, then')}{' '}
          <a href="/reset">{t('use it here')}</a>.
        </p>
      )}
    </Dialog>
  );
}
function ChangeEmail({ onDone, onClose }: { onDone: (m: Me) => void; onClose: () => void }) {
  const f = useForm({ email: '', current: '' });
  const act = useAction();
  return (
    <Dialog title={t('Change email')} onClose={onClose}>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            onDone(await call<Me>('POST', '/me/email', f.values));
            toast(t('Email changed.'));
            onClose();
          })
        }
      >
        <Field label={t('New email')} type="email" autoComplete="email" error={fieldError(act, 'email')} {...f.bind('email')} />
        <Field
          label={t('Current password')}
          type="password"
          autoComplete="current-password"
          error={fieldError(act, 'current')}
          {...f.bind('current')}
        />
        <RestOfError act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {t('Change email')}
        </Button>
      </Form>
    </Dialog>
  );
}
// ACC-10
function DeleteAccount({ onClose }: { onClose: () => void }) {
  const f = useForm({ current: '' });
  const act = useAction();
  const owned = (act.error as AppError | null)?.data?.workspaces as { id: string; name: string }[] | undefined;
  return (
    <Dialog title={t('Delete my account')} onClose={onClose}>
      <p>{t('This can’t be undone. Things you added stay with the family, but your name is taken off the history.')}</p>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            await call('DELETE', '/me', f.values);
            localStorage.removeItem('workspace');
            location.assign('/');
          })
        }
      >
        <Field
          label={t('Current password')}
          type="password"
          autoComplete="current-password"
          error={fieldError(act, 'current')}
          {...f.bind('current')}
        />
        <RestOfError act={act} />
        {owned && (
          <p>
            <Link to="/workspace" onClick={onClose}>
              {t('Go to workspace and members')}
            </Link>
          </p>
        )}
        <Button type="submit" kind="danger" saves busy={act.busy}>
          {t('Delete my account')}
        </Button>
      </Form>
    </Dialog>
  );
}

import { APP_NAME, APP_TAGLINE, AppError, LIMITS, roleName, t, type Role, type WorkspaceType } from '@wims/core';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { cache, call, useAction, type Action, type Me } from '../api';
import { Button, ErrorNote, Field, Form, Loading, Select, useForm } from '../ui';
import { familyProblem } from '@wims/core';
import { workspaceTypes } from './workspace';

export type ServerState = { setupDone: boolean; signupOpen: boolean; emailOn: boolean; familySignIn: string };

export function Welcome({ title, children }: { title: string; children: ReactNode }) {
  useEffect(() => {
    document.title = `${title} · ${APP_NAME}`;
  }, [title]);
  return (
    <main className="welcome">
      <div className="brand">
        <b>{APP_NAME}</b>
        <span>{APP_TAGLINE}</span>
      </div>
      <h1>{title}</h1>
      {children}
    </main>
  );
}
const refresh = () => cache.resetQueries();
export const fieldError = (act: Action, name: string) => (act.error?.data?.field === name ? act.error.message : null);
/** The error, unless it is already shown at its field. */
export const RestOfError = ({ act }: { act: Action }) => <ErrorNote error={act.error?.data?.field ? null : act.error} />;

export function NewPassword({ bind, act, label }: { bind: (k: 'password' | 'again') => object; act: Action; label?: string }) {
  return (
    <>
      <Field
        label={label ?? t('Password')}
        type="password"
        autoComplete="new-password"
        hint={t('At least {n} characters. A few unrelated words work well.', { n: LIMITS.passwordMin })}
        error={fieldError(act, 'password')}
        {...bind('password')}
      />
      <Field label={t('Password again')} type="password" autoComplete="new-password" error={fieldError(act, 'again')} {...bind('again')} />
    </>
  );
}
export const samePasswords = (a: string, b: string) => {
  if (a !== b) throw new AppError('invalid', t('The two passwords aren’t the same.'), { field: 'again' });
};

/** The first page a new server shows. */ // SRV-2
export function Setup() {
  const f = useForm({ name: '', email: '', password: '', again: '', workspace: '', type: 'house' });
  const act = useAction();
  return (
    <Welcome title={t('Set up {app}', { app: APP_NAME })}>
      <p className="muted">{t('This first account manages the server and can invite everyone else.')}</p>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            const v = f.values;
            samePasswords(v.password, v.again);
            await call('POST', '/setup', {
              name: v.name,
              email: v.email,
              password: v.password,
              ...(v.workspace.trim() ? { workspace: { name: v.workspace, type: v.type } } : {}),
            });
            await refresh();
          })
        }
      >
        <Field label={t('Your name')} autoComplete="name" error={fieldError(act, 'name')} {...f.bind('name')} />
        <Field label={t('Email')} type="email" autoComplete="username" error={fieldError(act, 'email')} {...f.bind('email')} />
        <NewPassword bind={f.bind} act={act} />
        <h2>{t('Create your first workspace')}</h2>
        <Field label={t('Name')} placeholder={t('Our house')} hint={t('You can add more properties later.')} {...f.bind('workspace')} />
        <Select label={t('Type')} {...f.bind('type')}>
          {workspaceTypes().map(([v, label]) => (
            <option key={v} value={v satisfies WorkspaceType}>
              {label}
            </option>
          ))}
        </Select>
        <RestOfError act={act} />
        <Button type="submit" kind="primary" busy={act.busy}>
          {t('Finish')}
        </Button>
      </Form>
    </Welcome>
  );
}

type Step = { code: 'second_step' | 'new_password'; ticket: string };
type Attempt = (work: () => Promise<unknown>) => Promise<void>;
/** Signing in, and what the server may ask for after that: a code, or a password of one's own. */ // ACC-13, ACC-14
function Steps({ done, start = null, children }: { done: () => unknown; start?: Step | null; children: (attempt: Attempt) => ReactNode }) {
  const [step, setStep] = useState(start);
  const attempt: Attempt = async (work) => {
    try {
      await work();
    } catch (e) {
      if (!(e instanceof AppError) || (e.code !== 'second_step' && e.code !== 'new_password')) throw e;
      return setStep({ code: e.code, ticket: String(e.data?.ticket) });
    }
    await done();
  };
  if (!step) return children(attempt);
  const Next = step.code === 'second_step' ? SecondStep : OwnPassword;
  return (
    <>
      <Next key={step.ticket} ticket={step.ticket} attempt={attempt} />
      <Button kind="text" onClick={() => setStep(null)}>
        {t('Start again')}
      </Button>
    </>
  );
}
// ACC-13
const AppCode = ({ act, name, ...p }: { act: Action; name: string } & Omit<ComponentProps<typeof Field>, 'label'>) => (
  <Field
    label={t('Code from your authenticator app')}
    autoComplete="one-time-code"
    autoCapitalize="none"
    spellCheck={false}
    autoFocus
    hint={t('Lost your phone? Type one of your recovery codes instead. If you have none, ask the server admin.')}
    error={fieldError(act, name)}
    {...p}
  />
);
function SecondStep({ ticket, attempt }: { ticket: string; attempt: Attempt }) {
  const f = useForm({ code: '' });
  const act = useAction();
  return (
    <Form onSubmit={() => void act.run(() => attempt(() => call('POST', '/auth/second', { ticket, code: f.values.code })))}>
      <AppCode act={act} name="code" {...f.bind('code')} />
      <RestOfError act={act} />
      <Button type="submit" kind="primary" busy={act.busy}>
        {t('Continue')}
      </Button>
    </Form>
  );
}
function OwnPassword({ ticket, attempt }: { ticket: string; attempt: Attempt }) {
  const f = useForm({ password: '', again: '' });
  const act = useAction();
  return (
    <Form
      onSubmit={() =>
        void act.run(async () => {
          samePasswords(f.values.password, f.values.again);
          await attempt(() => call('POST', '/auth/new-password', { ticket, password: f.values.password }));
        })
      }
    >
      <p>{t('Someone gave you this password. Choose your own now, so that only you know it.')}</p>
      <NewPassword bind={f.bind} act={act} label={t('New password')} />
      <RestOfError act={act} />
      <Button type="submit" kind="primary" busy={act.busy}>
        {t('Save and sign in')}
      </Button>
    </Form>
  );
}
// WEB-1
function SignInForm({ email = '', attempt }: { email?: string; attempt: Attempt }) {
  const f = useForm({ email, password: '' });
  const act = useAction();
  return (
    <Form onSubmit={() => void act.run(() => attempt(() => call('POST', '/auth/sign-in', f.values)))}>
      <Field label={t('Email')} type="email" autoComplete="username" autoFocus={!email} {...f.bind('email')} />
      <Field label={t('Password')} type="password" autoComplete="current-password" {...f.bind('password')} />
      <ErrorNote error={act.error} />
      <Button type="submit" kind="primary" busy={act.busy}>
        {t('Sign in')}
      </Button>
    </Form>
  );
}
export function SignIn({ state }: { state: ServerState }) {
  const failed = new URLSearchParams(location.search).get('signin-error');
  // The family's sign-in server said yes, and the code comes next.
  const [ticket] = useState(() => /^#second=([\w-]+)$/.exec(location.hash)?.[1]);
  useEffect(() => {
    if (ticket) history.replaceState(history.state, '', location.pathname);
  }, [ticket]);
  return (
    <Welcome title={t('Sign in')}>
      <Steps done={refresh} start={ticket ? { code: 'second_step', ticket } : null}>
        {(attempt) => <FirstStep state={state} failed={failed} attempt={attempt} />}
      </Steps>
    </Welcome>
  );
}
function FirstStep({ state, failed, attempt }: { state: ServerState; failed: string | null; attempt: Attempt }) {
  return (
    <>
      {failed && (
        <ErrorNote
          error={{
            message: familyProblem(failed),
          }}
        />
      )}
      <SignInForm attempt={attempt} />
      {state.familySignIn && (
        <a className="btn outline" href="/api/auth/family">
          {state.familySignIn}
        </a>
      )}
      <Link to="/forgot">{t('Forgot password?')}</Link>
      {state.signupOpen ? (
        <Link to="/sign-up">{t('Create an account')}</Link>
      ) : (
        <p className="hint">{t('No account yet? Ask someone in the family for an invitation.')}</p>
      )}
    </>
  );
}
function AccountForm({
  email,
  submit,
  button,
}: {
  email?: string;
  submit: (v: { name: string; email: string; password: string }) => Promise<unknown>;
  button: string;
}) {
  const f = useForm({ name: '', email: email ?? '', password: '', again: '' });
  const act = useAction();
  return (
    <Form
      onSubmit={() =>
        void act.run(async () => {
          const { again, ...v } = f.values;
          samePasswords(v.password, again);
          await submit(v);
        })
      }
    >
      <Field label={t('Your name')} autoComplete="name" error={fieldError(act, 'name')} {...f.bind('name')} />
      <Field
        label={t('Email')}
        type="email"
        autoComplete="username"
        readOnly={!!email}
        error={fieldError(act, 'email')}
        {...f.bind('email')}
      />
      <NewPassword bind={f.bind} act={act} />
      <RestOfError act={act} />
      <Button type="submit" kind="primary" busy={act.busy}>
        {button}
      </Button>
    </Form>
  );
}
export const SignUp = () => (
  <Welcome title={t('Create an account')}>
    <AccountForm
      button={t('Create an account')}
      submit={async (v) => {
        await call('POST', '/auth/sign-up', v);
        await refresh();
      }}
    />
    <Link to="/">{t('I have an account')}</Link>
  </Welcome>
);

// ACC-5
export function Forgot() {
  const f = useForm({ email: '' });
  const act = useAction();
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState(false);
  if (code) return <Reset withCode email={f.values.email} />;
  return (
    <Welcome title={t('Forgot password')}>
      {sent ? (
        <p role="status">
          {t('If that address has an account, a link is on its way. It works for {n} minutes.', { n: LIMITS.resetMinutes })}
        </p>
      ) : (
        <Form
          onSubmit={() =>
            void act.run(async () => {
              await call('POST', '/auth/forgot', f.values);
              setSent(true);
            })
          }
        >
          <Field label={t('Email')} type="email" autoComplete="username" autoFocus {...f.bind('email')} />
          <ErrorNote error={act.error} />
          <Button type="submit" kind="primary" busy={act.busy}>
            {t('Send me a link')}
          </Button>
        </Form>
      )}
      <p className="muted">{t('No email? The person who runs your server can give you a one-time code.')}</p>
      <Button onClick={() => setCode(true)}>{t('I have a one-time code')}</Button>
      <Link to="/">{t('Back to sign in')}</Link>
    </Welcome>
  );
}
const hashToken = () => location.hash.slice(1);
// ACC-6
export function Reset({ withCode, email = '' }: { withCode?: boolean; email?: string }) {
  const [token] = useState(hashToken);
  const byCode = withCode || !token;
  const f = useForm({ email, code: '', password: '', again: '', second: '' });
  const act = useAction();
  const [second, setSecond] = useState(false);
  const [done, setDone] = useState(false);
  if (done)
    return (
      <Welcome title={t('Password changed')}>
        <p>{t('Every device was signed out. Sign in with your new password.')}</p>
        {second && (
          <p>{t('Signing in needs a new code. If your authenticator app still shows the one you just used, wait for the next.')}</p>
        )}
        <a className="btn primary" href="/">
          {t('Sign in')}
        </a>
      </Welcome>
    );
  return (
    <Welcome title={byCode ? t('Use a one-time code') : t('Choose a new password')}>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            const v = f.values;
            samePasswords(v.password, v.again);
            try {
              await call('POST', '/auth/reset', {
                token: byCode ? v.code.trim() : token,
                password: v.password,
                ...(byCode ? { email: v.email } : {}),
                ...(second ? { second: v.second } : {}),
              });
            } catch (e) {
              // ACC-13: the code field appears for people with two-step sign-in.
              if (!second && e instanceof AppError && e.code === 'second_step') return setSecond(true);
              throw e;
            }
            setDone(true);
          })
        }
      >
        {byCode && (
          <>
            <Field label={t('Email')} type="email" autoComplete="username" {...f.bind('email')} />
            <Field label={t('Code')} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} {...f.bind('code')} />
          </>
        )}
        <NewPassword bind={f.bind} act={act} label={t('New password')} />
        {second && <AppCode act={act} name="second" {...f.bind('second')} />}
        <RestOfError act={act} />
        <Button type="submit" kind="primary" busy={act.busy}>
          {t('Change password')}
        </Button>
      </Form>
    </Welcome>
  );
}
export function ConfirmEmail() {
  const act = useAction();
  const [done, setDone] = useState(false);
  return (
    <Welcome title={t('Confirm your email')}>
      {done ? (
        <p role="status">{t('Thank you. Your email address is confirmed.')}</p>
      ) : (
        <Button
          kind="primary"
          busy={act.busy}
          onClick={() =>
            void act.run(async () => {
              await call('POST', '/auth/verify', { token: hashToken() });
              setDone(true);
            })
          }
        >
          {t('Confirm')}
        </Button>
      )}
      <ErrorNote error={act.error} />
      <a href="/">{t('Go to {app}', { app: APP_NAME })}</a>
    </Welcome>
  );
}

type Invite = { email: string; from: string; workspaces: { workspaceId: string; role: Role; name: string }[]; hasAccount: boolean };
// MEM-1, ACC-1
export function Join({ me }: { me: Me | null; state: ServerState }) {
  const [token] = useState(hashToken);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [signIn, setSignIn] = useState(false);
  const act = useAction();
  const navigate = useNavigate();
  useEffect(() => {
    call<Invite>('POST', '/invitations/look', { token }).then((i) => (setInvite(i), setSignIn(i.hasAccount)), setError);
  }, [token]);
  const enter = async (r: { workspaceId: string | null }) => {
    if (r.workspaceId) localStorage.setItem('workspace', r.workspaceId);
    void navigate('/', { replace: true });
    await refresh();
  };
  const accept = async () => enter(await call('POST', '/invitations/accept', { token }));
  if (error)
    return (
      <Welcome title={t('This invitation doesn’t work')}>
        <ErrorNote error={error} />
        <a href="/">{t('Go to {app}', { app: APP_NAME })}</a>
      </Welcome>
    );
  if (!invite)
    return (
      <Welcome title={t('Invitation')}>
        <Loading />
      </Welcome>
    );
  return (
    <Welcome title={t('{name} invited you', { name: invite.from })}>
      <ul className="card rows">
        {invite.workspaces.map((w) => (
          <li key={w.workspaceId} className="row">
            <span className="body">
              <b>{w.name}</b>
              <small>{t('You join as {role}', { role: roleName(w.role) })}</small>
            </span>
          </li>
        ))}
      </ul>
      {me ? (
        <>
          <p>{t('You are signed in as {name}.', { name: me.name })}</p>
          <Button kind="primary" busy={act.busy} onClick={() => void act.run(accept)}>
            {t('Join')}
          </Button>
        </>
      ) : signIn ? (
        <>
          <Steps done={accept}>{(attempt) => <SignInForm email={invite.email} attempt={attempt} />}</Steps>
          <Button kind="text" onClick={() => setSignIn(false)}>
            {t('Create a new account instead')}
          </Button>
        </>
      ) : (
        <>
          <AccountForm
            email={invite.email}
            button={t('Create account and join')}
            submit={async (account) => enter(await call('POST', '/invitations/accept', { token, account }))}
          />
          <Button kind="text" onClick={() => setSignIn(true)}>
            {t('I have an account')}
          </Button>
        </>
      )}
      <ErrorNote error={act.error} />
    </Welcome>
  );
}

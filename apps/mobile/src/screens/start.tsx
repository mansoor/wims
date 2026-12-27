import {
  API_LEVEL,
  APP_NAME,
  APP_TAGLINE,
  AppError,
  LIMITS,
  checkServer,
  familyProblem,
  cleanAddress,
  colors,
  isLocalAddress,
  readConnectCode,
  roleName,
  t,
  tn,
  type Addresses,
  type Role,
} from '@wims/core';
import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { ActivityIndicator, Linking, Platform, View } from 'react-native';
import { familySession } from '../platform/family';
import { newId } from '../ids';
import { request } from '../net';
import { Scanner } from '../scanner';
import { app, useAction, useApp, useRead, type Action, type Me, type Server } from '../state';
import { Btn, ErrorNote, Field, Muted, Note, Row, Rows, Screen, Txt, useForm } from '../ui';
import { SpaceForm } from './workspace';

type Entered = { token: string; me: Me; workspaceId?: string | null };
type View_ = { name: 'server' | 'sign-in' | 'sign-up' | 'forgot' | 'code' | 'link' } | { name: 'join'; token: string };

/** Shows the app only when there is a server, an account and a workspace. */
export function Gate({ children }: { children: ReactNode }) {
  const a = useApp();
  const spaces = useRead('workspace.list', {}).data?.workspaces;
  const [view, setView] = useState<View_>({ name: 'sign-in' });
  if (a.problem === 'version')
    return (
      <Welcome title={t('Time to update')}>
        <Txt>{a.problemText}</Txt>
        <Btn kind="primary" busy={a.syncing} onPress={() => void a.sync()}>
          {t('Try again')}
        </Btn>
      </Welcome>
    );
  if (!a.server) return view.name === 'link' ? <PasteLink go={setView} /> : <AskServer go={setView} />;
  if (!a.me || (a.signedOut && view.name !== 'server')) {
    const p = { go: setView, server: a.server };
    if (view.name === 'join') return <Join {...p} token={view.token} />;
    if (view.name === 'link') return <PasteLink go={setView} />;
    if (view.name === 'sign-up') return <SignUp {...p} />;
    if (view.name === 'forgot') return <Forgot {...p} />;
    if (view.name === 'code') return <OneTimeCode {...p} />;
    return <SignIn {...p} />;
  }
  if (!spaces?.length) return <NoWorkspace />;
  return children;
}
export const Welcome = ({ title, children, big }: { title: string; children: ReactNode; big?: boolean }) => (
  <Screen
    title={title}
    back={false}
    above={
      big && (
        <View style={{ gap: 2, marginBottom: 6 }}>
          <Txt size={22} w={800} color={colors.primary}>
            {APP_NAME}
          </Txt>
          <Muted>{APP_TAGLINE}</Muted>
        </View>
      )
    }
  >
    {children}
  </Screen>
);
type Go = { go: (v: View_) => void };

/** Asks a server who it is, at the first address that answers. */ // SRV-3, NET-4
export async function connect(a: Addresses): Promise<{ server: Server; setupDone: boolean }> {
  let problem: unknown = null;
  for (const address of [a.home, a.public].filter(Boolean)) {
    try {
      const info = await checkServer(address, { fetch, nonce: newId(), timeoutMs: 20_000 });
      if (info.minApi > API_LEVEL) throw new AppError('version', t('This app is too old for that server. Please update the app.'));
      return { server: { addresses: a, key: info.publicKey, id: info.serverId, typed: address }, setupDone: info.setupDone };
    } catch (e) {
      problem = e;
    }
  }
  throw problem ?? new AppError('invalid', t('Type the server’s address first.'));
}
/** An address inside the home network goes in the home slot, any other in the public one. */
export const asAddresses = (typed: string): Addresses => {
  const address = cleanAddress(typed);
  const inside =
    isLocalAddress(address) || /^https?:\/\/(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|\.(local|lan|home\.arpa)(:|$)/.test(address);
  return inside ? { home: address, public: '' } : { home: '', public: address };
};
function AskServer({ go }: Go) {
  const f = useForm({ address: '' });
  const act = useAction();
  const [scan, setScan] = useState(false);
  const [empty, setEmpty] = useState(false);
  const use = (a: Addresses) =>
    void act.run(async () => {
      const r = await connect(a);
      if (!r.setupDone) return setEmpty(true);
      go({ name: 'sign-in' });
      app.setServer(r.server);
    });
  return (
    <Welcome big title={t('Where is your {app} server?', { app: APP_NAME })}>
      <Field
        label={t('Server address')}
        placeholder="https://"
        hint={t('Ask the person who runs it, or look in the web app under “Connect a phone”.')}
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        onSubmitEditing={(e) => use(asAddresses(e.nativeEvent.text))}
        {...f.bind('address')}
      />
      <ErrorNote error={act.error} />
      {empty && <Note>{t('That server is new. Open its address in a browser first to create the first account.')}</Note>}
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() => void act.run(async () => cleanAddress(f.values.address)).then((ok) => ok && use(asAddresses(f.values.address)))}
      >
        {t('Connect')}
      </Btn>
      <Btn icon="qr" onPress={() => setScan(true)}>
        {t('Scan the code instead')}
      </Btn>
      <Btn kind="text" onPress={() => go({ name: 'link' })}>
        {t('I have an invitation link')}
      </Btn>
      <LocalNetwork failed={act.error?.code === 'offline'} />
      {scan && (
        <Scanner
          title={t('Scan the server’s code')}
          hint={t('In the web app, open your workspace and choose “Connect a phone”.')}
          onClose={() => setScan(false)}
          onCode={(text) => {
            const a = readConnectCode(text);
            if (!a) return t('That isn’t a server code.');
            setScan(false);
            use(a);
          }}
        />
      )}
    </Welcome>
  );
}
/** Why the iPhone asks about the local network, and what to do after "Don't Allow". */ // NET-9
export const LocalNetwork = ({ failed }: { failed?: boolean }) =>
  Platform.OS === 'android' ? null : (
    <Note>
      <Txt size={15}>
        {t(
          'Your iPhone may ask to find devices on your local network. {app} needs that to reach your own server at home, and looks for nothing else.',
          { app: APP_NAME },
        )}
      </Txt>
      {failed && (
        <>
          <Txt size={15}>
            {t('If you said no: open Settings, then Privacy & Security, then Local Network, and turn {app} on.', { app: APP_NAME })}
          </Txt>
          <Btn small onPress={() => void Linking.openSettings()}>
            {t('Open settings')}
          </Btn>
        </>
      )}
    </Note>
  );

/** An invitation link holds the server's address and the invitation. */ // MEM-1
export function readInvite(text: string): { address: string; token: string } | null {
  const m = /^(https?:\/\/[^/\s]+)\/join#([\w.-]+)$/i.exec(text.trim());
  return m ? { address: cleanAddress(m[1]!), token: m[2]! } : null;
}
function PasteLink({ go }: Go) {
  const f = useForm({ link: '' });
  const act = useAction();
  return (
    <Welcome title={t('Use an invitation')}>
      <Field
        label={t('Invitation link')}
        autoCapitalize="none"
        autoCorrect={false}
        multiline
        hint={t('Copy the whole link from the message, then paste it here.')}
        {...f.bind('link')}
      />
      <ErrorNote error={act.error} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(async () => {
            const i = readInvite(f.values.link);
            if (!i) throw new AppError('invalid', t('That isn’t an invitation link.'));
            const r = await connect(asAddresses(i.address));
            go({ name: 'join', token: i.token });
            app.setServer(r.server);
          })
        }
      >
        {t('Continue')}
      </Btn>
      <Btn kind="text" onPress={() => go({ name: 'sign-in' })}>
        {t('Back')}
      </Btn>
    </Welcome>
  );
}

// --- Accounts ---
type P = Go & { server: Server };
/** Checks that this is still the same server, then sends. Nothing private goes to a server that can't prove it. */ // NET-4
async function reach(server: Server): Promise<string> {
  const tried = [...new Set([server.addresses.home, server.addresses.public, server.typed])].filter(Boolean);
  let problem: unknown = null;
  for (const address of tried) {
    try {
      await checkServer(address, { fetch, nonce: newId(), knownKey: server.key, timeoutMs: 5000 });
    } catch (e) {
      problem = e;
      continue;
    }
    return address;
  }
  throw problem;
}
export const send = async <T,>(server: Server, method: string, path: string, body?: unknown): Promise<T> =>
  request<T>(await reach(server), method, path, body);
/** Signs in on the family's own server, in the phone's browser. */ // ACC-11
async function familySignIn(server: Server): Promise<Entered | null> {
  const at = await reach(server);
  const back = await familySession(`${at}/api/auth/family`);
  if (!back) return null;
  if (!back.code) throw new AppError('unauthorized', familyProblem(back.error));
  return request<Entered>(at, 'POST', '/auth/family/token', { code: back.code, verifier: back.verifier });
}
export const fieldError = (act: Action, name: string) => (act.error?.data?.field === name ? act.error.message : null);
export const RestOfError = ({ act }: { act: Action }) => <ErrorNote error={act.error?.data?.field ? null : act.error} />;
const enter = async (r: Entered) => {
  await app.signedIn(r);
  if (r.workspaceId) app.switchTo(r.workspaceId);
};
const emailProps = {
  keyboardType: 'email-address',
  autoCapitalize: 'none',
  autoCorrect: false,
  autoComplete: 'email',
  textContentType: 'username',
} as const;
export const passwordProps = {
  secureTextEntry: true,
  autoCapitalize: 'none',
  autoComplete: 'current-password',
  textContentType: 'password',
} as const;

type Step = { code: 'second_step' | 'new_password'; ticket: string };
type Attempt = (work: () => Promise<Entered | null>) => Promise<void>;
/** Signing in, and what the server may ask for after that: a code, or a password of one's own. */ // ACC-13, ACC-14
function Steps(p: { server: Server; then: (r: Entered) => Promise<unknown>; children: (attempt: Attempt) => ReactNode }) {
  const [step, setStep] = useState<Step | null>(null);
  const attempt: Attempt = async (work) => {
    let r: Entered | null;
    try {
      r = await work();
    } catch (e) {
      if (!(e instanceof AppError) || (e.code !== 'second_step' && e.code !== 'new_password')) throw e;
      return setStep({ code: e.code, ticket: String(e.data?.ticket) });
    }
    if (r) await p.then(r);
  };
  if (!step) return p.children(attempt);
  const Next = step.code === 'second_step' ? SecondStep : OwnPassword;
  return (
    <>
      <Next key={step.ticket} server={p.server} ticket={step.ticket} attempt={attempt} />
      <Btn kind="text" onPress={() => setStep(null)}>
        {t('Start again')}
      </Btn>
    </>
  );
}
type StepProps = { server: Server; ticket: string; attempt: Attempt };
// ACC-13
const AppCode = ({ act, name, ...p }: { act: Action; name: string } & Omit<ComponentProps<typeof Field>, 'label'>) => (
  <Field
    label={t('Code from your authenticator app')}
    autoCapitalize="none"
    autoCorrect={false}
    autoComplete="one-time-code"
    textContentType="oneTimeCode"
    hint={t('Lost your phone? Type one of your recovery codes instead. If you have none, ask the server admin.')}
    error={fieldError(act, name)}
    {...p}
  />
);
function SecondStep({ server, ticket, attempt }: StepProps) {
  const f = useForm({ code: '' });
  const act = useAction();
  const go = (code = f.values.code) => void act.run(() => attempt(() => send<Entered>(server, 'POST', '/auth/second', { ticket, code })));
  return (
    <>
      <AppCode act={act} name="code" onSubmitEditing={(e) => go(e.nativeEvent.text)} {...f.bind('code')} />
      <RestOfError act={act} />
      <Btn kind="primary" busy={act.busy} onPress={() => go()}>
        {t('Continue')}
      </Btn>
    </>
  );
}
function OwnPassword({ server, ticket, attempt }: StepProps) {
  const f = useForm({ password: '', again: '' });
  const act = useAction();
  return (
    <>
      <Txt>{t('Someone gave you this password. Choose your own now, so that only you know it.')}</Txt>
      <NewPassword bind={f.bind} act={act} label={t('New password')} />
      <RestOfError act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(async () => {
            samePasswords(f.values.password, f.values.again);
            await attempt(() => send<Entered>(server, 'POST', '/auth/new-password', { ticket, password: f.values.password }));
          })
        }
      >
        {t('Save and sign in')}
      </Btn>
    </>
  );
}
function SignInForm({ server, email, attempt }: { server: Server; email: string; attempt: Attempt }) {
  const f = useForm({ email, password: '' });
  const act = useAction();
  const go = (typed = f.values) => void act.run(() => attempt(() => send<Entered>(server, 'POST', '/auth/sign-in', typed)));
  return (
    <>
      <Field label={t('Email')} {...emailProps} {...f.bind('email')} />
      <Field
        label={t('Password')}
        {...passwordProps}
        // On a slow phone the last letters may not be in f.values yet.
        onSubmitEditing={(e) => go({ ...f.values, password: e.nativeEvent.text })}
        {...f.bind('password')}
      />
      <ErrorNote error={act.error} />
      <Btn testID="sign-in" kind="primary" busy={act.busy} onPress={() => go()}>
        {t('Sign in')}
      </Btn>
    </>
  );
}
type State = { signupOpen: boolean; emailOn: boolean; familySignIn: string };
function SignIn({ go, server }: P) {
  const a = useApp();
  const [state, setState] = useState<State | null>(null);
  useEffect(() => {
    void send<State>(server, 'GET', '/state').then(setState, () => undefined);
  }, [server]);
  const waiting = a.store?.waiting() ?? 0;
  const family = useAction();
  return (
    <Welcome big title={t('Sign in')}>
      {a.signedOut && a.me && (
        <Note>
          {waiting > 0
            ? tn(
                waiting,
                'You were signed out. Sign in again as {email} to send the change that is waiting.',
                'You were signed out. Sign in again as {email} to send the {count} changes that are waiting.',
                { email: a.me.email },
              )
            : t('You were signed out. Please sign in again.')}
        </Note>
      )}
      <Steps server={server} then={enter}>
        {(attempt) => (
          <>
            <SignInForm server={server} email={a.me?.email ?? ''} attempt={attempt} />
            {state?.familySignIn ? (
              <>
                <ErrorNote error={family.error} />
                <Btn busy={family.busy} onPress={() => void family.run(() => attempt(() => familySignIn(server)))}>
                  {state.familySignIn}
                </Btn>
              </>
            ) : null}
            <Btn kind="text" onPress={() => go({ name: 'forgot' })}>
              {t('Forgot password?')}
            </Btn>
            <Btn kind="text" onPress={() => go({ name: 'link' })}>
              {t('I have an invitation link')}
            </Btn>
            {state?.signupOpen ? (
              <Btn kind="text" onPress={() => go({ name: 'sign-up' })}>
                {t('Create an account')}
              </Btn>
            ) : (
              <Muted center>{t('No account yet? Ask someone in the family for an invitation.')}</Muted>
            )}
          </>
        )}
      </Steps>
      {!a.me && (
        <>
          <Muted center>{t('Server: {address}', { address: server.typed })}</Muted>
          <Btn kind="text" onPress={() => app.setServer(null)}>
            {t('Use a different server')}
          </Btn>
        </>
      )}
    </Welcome>
  );
}
export const samePasswords = (a: string, b: string) => {
  if (a !== b) throw new AppError('invalid', t('The two passwords aren’t the same.'), { field: 'again' });
};
export function NewPassword({ bind, act, label }: { bind: (k: 'password' | 'again') => object; act: Action; label?: string }) {
  const p = { secureTextEntry: true, autoCapitalize: 'none', autoComplete: 'new-password', textContentType: 'newPassword' } as const;
  return (
    <>
      <Field
        label={label ?? t('Password')}
        hint={t('At least {n} characters. A few unrelated words work well.', { n: LIMITS.passwordMin })}
        error={fieldError(act, 'password')}
        {...p}
        {...bind('password')}
      />
      <Field label={t('Password again')} error={fieldError(act, 'again')} {...p} {...bind('again')} />
    </>
  );
}
function AccountForm({
  email = '',
  button,
  submit,
}: {
  email?: string;
  button: string;
  submit: (v: { name: string; email: string; password: string }) => Promise<unknown>;
}) {
  const f = useForm({ name: '', email, password: '', again: '' });
  const act = useAction();
  return (
    <>
      <Field label={t('Your name')} autoComplete="name" error={fieldError(act, 'name')} {...f.bind('name')} />
      <Field label={t('Email')} editable={!email} error={fieldError(act, 'email')} {...emailProps} {...f.bind('email')} />
      <NewPassword bind={f.bind} act={act} />
      <RestOfError act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(async () => {
            const { again, ...v } = f.values;
            samePasswords(v.password, again);
            await submit(v);
          })
        }
      >
        {button}
      </Btn>
    </>
  );
}
const BackToSignIn = ({ go }: Go) => (
  <Btn kind="text" onPress={() => go({ name: 'sign-in' })}>
    {t('Back to sign in')}
  </Btn>
);
const SignUp = ({ go, server }: P) => (
  <Welcome title={t('Create an account')}>
    <AccountForm button={t('Create an account')} submit={async (v) => enter(await send<Entered>(server, 'POST', '/auth/sign-up', v))} />
    <BackToSignIn go={go} />
  </Welcome>
);
// ACC-5
function Forgot({ go, server }: P) {
  const f = useForm({ email: app.me?.email ?? '' });
  const act = useAction();
  const [sent, setSent] = useState(false);
  return (
    <Welcome title={t('Forgot password')}>
      {sent ? (
        <Note>{t('If that address has an account, a link is on its way. It works for {n} minutes.', { n: LIMITS.resetMinutes })}</Note>
      ) : (
        <>
          <Field label={t('Email')} {...emailProps} {...f.bind('email')} />
          <ErrorNote error={act.error} />
          <Btn
            kind="primary"
            busy={act.busy}
            onPress={() => void act.run(async () => (await send(server, 'POST', '/auth/forgot', f.values), setSent(true)))}
          >
            {t('Send me a link')}
          </Btn>
        </>
      )}
      <Muted>{t('No email? The person who runs your server can give you a one-time code.')}</Muted>
      <Btn onPress={() => go({ name: 'code' })}>{t('I have a one-time code')}</Btn>
      <BackToSignIn go={go} />
    </Welcome>
  );
}
// ACC-5, ACC-6
function OneTimeCode({ go, server }: P) {
  const f = useForm({ email: app.me?.email ?? '', code: '', password: '', again: '', second: '' });
  const act = useAction();
  const [second, setSecond] = useState(false);
  const [done, setDone] = useState(false);
  if (done)
    return (
      <Welcome title={t('Password changed')}>
        <Txt>{t('Every device was signed out. Sign in with your new password.')}</Txt>
        {second && (
          <Txt>{t('Signing in needs a new code. If your authenticator app still shows the one you just used, wait for the next.')}</Txt>
        )}
        <Btn kind="primary" onPress={() => go({ name: 'sign-in' })}>
          {t('Sign in')}
        </Btn>
      </Welcome>
    );
  return (
    <Welcome title={t('Use a one-time code')}>
      <Field label={t('Email')} {...emailProps} {...f.bind('email')} />
      <Field label={t('Code')} autoCapitalize="none" autoCorrect={false} autoComplete="one-time-code" {...f.bind('code')} />
      <NewPassword bind={f.bind} act={act} label={t('New password')} />
      {second && <AppCode act={act} name="second" {...f.bind('second')} />}
      <RestOfError act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(async () => {
            const v = f.values;
            samePasswords(v.password, v.again);
            try {
              await send(server, 'POST', '/auth/reset', {
                email: v.email,
                token: v.code.trim(),
                password: v.password,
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
        {t('Change password')}
      </Btn>
      <BackToSignIn go={go} />
    </Welcome>
  );
}
type Invite = { email: string; from: string; workspaces: { workspaceId: string; role: Role; name: string }[]; hasAccount: boolean };
// MEM-1, ACC-1
function Join({ go, server, token }: P & { token: string }) {
  const [invite, setInvite] = useState<Invite | null>(null);
  const [error, setError] = useState<AppError | null>(null);
  const [signIn, setSignIn] = useState(false);
  useEffect(() => {
    send<Invite>(server, 'POST', '/invitations/look', { token }).then((i) => (setInvite(i), setSignIn(i.hasAccount)), setError);
  }, [server, token]);
  if (error)
    return (
      <Welcome title={t('This invitation doesn’t work')}>
        <ErrorNote error={error} />
        <BackToSignIn go={go} />
      </Welcome>
    );
  if (!invite) return <Welcome title={t('Invitation')}>{<ActivityIndicator color={colors.primary} />}</Welcome>;
  return (
    <Welcome title={t('{name} invited you', { name: invite.from })}>
      <Rows>
        {invite.workspaces.map((w) => (
          <Row key={w.workspaceId} title={w.name} lines={t('You join as {role}', { role: roleName(w.role) })} />
        ))}
      </Rows>
      {signIn ? (
        <Steps
          server={server}
          then={async (r) => {
            await app.signedIn(r);
            const j = await app.net!.call<{ workspaceId: string | null }>('POST', '/invitations/accept', { token });
            await app.sync();
            if (j.workspaceId) app.switchTo(j.workspaceId);
          }}
        >
          {(attempt) => <SignInForm server={server} email={invite.email} attempt={attempt} />}
        </Steps>
      ) : (
        <AccountForm
          email={invite.email}
          button={t('Create account and join')}
          submit={async (account) => enter(await send<Entered>(server, 'POST', '/invitations/accept', { token, account }))}
        />
      )}
      <Btn kind="text" onPress={() => setSignIn(!signIn)}>
        {signIn ? t('Create a new account instead') : t('I have an account')}
      </Btn>
    </Welcome>
  );
}
function NoWorkspace() {
  const a = useApp();
  if (!a.lastSync)
    return (
      <Welcome title={a.problem ? t('Can’t load your things yet') : t('Getting your things…')}>
        {a.problem ? (
          <>
            <ErrorNote error={{ message: a.problemText }} />
            <Btn kind="primary" busy={a.syncing} onPress={() => void a.sync()}>
              {t('Try again')}
            </Btn>
          </>
        ) : (
          <ActivityIndicator color={colors.primary} />
        )}
      </Welcome>
    );
  return (
    <Welcome title={t('Create your first workspace')}>
      <Txt>
        {t('A workspace is one property, such as your house. If someone else already made it, ask them to invite {email}.', {
          email: a.me!.email,
        })}
      </Txt>
      <SpaceForm onDone={(id) => app.switchTo(id)} />
      <Btn kind="text" busy={a.syncing} onPress={() => void a.sync()}>
        {t('Look again')}
      </Btn>
      <Btn kind="text" onPress={() => void a.signOut()}>
        {t('Sign out')}
      </Btn>
    </Welcome>
  );
}

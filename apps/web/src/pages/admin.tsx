import { APP_NAME, connectCode, dayText, t, timeText, whenInText, whenText, type Addresses } from '@wims/core';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { cache, call, useAction, useGet } from '../api';
import { Page } from '../page';
import { useSpace } from '../space';
import { Button, Check, Choice, Dialog, ErrorNote, Field, Form, Icon, Load, Outcome, Select, toast, useForm } from '../ui';
import { GivePassword, TurnOffFor } from './security';

type Provider = 'none' | 'anthropic' | 'google' | 'openai' | 'compatible' | 'fake';
type AiChoice = { provider: Provider; model: string; address: string };
type Settings = {
  addresses: Addresses;
  signupOpen: boolean;
  smtp: { host: string; port: number; secure: boolean; user: string; from: string };
  ai: { rooms: AiChoice; items: AiChoice | null; monthlyLimit: number };
  oidc: { issuer: string; clientId: string; label: string };
  historyMonths: number;
  backups: { on: boolean };
  secrets: Record<string, boolean>;
  lastBackup: number | null;
  emailOn: boolean;
  fakeAllowed: boolean;
  aiUsed: number;
};
type Tested = { ok: boolean; message: string };
const SETTINGS = '/admin/settings';

// WEB-4
export default function Admin() {
  const q = useGet<Settings>(SETTINGS);
  return <Load q={q}>{(s) => <AdminForm settings={s} />}</Load>;
}
const Result = ({ r }: { r: Tested | null }) =>
  r && (
    <p role="status" className={r.ok ? 'status tone-good line' : 'status tone-alert line'} style={{ fontSize: '1rem' }}>
      <Icon name={r.ok ? 'check' : 'alert'} />
      <span className="grow">{r.message}</span>
    </p>
  );
const providers = (fake: boolean): { value: Provider; label: string }[] => [
  { value: 'anthropic', label: 'Anthropic' },
  { value: 'google', label: 'Google' },
  { value: 'openai', label: 'OpenAI' },
  { value: 'compatible', label: t('Local or other') },
  { value: 'none', label: t('None') },
  ...(fake ? [{ value: 'fake' as const, label: t('Test pictures') }] : []),
];
const goesTo = (c: AiChoice) =>
  c.provider === 'none'
    ? t('Nothing is sent anywhere. Everyone types names by hand.')
    : c.provider === 'fake'
      ? t('Nothing is sent anywhere. The answers are made up.')
      : c.provider === 'compatible'
        ? t('Photos go to the server address above.')
        : t('Photos go to {name}.', { name: { anthropic: 'Anthropic', google: 'Google', openai: 'OpenAI' }[c.provider] });

function AiFields({
  value,
  onChange,
  keySaved,
  keyText,
  onKey,
  fake,
  label,
}: {
  label: string;
  value: AiChoice;
  onChange: (c: AiChoice) => void;
  keySaved: boolean;
  keyText: string;
  onKey: (v: string) => void;
  fake: boolean;
}) {
  return (
    <>
      <Choice
        label={label}
        value={value.provider}
        options={providers(fake)}
        onChange={(provider) => onChange({ provider, model: '', address: '' })}
      />
      {value.provider !== 'none' && value.provider !== 'fake' && (
        <>
          <div className="cols fold">
            {value.provider === 'compatible' && (
              <Field
                label={t('Server address')}
                placeholder="http://192.168.1.20:11434/v1"
                value={value.address}
                onChange={(e) => onChange({ ...value, address: e.target.value })}
              />
            )}
            <Field
              label={t('Model name')}
              value={value.model}
              onChange={(e) => onChange({ ...value, model: e.target.value })}
              hint={value.provider === 'compatible' ? undefined : t('It must be able to read pictures.')}
            />
          </div>
          <Field
            label={value.provider === 'compatible' ? t('Key (if it needs one)') : t('Key')}
            type="password"
            autoComplete="off"
            placeholder={keySaved ? t('Saved. Type a new one to replace it.') : ''}
            value={keyText}
            onChange={(e) => onKey(e.target.value)}
          />
        </>
      )}
    </>
  );
}

function AdminForm({ settings: s }: { settings: Settings }) {
  const f = useForm({ home: s.addresses.home, public: s.addresses.public, limit: String(s.ai.monthlyLimit) });
  const [rooms, setRooms] = useState(s.ai.rooms);
  const [items, setItems] = useState(s.ai.items);
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [tested, setTested] = useState<Tested | null>(null);
  const [aiTested, setAiTested] = useState<Tested | null>(null);
  const [open, setOpen] = useState<'email' | 'code' | 'restore' | 'oidc' | 'phone' | null>(null);
  const act = useAction();
  const test = useAction();
  const ai = useAction();
  const backup = useAction();
  const saved = (next: Settings) => {
    cache.setQueryData([SETTINGS], next);
    void cache.invalidateQueries({ queryKey: ['me'] });
    void cache.invalidateQueries({ queryKey: ['state'] });
  };
  const patch = async (body: object) => {
    const next = await call<Settings>('PATCH', SETTINGS, body);
    saved(next);
    return next;
  };
  const save = async () => {
    const secrets = Object.fromEntries(Object.entries(keys).filter(([, v]) => v));
    const next = await patch({
      addresses: { home: f.values.home, public: f.values.public },
      ai: { rooms, items, monthlyLimit: Math.max(0, Math.round(Number(f.values.limit) || 0)) },
      ...(Object.keys(secrets).length ? { secrets } : {}),
    });
    setKeys({});
    // The server tidies what was typed.
    f.set({ home: next.addresses.home, public: next.addresses.public, limit: String(next.ai.monthlyLimit) });
    setRooms(next.ai.rooms);
    setItems(next.ai.items);
  };
  return (
    <Page
      title={t('Server settings')}
      sub={t('Only you, the server admin, can see this page')}
      search={false}
      actions={
        <Button
          kind="primary"
          saves
          busy={act.busy}
          onClick={() =>
            void act.run(async () => {
              await save();
              toast(t('Saved.'));
            })
          }
        >
          {t('Save changes')}
        </Button>
      }
    >
      <div className="stack" style={{ gap: 20 }}>
        <Outcome act={act} />
        {/* NET-1 */}
        <section className="card pad settings-card">
          <div>
            <h2>{t('Addresses')}</h2>
            <p className="muted">{t('Phones try the home address first, then the public one.')}</p>
          </div>
          <div className="form">
            <div className="cols fold">
              <Field
                label={t('Home address')}
                placeholder="https://wims.home.example.com"
                hint={t('Used on your home Wi-Fi')}
                {...f.bind('home')}
              />
              <Field
                label={t('Public address')}
                placeholder="https://wims.example.com"
                hint={t('Leave empty to keep {app} at home only', { app: APP_NAME })}
                {...f.bind('public')}
              />
            </div>
            <div className="line">
              <Button
                saves
                busy={test.busy}
                disabled={!f.values.home && !f.values.public}
                onClick={() =>
                  void test.run(async () => {
                    const both: [string, string][] = [
                      [t('Home'), f.values.home],
                      [t('Public'), f.values.public],
                    ];
                    const results = await Promise.all(
                      both
                        .filter(([, a]) => a.trim())
                        .map(async ([name, address]) => ({ name, ...(await call<Tested>('POST', '/admin/test-address', { address })) })),
                    );
                    const bad = results.filter((r) => !r.ok);
                    setTested(
                      bad.length
                        ? { ok: false, message: bad.map((r) => `${r.name}: ${r.message}`).join(' ') }
                        : {
                            ok: true,
                            message: results.length > 1 ? t('Both reach this server securely') : t('It reaches this server securely'),
                          },
                    );
                  })
                }
              >
                {f.values.home && f.values.public ? t('Test both') : t('Test')}
              </Button>
              <Button onClick={() => setOpen('phone')} icon="qr">
                {t('Code for phones')}
              </Button>
              <Result r={tested} />
              <ErrorNote error={test.error} />
            </div>
          </div>
        </section>
        {/* AI-2, AI-3, AI-5, AI-6, AI-8 */}
        <section className="card pad settings-card">
          <div>
            <h2>{t('AI for photos')}</h2>
            <p className="muted">{t('Suggests names for places and items. Everything works without it.')}</p>
          </div>
          <div className="form">
            <AiFields
              label={t('Service')}
              value={rooms}
              onChange={setRooms}
              fake={s.fakeAllowed}
              keySaved={!!s.secrets[`ai.${rooms.provider}`]}
              keyText={keys[`ai.${rooms.provider}`] ?? ''}
              onKey={(v) => setKeys({ ...keys, [`ai.${rooms.provider}`]: v })}
            />
            {rooms.provider !== 'none' && (
              <>
                <Check
                  label={t('Use a different one for item photos')}
                  checked={!!items}
                  onChange={(e) => setItems(e.target.checked ? { ...rooms } : null)}
                />
                {items && (
                  <AiFields
                    label={t('Service for item photos')}
                    value={items}
                    onChange={setItems}
                    fake={s.fakeAllowed}
                    keySaved={!!s.secrets[`ai.${items.provider}`]}
                    keyText={keys[`ai.${items.provider}`] ?? ''}
                    onKey={(v) => setKeys({ ...keys, [`ai.${items.provider}`]: v })}
                  />
                )}
                <Field
                  label={t('Monthly photo limit')}
                  type="number"
                  min={0}
                  inputMode="numeric"
                  hint={t('{n} used this month', { n: s.aiUsed })}
                  {...f.bind('limit')}
                />
              </>
            )}
            <div className="line">
              {rooms.provider !== 'none' && (
                <Button
                  saves
                  busy={ai.busy}
                  onClick={() =>
                    void ai.run(async () => {
                      await save();
                      setAiTested(await call<Tested>('POST', '/admin/test-ai'));
                    })
                  }
                >
                  {t('Save and test with a sample photo')}
                </Button>
              )}
              <span className="grow">{goesTo(rooms)}</span>
            </div>
            <Result r={aiTested} />
            <ErrorNote error={ai.error} />
          </div>
        </section>
        <div className="cols halves">
          {/* SRV-5 */}
          <section className="card pad stack">
            <h2>{t('Email')}</h2>
            <p className="muted">
              {s.emailOn
                ? t('Sends from {address}.', { address: s.smtp.from })
                : t('Not set up. Until it is, you give family members a one-time code when they forget a password.')}
            </p>
            <div className="line">
              <Button saves onClick={() => setOpen('email')}>
                {s.emailOn ? t('Change email settings') : t('Set up email')}
              </Button>
              <Button saves onClick={() => setOpen('code')}>
                {t('Create a reset code')}
              </Button>
            </div>
          </section>
          {/* SRV-6 */}
          <section className="card pad stack">
            <h2>{t('Backups')}</h2>
            <p className="muted">
              {s.lastBackup
                ? t('Last backup was {day} at {time}, with the database and all photos.', {
                    day: dayText(s.lastBackup),
                    time: timeText(s.lastBackup),
                  })
                : t('There is no backup yet.')}
            </p>
            <div className="line">
              <Button
                saves
                busy={backup.busy}
                onClick={() =>
                  void backup.run(async () => {
                    await call('POST', '/admin/backups');
                    await cache.invalidateQueries();
                    toast(t('Backup saved.'));
                  })
                }
              >
                {t('Back up now')}
              </Button>
              <Button saves onClick={() => setOpen('restore')}>
                {t('Download or restore')}
              </Button>
            </div>
            <Check
              label={t('Back up every night')}
              checked={s.backups.on}
              onChange={(e) => void backup.run(() => patch({ backups: { on: e.target.checked } }))}
            />
            <Outcome act={backup} />
          </section>
        </div>
        <Accounts />
        <section className="card pad settings-card">
          <div>
            <h2>{t('Accounts and history')}</h2>
          </div>
          <div className="form">
            {/* SRV-4 */}
            <Check
              label={t('Let anyone create an account')}
              hint={t('Normally off, so people need an invitation.')}
              checked={s.signupOpen}
              onChange={(e) => void act.run(() => patch({ signupOpen: e.target.checked }))}
            />
            <Select
              label={t('Keep history for')}
              value={s.historyMonths}
              onChange={(e) => void act.run(() => patch({ historyMonths: Number(e.target.value) }))}
            >
              {[...new Set([3, 6, 12, 24, 60, 0, s.historyMonths])].map((n) => (
                <option key={n} value={n}>
                  {n ? t('{n} months', { n }) : t('Always')}
                </option>
              ))}
            </Select>
            <div className="line">
              <Button saves onClick={() => setOpen('oidc')}>
                {t('Family sign-in server')}
              </Button>
              <span className="muted">{s.oidc.issuer || t('Not set up')}</span>
            </div>
          </div>
        </section>
      </div>
      {open === 'email' && <EmailSettings s={s} patch={patch} onClose={() => setOpen(null)} />}
      {open === 'oidc' && <FamilySignIn s={s} patch={patch} onClose={() => setOpen(null)} />}
      {open === 'code' && <ResetCode onClose={() => setOpen(null)} />}
      {open === 'restore' && <Restore onClose={() => setOpen(null)} />}
      {open === 'phone' && <PhoneCode addresses={s.addresses} onClose={() => setOpen(null)} />}
    </Page>
  );
}
function PhoneCode({ addresses, onClose }: { addresses: Addresses; onClose: () => void }) {
  const [picture, setPicture] = useState('');
  const { home, public: open } = addresses;
  useEffect(() => {
    if (home || open) void QRCode.toDataURL(connectCode({ home, public: open }), { margin: 2, width: 320 }).then(setPicture);
  }, [home, open]);
  return (
    <Dialog title={t('Code for phones')} onClose={onClose}>
      {picture ? (
        <>
          <p>{t('New phones scan this to learn both addresses. It holds nothing secret.')}</p>
          <img src={picture} alt={t('Code with the server’s addresses')} width={280} height={280} style={{ justifySelf: 'center' }} />
        </>
      ) : (
        <p>{t('Type at least one address and save it first.')}</p>
      )}
    </Dialog>
  );
}
type Patch = (body: object) => Promise<unknown>;
function EmailSettings({ s, patch, onClose }: { s: Settings; patch: Patch; onClose: () => void }) {
  const f = useForm({ host: s.smtp.host, port: String(s.smtp.port), user: s.smtp.user, from: s.smtp.from, password: '' });
  const [secure, setSecure] = useState(s.smtp.secure);
  const [tested, setTested] = useState<Tested | null>(null);
  const act = useAction();
  const save = async () => {
    const v = f.values;
    await patch({
      smtp: { host: v.host, port: Math.round(Number(v.port)) || 587, secure, user: v.user, from: v.from },
      ...(v.password ? { secrets: { smtp: v.password } } : {}),
    });
  };
  return (
    <Dialog title={t('Email')} onClose={onClose}>
      <p className="muted">{t('Any mail account works. Your mail provider lists these details under “SMTP”.')}</p>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            await save();
            if (!f.values.host) return onClose();
            setTested(await call<Tested>('POST', '/admin/test-email'));
          })
        }
      >
        <div className="cols">
          <Field label={t('Mail server')} placeholder="smtp.example.com" {...f.bind('host')} />
          <Field label={t('Port')} type="number" inputMode="numeric" {...f.bind('port')} />
        </div>
        <Check label={t('Encrypted from the start (usually port 465)')} checked={secure} onChange={(e) => setSecure(e.target.checked)} />
        <Field label={t('User name')} autoComplete="off" {...f.bind('user')} />
        <Field
          label={t('Password')}
          type="password"
          autoComplete="new-password"
          placeholder={s.secrets.smtp ? t('Saved. Type a new one to replace it.') : ''}
          {...f.bind('password')}
        />
        <Field label={t('Send from')} type="email" placeholder="home@example.com" {...f.bind('from')} />
        <Outcome act={act} />
        <Result r={tested} />
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {t('Save and send a test to me')}
        </Button>
      </Form>
    </Dialog>
  );
}
// ACC-11
function FamilySignIn({ s, patch, onClose }: { s: Settings; patch: Patch; onClose: () => void }) {
  const f = useForm({ issuer: s.oidc.issuer, clientId: s.oidc.clientId, label: s.oidc.label, secret: '' });
  const act = useAction();
  return (
    <Dialog title={t('Family sign-in server')} onClose={onClose}>
      <p className="muted">
        {t(
          'For families with their own OpenID Connect server. People still need an account or an invitation here with the same email address, and that server must say the address is confirmed.',
        )}
      </p>
      <Form
        onSubmit={() =>
          void act.run(async () => {
            const { secret, ...oidc } = f.values;
            await patch({ oidc, ...(secret ? { secrets: { oidc: secret } } : {}) });
            toast(t('Saved.'));
            onClose();
          })
        }
      >
        <Field label={t('Issuer address')} placeholder="https://auth.example.com" {...f.bind('issuer')} />
        <Field label={t('Client ID')} autoComplete="off" {...f.bind('clientId')} />
        <Field
          label={t('Client secret')}
          type="password"
          autoComplete="off"
          placeholder={s.secrets.oidc ? t('Saved. Type a new one to replace it.') : ''}
          {...f.bind('secret')}
        />
        <Field label={t('Text on the button')} placeholder={t('Sign in with our family account')} {...f.bind('label')} />
        <p className="hint">
          {t('Allow this return address there:')}{' '}
          {([s.addresses.public, s.addresses.home].filter(Boolean).join(' ') || location.origin)
            .split(' ')
            .map((a) => `${a}/api/auth/family/done`)
            .join(', ')}
        </p>
        <Outcome act={act} />
        <Button type="submit" kind="primary" saves busy={act.busy}>
          {t('Save')}
        </Button>
      </Form>
    </Dialog>
  );
}

type AccountRow = {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  disabled: boolean;
  twoStep: boolean;
  workspaces: number;
  lastUsed: number | null;
  me: boolean;
};
const ACCOUNTS = '/admin/accounts';
function Accounts() {
  const list = useGet<AccountRow[]>(ACCOUNTS);
  const act = useAction();
  const { me } = useSpace();
  const [code, setCode] = useState<AccountRow | null>(null);
  const [giving, setGiving] = useState<AccountRow | null>(null);
  const [opening, setOpening] = useState<AccountRow | null>(null);
  const set = (a: AccountRow, body: object) =>
    void act.run(async () => {
      await call('PATCH', `${ACCOUNTS}/${a.id}`, body);
      await list.refetch();
    });
  return (
    <section>
      <div className="section-head">
        <h2>{t('People with an account')}</h2>
      </div>
      <Outcome act={act} />
      <Load q={list}>
        {(rows) => (
          <ul className="card rows">
            {rows.map((a) => (
              <li key={a.id} className="row" style={{ flexWrap: 'wrap' }}>
                <span className="body" style={{ flexBasis: 220 }}>
                  <b>
                    {a.name}
                    {a.isAdmin && <span className="muted"> · {t('server admin')}</span>}
                  </b>
                  <small>{a.email}</small>
                  <small>
                    {a.disabled
                      ? t('Turned off')
                      : a.lastUsed
                        ? t('Last used {when}', { when: whenInText(a.lastUsed) })
                        : t('Not signed in')}
                    {a.twoStep && ` · ${t('Two-step sign-in is on')}`}
                  </small>
                </span>
                <span className="line">
                  <Button saves aria-label={t('Reset code for {name}', { name: a.name })} onClick={() => setCode(a)}>
                    {t('Reset code')}
                  </Button>
                  {!a.me && (
                    <>
                      <Button saves aria-label={t('New password for {name}', { name: a.name })} onClick={() => setGiving(a)}>
                        {t('New password')}
                      </Button>
                      {a.twoStep && (
                        <Button
                          saves
                          aria-label={t('Turn off two-step sign-in for {name}', { name: a.name })}
                          onClick={() => setOpening(a)}
                        >
                          {t('Turn off two-step sign-in')}
                        </Button>
                      )}
                      <Button
                        saves
                        busy={act.busy}
                        aria-label={a.isAdmin ? t('Not an admin: {name}', { name: a.name }) : t('Make admin: {name}', { name: a.name })}
                        onClick={() => set(a, { isAdmin: !a.isAdmin })}
                      >
                        {a.isAdmin ? t('Not an admin') : t('Make admin')}
                      </Button>
                      <Button
                        saves
                        busy={act.busy}
                        aria-label={a.disabled ? t('Turn on {name}', { name: a.name }) : t('Turn off {name}', { name: a.name })}
                        onClick={() => set(a, { disabled: !a.disabled })}
                      >
                        {a.disabled ? t('Turn on') : t('Turn off')}
                      </Button>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Load>
      {giving && <GivePassword me={me} name={giving.name} url={`${ACCOUNTS}/${giving.id}/password`} onClose={() => setGiving(null)} />}
      {opening && (
        <TurnOffFor
          me={me}
          name={opening.name}
          url={`${ACCOUNTS}/${opening.id}/two-step-off`}
          onClose={() => (setOpening(null), void list.refetch())}
        />
      )}
      {code && <ResetCode who={code} onClose={() => setCode(null)} />}
    </section>
  );
}
// ACC-5
function ResetCode({ who, onClose }: { who?: AccountRow; onClose: () => void }) {
  const list = useGet<AccountRow[]>(ACCOUNTS);
  const [id, setId] = useState(who?.id ?? '');
  const [made, setMade] = useState<{ code: string; email: string; minutes: number } | null>(null);
  const act = useAction();
  return (
    <Dialog title={t('One-time code')} onClose={onClose}>
      {made ? (
        <>
          <p>{t('Read this to them, or write it down. It works once, for {n} minutes.', { n: made.minutes })}</p>
          <p
            className="code"
            style={{ fontSize: '1.25rem', padding: 16, justifySelf: 'start', whiteSpace: 'normal', overflowWrap: 'anywhere' }}
          >
            {made.code}
          </p>
          <p className="muted">
            {t('They choose “Forgot password”, then “I have a one-time code”, and use {email}.', { email: made.email })}
          </p>
        </>
      ) : (
        <>
          <Select label={t('For whom?')} value={id} onChange={(e) => setId(e.target.value)}>
            <option value="">{t('Choose one')}</option>
            {list.data?.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.email})
              </option>
            ))}
          </Select>
          <Outcome act={act} />
          <Button
            kind="primary"
            saves
            busy={act.busy}
            disabled={!id}
            onClick={() => void act.run(async () => setMade(await call('POST', `${ACCOUNTS}/${id}/reset-code`)))}
          >
            {t('Create code')}
          </Button>
        </>
      )}
    </Dialog>
  );
}
const megabytes = (n: number) =>
  n < 1_000_000 ? t('{n} KB', { n: Math.ceil(n / 1000) }) : t('{n} MB', { n: Math.round(n / 100_000) / 10 });
/** Taking a backup away, or replacing everything with one, needs the password again. */
function Restore({ onClose }: { onClose: () => void }) {
  const { me } = useSpace();
  const list = useGet<{ name: string; at: number; size: number }[]>('/admin/backups');
  const f = useForm({ current: '' });
  const [file, setFile] = useState<File | null>(null);
  const [name, setName] = useState('');
  const [sure, setSure] = useState(false);
  const [started, setStarted] = useState(false);
  const act = useAction();
  const pass = async () => (await call<{ pass: string }>('POST', '/admin/confirm', f.values)).pass;
  useEffect(() => {
    if (!started) return;
    // The server swaps its data and answers again after a few seconds.
    const timer = setTimeout(() => location.assign('/'), 6000);
    return () => clearTimeout(timer);
  }, [started]);
  if (started)
    return (
      <Dialog title={t('Restoring')} onClose={() => undefined}>
        <p role="status">{t('The backup is good. The server is loading it now, and this page opens again by itself.')}</p>
      </Dialog>
    );
  return (
    <Dialog title={t('Backups')} onClose={onClose}>
      <Load q={list}>
        {(all) => (
          <Select label={t('Which backup?')} value={name} onChange={(e) => (setName(e.target.value), setFile(null))}>
            <option value="">{all.length ? t('Choose one') : t('There is none on the server yet')}</option>
            {all.map((b) => (
              <option key={b.name} value={b.name}>
                {whenText(b.at)} ({megabytes(b.size)})
              </option>
            ))}
          </Select>
        )}
      </Load>
      <div className="field">
        <label htmlFor="backup-file">{t('Or a file you downloaded earlier')}</label>
        <input
          id="backup-file"
          type="file"
          accept=".gz,application/gzip"
          onChange={(e) => (setFile(e.target.files?.[0] ?? null), setName(''))}
        />
      </div>
      <Field label={t('Password of {name}', { name: me.name })} type="password" autoComplete="current-password" {...f.bind('current')} />
      <div className="line">
        <Button
          disabled={!name || !f.values.current}
          busy={act.busy}
          onClick={() =>
            void act.run(async () => {
              location.assign(`/api/admin/backups/${name}?pass=${await pass()}`);
            })
          }
        >
          {t('Download it')}
        </Button>
      </div>
      <p className="hint">{t('A backup holds everything, including who can sign in. Keep it somewhere safe.')}</p>
      <Check
        label={t('Replace everything on this server with this backup')}
        hint={t('Changes made after the backup are lost.')}
        checked={sure}
        onChange={(e) => setSure(e.target.checked)}
      />
      <Outcome act={act} />
      <Button
        kind="danger"
        saves
        busy={act.busy}
        disabled={!sure || !(name || file) || !f.values.current}
        onClick={() =>
          void act.run(async () => {
            const headers = { 'x-pass': await pass() };
            if (file) await call('POST', '/admin/restore', new Blob([file]), { ...headers, 'content-type': 'application/gzip' });
            else await call('POST', `/admin/backups/${name}/restore`, undefined, headers);
            setStarted(true);
          })
        }
      >
        {t('Restore')}
      </Button>
    </Dialog>
  );
}

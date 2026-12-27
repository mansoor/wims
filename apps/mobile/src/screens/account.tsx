import { t, tn, whenInText, type AppError } from '@wims/core';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { askToNotify } from '../platform/notify';
import { app, useAction, useApp, type Me } from '../state';
import { Btn, Card, Check, ErrorNote, Field, Muted, Note, Outcome, Row, Rows, Screen, Section, Sheet, Txt, useForm } from '../ui';
import { LockSetting } from '../lock';
import { SignOut } from './more';
import { TwoStep } from './security';
import { fieldError, NewPassword, passwordProps, RestOfError, samePasswords } from './start';
import { useFetch } from './workspace';

type Session = { id: string; device: string; address: string; since: number; lastUsed: number; current: boolean };
/** "Chrome on Windows" from what a device says about itself. */
export const deviceName = (ua: string) => {
  if (!/Mozilla/.test(ua)) return ua || t('Unknown device');
  const first = (list: [RegExp, string][]) => list.find(([r]) => r.test(ua))?.[1] ?? '';
  const browser =
    first([
      [/Edg\//, 'Edge'],
      [/Firefox\//, 'Firefox'],
      [/Chrome\//, 'Chrome'],
      [/Safari\//, 'Safari'],
    ]) || t('Browser');
  const system = first([
    [/iPhone/, 'iPhone'],
    [/iPad/, 'iPad'],
    [/Android/, 'Android'],
    [/Windows/, 'Windows'],
    [/Mac OS/, 'Mac'],
    [/Linux/, 'Linux'],
  ]);
  return system ? t('{browser} on {system}', { browser, system }) : browser;
};
export function Account() {
  const me = useApp().me!;
  const [open, setOpen] = useState<'password' | 'email' | 'delete' | null>(null);
  const [twoStep, setTwoStep] = useState<'on' | 'off' | 'codes' | null>(null);
  const f = useForm({ name: me.name });
  const act = useAction();
  const sessions = useFetch<Session[]>('/me/sessions');
  const pref = (key: 'loans' | 'transfers' | 'invitations' | 'comments') => (on: boolean) =>
    void act.run(async () => {
      if (on && key === 'loans' && !(await askToNotify()))
        app.say(t('Notifications are turned off for this app. Turn them on in your phone’s settings.'));
      app.setMe(await app.net!.call<Me>('PATCH', '/me', { prefs: { [key]: on } }));
      void app.remind();
    });
  return (
    <Screen title={t('Your account')}>
      <Outcome act={act} />
      <Card pad>
        <Field label={t('Your name')} autoComplete="name" {...f.bind('name')} />
        {f.values.name !== me.name && (
          <Btn
            kind="primary"
            busy={act.busy}
            onPress={() =>
              void act.run(async () => (app.setMe(await app.net!.call<Me>('PATCH', '/me', { name: f.values.name })), app.say(t('Saved.'))))
            }
          >
            {t('Save name')}
          </Btn>
        )}
        <Txt w={600} size={15}>
          {t('Email')}
        </Txt>
        <Txt>{me.email}</Txt>
        <Btn onPress={() => setOpen('email')}>{t('Change email')}</Btn>
        <Btn onPress={() => setOpen('password')}>{me.hasPassword ? t('Change password') : t('Set a password')}</Btn>
      </Card>
      {/* ACC-13 */}
      {me.twoStep && (
        <Section title={t('Two-step sign-in')}>
          <Card pad>
            <Txt>
              {me.twoStep.on
                ? tn(me.twoStep.codesLeft, 'On. {count} recovery code left.', 'On. {count} recovery codes left.')
                : t('Off. Your password alone is enough to sign in.')}
            </Txt>
            {me.twoStep.on ? (
              <>
                <Btn onPress={() => setTwoStep('codes')}>{t('New recovery codes')}</Btn>
                <Btn onPress={() => setTwoStep('off')}>{t('Turn off two-step sign-in')}</Btn>
              </>
            ) : (
              <Btn onPress={() => setTwoStep('on')}>{t('Turn on two-step sign-in')}</Btn>
            )}
          </Card>
        </Section>
      )}
      <Section title={t('Reminders and messages')}>
        <Card pad style={{ gap: 4 }}>
          <Check label={t('Loan reminders on my phone')} checked={me.prefs.loans} onChange={pref('loans')} />
          <Check label={t('Things arriving from another property')} checked={me.prefs.transfers} onChange={pref('transfers')} />
          <Check label={t('Invitations')} checked={me.prefs.invitations} onChange={pref('invitations')} />
          <Check label={t('Comments that name me')} checked={me.prefs.comments ?? true} onChange={pref('comments')} />
        </Card>
      </Section>
      {me.ai.names.length > 0 && (
        <Section title={t('Suggestions from photos')}>
          <Card pad>
            <Check
              label={t('Send my photos to {names} for name suggestions', { names: me.ai.names.join(', ') })}
              checked={me.prefs.aiConsent === me.ai.consent}
              onChange={(on) =>
                void act.run(async () =>
                  app.setMe(await app.net!.call<Me>('PATCH', '/me', { prefs: { aiConsent: on ? me.ai.consent : '' } })),
                )
              }
            />
          </Card>
        </Section>
      )}
      <LockSetting />
      {/* ACC-9 */}
      <Section title={t('Signed-in devices')}>
        <ErrorNote error={sessions.error} />
        {sessions.data && (
          <Rows>
            {sessions.data.map((x) => (
              <Row
                key={x.id}
                title={deviceName(x.device)}
                lines={[x.current ? t('This device') : t('Last used {when}', { when: whenInText(x.lastUsed) }), x.address]
                  .filter(Boolean)
                  .join(' · ')}
                right={
                  !x.current && (
                    <Btn
                      small
                      busy={act.busy}
                      label={t('Sign out {device}', { device: deviceName(x.device) })}
                      onPress={() => void act.run(async () => (await app.net!.call('DELETE', `/me/sessions/${x.id}`), sessions.again()))}
                    >
                      {t('Sign out')}
                    </Btn>
                  )
                }
              />
            ))}
          </Rows>
        )}
      </Section>
      <SignOut />
      <Btn kind="danger" onPress={() => setOpen('delete')}>
        {t('Delete my account')}
      </Btn>
      {twoStep && <TwoStep me={me} to={twoStep} onClose={() => setTwoStep(null)} />}
      {open === 'password' && <ChangePassword me={me} onClose={() => setOpen(null)} />}
      {open === 'email' && <ChangeEmail onClose={() => setOpen(null)} />}
      {open === 'delete' && <DeleteAccount onClose={() => setOpen(null)} />}
    </Screen>
  );
}
// ACC-3, ACC-4
function ChangePassword({ me, onClose }: { me: Me; onClose: () => void }) {
  const f = useForm({ current: '', password: '', again: '' });
  const act = useAction();
  const [sent, setSent] = useState(false);
  return (
    <Sheet title={me.hasPassword ? t('Change password') : t('Set a password')} onClose={onClose}>
      <Muted>{t('Your other devices will be signed out.')}</Muted>
      {me.hasPassword && (
        <Field label={t('Current password')} error={fieldError(act, 'current')} {...passwordProps} {...f.bind('current')} />
      )}
      <NewPassword bind={f.bind} act={act} label={t('New password')} />
      <RestOfError act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(async () => {
            samePasswords(f.values.password, f.values.again);
            await app.net!.call('POST', '/me/password', {
              current: f.values.current,
              password: f.values.password,
            });
            app.setMe({ ...me, hasPassword: true });
            onClose();
            app.say(t('Password changed. Your other devices were signed out.'));
          })
        }
      >
        {me.hasPassword ? t('Change password') : t('Set a password')}
      </Btn>
      {!me.hasPassword ? null : sent ? (
        <Note>{t('A link is on its way to {email}.', { email: me.email })}</Note>
      ) : me.emailOn ? (
        <Btn kind="text" onPress={() => void act.run(async () => (await app.net!.call('POST', '/me/reset-link'), setSent(true)))}>
          {t('I forgot my current password')}
        </Btn>
      ) : (
        <Muted>
          {t(
            'Forgot your current password? Ask the person who runs the server for a one-time code. Then sign out here and choose “Forgot password?”.',
          )}
        </Muted>
      )}
    </Sheet>
  );
}
function ChangeEmail({ onClose }: { onClose: () => void }) {
  const f = useForm({ email: '', current: '' });
  const act = useAction();
  return (
    <Sheet title={t('Change email')} onClose={onClose}>
      <Field
        label={t('New email')}
        keyboardType="email-address"
        autoCapitalize="none"
        autoComplete="email"
        error={fieldError(act, 'email')}
        {...f.bind('email')}
      />
      <Field label={t('Current password')} error={fieldError(act, 'current')} {...passwordProps} {...f.bind('current')} />
      <RestOfError act={act} />
      <Btn
        kind="primary"
        busy={act.busy}
        onPress={() =>
          void act.run(
            async () => (app.setMe(await app.net!.call<Me>('POST', '/me/email', f.values)), onClose(), app.say(t('Email changed.'))),
          )
        }
      >
        {t('Change email')}
      </Btn>
    </Sheet>
  );
}
// ACC-10
function DeleteAccount({ onClose }: { onClose: () => void }) {
  const f = useForm({ current: '' });
  const act = useAction();
  const router = useRouter();
  const owned = (act.error as AppError | null)?.data?.workspaces;
  return (
    <Sheet title={t('Delete my account')} onClose={onClose}>
      <Txt>{t('This can’t be undone. Things you added stay with the family, but your name is taken off the history.')}</Txt>
      <Field label={t('Current password')} error={fieldError(act, 'current')} {...passwordProps} {...f.bind('current')} />
      <RestOfError act={act} />
      {owned ? <Btn onPress={() => (onClose(), router.push('/workspace'))}>{t('Go to workspace and members')}</Btn> : null}
      <Btn
        kind="danger"
        busy={act.busy}
        onPress={() => void act.run(async () => (await app.net!.call('DELETE', '/me', f.values), onClose(), await app.signOut()))}
      >
        {t('Delete my account')}
      </Btn>
    </Sheet>
  );
}

import { APP_NAME, colors, t } from '@wims/core';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, StyleSheet, View } from 'react-native';
import { canLock, unlock } from './platform/lock';
import { secret } from './platform/secret';
import { app, useApp } from './state';
import { Btn, Card, Check, Icon, Muted, Section, Txt } from './ui';

const KEY = 'lock';
/** Coming back this soon, for example from the camera or a message, doesn't ask again. */
const GRACE = 60_000;
export const lockIsOn = () => secret.get(KEY) === 'on';

/** Covers the whole app until the phone's owner shows their face or finger. */ // ACC-12
export function LockScreen() {
  const a = useApp();
  const [locked, setLocked] = useState(lockIsOn);
  const [hidden, setHidden] = useState(false);
  const left = useRef(0);
  const asking = useRef(false);
  const ask = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    try {
      // Someone who turned off their phone's own code would otherwise never get in again.
      if (!(await canLock()) || (await unlock(t('Open {app}', { app: APP_NAME })))) setLocked(false);
    } finally {
      asking.current = false;
    }
  }, []);
  useEffect(() => {
    const watch = AppState.addEventListener('change', (state) => {
      if (!lockIsOn()) return setHidden(false);
      // The list of open apps shows a picture of the screen, so it gets the cover instead.
      setHidden(state !== 'active' && !asking.current);
      if (state === 'background') left.current = Date.now();
      if (state === 'active' && left.current && Date.now() - left.current > GRACE) setLocked(true);
      if (state === 'active') left.current = 0;
    });
    return () => watch.remove();
  }, []);
  const needed = locked && !!a.me;
  useEffect(() => {
    if (needed) void ask();
  }, [needed, ask]);
  if (!needed && !hidden) return null;
  return (
    <View
      accessibilityViewIsModal
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: colors.background, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 32, zIndex: 50 },
      ]}
    >
      <Icon name="lock" size={44} color={colors.primary} />
      <Txt w={800} size={24}>
        {APP_NAME}
      </Txt>
      {needed && (
        <>
          <Muted center>{t('Locked, so nobody else can look around.')}</Muted>
          <Btn kind="primary" onPress={() => void ask()}>
            {t('Unlock')}
          </Btn>
        </>
      )}
    </View>
  );
}
export function LockSetting() {
  const [on, setOn] = useState(lockIsOn);
  const change = async (next: boolean) => {
    if (next && !(await canLock())) return app.say(t('Set up a screen lock in your phone’s settings first.'));
    // Turning it off needs the same proof as getting in.
    if (!(await unlock(next ? t('Turn the lock on') : t('Turn the lock off')))) return;
    if (next) secret.set(KEY, 'on');
    else secret.remove(KEY);
    setOn(next);
  };
  return (
    <Section title={t('App lock')}>
      <Card pad>
        <Check
          label={t('Lock with Face ID or fingerprint')}
          hint={t('Asked when you open the app, and after a minute away.')}
          checked={on}
          onChange={(next) => void change(next)}
        />
      </Card>
    </Section>
  );
}

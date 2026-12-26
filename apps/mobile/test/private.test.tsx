import { act, fireEvent, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { AppState } from 'react-native';
import { app } from '../src/state';
import { familyReply, phoneLock, secret } from './fakes/platform';
import { newPhone, online, press, server, settled, signedIn, type } from './app';

jest.setTimeout(30_000);
const text = (t: string | RegExp) => screen.findAllByText(t);
const go = (to: string) => act(async () => router.push(to as never));
const lockBox = async () => (await screen.findAllByRole('checkbox', { name: 'Lock with Face ID or fingerprint' })).at(-1)!;
const locked = () => screen.queryByText('Locked, so nobody else can look around.');

describe('ACC-12 the app lock', () => {
  let states: ((s: string) => void)[] = [];
  beforeEach(async () => {
    states = [];
    jest.spyOn(AppState, 'addEventListener').mockImplementation((kind, f) => {
      if (kind === 'change') states.push(f as never);
      return { remove: () => void (states = states.filter((x) => x !== (f as never))) } as never;
    });
    await signedIn();
  });
  afterEach(() => jest.restoreAllMocks());
  const phone = (s: string) => act(async () => states.forEach((f) => f(s)));
  const later = (ms: number) => {
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now + ms);
  };
  const turnOn = async () => {
    await go('/account');
    await fireEvent.press(await lockBox());
    await settled(() => expect(secret.secret.get('lock')).toBe('on'));
  };

  it('is off at first, and asks for a face or finger after a minute away', async () => {
    expect(secret.secret.get('lock')).toBeNull();
    await turnOn();
    expect(phoneLock.asked).toBe(1);
    phoneLock.opens = false;
    await phone('background');
    later(61_000);
    await phone('active');
    await settled(() => expect(locked()).toBeTruthy());
    // Another try works.
    phoneLock.opens = true;
    await press('Unlock');
    await settled(() => expect(locked()).toBeNull());
  });
  it('doesn’t ask again after a moment away, but hides the screen from the list of open apps', async () => {
    await turnOn();
    await phone('inactive');
    expect(screen.queryByRole('button', { name: 'Unlock' })).toBeNull();
    expect(screen.queryAllByText('App lock')).toHaveLength(0);
    await phone('background');
    later(5_000);
    await phone('active');
    expect(locked()).toBeNull();
    expect(phoneLock.asked).toBe(1);
  });
  it('needs the same proof to turn it off, and a phone with a screen lock to turn it on', async () => {
    await turnOn();
    phoneLock.opens = false;
    await fireEvent.press(await lockBox());
    expect(secret.secret.get('lock')).toBe('on');
    phoneLock.opens = true;
    await fireEvent.press(await lockBox());
    await settled(() => expect(secret.secret.get('lock')).toBeNull());
    phoneLock.can = false;
    await fireEvent.press(await lockBox());
    await text('Set up a screen lock in your phone’s settings first.');
    expect(secret.secret.get('lock')).toBeNull();
  });
  it('is forgotten with everything else after signing out', async () => {
    await turnOn();
    await act(async () => void (await app.signOut()));
    expect(secret.secret.get('lock')).toBeNull();
  });
});

describe('ACC-11 the family’s own sign-in server', () => {
  const start = async () => {
    await newPhone();
    server.familySignIn = 'Our family';
    await type('Server address', 'home.example.test');
    await press('Connect');
    await screen.findByRole('button', { name: 'Our family' });
  };
  it('opens its page, and swaps the code for a session', async () => {
    await start();
    familyReply.back = { code: 'one-time-code', verifier: 'v'.repeat(64), error: 'failed' };
    await press('Our family');
    await text('What are you looking for?');
    expect(familyReply.asked).toEqual(['https://home.example.test/api/auth/family']);
    expect(server.sent.find((s) => s.path === '/auth/family/token')?.body).toEqual({ code: 'one-time-code', verifier: 'v'.repeat(64) });
  });
  it('says why it didn’t work, and closing the page is not an error', async () => {
    await start();
    await press('Our family');
    expect(screen.queryByRole('alert')).toBeNull();
    familyReply.back = { code: '', verifier: 'v'.repeat(64), error: 'no-account' };
    await press('Our family');
    await text(/invitation/);
    expect(server.sent.some((s) => s.path === '/auth/family/token')).toBe(false);
  });
});

it('MOV-11 a packing list works offline: make it, add things, tick them packed and arrived', async () => {
  await signedIn();
  await online(false);
  await go('/packing');
  await type('Name of the trip', 'Lake weekend');
  await press('Make a list');
  await press('Add things');
  await press(/^Cordless drill/);
  await text('0 of 1 packed');
  const box = async () => (await screen.findAllByRole('checkbox', { name: /Cordless drill/ })).at(-1)!;
  await fireEvent.press(await box());
  await text('1 of 1 packed');
  expect(await box()).toBeChecked();
  await fireEvent.press((await screen.findAllByText('Arrived')).at(-1)!);
  expect(await box()).not.toBeChecked();
  await fireEvent.press(await box());
  await text('1 of 1 arrived');
  await online(true);
  const lists = server.as('user-sam0')('packing.list', { workspaceId: 'ws-house0' });
  expect(lists).toMatchObject([{ name: 'Lake weekend', total: 1, packed: 1, arrived: 1 }]);
});

import { configure } from '@testing-library/react-native';
configure({ defaultDebugOptions: { mapProps: () => ({}) }, defaultHidden: false } as never);
import { fireEvent, screen, waitFor, act } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { app } from '../src/state';
import { reset } from './fakes/platform';
import { FakeServer } from './fakes/server';

export let server: FakeServer;
/** Forgets everything, as a new phone would. */
export async function newPhone() {
  reset();
  server = new FakeServer();
  globalThis.fetch = server.fetch as never;
  Object.assign(app, {
    ready: true,
    server: null,
    me: null,
    net: null,
    store: null,
    spaceId: null,
    problem: null,
    lastSync: 0,
    signedOut: false,
    toast: null,
  });
  await renderRouter('./app', { initialUrl: '/' });
}
export const press = async (name: string | RegExp) => {
  const all = await screen.findAllByRole('button', { name });
  await fireEvent.press(all.at(-1)!);
};
export const type = async (label: string, text: string) => fireEvent.changeText((await screen.findAllByLabelText(label)).at(-1)!, text);
export async function signedIn() {
  await newPhone();
  await type('Server address', 'home.example.test');
  await press('Connect');
  await type('Email', 'maya@example.com');
  await type('Password', 'right password');
  await press('Sign in');
  await screen.findByText('What are you looking for?');
}
/** Takes the network away, or gives it back. */
export async function online(on: boolean) {
  server.up = new Set(on ? ['https://home.example.test'] : []);
  await act(async () => void (await app.sync()));
}
export const settled = (check: () => void) => waitFor(check, { timeout: 4000 });

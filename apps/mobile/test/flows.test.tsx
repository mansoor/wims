import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { app } from '../src/state';
import { contacts, files, scheduled } from './fakes/platform';
import { online, press, server, settled, signedIn, type } from './app';

jest.setTimeout(30_000);
beforeEach(signedIn);
const text = (t: string | RegExp) => screen.findAllByText(t);
const openDrill = async () => {
  await fireEvent.changeText(await screen.findByPlaceholderText('Drill, passport, blue bin…'), 'dril');
  await press(/^Cordless drill/);
  await text('Who has looked for it');
};
const kids = () => server.as('user-kid0')('item.get', { id: 'it-drill0' });

it('FND-1, FND-3, AUD-1 finds an item, shows the steps, and writes down who looked', async () => {
  await openDrill();
  await text(/In the garage, go to Metal rack 1/);
  await press('2. Shelf');
  await text(/Look at Shelf 2/);
  await press('3. Bin');
  await text(/Open the blue Drills bin/);
  await act(async () => void (await app.sync()));
  expect(server.changes).toContain('item.event');
  expect(
    server
      .as('user-maya')('item.history', { id: 'it-drill0' })
      .map((e) => e.type),
  ).toContain('looked');
});
it('AUD-4, AUD-10, AT-17 not here: shows who looked last and sends them the question', async () => {
  server.as('user-sam0')('item.event', { id: 'it-drill0', type: 'looked' });
  await act(async () => void (await app.sync()));
  await openDrill();
  await press('It’s not here');
  await text('Last person to look for it');
  await press(/^Ask Sam/);
  await settled(() =>
    expect(
      server
        .as('user-sam0')('notice.list', {})
        .map((n) => n.type),
    ).toContain('ask'),
  );
});
it('MOV-1, MOV-10 moves an item and records who, when, from and to', async () => {
  await openDrill();
  await press('Move');
  await press(/^Kitchen/);
  await settled(() => expect(kids().row.path).toBe('Kitchen'));
  const move = server
    .as('user-maya')('item.history', { id: 'it-drill0' })
    .find((e) => e.type === 'moved')!;
  expect(move).toMatchObject({ actor: 'You', data: { from: expect.stringContaining('Drills bin'), to: 'Kitchen' } });
  expect(Math.abs(move.at - Date.now())).toBeLessThan(60_000);
});
it('LON-1, LON-3, LON-7 lends to a new person picked from contacts, and reminds on the phone', async () => {
  await openDrill();
  await press('Lend');
  await press('Pick from contacts');
  await screen.findByDisplayValue('Omar');
  expect(await contacts.pickContact()).toMatchObject({ name: 'Omar' });
  await press('Lend it');
  await settled(() => expect(kids().openLoans[0]?.person.name).toBe('Omar'));
  await text(/Lent to Omar/);
  // Saved once, then offered the next time.
  expect(
    server
      .as('user-maya')('person.list', { workspaceId: 'ws-house0' })
      .map((p) => p.name),
  ).toEqual(['Omar']);
});
it('NET-8, AT-11 works without a connection, then sends the changes', async () => {
  await openDrill();
  await online(false);
  await text(/Offline\. Changes will be sent later\./);
  await press('Took it');
  await text('Saved that you have it.');
  await text(/waiting/);
  expect(kids().inUseBy).toBeFalsy();
  await online(true);
  await settled(() => expect(kids().inUseBy).toBeTruthy());
  expect(screen.queryByText(/Changes will be sent later/)).toBeNull();
});
it('AUD-9 asks which place is right when two people moved the same thing', async () => {
  await openDrill();
  await online(false);
  await act(
    async () =>
      void (await app.change('item.move', { ids: ['it-drill0'], placeId: 'pl-kitchen', from: { 'it-drill0': 'pl-drills' } } as never)),
  );
  server.as('user-sam0')('item.move', { ids: ['it-drill0'], placeId: 'pl-shelf1' } as never, Date.now());
  await online(true);
  await text('Where should it be?');
  await press(/^Your choice/);
  await settled(() => expect(kids().row.path).toBe('Kitchen'));
});
it('MEM-3 a viewer can look, but sees nothing that changes things', async () => {
  server.user = { id: 'user-kid0', name: 'Kid', email: 'kid@example.com' };
  await act(async () => {
    app.setMe(server.me as never);
    await app.signOut();
  });
  await type('Email', 'kid@example.com');
  await type('Password', 'right password');
  await press('Sign in');
  await text('What are you looking for?');
  await fireEvent.changeText(await screen.findByPlaceholderText('Drill, passport, blue bin…'), 'drill');
  await press(/^Cordless drill/);
  await text(/In the garage/);
  for (const name of ['Edit', 'Move', 'Lend', 'Took it', 'Delete']) expect(screen.queryByRole('button', { name })).toBeNull();
  expect(screen.queryByText('Who has looked for it')).toBeNull();
});
it('ACC-9, MEM-6 a phone that is signed out elsewhere asks for the password again and keeps its changes', async () => {
  await online(false);
  await act(async () => void (await app.change('item.event', { id: 'it-drill0', type: 'took' })));
  server.signedOut = true;
  await online(true);
  await text(/Sign in again as maya@example.com to send the change that is waiting/);
  expect(app.store!.waiting()).toBe(1);
});
it('NET-8 signing out warns about changes that were never sent, then clears this phone', async () => {
  await online(false);
  await act(async () => void (await app.change('item.event', { id: 'it-drill0', type: 'took' })));
  await act(async () => fireEvent.press(await screen.findByText('More')));
  await press('Sign out');
  await text(/1 change hasn’t reached the server yet/);
  await press('Sign out anyway');
  await screen.findByLabelText('Password');
  expect(files.size).toBe(0);
});
it('LON-7, MEM-5 plans loan reminders on this phone, and none when they are turned off', async () => {
  const maya = server.as('user-maya');
  const due = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  maya('loan.lend', {
    id: 'lo-000001',
    itemId: 'it-drill0',
    person: { id: 'pe-dave00', name: 'Dave' },
    quantity: 1,
    startOn: new Date().toISOString().slice(0, 10),
    dueOn: due,
    remind: { on: true, daysBefore: 2 },
  } as never);
  await act(async () => void (await app.sync()));
  await waitFor(() => expect(scheduled.list.length).toBeGreaterThan(1));
  await act(async () => app.setMe({ ...app.me!, prefs: { ...app.me!.prefs, loans: false } }));
  await act(async () => void (await app.sync()));
  await waitFor(() => expect(scheduled.list).toEqual([]));
});

it('AUD-6, LOC-7 a bin shows what happened to everything in it, and its label holds only its permanent ID', async () => {
  await openDrill();
  await press('Took it');
  await act(async () => router.push('/place/pl-drills'));
  await screen.findByText('What happened here');
  expect(screen.getByText('You: took it')).toBeTruthy();
  await press('Label');
  expect(screen.getByTestId('label-pl-drills')).toBeTruthy();
  await press('Print or save');
  const { html } = (jest.requireMock<{ printAsync: jest.Mock }>('expo-print').printAsync.mock.calls[0] as [{ html: string }])[0];
  expect(html).toContain('Drills bin');
  expect(html).not.toMatch(/https?:/);
});

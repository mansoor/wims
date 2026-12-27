import { act, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { app } from '../src/state';
import { newPhone, online, press, server, settled, signedIn, type } from './app';

jest.setTimeout(30_000);
const text = (t: string | RegExp) => screen.findAllByText(t);
const go = (to: string) => act(async () => router.push(to as never));
const field = 'Code from your authenticator app';

describe('ACC-13 two-step sign-in', () => {
  const begin = async () => {
    await newPhone();
    await type('Server address', 'home.example.test');
    await press('Connect');
    await type('Email', 'maya@example.com');
    await type('Password', 'right password');
  };
  it('ACC-14 asks for the code, then for a password of one’s own, before it lets anyone in', async () => {
    await begin();
    server.steps = ['second_step', 'new_password'];
    await press('Sign in');
    await type(field, '000000');
    await press('Continue');
    await text('That code isn’t right.');
    expect(app.me).toBeNull();
    await type(field, '123456');
    await press('Continue');
    await type('New password', 'green kettle sings');
    await type('Password again', 'green kettle sinks');
    await press('Save and sign in');
    await text('The two passwords aren’t the same.');
    expect(app.me).toBeNull();
    await type('Password again', 'green kettle sings');
    await press('Save and sign in');
    await text('What are you looking for?');
    expect(server.sent.find((s) => s.path === '/auth/new-password')?.body).toMatchObject({ password: 'green kettle sings' });
  });
  it('can be started again', async () => {
    await begin();
    server.steps = ['second_step'];
    await press('Sign in');
    await screen.findByLabelText(field);
    await press('Start again');
    expect(await screen.findByLabelText('Password')).toBeTruthy();
  });
  it('ACC-6 a reset with a one-time code asks for it too', async () => {
    await begin();
    await press('Forgot password?');
    await press('I have a one-time code');
    await type('Email', 'maya@example.com');
    await type('Code', 'ABCDE-22345');
    await type('New password', 'green kettle sings');
    await type('Password again', 'green kettle sings');
    expect(screen.queryByLabelText(field)).toBeNull();
    await press('Change password');
    await type(field, '000000');
    await press('Change password');
    await text('That code isn’t right.');
    await type(field, '123456');
    await press('Change password');
    await text(/Signing in needs a new code/);
    expect(server.sent.at(-1)).toMatchObject({
      path: '/auth/reset',
      body: { email: 'maya@example.com', token: 'ABCDE-22345', password: 'green kettle sings', second: '123456' },
    });
  });
  it('is turned on in the app, which then shows the recovery codes once', async () => {
    await signedIn();
    await go('/account');
    await press('Turn on two-step sign-in');
    await type('Your password', 'right password');
    await press('Continue');
    await text('ABCDEFGH');
    await type(field, '123456');
    await press('Turn on');
    await text(/aaaa-bbbb-cccc/);
    await press('I have saved them');
    await text('On. 8 recovery codes left.');
  });
});
it('MEM-6 an owner gives a member a new password, and hears why when it isn’t allowed', async () => {
  await signedIn();
  await go('/workspace');
  await text(/Two-step sign-in is on/);
  await press(/^Sam/);
  await press('Give Sam a new password');
  await type('Your password', 'right password');
  await press('Make a new password');
  await text('abcd-efgh-jkmn-pqrs');
  expect(server.sent.at(-1)).toMatchObject({
    path: '/workspaces/ws-house0/members/user-sam0/password',
    body: { current: 'right password', mustChange: true },
  });
  await press('Close');
  await press(/^Kid/);
  await press('Give Kid a new password');
  await text(/The server admin can give them a new password/);
});
it('MEM-7 a comment written without a connection arrives later, with a message for the person named', async () => {
  await signedIn();
  await online(false);
  await go('/item/it-drill0');
  await type('Write a comment', 'Back on Sunday');
  await act(async () => (await screen.findByRole('checkbox', { name: 'Sam' })).props.onPress?.());
  await press('Add comment');
  await text('Back on Sunday');
  expect(server.as('user-sam0')('comment.list', { itemId: 'it-drill0' }).comments).toHaveLength(0);
  await online(true);
  await settled(() => expect(server.as('user-sam0')('comment.list', { itemId: 'it-drill0' }).comments).toMatchObject([{ by: 'Maya' }]));
  server.as('user-sam0')('comment.add', { id: 'co-answer', itemId: 'it-drill0', text: 'Fine', to: ['user-maya'] });
  await act(async () => void (await app.sync()));
  await text('Fine');
  await go('/messages');
  await text('Sam left you a comment on Cordless drill.');
});

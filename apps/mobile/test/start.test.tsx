import { fireEvent, screen } from '@testing-library/react-native';
import { asAddresses, readInvite } from '../src/screens/start';
import { labelPlace } from '../src/scanner';
import { newPhone, press, server, signedIn, type } from './app';

jest.setTimeout(20_000);
describe('connecting', () => {
  beforeEach(newPhone);
  it('SRV-3 asks for the server first, and NET-5 refuses an address without HTTPS', async () => {
    expect(await screen.findByText('Where is your WIMS server?')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Scan the code instead' })).toBeTruthy();
    await type('Server address', 'http://home.example.test');
    await press('Connect');
    expect(await screen.findByText(/must start with https/)).toBeTruthy();
    expect(server.sent).toEqual([]);
  });
  it('NET-9 explains the local network question, and what to do after saying no', async () => {
    expect(await screen.findByText(/may ask to find devices on your local network/)).toBeTruthy();
    await type('Server address', 'nowhere.example.test');
    await press('Connect');
    expect(await screen.findByText(/Privacy & Security, then Local Network/)).toBeTruthy();
  });
});
it('NET-4 sends the password only to the same server as before', async () => {
  await newPhone();
  await type('Server address', 'home.example.test');
  await press('Connect');
  await type('Email', 'maya@example.com');
  await type('Password', 'right password');
  // Another server takes over the address.
  server.secretKey.fill(7);
  await press('Sign in');
  expect(await screen.findByText(/leads to a different server/)).toBeTruthy();
  expect(server.sent.some((s) => s.path === '/auth/sign-in')).toBe(false);
});
it('ACC-1 the Enter key sends all that was typed, also when the phone is slow', async () => {
  await newPhone();
  await type('Server address', 'home.example.test');
  await press('Connect');
  await type('Email', 'maya@example.com');
  // The screen is still behind the keyboard by a few letters.
  await type('Password', 'right pass');
  await fireEvent(screen.getByLabelText('Password'), 'submitEditing', { nativeEvent: { text: 'right password' } });
  expect(await screen.findByRole('button', { name: 'Switch workspace. Now in Primary house' })).toBeTruthy();
});
it('a field that is left says what it holds, also when changes were lost', async () => {
  await newPhone();
  await type('Server address', 'h');
  await fireEvent(screen.getByLabelText('Server address'), 'endEditing', { nativeEvent: { text: 'home.example.test' } });
  await press('Connect');
  expect(await screen.findByLabelText('Password')).toBeTruthy();
});
it('signs in and shows this person’s things', async () => {
  await signedIn();
  expect(screen.getByRole('button', { name: 'Switch workspace. Now in Primary house' })).toBeTruthy();
});
it('MEM-1 reads the server and the invitation from one link', () => {
  expect(readInvite(' https://wims.example.com/join#abc_DEF-1 ')).toEqual({ address: 'https://wims.example.com', token: 'abc_DEF-1' });
  expect(readInvite('https://wims.example.com/')).toBeNull();
  expect(asAddresses('192.168.1.20:7430')).toEqual({ home: 'https://192.168.1.20:7430', public: '' });
  expect(asAddresses('wims.example.com')).toEqual({ home: '', public: 'https://wims.example.com' });
});
it('LOC-7 NET-7 reads the permanent place ID from a label, with or without an address', () => {
  const id = '0123456789abcdef0123456789abcdef';
  expect(labelPlace(id)).toBe(id);
  expect(labelPlace(`https://old-address.example.com/places/${id}`)).toBe(id);
  expect(labelPlace('https://example.com/hello')).toBeNull();
});

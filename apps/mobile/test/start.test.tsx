import { render, screen } from '@testing-library/react-native';
import Start from '../app/index';

it('shows the server version it connected to', async () => {
  globalThis.fetch = jest.fn(async () => ({ json: async () => ({ version: '9.9.9' }) })) as never;
  await render(<Start />);
  expect(await screen.findByText('Connected to server version 9.9.9')).toBeTruthy();
});

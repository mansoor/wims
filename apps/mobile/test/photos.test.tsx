import { act, fireEvent, screen } from '@testing-library/react-native';
import { schema } from '@wims/core';
import { router } from 'expo-router';
import { app } from '../src/state';
import { droppedVideos, sentPhotos } from './fakes/platform';
import { online, press, server, settled, signedIn, type } from './app';

const mockCamera = {
  takePictureAsync: async () => ({ uri: 'shot.jpg' }),
  recordAsync: async () => ({ uri: 'room.mov' }),
  stopRecording: () => undefined,
};
jest.mock('expo-camera', () => {
  const { useImperativeHandle } = jest.requireActual<typeof import('react')>('react');
  return {
    CameraView: ({ ref }: { ref?: import('react').Ref<unknown> }) => {
      useImperativeHandle(ref, () => mockCamera);
      return null;
    },
    useCameraPermissions: () => [{ granted: true, canAskAgain: true }, async () => undefined],
  };
});
jest.mock('expo-video', () => ({ useVideoPlayer: () => ({}), VideoView: () => null }));

jest.setTimeout(30_000);
beforeEach(signedIn);
const text = (t: string | RegExp) => screen.findAllByText(t);
const go = (to: string) => act(async () => router.push(to as never));
const withAi = async () => {
  server.ai = { rooms: true, items: true, names: ['Example AI'], consent: 'example' };
  await act(async () => app.setMe({ ...app.me!, ai: server.ai }));
};
const scans = () => server.world.w.db.select().from(schema.scans).all();
const record = async () => {
  await go('/scan/room');
  await type('What room is this? (optional)', 'Attic');
  await press('Record a video');
  await press('Start recording');
  await text('Keep the video on this phone');
};

it('SCN-3, SCN-9 a recorded room sends only its clearest pictures, and the video goes after the review', async () => {
  await record();
  await online(true);
  expect(sentPhotos.map((x) => x.split(' ')[0])).toEqual(['new-frame-1.jpg', 'new-frame-2.jpg']);
  expect(server.sent.some((s) => JSON.stringify(s.body).includes('room.mov'))).toBe(false);
  await press('Mark the places');
  await press('Save attic');
  await text(/is saved/);
  expect(droppedVideos).toHaveLength(1);
  await settled(() => expect(scans()[0]).toMatchObject({ status: 'accepted', purpose: 'room' }));
});
it('SCN-9 the video stays with the room when the person wants that, until they delete it', async () => {
  await record();
  await fireEvent.press((await screen.findAllByRole('checkbox', { name: 'Keep the video on this phone' })).at(-1)!);
  await press('Mark the places');
  await press('Save attic');
  await text(/is saved/);
  expect(droppedVideos).toHaveLength(0);
  await press(/^Open attic/i);
  await text('Video of this room');
  await press('Delete the video');
  expect(droppedVideos).toHaveLength(1);
  await settled(() => expect(screen.queryByText('Video of this room')).toBeNull());
});
it('BLK-2, BLK-13, AI-6 shelf photos taken offline wait, and are looked at once the phone reconnects', async () => {
  await withAi();
  server.consent = 'example';
  await act(async () => app.setMe({ ...app.me!, prefs: { ...app.me!.prefs, aiConsent: 'example' } }));
  await online(false);
  await go('/add/shelf');
  await press('Take a photo');
  await press(/^1 photo taken/);
  await press('Close');
  await press('Take a photo');
  await press(/^2 photos taken/);
  await press('Close');
  await press('Find items');
  await text('Waiting for a connection');
  expect(sentPhotos).toHaveLength(0);
  await online(true);
  expect(sentPhotos).toHaveLength(2);
  expect(server.asked).toHaveLength(1);
});
it('AI-6 nothing is sent before the person agrees, and saying no still lets them mark items by hand', async () => {
  await withAi();
  await go('/add/shelf');
  await press('Take a photo');
  await press('Find items');
  await text('Let AI look at your photos?');
  await text(/sends the photos you take to Example AI/);
  await press('Not now');
  await text('Mark the items');
  await online(true);
  expect(server.asked).toHaveLength(0);
});

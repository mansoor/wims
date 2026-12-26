import { clearFrames, momentsIn } from '@wims/core';
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { createVideoPlayer, type VideoPlayer } from 'expo-video';

const folder = () => {
  const d = new Directory(Paths.document, 'videos');
  if (!d.exists) d.create({ intermediates: true });
  return d;
};
const loaded = (player: VideoPlayer) =>
  new Promise<void>((done, fail) => {
    const check = (status: string) => {
      if (status === 'readyToPlay') done();
      else if (status === 'error') fail(new Error('The video could not be read.'));
    };
    player.addListener('statusChange', (e) => check(e.status));
    check(player.status);
    setTimeout(() => fail(new Error('The video took too long to open.')), 20_000);
  });

/** The clearest pictures of a recording. Only these leave the phone. */ // SCN-3
export async function framesFrom(uri: string, max: number): Promise<string[]> {
  const player = createVideoPlayer(uri);
  try {
    await loaded(player);
    const seconds = player.duration;
    const looked: { at: number; detail: number }[] = [];
    const moments = momentsIn(seconds);
    // A few at a time, because a phone's memory holds only so many pictures.
    for (let i = 0; i < moments.length; i += 8)
      for (const [k, small] of (await player.generateThumbnailsAsync(moments.slice(i, i + 8), { maxWidth: 320 })).entries()) {
        // Pictures of one size take more room as a file when they have more fine detail, and blur takes detail away.
        const saved = await (await ImageManipulator.manipulate(small).renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.7 });
        const file = new File(saved.uri);
        looked.push({ at: moments[i + k]!, detail: file.size });
        file.delete();
      }
    const uris: string[] = [];
    for (const at of clearFrames(looked, seconds, max)) {
      const [frame] = await player.generateThumbnailsAsync(at);
      if (!frame) continue;
      const image = await ImageManipulator.manipulate(frame).renderAsync();
      uris.push((await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.9 })).uri);
    }
    return uris;
  } finally {
    player.release();
  }
}
/** Moves a recording to where the system doesn't clean up. */
export async function keepVideo(uri: string, name: string): Promise<string> {
  const file = `${name}.${/\.(\w{2,4})$/.exec(uri)?.[1] ?? 'mp4'}`;
  await new File(uri).move(new File(folder(), file));
  return file;
}
export const videoFile = (name: string) => new File(folder(), name).uri;
export function dropVideo(name: string) {
  const f = new File(folder(), name);
  if (f.exists) f.delete();
}

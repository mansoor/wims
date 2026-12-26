import { Directory, File, Paths } from 'expo-file-system';
import { uploadAsync } from 'expo-file-system/legacy';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { newId } from '../ids';

export type Size = 'small' | 'large' | 'full';
type Source = { url: string; token: string };
const folder = () => {
  const d = new Directory(Paths.document, 'photos');
  if (!d.exists) d.create({ intermediates: true });
  return d;
};
/** Only names are stored, because the folder's full path changes with every app update. */
const at = (name: string) => new File(folder(), name);

/** Saves a smaller copy as JPEG. Writing the picture again leaves out its location and other hidden details. */
export async function keepPhoto(uri: string): Promise<string> {
  const first = await ImageManipulator.manipulate(uri).renderAsync();
  const longest = Math.max(first.width, first.height);
  const image =
    longest > 2400
      ? await ImageManipulator.manipulate(uri)
          .resize(first.width >= first.height ? { width: 2400 } : { height: 2400 })
          .renderAsync()
      : first;
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  const name = `new-${newId()}.jpg`;
  await new File(saved.uri).move(at(name));
  return name;
}
export async function sendPhoto(name: string, to: Source) {
  const file = at(name);
  if (!file.exists) return { status: 410, body: '' };
  const r = await uploadAsync(to.url, file.uri, {
    httpMethod: 'PUT',
    headers: { authorization: `Bearer ${to.token}`, 'x-client': 'app', 'content-type': 'image/jpeg' },
  });
  return { status: r.status, body: r.body };
}
/** Sends a picture that isn't saved, to ask what is on it. */ // ITM-1
export async function askAbout(uri: string, to: Source) {
  const image = await ImageManipulator.manipulate(uri).resize({ width: 1400 }).renderAsync();
  const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
  try {
    const r = await uploadAsync(to.url, saved.uri, {
      httpMethod: 'POST',
      headers: { authorization: `Bearer ${to.token}`, 'x-client': 'app', 'content-type': 'image/jpeg' },
    });
    return { status: r.status, body: r.body };
  } finally {
    new File(saved.uri).delete();
  }
}
/** Once sent, the picture stays on the phone under its own ID. */
export function photoSent(name: string, id: string) {
  const file = at(name);
  if (!file.exists) return;
  for (const size of ['small', 'large'] as const) {
    const to = at(`${id}-${size}.jpg`);
    if (!to.exists) file.copySync(to);
  }
  file.delete();
}
export const localPhoto = (name: string) => at(name).uri;
export function savedPhoto(id: string, size: Size): string | null {
  const f = at(`${id}-${size}.jpg`);
  return f.exists ? f.uri : null;
}
export async function fetchPhoto(id: string, size: Size, from: Source): Promise<string | null> {
  const to = at(`${id}-${size}.jpg`);
  if (to.exists) return to.uri;
  const part = at(`part-${newId()}`);
  try {
    await File.downloadFileAsync(from.url, part, { headers: { authorization: `Bearer ${from.token}`, 'x-client': 'app' } });
    if (to.exists) part.delete();
    else await part.move(at(`${id}-${size}.jpg`));
    return at(`${id}-${size}.jpg`).uri;
  } catch {
    if (part.exists) part.delete();
    return null;
  }
}
/** Deletes pictures of places and items this person can no longer see. */ // MEM-2
export function forgetPhotos(keep: Set<string>, waiting: Set<string>) {
  for (const f of folder().list()) {
    if (!(f instanceof File)) continue;
    const id = /^([a-z0-9]+)-(small|large|full)\.jpg$/.exec(f.name)?.[1];
    if (id ? !keep.has(id) : !waiting.has(f.name) && Date.now() - (f.modificationTime ?? 0) > 86_400_000) f.delete();
  }
}
export function forgetAllPhotos() {
  const d = folder();
  if (d.exists) d.delete();
}

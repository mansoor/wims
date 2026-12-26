import { newId } from '../ids';
import type { Size } from './photos';

const files = new Map<string, { blob: Blob; url: string }>();
const put = (name: string, blob: Blob) => files.set(name, { blob, url: URL.createObjectURL(blob) });
type Source = { url: string; token: string };
export async function keepPhoto(uri: string) {
  const name = `new-${newId()}.jpg`;
  put(name, await (await fetch(uri)).blob());
  return name;
}
export async function sendPhoto(name: string, to: Source) {
  const r = await fetch(to.url, {
    method: 'PUT',
    body: files.get(name)!.blob,
    headers: { authorization: `Bearer ${to.token}`, 'x-client': 'app', 'content-type': 'image/jpeg' },
  });
  return { status: r.status, body: await r.text() };
}
export async function askAbout(uri: string, to: Source) {
  const r = await fetch(to.url, {
    method: 'POST',
    body: await (await fetch(uri)).blob(),
    headers: { authorization: `Bearer ${to.token}`, 'x-client': 'app', 'content-type': 'image/jpeg' },
  });
  return { status: r.status, body: await r.text() };
}
export function photoSent(name: string, id: string) {
  const f = files.get(name);
  if (f) for (const size of ['small', 'large']) files.set(`${id}-${size}`, f);
}
export const localPhoto = (name: string) => files.get(name)?.url ?? '';
export const savedPhoto = (id: string, size: Size) => files.get(`${id}-${size}`)?.url ?? null;
export async function fetchPhoto(id: string, size: Size, from: Source) {
  const r = await fetch(from.url, { headers: { authorization: `Bearer ${from.token}`, 'x-client': 'app' } }).catch(() => null);
  if (!r?.ok) return null;
  put(`${id}-${size}`, await r.blob());
  return savedPhoto(id, size);
}
export const forgetPhotos = () => undefined;
export const forgetAllPhotos = () => files.clear();

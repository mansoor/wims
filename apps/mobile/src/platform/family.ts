import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import { newId } from '../ids';

const BACK = 'homeitems://family';
/** Opens the family's sign-in page. The code that comes back only works together with a secret that never left this phone. */ // ACC-11
export async function familySession(url: string): Promise<{ code: string; verifier: string; error: string } | null> {
  const verifier = `${newId()}${newId()}`;
  const mark = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier);
  const r = await WebBrowser.openAuthSessionAsync(`${url}?app=${mark}`, BACK);
  if (r.type !== 'success') return null;
  const q = new URLSearchParams(r.url.split('?')[1] ?? '');
  return { code: q.get('code') ?? '', verifier, error: q.get('signin-error') ?? 'failed' };
}

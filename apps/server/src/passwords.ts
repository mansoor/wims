import { AppError, LIMITS, t } from '@wims/core';
import { sha1 } from './keys';

const common = new Set(
  'password passwort passw pass letmein welcome iloveyou loveyou qwerty qwertyuiop qwertz azerty asdfgh asdfghjkl zxcvbn zxcvbnm admin administrator changeme default secret monkey dragon football baseball basketball soccer hockey superman batman spiderman pokemon princess sunshine shadow master michael jennifer jordan hunter trustno starwars computer internet samsung google facebook whatever freedom summer winter spring autumn january february march april june july august september october november december monday friday sunday family house home mother father baby love lovely hello helloworld testtest test testing guest user login access flower butterfly chocolate cookie cheese banana orange purple yellow liverpool arsenal chelsea manchester barcelona correcthorsebatterystaple wims whereismystuff'.split(
    ' ',
  ),
);
const plain = (p: string) =>
  p
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[3]/g, 'e')
    .replace(/[1!]/g, 'i')
    .replace(/[0]/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/[7]/g, 't');

/** Works without the internet: common words with digits added, repeats, and runs such as 123456789012. */
export function isWeak(password: string, about: string[] = []): boolean {
  const lower = password.toLowerCase();
  if (new Set(lower).size < 5) return true;
  for (let size = 1; size <= lower.length / 2; size++)
    if (
      lower
        .slice(0, size)
        .repeat(Math.ceil(lower.length / size))
        .startsWith(lower)
    )
      return true;
  let steps = 0;
  for (let i = 1; i < lower.length; i++) if (Math.abs(lower.charCodeAt(i) - lower.charCodeAt(i - 1)) === 1) steps++;
  if (steps >= lower.length - 2) return true;
  const words = [lower.replace(/[^a-z]+/g, ''), plain(lower.replace(/[\d\W_]+$/, '')).replace(/[^a-z]+/g, '')];
  const bare = (w: string) => {
    for (const c of common) if (w === c || w === c + c) return true;
    // Two common words joined, such as "welcomehome".
    for (const c of common) if (w.startsWith(c) && common.has(w.slice(c.length))) return true;
    return false;
  };
  if (words.some((w) => bare(w))) return true;
  return about.filter((a) => a.length > 3).some((a) => lower.replace(/[\d\W_]+/g, '') === a.toLowerCase().replace(/[\d\W_]+/g, ''));
}

export type LeakCheck = (password: string) => Promise<boolean>;
/** Sends only the first five characters of a hash, so the service never learns the password. */
export const askLeakService: LeakCheck = async (password) => {
  const hash = sha1(password);
  try {
    const r = await fetch(`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`, {
      headers: { 'add-padding': 'true' },
      signal: AbortSignal.timeout(2500),
    });
    if (!r.ok) return false;
    return (await r.text()).split('\n').some((line) => {
      const [tail, count] = line.trim().split(':');
      return tail === hash.slice(5) && Number(count) > 0;
    });
  } catch {
    return false; // A home server without internet still works, using the list above.
  }
};
/** At least 12 characters, and not a known leaked password. */ // ACC-2
export async function checkPassword(password: string, about: string[], leaked: LeakCheck | null) {
  if (password.length < LIMITS.passwordMin)
    throw new AppError('invalid', t('Use at least {n} characters.', { n: LIMITS.passwordMin }), { field: 'password' });
  if (password.length > 128) throw new AppError('invalid', t('That password is too long.'), { field: 'password' });
  if (isWeak(password, about) || (leaked && (await leaked(password))))
    throw new AppError('invalid', t('That password is easy to guess or was found in a data leak. Please choose another.'), {
      field: 'password',
    });
}

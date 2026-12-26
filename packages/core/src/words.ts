import { t } from './i18n';

/** Small text helpers shared by naming, search and duplicate checks. */
const IRREGULAR: Record<string, string> = {
  shelves: 'shelf',
  knives: 'knife',
  scarves: 'scarf',
  batteries: 'battery',
  glasses: 'glasses',
  scissors: 'scissors',
  pliers: 'pliers',
  goggles: 'goggles',
  jeans: 'jeans',
  boxes: 'box',
  brushes: 'brush',
  torches: 'torch',
  wrenches: 'wrench',
  dishes: 'dish',
  children: 'child',
};
const STOP = new Set('a an the of for to with and or in on at my our some thing things something stuff item that is are'.split(' '));

export const plain = (s: string) =>
  (/^[ -~]*$/.test(s) ? s : s.normalize('NFD').replace(/\p{M}/gu, ''))
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export function singular(word: string): string {
  if (IRREGULAR[word]) return IRREGULAR[word];
  if (word.length > 4 && word.endsWith('ies')) return word.slice(0, -3) + 'y';
  if (word.length > 3 && word.endsWith('s') && !/(ss|us|is)$/.test(word)) return word.slice(0, -1);
  return word;
}
export const wordsOf = (s: string) =>
  plain(s)
    .split(' ')
    .filter((w) => w && !STOP.has(w))
    .map(singular);

/** Edits needed to turn one word into another; swapped neighbors count as one. Stops early past `max`. */
export function editDistance(a: string, b: string, max = 3): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let before: number[] = [];
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, before[j - 2]! + 1);
      row.push(v);
      best = Math.min(best, v);
    }
    if (best > max) return max + 1;
    before = prev;
    prev = row;
  }
  return prev[b.length]!;
}
/** How many typing errors a word of this length may have. */
export const allowedErrors = (length: number) => (length < 4 ? 0 : length < 8 ? 1 : 2);

/** 0 to 1: how likely two names mean the same thing. */ // ITM-8, BLK-7
export function nameSimilarity(a: string, b: string): number {
  const x = [...new Set(wordsOf(a))];
  const y = [...new Set(wordsOf(b))];
  if (!x.length || !y.length) return 0;
  if (x.join(' ') === y.join(' ')) return 1;
  let hits = 0;
  for (const w of x) if (y.some((v) => v === w || editDistance(v, w, 2) <= Math.min(1, allowedErrors(w.length)))) hits++;
  return (2 * hits) / (x.length + y.length);
}
export const DUPLICATE_AT = 0.8;

export const isPlural = (name: string) => {
  const last = plain(name.split(',')[0]!).split(' ').pop() ?? '';
  return last.length > 3 && /s$/.test(last) && !/(ss|us|is|lens)$/.test(last);
};
/** "Cordless drill" becomes "cordless drill", but "HDMI cable" stays. */
export const midSentence = (name: string) => (/^\p{Lu}[\p{Ll}'’-]*(\s|,|$)/u.test(name) ? name[0]!.toLowerCase() + name.slice(1) : name);

/** Why coming back from the family's own sign-in server didn't work. */ // ACC-11
export const familyProblem = (code: string) =>
  code === 'no-account'
    ? t('No account here uses that sign-in. Ask for an invitation first.')
    : code === 'unverified'
      ? t('Your family sign-in server hasn’t confirmed your email address yet, so it can’t be used here.')
      : code === 'not-connected'
        ? t('Sign in with your password first, then connect the family sign-in under Your account.')
        : code === 'taken'
          ? t('That family sign-in already belongs to another account here.')
          : code === 'disabled'
            ? t('This account is turned off. Ask the server admin.')
            : t('The family sign-in didn’t work. Please try again.');

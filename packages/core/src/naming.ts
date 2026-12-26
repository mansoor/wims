import { t } from './i18n';
import { plain } from './words';
import type { PlaceType } from './config';

const key = (s: string) => plain(s);

/** Adds the next free number when the name is taken. */ // auto-naming rule 6
export function uniqueName(name: string, siblings: string[]): string {
  const taken = new Set(siblings.map(key));
  if (!taken.has(key(name))) return name;
  const base = name.replace(/\s+\d+$/, '');
  let n = Number(/\s+(\d+)$/.exec(name)?.[1] ?? 1) + 1;
  while (taken.has(key(`${base} ${n}`))) n++;
  return `${base} ${n}`;
}

/** Always numbers, starting at 1: "Metal rack 1". */
export function numberedName(base: string, siblings: string[]): string {
  const taken = new Set(siblings.map(key));
  let n = 1;
  while (taken.has(key(`${base} ${n}`))) n++;
  return `${base} ${n}`;
}

const capital = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

/** The auto-naming rules from the requirements. */ // LOC-1
export function suggestPlaceName(p: { type: PlaceType; kind: string; color?: string; label?: string }, siblings: string[]): string {
  const kind = p.kind.trim().toLowerCase();
  switch (p.type) {
    case 'area':
    case 'room':
      return uniqueName(capital(kind || t('room')), siblings);
    case 'unit': {
      const described = p.color && !kind.includes(p.color.toLowerCase()) ? `${p.color} ${kind || t('unit')}` : kind || t('unit');
      return numberedName(capital(described.toLowerCase()), siblings);
    }
    case 'section':
      return numberedName(capital(kind || t('shelf')), siblings);
    case 'container': {
      if (p.label?.trim()) {
        const label = capital(p.label.trim().replace(/\s+/g, ' ').slice(0, 60));
        return uniqueName(/\b(bin|box|bag|basket|case|crate)\b/i.test(label) ? label : `${label} ${kind || 'bin'}`, siblings);
      }
      return numberedName(capital([p.color?.toLowerCase(), kind || 'bin'].filter(Boolean).join(' ')), siblings);
    }
  }
}

const UNIT_LETTER: [RegExp, string][] = [
  [/rack|shelving|shelves/, 'R'],
  [/cabinet|cupboard/, 'C'],
  [/closet|wardrobe/, 'W'],
  [/dresser|chest/, 'D'],
  [/desk|table/, 'T'],
];
const SECTION_LETTER: [RegExp, string][] = [
  [/shelf/, 'S'],
  [/drawer/, 'D'],
  [/door/, 'O'],
  [/hook/, 'H'],
];
const CONTAINER_PREFIX: [RegExp, string][] = [
  [/box|crate|case/, 'BOX'],
  [/bag|backpack/, 'BAG'],
];
const pick = (list: [RegExp, string][], text: string, other: string) => list.find(([re]) => re.test(text))?.[1] ?? other;

function roomCode(name: string): string {
  const number = /\s(\d+)$/.exec(name)?.[1] ?? '';
  const letters = plain(name)
    .replace(/[^a-z]/g, '')
    .toUpperCase();
  return (letters.slice(0, 3) || 'PLC') + number;
}

/** Builds a short code such as GAR-R1-S2 or BIN-014. `taken` holds every code used in the workspace. */ // LOC-6
export function placeCode(p: { type: PlaceType; name: string; kind: string }, parentCode: string | null, taken: Set<string>): string {
  const text = `${p.kind} ${p.name}`.toLowerCase();
  if (p.type === 'container') {
    const prefix = pick(CONTAINER_PREFIX, p.kind.toLowerCase() || text, 'BIN');
    let top = 0;
    for (const c of taken) if (c.startsWith(prefix + '-')) top = Math.max(top, Number(c.slice(prefix.length + 1)) || 0);
    return `${prefix}-${String(top + 1).padStart(3, '0')}`;
  }
  if (p.type === 'area' || p.type === 'room') {
    const base = (parentCode ? parentCode + '-' : '') + roomCode(p.name);
    if (!taken.has(base)) return base;
    for (let n = 2; ; n++) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
  }
  const letter = p.type === 'unit' ? pick(UNIT_LETTER, text, 'U') : pick(SECTION_LETTER, text, 'P');
  const base = (parentCode ? parentCode + '-' : '') + letter;
  const wanted = Number(/\s(\d+)$/.exec(p.name)?.[1] ?? 0);
  if (wanted && !taken.has(base + wanted)) return base + wanted;
  for (let n = 1; ; n++) if (!taken.has(base + n)) return base + n;
}

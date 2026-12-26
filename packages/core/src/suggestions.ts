import { z } from 'zod';
import { PLACE_TYPES } from './config';
import * as f from './fields';
import { area, center, cleanBox, contains, overlap } from './geometry';
import { t, tn } from './i18n';
import { suggestPlaceName } from './naming';
import type { Box, ItemSuggestion, Place, PlaceSuggestion, ScanSuggestions } from './schema';
import type { Tree } from './tree';
import { DUPLICATE_AT, nameSimilarity } from './words';

export const emptySuggestions = (): ScanSuggestions => ({ items: [], places: [], roomType: '', goneItemIds: [] });
/** Below this, a suggestion starts unticked under "Check these first". */ // BLK-7
export const SURE_AT = 0.6;

const nullableBox = f.box.nullable();
const itemSuggestion: z.ZodType<ItemSuggestion> = z.object({
  id: f.id,
  n: z.number().int(),
  photoId: f.id,
  box: nullableBox,
  name: f.short,
  category: f.short,
  quantity: f.quantity,
  color: f.short,
  brand: f.short,
  tags: f.tags,
  keywords: z.string().max(400),
  confidence: f.fraction,
  on: z.boolean(),
  flag: z.enum(['', 'unsure', 'duplicate', 'gone']),
  container: z.boolean(),
  placeId: f.id.nullable(),
  duplicateOf: z.object({ id: f.id, name: z.string(), quantity: z.number(), place: z.string() }).nullable(),
  duplicateChoice: z.enum(['new', 'add', 'skip']),
  drawn: z.boolean(),
});
const placeSuggestion: z.ZodType<PlaceSuggestion> = z.object({
  id: f.id,
  n: z.number().int(),
  photoId: f.id,
  box: nullableBox,
  type: z.enum(PLACE_TYPES),
  kind: f.short,
  name: f.short,
  color: f.short,
  label: f.short,
  wall: f.short,
  side: f.short,
  landmark: f.short,
  sections: z.object({ kind: f.short, count: z.number().int().min(0).max(30), boxes: z.array(nullableBox).max(30) }),
  confidence: f.fraction,
  accepted: z.boolean(),
  flag: z.enum(['', 'unsure', 'known', 'changed']),
  matchId: f.id.nullable(),
  drawn: z.boolean(),
});
export const suggestionsSchema: z.ZodType<ScanSuggestions> = z.object({
  items: z.array(itemSuggestion).max(400),
  places: z.array(placeSuggestion).max(200),
  roomType: f.short,
  goneItemIds: z.array(f.id).max(1000),
});

/** What an AI provider returns for one photo, already checked. */
export type FoundItem = {
  photo: number;
  name: string;
  category: string;
  quantity: number;
  color: string;
  brand: string;
  tags: string[];
  keywords: string;
  confidence: number;
  container: boolean;
  shelf: number;
  box: Box | null;
};
export type FoundPlace = {
  photo: number;
  type: 'unit' | 'container';
  kind: string;
  color: string;
  label: string;
  wall: string;
  side: string;
  landmark: string;
  sectionKind: string;
  sectionCount: number;
  sectionBoxes: (Box | null)[];
  confidence: number;
  box: Box | null;
};

const blankItem = {
  category: '',
  quantity: 1,
  color: '',
  brand: '',
  tags: [],
  keywords: '',
  confidence: 1,
  flag: '',
  container: false,
  duplicateOf: null,
  duplicateChoice: 'new',
} as const;
/** An item the person drew themselves. */ // BLK-8, BLK-14
export const drawnItem = (o: {
  id: string;
  n: number;
  photoId: string;
  box: Box | null;
  name: string;
  placeId: string | null;
  quantity?: number;
}): ItemSuggestion => ({
  ...blankItem,
  ...o,
  tags: [],
  quantity: o.quantity ?? 1,
  box: o.box && cleanBox(o.box),
  on: !!o.name.trim(),
  drawn: true,
});
export const drawnPlace = (o: {
  id: string;
  n: number;
  photoId: string;
  box: Box | null;
  name: string;
  type: PlaceSuggestion['type'];
  kind: string;
  sections?: number;
}): PlaceSuggestion => ({
  id: o.id,
  n: o.n,
  photoId: o.photoId,
  box: o.box && cleanBox(o.box),
  type: o.type,
  kind: o.kind,
  name: o.name,
  color: '',
  label: '',
  wall: '',
  side: '',
  landmark: '',
  sections: { kind: 'shelf', count: o.sections ?? 0, boxes: [] },
  confidence: 1,
  accepted: true,
  flag: '',
  matchId: null,
  drawn: true,
});
export const renumber = <T extends { n: number }>(list: T[]): T[] => list.map((x, i) => ({ ...x, n: i + 1 }));

type Known = { id: string; name: string; category: string; quantity: number; placeId: string | null };
export function findDuplicate(name: string, known: Known[], tree: Tree): ItemSuggestion['duplicateOf'] {
  let best: Known | null = null;
  let score = DUPLICATE_AT;
  for (const k of known) {
    const v = nameSimilarity(name, k.name);
    if (v >= score && (v > score || !best)) [best, score] = [k, v];
  }
  return best && { id: best.id, name: best.name, quantity: best.quantity, place: tree.get(best.placeId)?.name ?? t('Unsorted') };
}

/** Turns raw findings into a review list: no repeats, unsure and duplicate ones first to check. */
export function reviewItems(
  found: FoundItem[],
  o: { photoIds: string[]; placeId: string | null; tree: Tree; known: Known[]; id: (n: number) => string },
): ScanSuggestions {
  // BLK-12: the same thing in overlapping photos, or found twice in one, appears once.
  const kept: FoundItem[] = [];
  for (const item of [...found].sort((a, b) => b.confidence - a.confidence)) {
    const twin = kept.find(
      (k) =>
        nameSimilarity(k.name, item.name) >= DUPLICATE_AT &&
        (k.photo !== item.photo ? sameThing(k, item) : !!k.box && !!item.box && overlap(k.box, item.box) > 0.5),
    );
    if (twin) twin.quantity = Math.max(twin.quantity, item.quantity);
    else kept.push({ ...item });
  }
  kept.sort((a, b) => a.photo - b.photo || rowOf(a.box) - rowOf(b.box) || (a.box?.x ?? 0) - (b.box?.x ?? 0));
  const shelves = o.placeId ? o.tree.children(o.placeId).filter((p) => p.type === 'section') : [];
  const here = o.placeId ? new Set(o.tree.subtree(o.placeId).map((p) => p.id)) : new Set<string>();
  const already = o.known.filter((k) => k.placeId && here.has(k.placeId));
  // What is in a closed bin can't be seen, so it isn't missed either.
  const inSight = new Set([o.placeId, ...shelves.map((p) => p.id)]);
  const seen = new Set<string>();
  const items: ItemSuggestion[] = [];
  for (const k of kept) {
    // BLK-17: things already saved on this shelf aren't offered again.
    const match = already.find((a) => !seen.has(a.id) && nameSimilarity(a.name, k.name) >= DUPLICATE_AT);
    if (match) {
      seen.add(match.id);
      continue;
    }
    const duplicateOf = findDuplicate(k.name, o.known, o.tree);
    const flag = k.confidence < SURE_AT ? 'unsure' : duplicateOf ? 'duplicate' : '';
    items.push({
      id: o.id(items.length + 1),
      n: items.length + 1,
      photoId: o.photoIds[k.photo]!,
      box: k.box && cleanBox(k.box),
      name: k.name,
      category: k.category,
      quantity: k.quantity,
      color: k.color,
      brand: k.brand,
      tags: k.tags,
      keywords: k.keywords,
      confidence: k.confidence,
      on: !flag,
      flag,
      container: k.container,
      placeId: shelves[Math.min(k.shelf, shelves.length) - 1]?.id ?? o.placeId,
      duplicateOf,
      duplicateChoice: 'new',
      drawn: false,
    });
  }
  return {
    items,
    places: [],
    roomType: '',
    goneItemIds: already.length && seen.size ? already.filter((a) => inSight.has(a.placeId) && !seen.has(a.id)).map((a) => a.id) : [],
  };
}
const rowOf = (b: Box | null) => (b ? Math.round((b.y + b.h) * 5) : 0);
const sameThing = (a: FoundItem, b: FoundItem) =>
  (a.brand || '') === (b.brand || '') && (a.color || '').toLowerCase() === (b.color || '').toLowerCase();

/** Names every found place by the auto-naming rules, and matches places already saved. */ // LOC-1, SCN-8
export function reviewPlaces(
  found: FoundPlace[],
  o: { photoIds: string[]; roomId: string | null; roomType: string; tree: Tree; id: (n: number) => string },
): ScanSuggestions {
  const kept: FoundPlace[] = [];
  for (const p of [...found].sort((a, b) => b.confidence - a.confidence)) {
    const twin = kept.some(
      (k) =>
        k.kind === p.kind &&
        k.color === p.color &&
        k.label === p.label &&
        (k.photo === p.photo ? !!k.box && !!p.box && overlap(k.box, p.box) > 0.4 : !!k.landmark && k.landmark === p.landmark),
    );
    if (!twin) kept.push(p);
  }
  kept.sort((a, b) => (a.type === b.type ? 0 : a.type === 'unit' ? -1 : 1) || a.photo - b.photo || (a.box?.x ?? 0) - (b.box?.x ?? 0));
  const existing = o.roomId ? o.tree.subtree(o.roomId).filter((p) => p.id !== o.roomId) : [];
  const names = existing.filter((p) => p.type === 'unit').map((p) => p.name);
  const binNames = [...o.tree.byId.values()].filter((p) => p.type === 'container').map((p) => p.name);
  const used = new Set<string>();
  const places = kept.map((p, i): PlaceSuggestion => {
    const plain = p.type === 'container' ? binNames : names;
    const fresh = () => suggestPlaceName({ type: p.type, kind: p.kind, color: p.color, label: p.label }, plain);
    const match = existing.find((e) => !used.has(e.id) && e.type === p.type && sameKind(e, p));
    if (match) used.add(match.id);
    const had = match ? o.tree.children(match.id).filter((c) => c.type === 'section').length : 0;
    const name = match?.name ?? fresh();
    if (!match) plain.push(name);
    return {
      id: o.id(i + 1),
      n: i + 1,
      photoId: o.photoIds[p.photo]!,
      box: p.box && cleanBox(p.box),
      type: p.type,
      kind: p.kind,
      name,
      color: p.color,
      label: p.label,
      wall: p.wall,
      side: p.side,
      landmark: p.landmark,
      sections: { kind: p.sectionKind || 'shelf', count: p.sectionCount, boxes: p.sectionBoxes },
      confidence: p.confidence,
      accepted: p.confidence >= SURE_AT,
      flag: p.confidence < SURE_AT ? 'unsure' : !match ? '' : p.sectionCount > had ? 'changed' : 'known',
      matchId: match?.id ?? null,
      drawn: false,
    };
  });
  return { items: [], places, roomType: o.roomType, goneItemIds: [] };
}
const sameKind = (e: Place, p: FoundPlace) =>
  p.type === 'container'
    ? !!p.label && nameSimilarity(e.name, p.label) >= DUPLICATE_AT
    : e.kind === p.kind &&
      (e.color.toLowerCase() === p.color.toLowerCase() || !e.color || !p.color) &&
      (e.landmark === p.landmark || !e.landmark || !p.landmark);

/** The unit a bin stands in, and which of its shelves, judged by where they are on the photo. */
export function shelfFor(bin: PlaceSuggestion, units: PlaceSuggestion[]): { unit: PlaceSuggestion; section: number } | null {
  if (!bin.box) return null;
  const spot = center(bin.box);
  const unit = units
    .filter((u) => u.photoId === bin.photoId && u.box && contains(u.box, spot))
    .sort((a, b) => area(a.box!) - area(b.box!))[0];
  if (!unit) return null;
  const count = unit.sections.count;
  const known = unit.sections.boxes.findIndex((b) => b && contains(b, spot));
  const guess = Math.min(count - 1, Math.floor(((spot[1] - unit.box!.y) / (unit.box!.h || 1)) * count));
  return { unit, section: count ? (known >= 0 ? known : guess) : -1 };
}

export const mergeItems = (list: ItemSuggestion[], ids: string[], name: string): ItemSuggestion[] => {
  const parts = list.filter((i) => ids.includes(i.id));
  const first = parts[0];
  if (!first || parts.length < 2) return list;
  const boxes = parts.filter((p) => p.photoId === first.photoId && p.box).map((p) => p.box!);
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  const box = boxes.length
    ? cleanBox({ x, y, w: Math.max(...boxes.map((b) => b.x + b.w)) - x, h: Math.max(...boxes.map((b) => b.y + b.h)) - y })
    : null;
  const merged: ItemSuggestion = {
    ...first,
    name,
    box,
    quantity: 1,
    flag: '',
    on: true,
    duplicateOf: null,
    tags: [...new Set(parts.flatMap((p) => p.tags))],
  };
  return renumber(list.filter((i) => i.id === first.id || !ids.includes(i.id)).map((i) => (i.id === first.id ? merged : i)));
};
/** Replaces one suggestion with several. Boxes share out the old one side by side unless the person drew them. */
export const splitItemSuggestion = (
  list: ItemSuggestion[],
  id: string,
  parts: { id: string; name: string; box?: Box | null }[],
): ItemSuggestion[] =>
  renumber(
    list.flatMap((i) => {
      if (i.id !== id) return [i];
      const slice = (k: number): Box | null => i.box && { ...i.box, x: i.box.x + (i.box.w / parts.length) * k, w: i.box.w / parts.length };
      return parts.map((p, k): ItemSuggestion => ({
        ...i,
        id: p.id,
        name: p.name,
        box: p.box === undefined ? slice(k) : p.box,
        quantity: 1,
        flag: '',
        on: !!p.name.trim(),
        duplicateOf: null,
      }));
    }),
  );
export const tickedCount = (list: ItemSuggestion[]) =>
  list.filter((i) => i.on && i.flag !== 'gone' && !(i.duplicateOf && i.duplicateChoice === 'skip')).length;

// --- What the review screens show, the same on phone and web ---
/** Unsure ones and possible duplicates come first. */ // BLK-7
export const reviewGroups = (list: ItemSuggestion[]) => ({
  check: list.filter((i) => i.flag),
  fine: list.filter((i) => !i.flag),
});
/** The line under a suggestion: why to check it, or where it goes. */
export function itemNote(i: ItemSuggestion, shelves: { id: string; name: string }[]): { text: string; alert: boolean } {
  if (!i.name.trim()) return { text: t('Needs a name'), alert: true };
  if (i.duplicateOf && i.duplicateChoice === 'add')
    return { text: t('Adds to the {n} you have in {place}', { n: i.duplicateOf.quantity, place: i.duplicateOf.place }), alert: false };
  if (i.flag === 'duplicate' && i.duplicateOf)
    return { text: t('You have {n} in {place}', { n: i.duplicateOf.quantity, place: i.duplicateOf.place }), alert: true };
  if (i.flag === 'unsure') return { text: t('Not sure what this is'), alert: true };
  const shelf = shelves.find((s) => s.id === i.placeId)?.name;
  if (i.container) return { text: [shelf, t('A box that can hold things')].filter(Boolean).join(' · '), alert: false }; // BLK-16
  return { text: shelf ?? i.category, alert: false };
}
export function placeNote(p: PlaceSuggestion): { text: string; alert: boolean } {
  if (p.flag === 'unsure' && !p.accepted) return { text: t('Please check'), alert: true };
  const { kind, count } = p.sections;
  const inside = !count
    ? ''
    : /drawer/.test(kind)
      ? tn(count, '{count} drawer', '{count} drawers')
      : /door/.test(kind)
        ? tn(count, '{count} door', '{count} doors')
        : /hook/.test(kind)
          ? tn(count, '{count} hook', '{count} hooks')
          : tn(count, '{count} shelf', '{count} shelves');
  return {
    text:
      [p.flag === 'known' && t('Already saved'), p.flag === 'changed' && t('Already saved, now has'), inside].filter(Boolean).join(' · ') ||
      p.landmark ||
      p.label,
    alert: false,
  };
}
/** After a rescan, what is new or different is asked about. The rest only needs to be there on request. */ // SCN-8
export const placeGroups = (list: PlaceSuggestion[]) => ({
  news: list.filter((p) => p.flag !== 'known'),
  same: list.filter((p) => p.flag === 'known'),
});
/** The person has looked at it and says it's right. */
export const confirmItem = (list: ItemSuggestion[], id: string, set: Partial<ItemSuggestion> = {}): ItemSuggestion[] =>
  list.map((i) => {
    if (i.id !== id) return i;
    const next = { ...i, ...set };
    return { ...next, flag: '', on: !!next.name.trim() && !(next.duplicateOf && next.duplicateChoice === 'skip') };
  });
/** Everything goes to another place. Shelves belong to the old one, so they are forgotten. */ // BLK-9
export const moveAll = (list: ItemSuggestion[], placeId: string | null): ItemSuggestion[] => list.map((i) => ({ ...i, placeId }));
export const tickAll = (list: ItemSuggestion[]): ItemSuggestion[] => {
  const all = list.every((i) => i.on || !i.name.trim());
  return list.map((i) => ({
    ...i,
    on: !all && !!i.name.trim(),
    duplicateChoice: i.duplicateChoice === 'skip' ? 'new' : i.duplicateChoice,
  }));
};
/** Two suggestions that are the same thing: the first stays. */ // SCN-5
export const samePlace = (list: PlaceSuggestion[], keep: string, drop: string): PlaceSuggestion[] =>
  renumber(
    list.filter((p) => p.id !== drop).map((p) => (p.id === keep ? { ...p, accepted: true, flag: p.flag === 'unsure' ? '' : p.flag } : p)),
  );
/** The unit kinds offered when a person draws or corrects a place. */
export const PLACE_KINDS = [
  'metal rack',
  'shelving unit',
  'cabinet',
  'closet',
  'dresser',
  'desk',
  'drawers',
  'pegboard',
  'bin',
  'box',
  'basket',
  'bag',
] as const;
export const isContainerKind = (kind: string) => /\b(bin|box|basket|bag|crate|case|tote|jar)\b/.test(kind);

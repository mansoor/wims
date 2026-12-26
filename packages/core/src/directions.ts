import { t } from './i18n';
import { capitalized } from './dates';
import { isPlural, midSentence, plain } from './words';
import type { Tree } from './tree';
import type { Outline, Photo, Place, Point } from './schema';

export type DirectionStep = {
  placeId: string;
  /** Short name for the step button: Rack, Shelf, Bin. */
  label: string;
  words: string;
  caption: string;
  photo: { id: string; points: Point[] | null } | null;
  /** The place whose photo is missing, so the app can offer to add one. */ // FND-5
  photoPlaceId: string;
};

const ORDINALS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth', 'tenth'];
const ordinal = (n: number) => t(ORDINALS[n - 1] ?? `${n}th`);
const needsThe = (name: string) => !/\d$/.test(name) && !/['’]s\b/.test(name);

/** "the garage", "Bedroom 2", "Sam's room" */
export const roomPhrase = (name: string) => (needsThe(name) ? t('the {name}', { name: midSentence(name) }) : name);

/** "second from the top", counted among neighbors of the same kind. */
function orderWords(place: Place, tree: Tree): { short: string; caption: string } | null {
  const kind = place.kind || (/^(shelf|drawer|door)\b/i.exec(place.name)?.[1]?.toLowerCase() ?? '');
  if (!/shelf|drawer|door/.test(kind)) return null;
  const same = tree.children(place.parentId).filter((p) => p.type === 'section' && (p.kind || kind) === kind);
  const n = same.findIndex((p) => p.id === place.id) + 1;
  if (n < 1 || same.length < 2) return null;
  const across = /door/.test(kind);
  const from = across ? t('from the left') : t('from the top');
  if (n === 1)
    return across
      ? { short: t('the one on the left'), caption: t('Left {kind}', { kind }) }
      : { short: t('the top one'), caption: t('Top {kind}', { kind }) };
  if (n === same.length)
    return across
      ? { short: t('the one on the right'), caption: t('Right {kind}', { kind }) }
      : { short: t('the bottom one'), caption: t('Bottom {kind}', { kind }) };
  return {
    short: t('the {nth} {from}', { nth: ordinal(n), from }),
    caption: capitalized(t('{nth} {kind} {from}', { nth: ordinal(n), kind, from })),
  };
}

const position = (p: Place) => p.landmark || p.side || p.wall;
export const positionText = (p: Pick<Place, 'wall' | 'side' | 'landmark'>) =>
  capitalized([p.wall, p.side, p.landmark].filter(Boolean).join(', '));

function containerPhrase(p: Place): string {
  const color = p.color && !plain(p.name).includes(plain(p.color)) ? p.color.toLowerCase() + ' ' : '';
  return needsThe(p.name) ? t('the {color}{name}', { color, name: p.name }) : p.name;
}
const stepLabel = (p: Place) =>
  capitalized(p.kind || { area: t('area'), room: t('room'), unit: t('unit'), section: t('section'), container: t('bin') }[p.type])
    .split(' ')
    .pop()!
    .replace(/^./, (c) => c.toUpperCase());

/** Finds a photo that shows `place`, with its outline. */
function photoFor(place: Place, photos: Photo[], outlines: Outline[]): DirectionStep['photo'] {
  const ofParent = photos.filter((x) => x.kind === 'place' && x.placeId === place.parentId && !x.deletedAt);
  for (const photo of ofParent.sort((a, b) => a.sort - b.sort)) {
    const o = outlines.find((x) => x.placeId === place.id && x.photoId === photo.id && !x.deletedAt);
    if (o) return { id: photo.id, points: o.points };
  }
  // Without an outline, a picture of the place itself still shows what to look for.
  const own = photos.filter((x) => x.kind === 'place' && x.placeId === place.id && !x.deletedAt).sort((a, b) => a.sort - b.sort)[0];
  return own ? { id: own.id, points: null } : null;
}

/** Builds directions from saved names, positions and photos only. AI is never asked. */ // FND-3, FND-4
export function buildDirections(
  item: { name: string } | null,
  placeId: string | null,
  tree: Tree,
  photos: Photo[],
  outlines: Outline[],
): { steps: DirectionStep[]; line: string } {
  const chain = tree.chain(placeId);
  if (!chain.length) return { steps: [], line: t('Unsorted') };
  let split = chain.findIndex((p) => p.type !== 'area' && p.type !== 'room');
  if (split < 0) split = chain.length;
  const rooms = chain.slice(0, split);
  const rest = chain.slice(split);
  const roomWords = rooms.length
    ? t('In {room}', {
        room: rooms
          .map((r) => roomPhrase(r.name))
          .reverse()
          .join(', '),
      })
    : '';
  const steps: DirectionStep[] = [];

  if (!rest.length) {
    const room = rooms[rooms.length - 1]!;
    const where = position(room);
    steps.push({
      placeId: room.id,
      label: stepLabel(room),
      words: t('Go to {room}{where}.', {
        room: rooms
          .map((r) => roomPhrase(r.name))
          .reverse()
          .join(', '),
        where: where ? `, ${where}` : '',
      }),
      caption: [room.name, where].filter(Boolean).join(', '),
      photo: photoFor(room, photos, outlines),
      photoPlaceId: room.id,
    });
  }
  rest.forEach((p, i) => {
    const where = position(p);
    const order = orderWords(p, tree);
    const start = i === 0 && roomWords ? roomWords + ', ' : '';
    const verb = (text: string) => (start ? start + text : capitalized(text));
    let words: string;
    let caption: string;
    if (p.type === 'container') {
      const phrase = containerPhrase(p);
      words = verb(t('open {bin}{where}', { bin: phrase, where: where ? ' ' + where : '' })) + '.';
      caption = capitalized([phrase.replace(new RegExp(`^${t('the {name}', { name: '' })}`), ''), where].filter(Boolean).join(', '));
    } else if (p.type === 'section') {
      const opens = /drawer|door/.test(p.kind + p.name.toLowerCase());
      const tail = order?.short ?? where;
      words = verb((opens ? t('open {name}', { name: p.name }) : t('look at {name}', { name: p.name })) + (tail ? `, ${tail}` : '')) + '.';
      caption = order?.caption ?? [p.name, where].filter(Boolean).join(', ');
    } else {
      words = verb(t('go to {name}', { name: p.name }) + (where ? `, ${where}` : '')) + '.';
      caption =
        i === 0 && rooms.length && where ? `${rooms[rooms.length - 1]!.name}, ${where}` : [p.name, where].filter(Boolean).join(', ');
    }
    steps.push({
      placeId: p.id,
      label: stepLabel(p),
      words,
      caption,
      photo: photoFor(p, photos, outlines),
      photoPlaceId: p.parentId ?? p.id,
    });
  });

  const last = chain[chain.length - 1]!;
  if (item) {
    const name = midSentence(item.name);
    const many = isPlural(item.name);
    const inside = last.type === 'container' || /drawer|door|cabinet|closet/.test(last.kind);
    const sentence = inside
      ? t(many ? 'The {item} are inside.' : 'The {item} is inside.', { item: name })
      : t(many ? 'The {item} are there.' : 'The {item} is there.', { item: name });
    steps[steps.length - 1]!.words += ' ' + sentence;
  }
  const line = [
    ...rooms.map((r) => r.name),
    ...rest.flatMap((p) => {
      const order = orderWords(p, tree);
      if (order) return [order.caption[0]!.toLowerCase() + order.caption.slice(1)];
      return p.type === 'unit' && position(p) ? [position(p), p.name] : [p.name];
    }),
  ].join(', ');
  return { steps, line };
}

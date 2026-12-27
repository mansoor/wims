import { AppError, commands, execute, registry, type ArgsOf, type CommandName } from '@wims/core';
import sharp from 'sharp';
import { newId } from './auth';
import { coreDb } from './db';
import type { Deps } from './deps';
import * as s from './schema';

type Shape = { x: number; y: number; w: number; h: number; fill: string; label?: string; round?: number };
const box = (x: number, y: number, w: number, h: number, fill: string, label = '', round = 6): Shape => ({
  x,
  y,
  w,
  h,
  fill,
  label,
  round,
});
/** Drawn pictures, so that no real photo is ever in the repository. */
export const draw = (shapes: Shape[], width = 1200, height = 900, wall = '#d5dfda', floor = true) =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${wall}"/>${floor ? `<rect y="${height * 0.86}" width="100%" height="20%" fill="#b3c0ba"/>` : ''}${shapes
        .map(
          (r) =>
            `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="${r.round}" fill="${r.fill}"/>${r.label ? `<rect x="${r.x + r.w * 0.12}" y="${r.y + r.h * 0.4}" width="${r.w * 0.76}" height="44" rx="6" fill="#fff"/><text x="${r.x + r.w / 2}" y="${r.y + r.h * 0.4 + 31}" font-family="sans-serif" font-size="26" font-weight="700" text-anchor="middle" fill="#14211c">${r.label}</text>` : ''}`,
        )
        .join('')}</svg>`,
    ),
  )
    .jpeg({ quality: 88 })
    .toBuffer();

const line = (x: number, y: number, w: number, h: number, fill: string) => box(x, y, w, h, fill, '', 0);
const twice = (list: Shape[]) => list.map((r) => ({ ...r, x: r.x * 2, y: r.y * 2, w: r.w * 2, h: r.h * 2, round: (r.round ?? 0) * 2 }));
/** The shelf that the pretend AI service knows. Its outlines are in ai/fake.ts. Drawn at twice the size, 700 by 400. */
export const shelfPicture = () => {
  const can = (x: number, fill: string) => [box(x, 104, 30, 80, fill, '', 3), box(x + 6, 88, 18, 16, '#3a4540', '', 1)];
  const ring = (n: number, fill: string) => box(287 + n * 14, 263 + n * 14, 110 - n * 28, 110 - n * 28, fill, '', 55 - n * 14);
  return draw(
    twice([
      line(0, 0, 700, 12, '#ffffff'),
      line(0, 184, 700, 18, '#ffffff'),
      line(0, 202, 700, 10, '#c3cfca'),
      line(0, 372, 700, 18, '#ffffff'),
      line(0, 390, 700, 10, '#c3cfca'),
      ...can(36, '#cf8b3a'),
      ...can(72, '#3f6ea5'),
      ...can(108, '#7f9389'),
      box(194, 116, 44, 68, '#e8c55a'),
      box(200, 136, 32, 26, '#ffffff', '', 1),
      box(207, 92, 18, 24, '#b34324', '', 8),
      box(290, 120, 100, 30, '#8a9a93', '', 14),
      box(290, 152, 100, 30, '#8a9a93', '', 14),
      box(320, 120, 40, 8, '#5d6b65', '', 3),
      box(320, 152, 40, 8, '#5d6b65', '', 3),
      box(444, 136, 84, 46, '#c9a56b', '', 14),
      box(552, 144, 92, 38, '#b58d53', '', 14),
      line(444, 164, 24, 18, '#6b5232'),
      line(552, 168, 20, 14, '#6b5232'),
      box(91, 243, 82, 40, '#3a4540', '', 16),
      box(101, 253, 62, 30, '#e8eeec', '', 8),
      box(32, 272, 200, 100, '#b43422'),
      line(32, 304, 200, 8, '#8a2718'),
      box(116, 298, 32, 22, '#e2e6e4', '', 2),
      ring(0, '#dd6f20'),
      ring(1, '#e8eeec'),
      ring(2, '#dd6f20'),
      ring(3, '#e8eeec'),
      box(448, 290, 64, 82, '#cddde3'),
      box(452, 272, 56, 18, '#5d6b65', '', 3),
      line(456, 324, 26, 6, '#5d6b65'),
      line(470, 334, 26, 6, '#5d6b65'),
      line(484, 344, 26, 6, '#5d6b65'),
      box(549, 325, 130, 46, '#3a4540', '', 18),
      box(555, 331, 118, 34, '#bcd3e4', '', 13),
      line(611, 331, 6, 34, '#3a4540'),
    ]),
    1400,
    800,
    '#e8eeec',
    false,
  );
};
/** The garage that the pretend AI service knows, 700 by 480: a rack, a water heater, a cabinet and a door. */
export const garagePicture = () => {
  const paint = [
    '#3f6ea5',
    '#b9c6bf',
    '#cf8b3a',
    '#cf8b3a',
    '#7f9389',
    '#c9b487',
    '#c9b487',
    '#3f6ea5',
    '#b9c6bf',
    '#b9c6bf',
    '#cf8b3a',
    '#7f9389',
  ];
  const boards = [184, 255, 326, 397];
  return draw(
    twice([
      line(0, 390, 700, 90, '#b3c0ba'),
      line(46, 108, 10, 294, '#3a4540'),
      line(256, 108, 10, 294, '#3a4540'),
      ...paint.map((c, i) => {
        const h = [36, 43, 36][i % 3]!;
        return box(64 + (i % 3) * 63, boards[Math.floor(i / 3)]! - 4 - h, 57, h, c, '', 2);
      }),
      ...boards.map((y) => line(46, y - 4, 220, 8, '#4d5d56')),
      line(331, 60, 10, 82, '#b5713a'),
      line(359, 60, 10, 82, '#b5713a'),
      box(306, 138, 88, 258, '#8a9a93', '', 38),
      box(309, 141, 82, 252, '#f3f6f5', '', 36),
      box(328, 300, 44, 32, '#8a9a93', '', 2),
      line(430, 166, 116, 230, '#8a9a93'),
      line(433, 169, 54, 224, '#ffffff'),
      line(489, 169, 54, 224, '#ffffff'),
      box(474, 279, 9, 9, '#3a4540', '', 5),
      box(494, 279, 9, 9, '#3a4540', '', 5),
      line(584, 100, 100, 296, '#8a6d55'),
      box(594, 250, 11, 11, '#f0d9b0', '', 6),
    ]),
    1400,
    960,
    '#d5dfda',
    false,
  );
};
const PAINT = ['#3f6ea5', '#b9c6bf', '#cf8b3a', '#7f9389', '#c9b487', '#a6552f'];
const shelves = (x: number, y: number, w: number, h: number, n: number, seed: number) => {
  const out: Shape[] = [box(x, y, 12, h, '#3c4a44'), box(x + w - 12, y, 12, h, '#3c4a44')];
  for (let i = 0; i < n; i++) {
    const top = y + (h / n) * i;
    for (let k = 0; k < 3; k++) {
      const bh = (h / n) * (0.5 + ((i * 3 + k + seed) % 3) * 0.1);
      out.push(box(x + 20 + k * ((w - 40) / 3), top + h / n - bh - 12, (w - 40) / 3 - 10, bh, PAINT[(i * 2 + k + seed) % PAINT.length]!));
    }
    out.push(box(x, top + h / n - 12, w, 12, '#3c4a44', '', 0));
  }
  return out;
};
const pts = (x: number, y: number, w: number, h: number): [number, number][] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

/** A made-up family with two properties, for trying things out and for tests. */
export async function addSampleData(d: Deps, password: string) {
  if (d.db.select().from(s.workspaces).limit(1).get())
    throw new AppError('conflict', 'This server already has data, so no sample data was added.');
  const people: Record<string, string> = {};
  for (const [name, isAdmin] of [
    ['Maya', true],
    ['Sam', false],
    ['Priya', false],
    ['Kid', false],
  ] as const)
    people[name] =
      d.auth.byEmail(`${name.toLowerCase()}@example.com`)?.id ??
      (await d.auth.createAccount({ name, email: `${name.toLowerCase()}@example.com`, password, emailVerified: true }, () => ({
        isAdmin,
      })));

  const now = Date.now();
  const ago = (days: number, hour = 12, minute = 0) => {
    const t = new Date(now - days * 86_400_000);
    t.setHours(hour, minute, 0, 0);
    return Math.min(+t, now);
  };
  const as =
    (who: string, at = now) =>
    <N extends CommandName>(name: N, args: ArgsOf<N>) => {
      void commands;
      return execute(registry[name]!, { db: coreDb(d.db), userId: people[who]!, opId: newId(), at, now: at, server: true }, args);
    };
  const day = (days: number) => {
    const t = new Date(now + days * 86_400_000);
    return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`;
  };
  const start = as('Maya', ago(60));
  const [house, cabin, office] = [newId(), newId(), newId()];
  start('workspace.create', { id: house, name: 'Primary house', type: 'house' });
  start('workspace.create', { id: cabin, name: 'Vacation home', type: 'vacation_home' });
  start('workspace.create', { id: office, name: 'Office', type: 'office' });
  const join = (workspaceId: string, who: string, role: 'owner' | 'member' | 'viewer') =>
    d.db
      .insert(s.memberships)
      .values({ id: newId(), workspaceId, userId: people[who]!, role, createdAt: ago(59) })
      .run();
  join(house, 'Sam', 'member');
  join(house, 'Priya', 'member');
  join(house, 'Kid', 'viewer');
  join(cabin, 'Priya', 'member');
  join(cabin, 'Sam', 'viewer');

  const place = (ws: string, parentId: string | null, type: 'room' | 'unit' | 'section' | 'container', name: string, more: object = {}) => {
    const id = newId();
    start('place.add', { id, workspaceId: ws, parentId, type, name, ...more });
    return id;
  };
  const photo = async (ws: string, kind: 'place' | 'item', ownerId: string, picture: Buffer) => {
    const id = newId();
    start('photo.add', { id, workspaceId: ws, kind, ownerId });
    await d.photos.save(id, picture);
    return id;
  };
  const garage = place(house, null, 'room', 'Garage', { kind: 'garage' });
  const rack = place(house, garage, 'unit', 'Metal rack 1', {
    kind: 'metal rack',
    wall: 'left wall',
    landmark: 'left of the water heater',
  });
  const rows = [1, 2, 3, 4].map((n) => place(house, rack, 'section', `Shelf ${n}`, { kind: 'shelf' }));
  const paintBin = place(house, rows[1]!, 'container', 'Paint bin', { kind: 'bin', color: 'gray', side: 'on the left' });
  const hoses = place(house, rows[1]!, 'container', 'Hoses bin', { kind: 'bin', color: 'brown', side: 'in the middle' });
  const drills = place(house, rows[1]!, 'container', 'Drills bin', { kind: 'bin', color: 'blue', side: 'on the right' });
  const cabinet = place(house, garage, 'unit', 'Tool cabinet', { kind: 'cabinet', landmark: 'right of the water heater' });
  const cabinetShelf = place(house, cabinet, 'section', 'Shelf 1', { kind: 'shelf' });
  const camping = place(house, garage, 'container', 'Camping bin', { kind: 'bin', color: 'green', landmark: 'beside the door' });
  const back = place(house, garage, 'unit', 'Back wall', { kind: 'wall', wall: 'back wall' });
  const kitchen = place(house, null, 'room', 'Kitchen', { kind: 'kitchen' });
  const upper = place(house, kitchen, 'unit', 'Upper cabinet', { kind: 'cabinet', landmark: 'above the sink' });
  const study = place(house, null, 'room', 'Study', { kind: 'study' });
  const desk = place(house, study, 'unit', 'Desk', { kind: 'desk', landmark: 'under the window' });
  const drawer = place(house, desk, 'section', 'Drawer 1', { kind: 'drawer' });
  const papers = place(house, study, 'unit', 'Cabinet 1', { kind: 'cabinet', wall: 'right wall' });
  const laundry = place(house, null, 'room', 'Laundry room', { kind: 'laundry room' });
  const mud = place(cabin, null, 'room', 'Mudroom', { kind: 'mudroom' });
  place(cabin, mud, 'unit', 'Bench', { kind: 'bench', landmark: 'by the front door' });
  place(cabin, null, 'room', 'Boathouse', { kind: 'shed' });
  const supply = place(office, null, 'room', 'Supply room', { kind: 'storage room' });

  const garagePhoto = await photo(
    house,
    'place',
    garage,
    await draw([
      ...shelves(60, 180, 400, 590, 4, 0),
      box(520, 260, 150, 510, '#f6f8f7', '', 70),
      box(560, 560, 70, 60, '#7f9389'),
      box(730, 320, 190, 450, '#ffffff'),
      box(823, 320, 4, 450, '#3c4a44'),
      box(990, 200, 170, 575, '#8d6b52'),
      box(935, 660, 50, 110, '#4f7f5b'),
    ]),
  );
  const rackPhoto = await photo(house, 'place', rack, await draw(shelves(170, 40, 860, 800, 4, 0)));
  const shelfPhoto = await photo(
    house,
    'place',
    rows[1]!,
    await draw([
      box(0, 0, 1200, 60, '#4d5a54', '', 0),
      box(80, 270, 300, 430, '#7f9389', 'Paint'),
      box(450, 270, 300, 430, '#c9b487', 'Hoses'),
      box(820, 270, 300, 430, '#3f6ea5', 'Drills'),
      box(0, 700, 1200, 60, '#4d5a54', '', 0),
    ]),
  );
  const outline = (placeId: string, photoId: string, points: [number, number][]) => start('outline.set', { placeId, photoId, points });
  outline(rack, garagePhoto, pts(0.045, 0.19, 0.345, 0.68));
  outline(cabinet, garagePhoto, pts(0.6, 0.345, 0.175, 0.52));
  rows.forEach((id, i) => outline(id, rackPhoto, pts(0.13, 0.04 + i * 0.222, 0.74, 0.226)));
  outline(paintBin, shelfPhoto, pts(0.06, 0.29, 0.265, 0.5));
  outline(hoses, shelfPhoto, pts(0.37, 0.29, 0.265, 0.5));
  outline(drills, shelfPhoto, pts(0.675, 0.29, 0.265, 0.5));

  const item = (ws: string, placeId: string | null, name: string, category: string, more: object = {}, at = ago(50)) => {
    const id = newId();
    as('Maya', at)('item.add', { id, workspaceId: ws, placeId, name, category, ...more });
    return id;
  };
  const drill = item(house, cabinetShelf, 'Cordless drill', 'Tools', { color: 'yellow', brand: 'Rockwell', tags: ['power tool'] });
  const ladder = item(house, back, 'Folding ladder', 'Tools', { color: 'silver' });
  const tent = item(house, camping, 'Four-person tent', 'Camping', { color: 'green' });
  const lamp = item(house, camping, 'Headlamp', 'Camping', { quantity: 2 });
  item(house, camping, 'Sleeping bags', 'Camping', { quantity: 4 });
  item(house, camping, 'Camping stove', 'Camping');
  const adapter = item(house, drawer, 'Travel adapter', 'Electronics', { quantity: 3 });
  const chairs = item(house, back, 'Folding chairs', 'Furniture', { quantity: 6 });
  const passports = item(house, papers, 'Passport folder', 'Documents', { quantity: 4 });
  item(house, drills, 'Drill bits', 'Tools', { quantity: 2 });
  item(house, drills, 'Drill battery charger', 'Tools');
  item(house, paintBin, 'White wall paint', 'Paint', { quantity: 3 });
  item(house, hoses, 'Garden hose', 'Garden');
  item(house, rows[0]!, 'Extension cord', 'Electronics', { color: 'orange' });
  item(house, rows[2]!, 'Work gloves', 'Tools', { quantity: 2 });
  item(house, upper, 'Stand mixer bowl', 'Kitchen');
  item(house, kitchen, 'Cast iron pan', 'Kitchen');
  item(house, drawer, 'Stapler', 'Office');
  item(house, null, 'Unlabeled key', 'Other');
  item(cabin, mud, 'Life jackets', 'Sports', { quantity: 4 });
  item(cabin, mud, 'Snow boots', 'Clothing', { quantity: 2 });
  item(office, supply, 'Label printer', 'Office');
  const pictures: [string, string][] = [
    [drill, '#d9a514'],
    [ladder, '#9aa9a1'],
    [tent, '#4f7f5b'],
    [chairs, '#8d6b52'],
  ];
  for (const [id, color] of pictures)
    await photo(
      house,
      'item',
      id,
      await draw([box(330, 250, 540, 420, color, '', 60), box(480, 380, 240, 60, '#14211c', '', 20)], 1200, 900, '#eef2f0'),
    );

  as('Maya', ago(42, 11, 2))('item.move', { ids: [drill], placeId: drills });
  as('Priya', ago(26, 9, 15))('item.event', { id: drill, type: 'took' });
  as('Priya', ago(24, 18, 30))('item.event', { id: drill, type: 'put_back' });
  as('Priya', ago(24, 18, 32))('item.event', { id: drill, type: 'found' });
  as('Sam', ago(3, 16, 10))('item.event', { id: drill, type: 'looked' });
  as('Priya', ago(24, 18, 35))('comment.add', {
    id: newId(),
    itemId: drill,
    text: 'Both batteries are charged. The small bits are in the lid.',
  });
  as('Maya', ago(5, 10))('item.event', { id: ladder, type: 'looked' });
  as('Maya', ago(19, 9))('item.event', { id: tent, type: 'looked' });
  as('Priya', ago(19, 10))('item.event', { id: lamp, type: 'looked' });
  as('Priya', ago(3, 8))('item.event', { id: adapter, type: 'took' });
  as('Priya', ago(4, 9))('item.event', { id: passports, type: 'missing' });

  const dave = newId();
  const meera = newId();
  as('Maya', ago(30))('person.save', { id: dave, workspaceId: house, name: 'Dave', phone: '555 0100', email: 'dave@example.com' });
  as('Maya', ago(30))('person.save', { id: meera, workspaceId: house, name: 'Meera', phone: '555 0101' });
  as('Maya', ago(20))('loan.lend', {
    id: newId(),
    itemId: ladder,
    person: { id: dave },
    quantity: 1,
    startOn: day(-20),
    dueOn: day(-2),
  });
  as('Maya', ago(6))('loan.lend', { id: newId(), itemId: chairs, person: { id: meera }, quantity: 4, startOn: day(-6), dueOn: day(8) });
  as('Sam', ago(7))('loan.borrow', {
    id: newId(),
    workspaceId: house,
    item: { id: newId(), name: 'Carpet cleaner', category: 'Cleaning', placeId: laundry },
    person: { id: dave },
    startOn: day(-7),
    dueOn: day(4),
  });
  return Object.keys(people).map((n) => `${n.toLowerCase()}@example.com`);
}

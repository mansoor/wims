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
export const draw = (shapes: Shape[], width = 1200, height = 900, wall = '#d5dfda') =>
  sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="${wall}"/><rect y="${height * 0.86}" width="100%" height="20%" fill="#b3c0ba"/>${shapes
        .map(
          (r) =>
            `<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="${r.round}" fill="${r.fill}"/>${r.label ? `<rect x="${r.x + r.w * 0.12}" y="${r.y + r.h * 0.4}" width="${r.w * 0.76}" height="44" rx="6" fill="#fff"/><text x="${r.x + r.w / 2}" y="${r.y + r.h * 0.4 + 31}" font-family="sans-serif" font-size="26" font-weight="700" text-anchor="middle" fill="#14211c">${r.label}</text>` : ''}`,
        )
        .join('')}</svg>`,
    ),
  )
    .jpeg({ quality: 88 })
    .toBuffer();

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

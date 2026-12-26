import { strFromU8, unzipSync } from 'fflate';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { csvLine } from '../src/export';
import { household, newId, type Client, type Server } from './server';

let server: Server;
let maya: Client;
let house: string;
let sam: Client;
let other: Client;
beforeAll(async () => {
  const h = await household();
  ({ server, maya, house } = h);
  sam = await h.invite('Sam', 'member');
  other = await h.invite('Olaf', 'owner');
});
afterAll(() => server.stop());
const open = async (c: Client) => {
  const r = await c.get(`/api/workspaces/${house}/export`);
  expect(r.status).toBe(200);
  return { r, files: unzipSync(new Uint8Array(r.raw.rawPayload)) };
};

it('ITM-10 an owner gets every item and place as tables, with the photos beside them', async () => {
  const add = (body: object) => maya.ok(maya.post(`/api/workspaces/${house}/places`, body));
  const [garage, secret] = [newId('pl'), newId('pl')];
  await add({ id: garage, type: 'room', kind: 'garage', name: 'Garage', parentId: null });
  await add({ id: secret, type: 'room', kind: 'closet', name: 'Gift closet', parentId: null });
  await maya.ok(maya.patch(`/api/places/${secret}`, { private: true, allowedUserIds: [] }));
  const item = async (name: string, more: object = {}) => {
    const id = newId('it');
    await maya.ok(maya.post(`/api/workspaces/${house}/items`, { id, name, placeId: garage, ...more }));
    return id;
  };
  const drill = await item('Drill, cordless', { quantity: 2, tags: ['power', 'blue'], notes: 'Says "18V"\nand hums' });
  await maya.photo(house, 'item', drill);
  await maya.photo(house, 'item', drill);
  await item('=HYPERLINK("http://evil.example.test")');
  await item('Birthday present', { placeId: secret });
  await maya.photo(house, 'place', garage);

  const { r, files } = await open(maya);
  expect(r.raw.headers['content-disposition']).toMatch(/Primary house \d{4}-\d\d-\d\d\.zip/);
  expect(Object.keys(files).sort()).toEqual([
    'items.csv',
    'photos/items/Drill, cordless 2.jpg',
    'photos/items/Drill, cordless.jpg',
    'photos/places/Garage.jpg',
    'places.csv',
  ]);
  const items = strFromU8(files['items.csv']!);
  expect(items).toContain('"Drill, cordless",2,,Garage,GAR,power; blue');
  expect(items).toContain('"Says ""18V""\nand hums"');
  expect(items).toContain('photos/items/Drill, cordless.jpg; photos/items/Drill, cordless 2.jpg');
  expect(items).toContain(`"'=HYPERLINK(""http`);
  expect(strFromU8(files['places.csv']!)).toContain('photos/places/Garage.jpg');
  expect([...files['photos/places/Garage.jpg']!.slice(0, 2)]).toEqual([0xff, 0xd8]);

  // LOC-8: another owner doesn't learn about a private place this way.
  const theirs = await open(other);
  expect(strFromU8(theirs.files['items.csv']!)).not.toContain('Birthday present');
  expect(strFromU8(theirs.files['places.csv']!)).not.toContain('Gift closet');
});
it('ITM-10 only an owner can export, and a stranger learns nothing', async () => {
  expect((await sam.get(`/api/workspaces/${house}/export`)).code).toBe('forbidden');
  expect((await server.client().get(`/api/workspaces/${house}/export`)).code).toBe('unauthorized');
  expect((await maya.get('/api/workspaces/ws-nowhere/export')).code).toBe('not_found');
});
it('ITM-10 a spreadsheet can’t be tricked into running a name', () => {
  expect(csvLine(['+1', '-2', '@x', 'a,b', 3, null])).toBe(`'+1,'-2,'@x,"a,b",3,\r\n`);
});

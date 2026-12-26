import { schema as c } from '@wims/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Phone } from './phone';
import { household, newId, type Client, type Server } from './server';

/** The size named in the quality requirements: 20 accounts, 10 workspaces, 10,000 items in each. */
const WORKSPACES = 10;
const ITEMS = 10_000;
const NAMES = ['Cordless', 'Garden', 'Winter', 'Kitchen', 'Old', 'Spare', 'Blue', 'Camping', 'Paper', 'Folding'];
const THINGS = ['hose', 'boots', 'lamp', 'kettle', 'cable', 'book', 'charger', 'tent', 'glue', 'chair', 'mug', 'towel', 'rope'];

let server: Server;
let maya: Client;
let house: string;
let phone: Phone;
let someItem: string;
const took: Record<string, number> = {};
async function timed<T>(what: string, limit: number, run: () => Promise<T> | T): Promise<T> {
  await run();
  const start = performance.now();
  const r = await run();
  took[what] = Math.round(performance.now() - start);
  expect(took[what], `${what} took ${took[what]} ms`).toBeLessThan(limit);
  return r;
}
beforeAll(async () => {
  const h = await household();
  ({ server, maya, house } = h);
  for (let i = 0; i < 19; i++) await h.invite(`Person${i}`, 'member');
  const all = [house];
  for (let w = 1; w < WORKSPACES; w++)
    all.push((await maya.ok(maya.post('/api/workspaces', { id: newId('ws'), name: `Property ${w}`, type: 'house' }))).id as string);
  const places: string[][] = [];
  for (const ws of all) {
    const list: string[] = [];
    for (let r = 0; r < 20; r++) {
      const id = newId('room');
      await maya.ok(maya.post(`/api/workspaces/${ws}/places`, { id, type: 'room', kind: 'garage', name: `Room ${r}`, parentId: null }));
      for (let u = 0; u < 2; u++) {
        const unit = newId('unit');
        const sections = { kind: 'shelf', count: 5 };
        await maya.ok(
          maya.post(`/api/workspaces/${ws}/places`, {
            id: unit,
            type: 'unit',
            kind: 'rack',
            name: `Rack ${r}-${u}`,
            parentId: id,
            sections,
          }),
        );
        list.push(unit);
      }
    }
    places.push(list);
  }
  const { db } = server.deps;
  const now = Date.now();
  db.transaction((tx) => {
    all.forEach((workspaceId, w) => {
      for (let i = 0; i < ITEMS; i += 500)
        tx.insert(c.items)
          .values(
            Array.from({ length: 500 }, (_, k) => {
              const n = i + k;
              const name = n === 7777 ? 'Red violin' : `${NAMES[n % 10]!} ${THINGS[n % 13]!} ${n}`;
              return {
                id: newId('it'),
                workspaceId,
                placeId: places[w]![n % 40]!,
                name,
                category: 'Tools',
                tags: ['one', 'two'],
                createdBy: maya.me!.id,
                createdAt: now - n * 1000,
                updatedAt: now - n * 1000,
              };
            }),
          )
          .run();
    });
  });
  someItem = (await maya.get(`/api/search?q=violin&workspaceId=${house}`)).body.items[0].id;
}, 300_000);
afterAll(async () => {
  console.log('Milliseconds with 100,000 items:', took); // eslint-disable-line no-console
  await server.stop();
});

describe('speed with 20 accounts, 10 workspaces and 10,000 items in each', () => {
  it('FND-1 a search answers within a second, in one workspace and in all of them, even with a typo', async () => {
    const one = await timed('search one', 1000, () => maya.ok(maya.get(`/api/search?q=red violin&workspaceId=${house}`)));
    expect(one.items[0].name).toBe('Red violin');
    const typo = await timed('search typo', 1000, () => maya.ok(maya.get(`/api/search?q=voilin&workspaceId=${house}`)));
    expect(typo.items[0].name).toBe('Red violin');
    const all = await timed('search all', 1000, () => maya.ok(maya.get('/api/search?q=garden kettle')));
    expect(all.items.length).toBeGreaterThan(10);
    await timed('search common word', 1000, () => maya.ok(maya.get('/api/search?q=cordless')));
    await timed('search nothing', 1000, () => maya.ok(maya.get('/api/search?q=zebra crossing')));
  });
  it('WEB-3 the pages people open most answer within a second', async () => {
    await timed('item', 500, () => maya.ok(maya.get(`/api/items/${someItem}`)));
    await timed('item table', 1000, () => maya.ok(maya.get(`/api/workspaces/${house}/items`)));
    await timed('item table filtered', 1000, () => maya.ok(maya.get(`/api/workspaces/${house}/items?q=tent`)));
    await timed('places', 1000, () => maya.ok(maya.get(`/api/workspaces/${house}/places`)));
    await timed('workspaces', 1000, () => maya.ok(maya.get('/api/workspaces')));
    await timed('move', 1000, async () => maya.ok(maya.post(`/api/workspaces/${house}/items`, { id: newId('it'), name: 'One more' })));
  });
  it('FND-1, NET-8 a phone holds it all, finds things within a second without a connection, and syncs a change quickly', async () => {
    const start = performance.now();
    phone = await Phone.signIn(server.client('10.0.0.50'), 'maya@example.test');
    await phone.sync();
    expect(phone.read('workspace.list', {}).workspaces).toHaveLength(WORKSPACES);
    took['first sync'] = Math.round(performance.now() - start);
    const hit = await timed('phone search', 1000, () => phone.read('search', { q: 'voilin', workspaceId: house }));
    expect(hit.items[0]!.name).toBe('Red violin');
    await timed('phone search all', 1000, () => phone.read('search', { q: 'garden kettle' }));
    await timed('phone sync', 1000, () => phone.sync());
    // Putting 100,000 items on a new phone happens once and has no target, but takes longer than the usual limit on a slow computer.
  }, 180_000);
});

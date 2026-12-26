import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { schema as s } from '@wims/core';
import { Phone } from './phone';
import { aPicture, household, newId, type Client } from './server';

let h: Awaited<ReturnType<typeof household>>;
let sam: Client;
let phone: Phone, other: Phone;
const garage = newId('pl'),
  shelf = newId('pl'),
  kitchen = newId('pl');
beforeAll(async () => {
  h = await household();
  sam = await h.invite('Sam', 'member');
  for (const [id, name, parentId, type] of [
    [garage, 'Garage', null, 'room'],
    [shelf, 'Shelf 1', garage, 'section'],
    [kitchen, 'Kitchen', null, 'room'],
  ] as const)
    await h.maya.ok(h.maya.post(`/api/workspaces/${h.house}/places`, { id, name, parentId, type }));
  phone = await Phone.signIn(h.server.client('10.0.0.101'), 'maya@example.test');
  other = await Phone.signIn(h.server.client('10.0.0.102'), 'sam@example.test');
  await phone.sync();
  await other.sync();
});
afterAll(() => h.server.stop());
const add = async (name: string, placeId: string | null = shelf) => {
  const id = newId('it');
  await h.maya.ok(h.maya.post(`/api/workspaces/${h.house}/items`, { id, name, placeId }));
  return id;
};
const onServer = async (id: string) => (await h.maya.get(`/api/items/${id}`)).body;

describe('offline and sync', () => {
  it('AT-11 NET-8 offline: find an item, see its photo record, move it, and it syncs once', async () => {
    const id = await add('Cordless drill');
    await h.maya.photo(h.house, 'item', id);
    await phone.sync();
    phone.online = false;
    const hit = phone.read('search', { q: 'drill' }).items[0]!;
    expect([hit.id, hit.path, !!hit.photoId]).toEqual([id, 'Garage › Shelf 1', true]);
    phone.change('item.move', { ids: [id], placeId: kitchen, from: { [id]: shelf } });
    expect(phone.read('item.get', { id }).row.path).toBe('Kitchen');
    await expect(phone.sync()).rejects.toMatchObject({ code: 'offline' });
    expect([phone.store.waiting(), (await onServer(id)).placeId]).toEqual([1, shelf]);
    phone.online = true;
    // The server does the work but its reply is lost, so the phone sends everything again.
    phone.loseReplies = 1;
    await expect(phone.sync()).rejects.toMatchObject({ code: 'offline' });
    await phone.sync();
    expect([phone.store.waiting(), (await onServer(id)).placeId]).toEqual([0, kitchen]);
    const moves = (await h.maya.get(`/api/items/${id}/history`)).body.filter((e: { type: string }) => e.type === 'moved');
    expect(moves).toHaveLength(1);
    expect(phone.read('item.history', { id }).filter((e) => e.type === 'moved')).toHaveLength(1);
  });
  it('AT-21 an item added on the web reaches a phone with its photo and place', async () => {
    const id = await add('Folding ladder');
    const photo = await h.maya.photo(h.house, 'item', id);
    await other.sync();
    const item = other.read('item.get', { id });
    expect([item.row.path, item.row.photoId, item.photos[0]!.width]).toEqual(['Garage › Shelf 1', photo, 1200]);
  });
  it('AUD-9 a lookup made offline keeps its own time', async () => {
    const id = await add('Tent');
    await other.sync();
    other.online = false;
    other.change('item.event', { id, type: 'looked' });
    const at = other.store.db
      .select()
      .from(s.events)
      .all()
      .find((e: s.Event) => e.itemId === id && e.type === 'looked')!.at;
    await new Promise((r) => setTimeout(r, 30));
    other.online = true;
    await other.sync();
    const seen = (await h.maya.get(`/api/items/${id}/missing`)).body.lastLooker;
    expect([seen.name, seen.at]).toEqual(['Sam', at]);
  });
  it('two different moves of one item: the second person is asked', async () => {
    const id = await add('Toolbox');
    await Promise.all([phone.sync(), other.sync()]);
    phone.change('item.move', { ids: [id], placeId: kitchen, from: { [id]: shelf } });
    other.change('item.move', { ids: [id], placeId: garage, from: { [id]: shelf } });
    await phone.sync();
    await other.sync();
    expect(other.read('item.get', { id }).placeId).toBe(kitchen);
    const [c] = other.read('conflict.list', {});
    expect(c).toMatchObject({ name: 'Toolbox', mine: 'Garage', theirs: 'Kitchen', other: 'Maya' });
    // The move that didn't happen leaves no trace in the phone's history.
    expect(other.read('item.history', { id }).filter((e) => e.type === 'moved')).toHaveLength(1);
    other.change('conflict.resolve', { id: c!.id, keep: 'mine' });
    await other.sync();
    await phone.sync();
    expect(phone.read('item.get', { id }).placeId).toBe(garage);
    expect(other.read('conflict.list', {})).toEqual([]);
  });
  it('two edits: different fields both stay, and the later one wins on the same field', async () => {
    const id = await add('Lamp');
    await Promise.all([phone.sync(), other.sync()]);
    phone.change('item.edit', { id, color: 'red', brand: 'Acme' });
    await new Promise((r) => setTimeout(r, 5));
    other.change('item.edit', { id, color: 'blue', notes: 'needs a bulb' });
    await other.sync(); // The later edit arrives first.
    await phone.sync();
    await other.sync();
    for (const x of [await onServer(id), phone.read('item.get', { id }), other.read('item.get', { id })])
      expect([x.color, x.brand, x.notes]).toEqual(['blue', 'Acme', 'needs a bulb']);
    expect(JSON.stringify((await h.maya.get(`/api/items/${id}/history`)).body)).toContain('red');
  });
  it('a refused change is explained and the phone shows the truth again', async () => {
    const id = await add('Radio');
    await other.sync();
    other.online = false;
    other.change('item.edit', { id, name: 'My radio' });
    await h.maya.ok(h.maya.post('/api/items/delete', { ids: [id] }));
    other.online = true;
    const { refused } = await other.sync();
    expect(refused).toEqual([{ name: 'item.edit', message: expect.stringContaining('deleted') }]);
    expect(() => other.read('item.get', { id })).toThrow('couldn’t find');
    expect(other.store.waiting()).toBe(0);
  });
  it('changes made while a sync is running are kept and sent', async () => {
    const id = await add('Rope');
    await phone.sync();
    const real = phone.net.sync;
    phone.net.sync = async (b) => {
      const r = await real(b);
      phone.net.sync = real;
      phone.change('item.move', { ids: [id], placeId: kitchen, from: { [id]: shelf } });
      return r;
    };
    phone.change('item.edit', { id, color: 'green' });
    await phone.sync();
    expect([phone.read('item.get', { id }).placeId, (await onServer(id)).placeId, (await onServer(id)).color]).toEqual([
      kitchen,
      kitchen,
      'green',
    ]);
  });
  it('ITM-6 BLK-13 a new item with a photo taken offline arrives complete, and the photo is sent once', async () => {
    const id = newId('it'),
      photo = newId('ph');
    phone.online = false;
    phone.files.set('file:///1.jpg', await aPicture(800, 600));
    phone.change('item.add', { id, workspaceId: h.house, name: 'Kite', placeId: shelf });
    phone.change('photo.add', { id: photo, workspaceId: h.house, kind: 'item', ownerId: id }, 'file:///1.jpg');
    expect(phone.store.fileFor(photo)).toBe('file:///1.jpg');
    phone.online = true;
    await phone.sync();
    expect(phone.sent.filter((x) => x === photo)).toHaveLength(1);
    expect((await h.maya.get(`/api/photos/${photo}/small`)).status).toBe(200);
    expect(phone.read('item.get', { id }).photos).toEqual([{ id: photo, width: 800, height: 600 }]);
    expect(phone.store.fileFor(photo)).toBeNull();
  });
  it('NET-8 a photo taken while another one is being sent is sent too, and named with it', async () => {
    const scan = newId('scan');
    const [one, two] = [newId('ph'), newId('ph')];
    phone.files.set('1.jpg', await aPicture(800, 600));
    phone.files.set('2.jpg', await aPicture(800, 600));
    const add = (id: string, file: string) => phone.change('photo.add', { id, workspaceId: h.house, kind: 'scan', ownerId: scan }, file);
    phone.change('scan.create', { id: scan, workspaceId: h.house, purpose: 'shelf', placeId: null });
    add(one, '1.jpg');
    const upload = phone.net.upload;
    const named: string[] = [];
    phone.net = {
      ...phone.net,
      upload: async (id, file) => {
        if (id === one) {
          add(two, '2.jpg');
          phone.store.identifyLater(scan);
        }
        await upload(id, file);
      },
      identify: async (id) => void named.push(id, ...phone.sent.slice(-2)),
    };
    const { refused } = await phone.sync();
    phone.net.upload = upload;
    expect(refused).toEqual([]);
    expect(named).toEqual([scan, one, two]);
    expect(phone.store.waiting()).toBe(0);
    expect((await h.maya.get(`/api/photos/${two}/small`)).status).toBe(200);
  });
  it('MEM-2 a removed member’s phone clears that workspace at the next connection', async () => {
    const bo = await h.invite('Bo', 'member');
    const boPhone = await Phone.signIn(h.server.client('10.0.0.103'), 'bo@example.test');
    await boPhone.sync();
    expect(boPhone.read('search', { q: 'ladder' }).items).toHaveLength(1);
    await h.maya.ok(h.maya.del(`/api/workspaces/${h.house}/members/${bo.me!.id}`));
    boPhone.change('item.add', { id: newId('it'), workspaceId: h.house, name: 'Too late' });
    const { refused } = await boPhone.sync();
    expect(refused).toHaveLength(1);
    expect(boPhone.read('workspace.list', {}).workspaces).toEqual([]);
    expect(boPhone.store.db.select().from(s.items).all()).toEqual([]);
  });
  it('AUD-7 a viewer’s phone never receives other people’s history', async () => {
    await h.invite('Vic', 'viewer');
    const vic = await Phone.signIn(h.server.client('10.0.0.104'), 'vic@example.test');
    await vic.sync();
    expect(vic.store.db.select().from(s.items).all().length).toBeGreaterThan(0);
    const seen = vic.store.db.select().from(s.events).all() as s.Event[];
    expect(seen.filter((e) => e.actorId !== vic.store.userId)).toEqual([]);
  });
  it('one person’s operation ID cannot be reused by another to read its result', async () => {
    const op = { id: newId('op'), name: 'item.add', args: { id: newId('it'), workspaceId: h.house, name: 'Secret' }, at: Date.now() };
    await sam.ok(sam.post('/api/sync', { ops: [op] }));
    const r = await h.maya.ok(h.maya.post('/api/sync', { ops: [op] }));
    expect(r.results[0]).toMatchObject({ ok: false, code: 'conflict' });
    const bad = await h.maya.ok(
      h.maya.post('/api/sync', {
        ops: [
          { ...op, id: newId('op'), name: 'constructor' },
          { ...op, id: newId('op'), name: 'item.get' },
        ],
      }),
    );
    expect(bad.results.map((x: { code: string }) => x.code)).toEqual(['invalid', 'invalid']);
  });
});

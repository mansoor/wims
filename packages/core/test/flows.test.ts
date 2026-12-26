import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { applyChanges, clearWorkspace, collectChanges, drawnItem, execute, registry, schema as s, stableId } from '../src/index';
import { code, emptyDb, family, newId, World } from './world';

const HOUR = 3_600_000;
const names = (list: { id: string }[]) => list.map((x) => x.id);

describe('finding and history', () => {
  it('AT-17 AUD-1 AUD-2 AUD-3 says who looked for a missing item last, leaving out my own search', () => {
    const { w, maya, sam } = family();
    const tuesday = new Date(2026, 11, 22, 16, 10).getTime();
    sam('item.event', { id: 'it-drill0', type: 'looked' }, tuesday);
    maya('item.event', { id: 'it-drill0', type: 'looked' }, w.now);
    maya('item.event', { id: 'it-drill0', type: 'not_here' }, w.now);
    const m = maya('item.missing', { id: 'it-drill0' });
    expect(m.lastLooker).toMatchObject({ name: 'Sam', at: tuesday, did: 'looked' });
    expect(m.openLoan).toBeNull();
  });
  it('AT-18 AUD-4 AUD-5 shows who has an item until it is put back', () => {
    const { maya, sam } = family();
    sam('item.event', { id: 'it-drill0', type: 'took' });
    expect(maya('search', { q: 'drill' }).items[0]!.status).toMatchObject({ kind: 'in_use', text: 'In use by Sam since today' });
    sam('item.event', { id: 'it-drill0', type: 'put_back' });
    expect(maya('search', { q: 'drill' }).items[0]!.status.kind).toBe('in_place');
  });
  it('AUD-1 appearing in results is not a lookup', () => {
    const { maya } = family();
    maya('search', { q: 'drill' });
    maya('item.list', { workspaceId: 'ws-house0' });
    expect(maya('item.history', { id: 'it-drill0' }).map((e) => e.type)).toEqual(['added']);
  });
  it('AUD-7 viewers cannot read history, but their lookups are recorded', () => {
    const { maya, kid } = family();
    kid('item.event', { id: 'it-drill0', type: 'looked' });
    expect(code(() => kid('item.history', { id: 'it-drill0' }))).toBe('forbidden');
    expect(code(() => kid('item.event', { id: 'it-drill0', type: 'took' }))).toBe('forbidden');
    expect(maya('item.history', { id: 'it-drill0' })[0]).toMatchObject({ actor: 'Kid', type: 'looked' });
  });
  it('AUD-8 history cannot be edited', () => {
    const { w } = family();
    expect(() => w.db.run(sql`UPDATE events SET type = 'found'`)).toThrow();
    expect(() => w.db.run(sql`UPDATE events SET data = '{}'`)).toThrow();
  });
  it('AUD-6 a bin shows the history of what is in it', () => {
    const { maya, sam } = family();
    sam('item.event', { id: 'it-drill0', type: 'took' });
    maya('place.move', { id: 'pl-drills', parentId: 'pl-kitchen' });
    expect(maya('place.history', { id: 'pl-drills' }).map((e) => e.type)).toEqual(expect.arrayContaining(['took', 'moved', 'added']));
    expect(maya('item.history', { id: 'it-drill0' }).map((e) => e.type)).toContain('moved');
  });
  it('AUD-10 AUD-11 asks the last person, and tells reporters when it turns up', () => {
    const { w, maya, sam } = family();
    maya('item.event', { id: 'it-drill0', type: 'missing' });
    maya('ask.send', { itemId: 'it-drill0', userId: 'user-sam0' });
    const ask = sam('notice.list', {}).find((n) => n.type === 'ask')!;
    expect(ask.data).toMatchObject({ itemName: 'Cordless drill', fromName: 'Maya' });
    sam('ask.reply', { id: ask.id, answer: 'no' });
    expect(maya('notice.list', {})[0]).toMatchObject({ type: 'ask_reply', data: { answer: 'no', fromName: 'Sam' } });
    sam('item.move', { ids: ['it-drill0'], placeId: 'pl-kitchen' }, w.now + 1000);
    expect(maya('notice.list', {}).find((n) => n.type === 'item_found')!.data).toMatchObject({ place: 'Kitchen', fromName: 'Sam' });
  });
});

describe('transfers', () => {
  const send = (over = {}) => ({
    id: newId('tr'),
    sourceId: 'ws-house0',
    destId: 'ws-cabin0',
    placeIds: ['pl-drills'],
    mode: 'transit' as const,
    ...over,
  });
  it('AT-5 MOV-4 MOV-5 MOV-6 a bin travels with its items, photos and history', () => {
    const { maya, leena, sam } = family();
    maya('photo.add', { id: 'ph-drill0', workspaceId: 'ws-house0', kind: 'item', ownerId: 'it-drill0' });
    sam('item.event', { id: 'it-drill0', type: 'looked' });
    maya('loan.lend', { id: 'loan-old00', itemId: 'it-drill0', person: { id: 'person-dave', name: 'Dave' }, startOn: '2026-12-01' });
    maya('loan.return', { id: 'loan-old00' });
    const { id } = maya('transfer.create', send());
    expect(maya('item.get', { id: 'it-drill0' }).row.status.text).toBe('On its way to Vacation home');
    expect(leena('transfer.list', { workspaceId: 'ws-cabin0' }).incoming[0]!.summary).toMatchObject({
      title: 'Drills bin',
      itemCount: 1,
      code: 'BIN-001',
    });
    expect(code(() => leena('item.get', { id: 'it-drill0' }))).toBe('not_found'); // still with the source
    leena('transfer.arrive', { id });
    const got = leena('item.get', { id: 'it-drill0' });
    expect(got.row).toMatchObject({ workspace: 'Vacation home', path: 'Drills bin' });
    expect(got.photos).toHaveLength(1);
    expect(got.loanHistory[0]!.person.name).toBe('Dave');
    expect(leena('person.list', { workspaceId: 'ws-cabin0' }).map((p) => p.name)).toEqual(['Dave']);
    expect(leena('item.history', { id: 'it-drill0' }).map((e) => e.type)).toEqual(
      expect.arrayContaining(['looked', 'lent', 'returned', 'added']),
    );
    expect(code(() => sam('item.get', { id: 'it-drill0' }))).toBe('not_found');
  });
  it('AT-6 MOV-2 a viewer at the destination cannot send there', () => {
    const { w, maya } = family();
    w.db
      .update(s.memberships)
      .set({ role: 'viewer' })
      .where(sql`user_id = 'user-maya' AND workspace_id = 'ws-cabin0'`)
      .run();
    expect(code(() => maya('transfer.create', send()))).toBe('forbidden');
  });
  it('MOV-3 MOV-10 arrives in a chosen place or in Unsorted, and the history says who, when, from and to', () => {
    const { w, maya, leena } = family();
    leena('place.add', { id: 'pl-porch0', workspaceId: 'ws-cabin0', type: 'room', name: 'Porch', kind: 'other' });
    maya('item.add', { id: 'it-lamp00', workspaceId: 'ws-house0', placeId: 'pl-kitchen', name: 'Lamp' });
    const one = (id: string, over = {}) => maya('transfer.create', send({ placeIds: [], items: [{ id }], mode: 'now', ...over }));
    one('it-drill0', { destPlaceId: 'pl-porch0' });
    one('it-lamp00');
    expect(leena('item.get', { id: 'it-drill0' }).row.path).toBe('Porch');
    expect(leena('item.get', { id: 'it-lamp00' }).row).toMatchObject({ workspace: 'Vacation home', placeId: null });
    const moved = leena('item.history', { id: 'it-drill0' }).find((e) => /transfer|sent|arrived|moved/.test(e.type))!;
    expect(moved).toMatchObject({ actor: 'Maya', at: w.now });
    expect(JSON.stringify(moved.data)).toMatch(/Primary house.*|Garage.*/);
    expect(JSON.stringify(moved.data)).toContain('Porch');
  });
  it('MOV-7 MOV-9 sends part of a quantity, and canceling puts it back together', () => {
    const { maya } = family();
    maya('item.add', { id: 'it-towels', workspaceId: 'ws-house0', placeId: 'pl-kitchen', name: 'Towels', quantity: 10 });
    const part = send({ placeIds: [], items: [{ id: 'it-towels', quantity: 4 }] });
    maya('transfer.create', part);
    const towels = () =>
      maya('search', { q: 'towels', workspaceId: 'ws-house0' })
        .items.map((i) => i.quantity)
        .sort();
    expect(towels()).toEqual([4, 6]);
    maya('transfer.cancel', { id: part.id });
    expect(towels()).toEqual([10]);
    maya('transfer.create', { ...part, id: newId('tr'), mode: 'now' });
    expect(towels()).toEqual([6]);
    expect(maya('search', { q: 'towels', workspaceId: 'ws-cabin0' }).items.map((i) => i.quantity)).toEqual([4]);
  });
  it('MOV-8 names who gains and loses sight of it', () => {
    const { maya } = family();
    expect(maya('transfer.preview', { sourceId: 'ws-house0', destId: 'ws-cabin0', placeIds: ['pl-drills'] })).toMatchObject({
      gain: ['Aunt Leena'],
      lose: ['Kid', 'Sam'],
      itemCount: 1,
    });
  });
  it('LOC-6 a bin gets a new code only when the destination already uses it', () => {
    const { maya } = family();
    maya('place.add', { id: 'pl-cabbin', workspaceId: 'ws-cabin0', type: 'container', name: 'Shed bin', kind: 'bin' });
    maya('transfer.create', send({ mode: 'now' }));
    const codes = maya('place.tree', { workspaceId: 'ws-cabin0' })
      .places.map((p) => p.code)
      .sort();
    expect(codes).toEqual(['BIN-001', 'BIN-002']);
  });
  it('LON-11 names the owner before a borrowed item is sent or lent on', () => {
    const { maya } = family();
    maya('loan.borrow', {
      id: 'loan-tent0',
      workspaceId: 'ws-house0',
      item: { id: 'it-tent00', name: 'Tent', placeId: 'pl-drills' },
      person: { id: 'person-omar', name: 'Omar' },
      startOn: '2026-12-20',
    });
    let message = '';
    try {
      maya('transfer.create', send());
    } catch (e) {
      message = (e as Error).message;
    }
    expect(message).toContain('belongs to Omar');
    expect(
      code(() =>
        maya('loan.lend', { id: newId('loan'), itemId: 'it-tent00', person: { id: newId('p'), name: 'Dave' }, startOn: '2026-12-21' }),
      ),
    ).toBe('needs_confirmation');
    expect(code(() => maya('transfer.create', send({ confirmBorrowed: true })))).toBe('ok');
  });
});

describe('loans', () => {
  it('AT-7 LON-1 LON-5 FND-6 a lent ladder shows its borrower, and its old place on return', () => {
    const { maya, sam } = family();
    maya('item.add', { id: 'it-ladder', workspaceId: 'ws-house0', placeId: 'pl-garage', name: 'Ladder' });
    maya('loan.lend', {
      id: 'loan-ladd0',
      itemId: 'it-ladder',
      person: { id: 'person-dave', name: 'Dave' },
      startOn: '2026-12-08',
      dueOn: '2026-12-22',
    });
    const hit = sam('search', { q: 'ladder' }).items[0]!;
    expect(hit.status).toMatchObject({ kind: 'lent', tone: 'alert', text: 'Lent to Dave, 3 days overdue' });
    expect(hit.path).toBe('Garage');
    expect(sam('loan.list', {}).lent[0]).toMatchObject({ dueOn: '2026-12-22', path: 'Garage' });
    sam('loan.return', { id: 'loan-ladd0', condition: 'Fine', placeId: 'pl-garage' });
    expect(sam('search', { q: 'ladder' }).items[0]!.status.kind).toBe('in_place');
    expect(sam('person.loans', { id: 'person-dave' }).loans[0]!.conditionBack).toBe('Fine');
  });
  it('LON-3 LON-8 a person is saved once, and past loans are listed by item and by person', () => {
    const { maya, sam } = family();
    const dave = { id: 'person-dave', name: 'Dave', phone: '555 0101' };
    maya('loan.lend', { id: 'loan-one00', itemId: 'it-drill0', person: dave, startOn: '2026-11-01' });
    maya('loan.return', { id: 'loan-one00', condition: 'Fine' });
    sam('loan.lend', { id: 'loan-two00', itemId: 'it-drill0', person: { id: 'person-dave' }, startOn: '2026-12-01' });
    expect(maya('person.list', { workspaceId: 'ws-house0' })).toHaveLength(1);
    expect(maya('person.loans', { id: 'person-dave' }).loans).toHaveLength(2);
    expect(maya('item.get', { id: 'it-drill0' }).loanHistory.map((l) => l.person.name)).toEqual(['Dave']);
  });
  it('AT-8 LON-2 LON-6 a borrowed tent is found like the rest, and leaves when given back', () => {
    const { maya } = family();
    maya('loan.borrow', {
      id: 'loan-tent0',
      workspaceId: 'ws-house0',
      item: { id: 'it-tent00', name: 'Tent', placeId: 'pl-shelf1' },
      person: { id: 'person-omar', name: 'Omar' },
      startOn: '2026-12-20',
    });
    expect(maya('search', { q: 'tent' }).items[0]!.status.text).toBe('Borrowed from Omar');
    maya('loan.give_back', { id: 'loan-tent0' });
    expect(maya('search', { q: 'tent' }).items).toHaveLength(0);
    expect(maya('loan.list', {}).borrowed).toHaveLength(0);
    expect(maya('person.loans', { id: 'person-omar' }).loans).toHaveLength(1);
    expect(maya('item.trash', { workspaceId: 'ws-house0' })).toHaveLength(0);
  });
  it('LON-9 open loans never exceed the quantity, and part can come back', () => {
    const { maya } = family();
    maya('item.add', { id: 'it-chairs', workspaceId: 'ws-house0', placeId: 'pl-garage', name: 'Chairs', quantity: 6 });
    const lend = (quantity: number) =>
      maya('loan.lend', {
        id: newId('loan'),
        itemId: 'it-chairs',
        person: { id: 'person-meera', name: 'Meera' },
        quantity,
        startOn: '2026-12-19',
      });
    const { id } = lend(4);
    expect(code(() => lend(3))).toBe('invalid');
    expect(code(() => maya('item.edit', { id: 'it-chairs', quantity: 3 }))).toBe('invalid');
    expect(maya('loan.return', { id, quantity: 2 }).closed).toBe(false);
    expect(maya('item.get', { id: 'it-chairs' }).row.status.text).toBe('2 of 6 lent to Meera');
    expect(maya('loan.return', { id }).closed).toBe(true);
  });
});

describe('items and workspaces', () => {
  it('ITM-7 ITM-9 unsorted items, deleting and restoring', () => {
    const { maya } = family();
    maya('item.add', { id: 'it-loose0', workspaceId: 'ws-house0', name: 'Mystery key' });
    expect(names(maya('item.list', { workspaceId: 'ws-house0', status: 'unsorted' }).items)).toEqual(['it-loose0']);
    maya('item.delete', { ids: ['it-loose0'] });
    expect(maya('search', { q: 'mystery' }).items).toHaveLength(0);
    maya('item.restore', { id: 'it-loose0' });
    expect(maya('search', { q: 'mystery' }).items).toHaveLength(1);
  });
  it('MEM-3 the last owner cannot leave or step down', () => {
    const { maya } = family();
    expect(code(() => maya('member.remove', { workspaceId: 'ws-house0', userId: 'user-maya' }))).toBe('conflict');
    expect(code(() => maya('member.role', { workspaceId: 'ws-house0', userId: 'user-maya', role: 'member' }))).toBe('conflict');
    maya('member.role', { workspaceId: 'ws-house0', userId: 'user-sam0', role: 'owner' });
    expect(code(() => maya('member.remove', { workspaceId: 'ws-house0', userId: 'user-maya' }))).toBe('ok');
    expect(code(() => maya('item.get', { id: 'it-drill0' }))).toBe('not_found');
  });
  it('WS-6 counts what is lost, hides a deleted workspace, and restores it within 30 days', () => {
    const { w, maya } = family();
    expect(maya('workspace.summary', { workspaceId: 'ws-house0' })).toEqual({ items: 1, openLoans: 0, arriving: 0 });
    maya('workspace.delete', { id: 'ws-house0' });
    expect(code(() => maya('item.get', { id: 'it-drill0' }))).toBe('not_found');
    maya('workspace.restore', { id: 'ws-house0' });
    expect(code(() => maya('item.get', { id: 'it-drill0' }))).toBe('ok');
    maya('workspace.delete', { id: 'ws-house0' });
    w.now += 31 * 24 * HOUR;
    expect(code(() => maya('workspace.restore', { id: 'ws-house0' }))).toBe('not_found');
  });
  it('MOV-11 packs a list and ticks it off on arrival', () => {
    const { maya } = family();
    maya('packing.create', { id: 'pack-trip0', workspaceId: 'ws-house0', name: 'Ski trip' });
    maya('packing.add', { listId: 'pack-trip0', itemIds: ['it-drill0'] });
    const entry = maya('packing.get', { id: 'pack-trip0' }).entries[0]!;
    maya('packing.tick', { id: entry.id, step: 'packed', on: true });
    maya('packing.tick', { id: entry.id, step: 'arrived', on: true });
    expect(maya('packing.list', { workspaceId: 'ws-house0' })[0]).toMatchObject({ total: 1, packed: 1, arrived: 1 });
  });
});

describe('photo review', () => {
  it('BLK-4 BLK-9 BLK-10 BLK-11 BLK-15 BLK-16 saves only what is ticked, and undoes it', () => {
    const { maya } = family();
    maya('item.add', { id: 'it-glue00', workspaceId: 'ws-house0', placeId: 'pl-kitchen', name: 'Wood glue' });
    maya('scan.create', { id: 'scan-shelf', workspaceId: 'ws-house0', purpose: 'shelf', placeId: 'pl-rack01' });
    maya('photo.add', { id: 'ph-shelf0', workspaceId: 'ws-house0', kind: 'scan', ownerId: 'scan-shelf', width: 1000, height: 800 });
    const make = (n: number, name: string, over = {}) => ({
      ...drawnItem({ id: `sugg-${n}00`, n, photoId: 'ph-shelf0', box: { x: 0.1 * n, y: 0.1, w: 0.1, h: 0.2 }, name, placeId: 'pl-shelf1' }),
      ...over,
    });
    const items = [
      make(1, 'Paint cans', { quantity: 3 }),
      make(2, 'Wood glue', { duplicateOf: { id: 'it-glue00', name: 'Wood glue', quantity: 1, place: 'Kitchen' }, duplicateChoice: 'add' }),
      make(3, 'Blurry thing', { on: false }),
      make(4, 'Toy box', { container: true }),
    ];
    maya('scan.save', { id: 'scan-shelf', suggestions: { items, places: [], roomType: '', goneItemIds: [] } });
    expect(maya('search', { q: 'paint cans' }).items).toHaveLength(0);
    expect(maya('scan.list', { workspaceId: 'ws-house0' })[0]).toMatchObject({ found: 4, status: 'draft' });
    expect(maya('scan.accept', { id: 'scan-shelf', suggestions: { items, places: [], roomType: '', goneItemIds: [] } }).added).toBe(3);
    expect(maya('search', { q: 'paint cans' }).items[0]).toMatchObject({
      quantity: 3,
      path: 'Garage › Metal rack 1 › Shelf 1',
      photoId: expect.any(String),
    });
    expect(maya('item.get', { id: 'it-glue00' }).quantity).toBe(2);
    expect(maya('search', { q: 'toy box' }).places[0]!.parentPath).toBe('Garage › Metal rack 1 › Shelf 1');
    expect(maya('search', { q: 'blurry' }).items).toHaveLength(0);
    maya('scan.undo', { id: 'scan-shelf' });
    expect(maya('search', { q: 'paint cans' }).items).toHaveLength(0);
    expect(maya('item.get', { id: 'it-glue00' }).quantity).toBe(1);
    expect(maya('search', { q: 'toy box' }).places).toHaveLength(0);
  });
});

/** A phone: its own database, a queue, and the shared rules. */
class Phone {
  db = emptyDb(false);
  cursors: Record<string, string> = {};
  queue: { id: string; name: string; args: Record<string, unknown>; at: number }[] = [];
  constructor(
    readonly w: World,
    readonly userId: string,
  ) {
    this.pull();
  }
  do(name: string, args: Record<string, unknown>, at = this.w.now) {
    const op = { id: newId('op'), name, args, at };
    execute(registry[name]!, { db: this.db, userId: this.userId, opId: op.id, at, now: at, server: false }, args);
    this.queue.push(op);
  }
  ask = (name: string, args: Record<string, unknown>) =>
    execute(registry[name]!, { db: this.db, userId: this.userId, opId: 'read', now: this.w.now, server: false }, args) as never;
  push() {
    for (const op of this.queue.splice(0)) this.w.as(this.userId)(op.name as never, op.args as never, op.at, op.id);
  }
  pull() {
    const p = JSON.parse(JSON.stringify(collectChanges(this.w.db, this.userId, this.cursors))) as ReturnType<typeof collectChanges>;
    applyChanges(this.db, p);
    for (const x of p.workspaces) this.cursors[x.id] = x.cursor;
    this.cursors.me = p.me.cursor;
  }
}
const same = (w: World, phone: Phone) => {
  for (const t of [s.items, s.events, s.places, s.photos, s.loans]) {
    const clean = (rows: { id: string; receivedAt?: number }[]) =>
      rows.map(({ receivedAt: _r, ...x }) => ({ ...x, rev: 0 })).sort((a, b) => a.id.localeCompare(b.id));
    const server = (w.db.select().from(t).all() as never[]).filter((r: { workspaceId: string }) => r.workspaceId === 'ws-house0');
    const local = (phone.db.select().from(t).all() as never[]).filter((r: { workspaceId: string }) => r.workspaceId === 'ws-house0');
    expect(clean(local)).toEqual(clean(server));
  }
};

describe('offline and sync', () => {
  it('AT-11 AUD-9 finds, looks and moves offline, and the server ends up identical', () => {
    const { w, maya } = family();
    const phone = new Phone(w, 'user-sam0');
    const early = w.now - 5 * HOUR;
    phone.do('item.event', { id: 'it-drill0', type: 'looked' }, early);
    phone.do('item.move', { ids: ['it-drill0'], placeId: 'pl-kitchen', from: { 'it-drill0': 'pl-drills' } });
    expect((phone.ask('search', { q: 'drill' }) as { items: { path: string }[] }).items[0]!.path).toBe('Kitchen');
    phone.push();
    phone.pull();
    expect(maya('item.get', { id: 'it-drill0' }).row.path).toBe('Kitchen');
    expect(maya('item.history', { id: 'it-drill0' }).find((e) => e.type === 'looked')).toMatchObject({ at: early, offline: true });
    same(w, phone);
  });
  it('AT-21 an item added elsewhere arrives at the next sync, and only changes are sent', () => {
    const { w, maya } = family();
    const phone = new Phone(w, 'user-sam0');
    maya('item.add', { id: 'it-new000', workspaceId: 'ws-house0', placeId: 'pl-kitchen', name: 'Whisk' });
    const p = collectChanges(w.db, 'user-sam0', phone.cursors);
    expect(p.workspaces[0]!.rows.items!.map((r) => r.id)).toEqual(['it-new000']);
    phone.pull();
    expect((phone.ask('search', { q: 'whisk' }) as { items: unknown[] }).items).toHaveLength(1);
  });
  it('NET-8 two edits to one field: the later clock wins and the other stays in the history', () => {
    const { w, maya } = family();
    maya('item.edit', { id: 'it-drill0', notes: 'Late note', brand: 'Acme' }, w.now);
    w.as('user-sam0')('item.edit', { id: 'it-drill0', notes: 'Early note', color: 'green' }, w.now - HOUR);
    expect(maya('item.get', { id: 'it-drill0' })).toMatchObject({ notes: 'Late note', brand: 'Acme', color: 'green' });
    expect(maya('item.history', { id: 'it-drill0' }).find((e) => e.data.changes?.notes?.kept === 'from')!.data.changes!.notes).toEqual({
      from: 'Late note',
      to: 'Early note',
      kept: 'from',
    });
  });
  it('MOV-1 two different moves ask the second person to choose', () => {
    const { w, maya, sam } = family();
    const phone = new Phone(w, 'user-sam0');
    phone.do('item.move', { ids: ['it-drill0'], placeId: 'pl-kitchen', from: { 'it-drill0': 'pl-drills' } });
    maya('item.move', { ids: ['it-drill0'], placeId: 'pl-shelf4' });
    phone.push();
    phone.pull();
    expect(maya('item.get', { id: 'it-drill0' }).placeId).toBe('pl-shelf4');
    const [c] = phone.ask('conflict.list', {}) as { id: string; mine: string; theirs: string; other: string }[];
    expect(c).toMatchObject({ mine: 'Kitchen', theirs: 'Garage › Metal rack 1 › Shelf 4', other: 'Maya' });
    sam('conflict.resolve', { id: c!.id, keep: 'mine' });
    expect(maya('item.get', { id: 'it-drill0' }).placeId).toBe('pl-kitchen');
    expect(sam('conflict.list', {})).toHaveLength(0);
  });
  it('MEM-2 a removed member loses the workspace at the next sync, and a new role resends it', () => {
    const { w, maya } = family();
    const sam = new Phone(w, 'user-sam0');
    maya('item.event', { id: 'it-drill0', type: 'found' });
    sam.pull();
    maya('member.role', { workspaceId: 'ws-house0', userId: 'user-sam0', role: 'viewer' });
    sam.pull();
    expect(
      sam.db
        .select()
        .from(s.events)
        .all()
        .filter((e) => e.actorId !== 'user-sam0'),
    ).toHaveLength(0); // AUD-7
    maya('member.remove', { workspaceId: 'ws-house0', userId: 'user-sam0' });
    sam.pull();
    expect(sam.db.select().from(s.items).all()).toHaveLength(0);
    expect(sam.db.select().from(s.workspaces).all()).toHaveLength(0);
  });
  it('LOC-8 a place made private disappears from other phones', () => {
    const { w, maya } = family();
    const sam = new Phone(w, 'user-sam0');
    maya('place.edit', { id: 'pl-drills', private: true, allowedUserIds: [] });
    sam.pull();
    expect(sam.db.select().from(s.items).all()).toHaveLength(0);
    maya('item.add', { id: 'it-secret', workspaceId: 'ws-house0', placeId: 'pl-kitchen', name: 'Gift' });
    sam.pull();
    expect(names(sam.db.select().from(s.items).all())).toEqual(['it-secret']);
    maya('item.move', { ids: ['it-secret'], placeId: 'pl-drills' });
    sam.pull();
    expect(sam.db.select().from(s.items).all()).toHaveLength(0);
  });
  it('MOV-6 a transferred bin leaves phones that lost access and stays on those with both', () => {
    const { w, maya } = family();
    const sam = new Phone(w, 'user-sam0');
    const both = new Phone(w, 'user-maya');
    maya('transfer.create', { id: newId('tr'), sourceId: 'ws-house0', destId: 'ws-cabin0', placeIds: ['pl-drills'], mode: 'now' });
    sam.pull();
    both.pull();
    expect(sam.db.select().from(s.items).all()).toHaveLength(0);
    expect(both.db.select().from(s.items).where(eq(s.items.workspaceId, 'ws-cabin0')).all()).toHaveLength(1);
    clearWorkspace(both.db, 'ws-cabin0');
  });
  it('NET-8 side records get the same ID on phone and server', () => {
    expect(stableId('op.e.moved')).toBe(stableId('op.e.moved'));
    expect(stableId('op.e.moved')).not.toBe(stableId('op.e.move'));
    expect(new Set(Array.from({ length: 20_000 }, (_, i) => stableId(`op-${i}`))).size).toBe(20_000);
  });
});

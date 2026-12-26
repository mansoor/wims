import { describe, expect, it } from 'vitest';
import {
  Tree,
  WORKSPACE_COLORS,
  clearFrames,
  confirmItem,
  defaultPrefs,
  drawnItem,
  drawnPlace,
  itemNote,
  momentsIn,
  moveAll,
  placeGroups,
  placeNote,
  planReminders,
  reminderMessage,
  reviewGroups,
  reviewItems,
  reviewPlaces,
  samePlace,
  schema,
  tickAll,
  tickedCount,
} from '../src/index';
import { code, family } from './world';

const item = (n: number, over = {}) => ({
  ...drawnItem({ id: `sugg-${n}00`, n, photoId: 'ph-shelf0', box: null, name: `Thing ${n}`, placeId: 'pl-shelf1' }),
  ...over,
});
const glue = { id: 'it-glue00', name: 'Wood glue', quantity: 2, place: 'Kitchen' };

describe('SCN-3 the clearest pictures of a video', () => {
  it('looks at moments spread over the whole video', () => {
    expect(momentsIn(2)).toEqual([0.25, 0.75, 1.25, 1.75]);
    expect(momentsIn(0.2)).toHaveLength(1);
  });
  it('takes the sharpest one of each part, in order, and never too many', () => {
    const frames = momentsIn(40).map((at) => ({ at, detail: Math.round(at * 2) % 8 === 4 ? 100 : 60 }));
    const chosen = clearFrames(frames, 40, 10);
    expect(chosen).toHaveLength(10);
    expect(chosen).toEqual([...chosen].sort((a, b) => a - b));
    for (const at of chosen) expect(frames.find((f) => f.at === at)!.detail).toBe(100);
    expect(clearFrames(frames, 40, 3)).toHaveLength(3);
  });
  it('leaves out a part that is only blur', () => {
    const frames = momentsIn(12).map((at) => ({ at, detail: at > 4 && at < 8 ? 10 : 80 }));
    expect(clearFrames(frames, 12, 10).every((at) => at < 4 || at > 8)).toBe(true);
    expect(clearFrames([], 12, 10)).toEqual([]);
    expect(clearFrames(frames, 12, 0)).toEqual([]);
  });
});

describe('what a review shows', () => {
  const shelves = [{ id: 'pl-shelf1', name: 'Shelf 1' }];
  it('BLK-7 puts unsure ones and duplicates first, and says why', () => {
    const list = [item(1), item(2, { flag: 'unsure', on: false }), item(3, { flag: 'duplicate', duplicateOf: glue, on: false })];
    expect(reviewGroups(list).check.map((i) => i.n)).toEqual([2, 3]);
    expect(itemNote(list[0]!, shelves)).toEqual({ text: 'Shelf 1', alert: false });
    expect(itemNote(list[1]!, shelves)).toEqual({ text: 'Not sure what this is', alert: true });
    expect(itemNote(list[2]!, shelves)).toEqual({ text: 'You have 2 in Kitchen', alert: true });
    expect(itemNote(item(4, { name: ' ' }), shelves).alert).toBe(true);
    expect(itemNote(item(5, { container: true }), shelves).text).toBe('Shelf 1 · A box that can hold things');
  });
  it('BLK-6, BLK-11 confirming ticks it, unless the person has one already and skips it', () => {
    const list = [item(1, { flag: 'unsure', on: false, name: '' }), item(2, { flag: 'duplicate', duplicateOf: glue, on: false })];
    expect(confirmItem(list, 'sugg-100', { name: 'Jar' })[0]).toMatchObject({ on: true, flag: '', name: 'Jar' });
    expect(confirmItem(list, 'sugg-200', { duplicateChoice: 'skip' })[1]).toMatchObject({ on: false, flag: '' });
    const more = confirmItem(list, 'sugg-200', { duplicateChoice: 'add' });
    expect(itemNote(more[1]!, shelves).text).toBe('Adds to the 2 you have in Kitchen');
    expect(tickedCount(more)).toBe(1);
  });
  it('BLK-9 ticks and moves everything at once, but never something without a name', () => {
    const list = [item(1, { on: false }), item(2, { on: false, name: '' })];
    const all = tickAll(list);
    expect(all.map((i) => i.on)).toEqual([true, false]);
    expect(tickAll(all).map((i) => i.on)).toEqual([false, false]);
    expect(moveAll(list, 'pl-kitchen').every((i) => i.placeId === 'pl-kitchen')).toBe(true);
  });
  it('SCN-5 shows what a place holds, and joins two that are the same', () => {
    const place = (n: number, over = {}) => ({
      ...drawnPlace({
        id: `sugg-${n}00`,
        n,
        photoId: 'ph-room00',
        box: null,
        name: `Rack ${n}`,
        type: 'unit',
        kind: 'metal rack',
        sections: 4,
      }),
      ...over,
    });
    expect(placeNote(place(1)).text).toBe('4 shelves');
    expect(placeNote(place(1, { sections: { kind: 'door', count: 2, boxes: [] } })).text).toBe('2 doors');
    expect(placeNote(place(1, { flag: 'known' })).text).toBe('Already saved · 4 shelves');
    expect(placeNote(place(1, { flag: 'unsure', accepted: false }))).toEqual({ text: 'Please check', alert: true });
    const left = samePlace([place(1, { flag: 'unsure', accepted: false }), place(2), place(3)], 'sugg-100', 'sugg-200');
    expect(left.map((p) => [p.n, p.name, p.accepted])).toEqual([
      [1, 'Rack 1', true],
      [2, 'Rack 3', true],
    ]);
  });
});

describe('SCN-8 scanning a room again', () => {
  const found = (over = {}) => ({
    photo: 0,
    box: { x: 0.1, y: 0.1, w: 0.3, h: 0.6 },
    type: 'unit' as const,
    kind: 'metal rack',
    color: '',
    label: '',
    wall: '',
    side: '',
    landmark: 'left of the water heater',
    sectionKind: 'shelf',
    sectionCount: 4,
    sectionBoxes: [],
    confidence: 0.9,
    ...over,
  });
  const again = (list: ReturnType<typeof found>[], tree: Tree) =>
    reviewPlaces(list, { photoIds: ['ph-room00'], roomId: 'pl-garage', roomType: 'Garage', tree, id: (n) => `sugg-${n}00` });
  it('matches the rack that is saved, and asks only about what is new or different', () => {
    const { w } = family();
    const tree = new Tree(w.db.select().from(schema.places).all());
    const { places } = again([found(), found({ kind: 'cabinet', landmark: 'by the door', sectionCount: 2, sectionKind: 'door' })], tree);
    const { news, same } = placeGroups(places);
    expect(same).toMatchObject([{ name: 'Metal rack 1', matchId: 'pl-rack01', flag: 'known' }]);
    expect(news).toMatchObject([{ name: 'Cabinet 1', matchId: null }]);
    const taller = again([found({ sectionCount: 5 })], tree).places[0]!;
    expect(taller).toMatchObject({ flag: 'changed', matchId: 'pl-rack01' });
    expect(placeNote(taller).text).toBe('Already saved, now has · 5 shelves');
  });
  it('adds the new shelf and place without touching the old ones or a changed name', () => {
    const { w, maya } = family();
    maya('place.edit', { id: 'pl-rack01', name: 'Dad’s rack' });
    maya('scan.create', { id: 'scan-again', workspaceId: 'ws-house0', purpose: 'room', placeId: 'pl-garage' });
    maya('photo.add', { id: 'ph-room00', workspaceId: 'ws-house0', kind: 'scan', ownerId: 'scan-again', width: 1000, height: 800 });
    const tree = new Tree(w.db.select().from(schema.places).all());
    const { places } = again([found({ sectionCount: 5 }), found({ kind: 'cabinet', landmark: 'by the door', sectionCount: 0 })], tree);
    const r = maya('scan.accept', { id: 'scan-again', suggestions: { items: [], places, roomType: '', goneItemIds: [] } });
    expect(r).toMatchObject({ added: 1, roomId: 'pl-garage' });
    const inside = maya('place.get', { id: 'pl-garage' }).children.map((c) => c.name);
    expect(inside.sort()).toEqual(['Cabinet 1', 'Dad’s rack']);
    expect(maya('place.get', { id: 'pl-rack01' }).children.map((c) => c.id)).toEqual(
      expect.arrayContaining(['pl-shelf1', 'pl-shelf2', 'pl-shelf3', 'pl-shelf4']),
    );
    expect(maya('place.get', { id: 'pl-rack01' }).children).toHaveLength(5);
  });
});

describe('small things that make a day easier', () => {
  it('MOV-12 a temporary transfer is listed for bringing back, reminds on the day, and closes when it is sent back', () => {
    const { w, maya, leena } = family();
    const there = {
      id: 'transfer-t1',
      sourceId: 'ws-house0',
      destId: 'ws-cabin0',
      placeIds: ['pl-drills'],
      mode: 'now' as const,
      temporary: true,
      returnOn: '2026-12-30',
    };
    maya('transfer.create', there);
    const waiting = maya('transfer.list', { workspaceId: 'ws-cabin0' }).toReturn;
    expect(waiting).toMatchObject([{ id: 'transfer-t1', returnOn: '2026-12-30' }]);
    const [r] = planReminders([], waiting, defaultPrefs, w.now);
    expect(r).toMatchObject({ title: 'Time to bring back Drills bin', url: '/transfer' });
    expect(new Date(r!.at).getDate()).toBe(30);
    expect(planReminders([], waiting, { ...defaultPrefs, transfers: false }, w.now)).toEqual([]);
    maya('transfer.create', {
      id: 'transfer-t2',
      sourceId: 'ws-cabin0',
      destId: 'ws-house0',
      placeIds: ['pl-drills'],
      mode: 'now',
      returnOf: 'transfer-t1',
    });
    expect(leena('transfer.list', { workspaceId: 'ws-cabin0' }).toReturn).toHaveLength(0);
  });
  it('WS-7 a workspace has its own color and icon, chosen by an owner', () => {
    const { maya, sam } = family();
    maya('workspace.edit', { id: 'ws-house0', color: WORKSPACE_COLORS[2], icon: 'car' });
    expect(sam('workspace.list', {}).workspaces.find((x) => x.id === 'ws-house0')).toMatchObject({
      color: WORKSPACE_COLORS[2],
      icon: 'car',
    });
    expect(code(() => sam('workspace.edit', { id: 'ws-house0', icon: 'tent' }))).toBe('forbidden');
  });
  it('LON-10 writes a friendly reminder, with the date when there is one', () => {
    const loan = { itemName: 'Ladder', dueOn: '2026-12-22', out: 1 };
    expect(reminderMessage(loan, 'Dave')).toMatch(/^Hi Dave, a friendly reminder about the ladder you borrowed\. It was due back on .*22/);
    expect(reminderMessage({ ...loan, dueOn: null }, 'Dave')).not.toMatch(/due/);
  });
  it('BLK-17 a new photo of a stocked shelf offers only what is new, and lists what is no longer seen', () => {
    const { w, maya } = family();
    const add = (id: string, name: string) => maya('item.add', { id, workspaceId: 'ws-house0', placeId: 'pl-shelf1', name });
    add('it-paint00', 'Paint cans');
    add('it-rope000', 'Climbing rope');
    const seen = (name: string) => ({
      photo: 0,
      box: null,
      name,
      category: '',
      color: '',
      brand: '',
      tags: [],
      keywords: '',
      container: false,
      shelf: 1,
      quantity: 1,
      confidence: 0.9,
    });
    const again = reviewItems([seen('Paint can'), seen('Wood glue')], {
      photoIds: ['ph-shelf0'],
      placeId: 'pl-rack01',
      tree: new Tree(w.db.select().from(schema.places).all()),
      known: w.db.select().from(schema.items).all(),
      id: (n) => `sugg-${n}00`,
    });
    expect(again.items.map((i) => i.name)).toEqual(['Wood glue']);
    expect(again.goneItemIds).toEqual(['it-rope000']);
    // Nothing is marked until the person ticks it.
    maya('scan.create', { id: 'scan-shelf', workspaceId: 'ws-house0', purpose: 'shelf', placeId: 'pl-rack01' });
    maya('scan.accept', { id: 'scan-shelf', suggestions: { items: [], places: [], roomType: '', goneItemIds: ['it-rope000'] } });
    expect(maya('item.get', { id: 'it-rope000' }).missingSince).not.toBeNull();
    expect(maya('item.get', { id: 'it-paint00' }).missingSince).toBeNull();
  });
});

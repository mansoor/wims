import { describe, expect, it } from 'vitest';
import * as c from '../src/index';
import { code, family, newId } from './world';

describe('naming', () => {
  it('LOC-1 numbers units and shelves, and keeps room names plain', () => {
    expect(c.suggestPlaceName({ type: 'room', kind: 'garage' }, [])).toBe('Garage');
    expect(c.suggestPlaceName({ type: 'room', kind: 'bedroom' }, ['Bedroom'])).toBe('Bedroom 2');
    expect(c.suggestPlaceName({ type: 'unit', kind: 'rack', color: 'metal' }, [])).toBe('Metal rack 1');
    expect(c.suggestPlaceName({ type: 'unit', kind: 'cabinet', color: 'White' }, ['White cabinet 1'])).toBe('White cabinet 2');
    expect(c.suggestPlaceName({ type: 'section', kind: 'shelf' }, ['Shelf 1', 'Shelf 2'])).toBe('Shelf 3');
  });
  it('LOC-1 uses the label on a bin, else color and type', () => {
    expect(c.suggestPlaceName({ type: 'container', kind: 'bin', label: 'CAMPING' }, [])).toBe('CAMPING bin');
    expect(c.suggestPlaceName({ type: 'container', kind: 'bin', color: 'Blue' }, ['Blue bin 1', 'Blue bin 2'])).toBe('Blue bin 3');
  });
  it('LOC-1 adds the next free number to a taken name', () => {
    expect(c.uniqueName('Tool cabinet', ['tool cabinet', 'Tool cabinet 2'])).toBe('Tool cabinet 3');
    expect(c.uniqueName('Shelf 2', ['Shelf 1', 'Shelf 2'])).toBe('Shelf 3');
  });
  it('LOC-6 builds codes from the parent, and bins get their own', () => {
    const none = new Set<string>();
    expect(c.placeCode({ type: 'room', name: 'Garage', kind: '' }, null, none)).toBe('GAR');
    expect(c.placeCode({ type: 'unit', name: 'Metal rack 1', kind: 'rack' }, 'GAR', none)).toBe('GAR-R1');
    expect(c.placeCode({ type: 'section', name: 'Shelf 2', kind: 'shelf' }, 'GAR-R1', none)).toBe('GAR-R1-S2');
    expect(c.placeCode({ type: 'container', name: 'Camping bin', kind: 'bin' }, 'GAR-R1-S2', new Set(['BIN-013']))).toBe('BIN-014');
  });
});

describe('directions', () => {
  it('FND-3 matches the wording in the design', () => {
    const { maya } = family();
    const { directions } = maya('item.get', { id: 'it-drill0' });
    expect(directions.steps.map((x) => x.words)).toEqual([
      'In the garage, go to Metal rack 1, left of the water heater.',
      'Look at Shelf 2, the second from the top.',
      'Open the blue Drills bin on the right. The cordless drill is inside.',
    ]);
    expect(directions.steps.map((x) => x.label)).toEqual(['Rack', 'Shelf', 'Bin']);
    expect(directions.steps.map((x) => x.caption)).toEqual([
      'Garage, left of the water heater',
      'Second shelf from the top',
      'Blue Drills bin, on the right',
    ]);
    expect(directions.line).toBe('Garage, left of the water heater, Metal rack 1, second shelf from the top, Drills bin');
  });
  it('FND-3 handles rooms, top and bottom shelves, and plural items', () => {
    const { maya } = family();
    maya('item.add', { id: 'it-gloves', workspaceId: 'ws-house0', placeId: 'pl-kitchen', name: 'Oven gloves' });
    maya('item.add', { id: 'it-tarp00', workspaceId: 'ws-house0', placeId: 'pl-shelf1', name: 'Tarp' });
    maya('item.add', { id: 'it-cooler', workspaceId: 'ws-house0', placeId: 'pl-shelf4', name: 'Cooler' });
    expect(maya('item.get', { id: 'it-gloves' }).directions.steps.map((x) => x.words)).toEqual([
      'Go to the kitchen. The oven gloves are there.',
    ]);
    expect(maya('item.get', { id: 'it-tarp00' }).directions.steps[1]!.words).toBe('Look at Shelf 1, the top one. The tarp is there.');
    expect(maya('item.get', { id: 'it-cooler' }).directions.steps[1]!.words).toBe('Look at Shelf 4, the bottom one. The cooler is there.');
  });
  it('FND-4 FND-5 uses the outline on the parent photo, and says which photo is missing', () => {
    const { maya } = family();
    maya('photo.add', { id: 'ph-garage', workspaceId: 'ws-house0', kind: 'place', ownerId: 'pl-garage' });
    maya('outline.set', {
      placeId: 'pl-rack01',
      photoId: 'ph-garage',
      points: [
        [0, 0],
        [0.4, 0],
        [0.4, 1],
        [0, 1],
      ],
    });
    const { steps } = maya('item.get', { id: 'it-drill0' }).directions;
    expect(steps[0]!.photo).toEqual({
      id: 'ph-garage',
      points: [
        [0, 0],
        [0.4, 0],
        [0.4, 1],
        [0, 1],
      ],
    });
    expect(steps[1]!.photo).toBeNull();
    expect(steps[1]!.photoPlaceId).toBe('pl-rack01');
  });
  it('LOC-2 a new name shows in every path and direction at once', () => {
    const { maya, sam } = family();
    maya('place.edit', { id: 'pl-rack01', name: 'Tool rack' });
    const got = sam('item.get', { id: 'it-drill0' });
    expect(got.row.path).toBe('Garage › Tool rack › Shelf 2 › Drills bin');
    expect(got.directions.steps[0]!.words).toContain('Tool rack');
  });
});

describe('place tree', () => {
  it('LOC-3 refuses loops, depth over 8 and moves inside itself', () => {
    const { maya } = family();
    expect(code(() => maya('place.move', { id: 'pl-garage', parentId: 'pl-shelf2' }))).toBe('invalid');
    let parent = 'pl-drills';
    for (let i = 5; i <= 8; i++) {
      const id = newId('deep');
      maya('place.add', { id, workspaceId: 'ws-house0', parentId: parent, type: 'container', name: `Box ${i}` });
      parent = id;
    }
    expect(
      code(() => maya('place.add', { id: newId('deep'), workspaceId: 'ws-house0', parentId: parent, type: 'container', name: 'Too deep' })),
    ).toBe('invalid');
    expect(code(() => maya('place.move', { id: 'pl-rack01', parentId: 'pl-kitchen' }))).toBe('ok');
    maya('place.add', { id: 'pl-floor0', workspaceId: 'ws-house0', parentId: null, type: 'area', name: 'Ground floor' });
    expect(code(() => maya('place.move', { id: 'pl-kitchen', parentId: 'pl-floor0' }))).toBe('invalid');
  });
  it('LOC-6 a moved shelf unit gets new codes and a moved bin keeps its own', () => {
    const { maya } = family();
    maya('place.move', { id: 'pl-rack01', parentId: 'pl-kitchen' });
    const codes = Object.fromEntries(maya('place.tree', { workspaceId: 'ws-house0' }).places.map((p) => [p.id, p.code]));
    expect(codes['pl-rack01']).toBe('KIT-R1');
    expect(codes['pl-shelf2']).toBe('KIT-R1-S2');
    expect(codes['pl-drills']).toBe('BIN-001');
  });
  it('AT-3 MOV-1 moving a bin with 12 items updates the path of all 12', () => {
    const { maya } = family();
    for (let i = 0; i < 11; i++)
      maya('item.add', { id: newId('bit'), workspaceId: 'ws-house0', placeId: 'pl-drills', name: `Drill bit ${i}` });
    maya('place.move', { id: 'pl-drills', parentId: 'pl-kitchen' });
    const { items } = maya('item.list', { workspaceId: 'ws-house0' });
    expect(items).toHaveLength(12);
    expect(new Set(items.map((i) => i.path))).toEqual(new Set(['Kitchen › Drills bin']));
  });
  it('LOC-5 asks before deleting a place that holds things', () => {
    const { maya } = family();
    expect(code(() => maya('place.delete', { id: 'pl-garage' }))).toBe('needs_confirmation');
    maya('place.delete', { id: 'pl-garage', contents: 'unsorted' });
    const tree = maya('place.tree', { workspaceId: 'ws-house0' }).places;
    expect(tree.map((p) => p.name).sort()).toEqual(['Drills bin', 'Kitchen']);
    expect(maya('item.get', { id: 'it-drill0' }).row.path).toBe('Drills bin');
  });
  it('LOC-8 hides a private place and its contents from everyone not chosen', () => {
    const { maya, sam } = family();
    maya('place.edit', { id: 'pl-drills', private: true, allowedUserIds: [] });
    expect(code(() => sam('item.get', { id: 'it-drill0' }))).toBe('not_found');
    expect(sam('search', { q: 'drill' }).items).toHaveLength(0);
    expect(sam('item.list', { workspaceId: 'ws-house0' }).total).toBe(0);
    expect(sam('place.tree', { workspaceId: 'ws-house0' }).places.some((p) => p.id === 'pl-drills')).toBe(false);
    maya('place.edit', { id: 'pl-drills', allowedUserIds: ['user-sam0'] });
    expect(sam('search', { q: 'drill' }).items).toHaveLength(1);
  });
});

describe('search', () => {
  it('FND-1 tolerates typing errors and matches tags, notes, categories and places', () => {
    const { maya } = family();
    const ids = (q: string) => maya('search', { q }).items.map((i) => i.id);
    for (const q of ['drill', 'dril', 'cordles', 'drlil', 'power tool', 'tools', 'garage drill', 'drills bin', 'DRILL', 'dr'])
      expect(ids(q), q).toContain('it-drill0');
    for (const q of ['umbrella', 'zzz']) expect(ids(q), q).not.toContain('it-drill0');
    // With no drill in the kitchen, the one elsewhere is still offered; once there is one, it comes first.
    expect(ids('kitchen drill')).toEqual(['it-drill0']);
    maya('item.add', { id: 'it-hand00', workspaceId: 'ws-house0', placeId: 'pl-kitchen', name: 'Hand drill' });
    expect(ids('kitchen drill')[0]).toBe('it-hand00');
    expect(maya('search', { q: 'metal rack' }).places[0]!.name).toBe('Metal rack 1');
  });
  it('FND-8 finds a hammer for “thing to hang pictures”', () => {
    const { maya } = family();
    maya('item.add', { id: 'it-hammer', workspaceId: 'ws-house0', placeId: 'pl-shelf1', name: 'Hammer' });
    maya('item.add', { id: 'it-tarp00', workspaceId: 'ws-house0', placeId: 'pl-shelf1', name: 'Tarp' });
    const got = maya('search', { q: 'thing to hang pictures' }).items.map((i) => i.id);
    expect(got[0]).toBe('it-hammer');
    expect(got).not.toContain('it-tarp00');
  });
  it('WS-5 AT-4 stays in one workspace unless all are asked for, and names each', () => {
    const { maya } = family();
    maya('item.add', { id: 'it-cabin1', workspaceId: 'ws-cabin0', name: 'Hand drill' });
    expect(maya('search', { q: 'drill', workspaceId: 'ws-cabin0' }).items.map((i) => i.id)).toEqual(['it-cabin1']);
    expect(
      maya('search', { q: 'drill' })
        .items.map((i) => i.workspace)
        .sort(),
    ).toEqual(['Primary house', 'Vacation home']);
  });
});

describe('duplicates', () => {
  it('ITM-8 BLK-7 sees the same thing through plurals, order and typing errors', () => {
    expect(c.nameSimilarity('Wood glue', 'wood glues')).toBe(1);
    expect(c.nameSimilarity('Cordless drill', 'Drill, cordless')).toBe(1);
    expect(c.nameSimilarity('Duct tape', 'Measuring tape')).toBeLessThan(c.DUPLICATE_AT);
    expect(c.nameSimilarity('Red toolbox', 'Blue toolbox')).toBeLessThan(c.DUPLICATE_AT);
  });
  it('BLK-12 suggests an item in overlapping photos once', () => {
    const base = { category: '', color: 'red', brand: '', tags: [], keywords: '', container: false, shelf: 0, quantity: 1 };
    const { maya, w } = family();
    void maya;
    void w;
    const out = c.reviewItems(
      [
        { ...base, photo: 0, name: 'Red toolbox', confidence: 0.9, box: { x: 0.7, y: 0.5, w: 0.3, h: 0.3 } },
        { ...base, photo: 1, name: 'red toolbox', confidence: 0.8, box: { x: 0, y: 0.5, w: 0.3, h: 0.3 } },
        { ...base, photo: 1, name: 'Jar', color: '', confidence: 0.3, box: null },
      ],
      { photoIds: ['photo-one', 'photo-two'], placeId: null, tree: new c.Tree([]), known: [], id: (n) => `s${n}` },
    );
    expect(out.items.map((i) => [i.name, i.on, i.flag])).toEqual([
      ['Red toolbox', true, ''],
      ['Jar', false, 'unsure'],
    ]);
  });
  it('BLK-8 splits and merges suggestions', () => {
    const one = c.drawnItem({
      id: 'one',
      n: 1,
      photoId: 'photo-one',
      box: { x: 0.2, y: 0.2, w: 0.4, h: 0.2 },
      name: 'Cans',
      placeId: null,
    });
    const split = c.splitItemSuggestion([one], 'one', [
      { id: 'aa', name: 'Red can' },
      { id: 'bb', name: 'Blue can' },
    ]);
    expect(split.map((i) => [i.n, i.name, +i.box!.x.toFixed(2), +i.box!.w.toFixed(2)])).toEqual([
      [1, 'Red can', 0.2, 0.2],
      [2, 'Blue can', 0.4, 0.2],
    ]);
    const merged = c.mergeItems(split, ['aa', 'bb'], 'Cans');
    expect(merged).toHaveLength(1);
    expect(merged[0]!.box!.w).toBeCloseTo(0.4);
  });
});

describe('dates and reminders', () => {
  const now = new Date(2026, 11, 25, 12).getTime();
  it('LON-7 plans reminders before, on the day and weekly while overdue, and none when off', () => {
    const loan = {
      id: 'loan',
      itemId: 'item',
      itemName: 'Folding ladder',
      person: { name: 'Dave' },
      direction: 'lent',
      dueOn: '2026-12-30',
      closedAt: null,
      remind: { on: true, daysBefore: 2 },
      out: 1,
    } as unknown as c.LoanRow;
    const plan = c.planReminders([loan], [], c.defaultPrefs, now);
    expect(plan.slice(0, 4).map((r) => c.isoDay(r.at))).toEqual(['2026-12-28', '2026-12-30', '2027-01-06', '2027-01-13']);
    expect(plan[0]!.body).toBe('Dave has it until December 30.');
    expect(c.planReminders([{ ...loan, remind: { on: false, daysBefore: 2 } }], [], c.defaultPrefs, now)).toEqual([]);
    expect(c.planReminders([loan], [], { ...c.defaultPrefs, loans: false }, now)).toEqual([]);
  });
  it('MEM-5 leaves out the kinds of message a person turned off', () => {
    const list = ['ask', 'transfer_arriving', 'transfer_arrived', 'invited', 'item_found'].map((type) => ({ type }));
    const left = (prefs: object) => c.wantedNotices(list, { ...c.defaultPrefs, ...prefs }).map((n) => n.type);
    expect(left({})).toHaveLength(5);
    expect(left({ transfers: false })).toEqual(['ask', 'invited', 'item_found']);
    expect(left({ invitations: false })).not.toContain('invited');
  });
  it('AUD-5 writes days the way people say them', () => {
    expect(c.dayText(new Date(2026, 11, 22, 16, 10).getTime(), now)).toBe('Tuesday');
    expect(c.dayText(new Date(2026, 11, 2).getTime(), now)).toBe('Dec 2');
    expect(c.fullWhenText(new Date(2026, 11, 22, 16, 10).getTime()).replace(/\s/g, ' ')).toBe('Tuesday, Dec 22, 4:10 PM');
    expect(c.dueText('2026-12-22', now)).toEqual({ text: 'Due 3 days ago', overdue: true });
  });
});

describe('addresses', () => {
  it('NET-5 accepts only HTTPS, apart from this machine', () => {
    expect(c.cleanAddress(' WIMS.example.com/ ')).toBe('https://wims.example.com');
    expect(c.cleanAddress('http://localhost:7430')).toBe('http://localhost:7430');
    expect(code(() => c.cleanAddress('http://wims.example.com'))).toBe('invalid');
    expect(code(() => c.cleanAddress('javascript:alert(1)'))).toBe('invalid');
  });
  it('AT-19 NET-2 tries home first, then public, and returns home later', async () => {
    let atHome = true;
    const tried: string[] = [];
    const check = async (a: string) => {
      tried.push(a);
      if (a.includes('home') && !atHome) throw new Error('no route');
    };
    const both = { home: 'https://home.example', public: 'https://public.example' };
    expect(await c.pickAddress(both, check)).toBe('home');
    atHome = false;
    expect(await c.pickAddress(both, check)).toBe('public');
    atHome = true;
    expect(await c.pickAddress(both, check)).toBe('home');
    expect(tried).toEqual(['https://home.example', 'https://home.example', 'https://public.example', 'https://home.example']);
  });
});

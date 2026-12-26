import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { schema as s } from '../src/index';
import { collectChanges } from '../src/sync';
import { emptySuggestions } from '../src/suggestions';
import { code, family } from './world';

let f: ReturnType<typeof family>;
/** A cabinet everyone sees, with a private drawer in it that holds a ring. Only Maya may see the drawer. */
beforeEach(() => {
  f = family();
  const at = { workspaceId: 'ws-house0' };
  f.maya('place.add', { ...at, id: 'pl-cabinet', parentId: 'pl-kitchen', type: 'container', name: 'Cabinet', kind: 'box' });
  f.maya('place.add', { ...at, id: 'pl-drawer0', parentId: 'pl-cabinet', type: 'container', name: 'Secret drawer', kind: 'box' });
  f.maya('place.edit', { id: 'pl-drawer0', private: true, allowedUserIds: [] });
  f.maya('item.add', { ...at, id: 'it-ring00', placeId: 'pl-drawer0', name: 'Diamond ring', notes: 'worth a lot' });
  f.maya('item.add', { ...at, id: 'it-cups00', placeId: 'pl-cabinet', name: 'Cups' });
});
/** Everything one person can get at, as text. */
const all = (who: 'sam' | 'kid', userId: string) => {
  const ws = { workspaceId: 'ws-house0' };
  const see = f[who];
  return JSON.stringify([
    collectChanges(f.w.db, userId, {}),
    see('place.tree', ws),
    see('transfer.list', ws),
    see('packing.list', ws),
    see('notice.list', {}),
    ...(who === 'sam' ? [see('activity.list', ws), see('item.trash', ws), see('scan.list', ws)] : []),
  ]);
};
const clean = () => {
  for (const text of [all('sam', 'user-sam0'), all('kid', 'user-kid0')]) expect(text).not.toMatch(/Diamond|Secret drawer|worth a lot/);
};

describe('LOC-8 private places', () => {
  it('LOC-8 can’t be sent or emptied by someone who can’t see them', () => {
    f.w.db
      .insert(s.memberships)
      .values({ id: 'm-sam-cabin', workspaceId: 'ws-cabin0', userId: 'user-sam0', role: 'member', createdAt: 1 })
      .run();
    const send = { sourceId: 'ws-house0', destId: 'ws-cabin0', placeIds: ['pl-cabinet'] };
    expect(code(() => f.sam('transfer.preview', send))).toBe('invalid');
    for (const mode of ['now', 'transit'] as const)
      expect(code(() => f.sam('transfer.create', { ...send, id: `tr-${mode}00`, mode }))).toBe('invalid');
    expect(code(() => f.sam('place.delete', { id: 'pl-cabinet', contents: 'unsorted' }))).toBe('invalid');
    expect(code(() => f.sam('item.get', { id: 'it-ring00' }))).toBe('not_found');
    clean();
  });
  it('LOC-8 stay secret when their owner sends them, and afterwards', () => {
    f.maya('transfer.create', { id: 'tr-000001', sourceId: 'ws-house0', destId: 'ws-cabin0', placeIds: ['pl-drawer0'], mode: 'transit' });
    f.w.db
      .insert(s.memberships)
      .values({ id: 'm-sam-cabin', workspaceId: 'ws-cabin0', userId: 'user-sam0', role: 'member', createdAt: 1 })
      .run();
    clean();
    expect(f.leena('transfer.list', { workspaceId: 'ws-cabin0' }).incoming[0]!.summary).toMatchObject({
      title: 'Private things',
      names: [],
    });
    expect(f.leena('notice.list', {})[0]!.data.itemName).toBe('Private things');
    f.leena('transfer.arrive', { id: 'tr-000001' });
    clean();
    expect(f.maya('item.get', { id: 'it-ring00' }).name).toBe('Diamond ring');
  });
  it('LOC-8 stay secret after they or their items are deleted', () => {
    f.maya('item.edit', { id: 'it-ring00', notes: 'worth a lot more' });
    f.maya('item.delete', { ids: ['it-ring00'] });
    f.maya('place.delete', { id: 'pl-drawer0' });
    clean();
    expect(code(() => f.sam('item.restore', { id: 'it-ring00' }))).toBe('not_found');
    expect(f.maya('item.trash', { workspaceId: 'ws-house0' }).map((i) => i.name)).toEqual(['Diamond ring']);
  });
  it('LOC-8 names in a review are only for people who may see those things', () => {
    f.sam('scan.create', { id: 'sc-000001', workspaceId: 'ws-house0', purpose: 'shelf', placeId: 'pl-kitchen' });
    f.sam('scan.save', { id: 'sc-000001', suggestions: { ...emptySuggestions(), goneItemIds: ['it-ring00', 'it-cups00'] } });
    expect(f.sam('scan.get', { id: 'sc-000001' }).gone.map((g) => g.name)).toEqual(['Cups']);
    f.maya('scan.create', { id: 'sc-000002', workspaceId: 'ws-house0', purpose: 'shelf', placeId: 'pl-kitchen' });
    const item = { id: 's1', name: 'Shiny', duplicateOf: { id: 'it-ring00', name: 'Diamond ring', quantity: 1, place: 'Secret drawer' } };
    f.w.db
      .update(s.scans)
      .set({ status: 'ready', suggestions: { ...emptySuggestions(), items: [item as never] } })
      .where(eq(s.scans.id, 'sc-000002'))
      .run();
    expect(code(() => f.sam('scan.get', { id: 'sc-000002' }))).toBe('not_found');
    expect(f.maya('scan.get', { id: 'sc-000002' }).suggestions.items).toHaveLength(1);
    clean();
  });
  it('LOC-8 don’t show in counts, messages or questions', () => {
    const cabinet = (who: 'sam' | 'maya') =>
      f[who]('place.tree', { workspaceId: 'ws-house0' }).places.find((p) => p.id === 'pl-cabinet')!.items;
    expect([cabinet('sam'), cabinet('maya')]).toEqual([1, 2]);
    // Sam says the cups are missing, and Maya finds them in the drawer.
    f.sam('item.event', { id: 'it-cups00', type: 'missing' });
    f.maya('item.move', { ids: ['it-cups00'], placeId: 'pl-drawer0' });
    expect(f.sam('notice.list', {})[0]).toMatchObject({ type: 'item_found', data: { place: 'a private place' } });
    expect(code(() => f.maya('ask.send', { itemId: 'it-ring00', userId: 'user-sam0' }))).toBe('invalid');
    f.maya('item.move', { ids: ['it-cups00'], placeId: 'pl-kitchen' });
    expect(JSON.stringify([f.sam('item.missing', { id: 'it-cups00' }), f.sam('item.history', { id: 'it-cups00' })])).not.toContain(
      'Secret',
    );
  });
});
it('LON-8 viewers see who has something, but not how to reach them', () => {
  f.maya('loan.lend', {
    id: 'ln-000001',
    itemId: 'it-cups00',
    person: { id: 'pe-000001', name: 'Ann', phone: '555 0101', email: 'ann@example.test' },
    startOn: '2026-12-20',
  } as never);
  const kid = JSON.stringify([f.kid('loan.list', {} as never), f.kid('item.get', { id: 'it-cups00' })]);
  expect(kid).toContain('Ann');
  expect(kid).not.toMatch(/555 0101|ann@example/);
});

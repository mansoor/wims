import type { family } from './world';

type World = ReturnType<typeof family>;
/** One valid request for every command and query. A new one without an entry here fails the access test. */
export const requests: Record<string, (x: World) => Record<string, unknown>> = {
  'workspace.create': () => ({ id: 'ws-new000', name: 'Shed', type: 'other' }),
  'workspace.edit': () => ({ id: 'ws-house0', name: 'Home' }),
  'workspace.delete': () => ({ id: 'ws-house0' }),
  'workspace.restore': () => ({ id: 'ws-house0' }),
  'member.role': () => ({ workspaceId: 'ws-house0', userId: 'user-sam0', role: 'viewer' }),
  'member.remove': () => ({ workspaceId: 'ws-house0', userId: 'user-sam0' }),
  'place.add': () => ({ id: 'pl-new000', workspaceId: 'ws-house0', type: 'room', name: 'Attic' }),
  'place.edit': () => ({ id: 'pl-kitchen', name: 'Galley' }),
  'place.move': () => ({ id: 'pl-drills', parentId: 'pl-kitchen' }),
  'place.delete': () => ({ id: 'pl-kitchen' }),
  'place.looked': () => ({ id: 'pl-kitchen' }),
  'outline.set': ({ maya }) => (
    maya('photo.add', { id: 'ph-garage', workspaceId: 'ws-house0', kind: 'place', ownerId: 'pl-garage' }),
    {
      placeId: 'pl-rack01',
      photoId: 'ph-garage',
      points: [
        [0, 0],
        [1, 0],
        [1, 1],
      ],
    }
  ),
  'photo.add': () => ({ id: 'ph-new000', workspaceId: 'ws-house0', kind: 'item', ownerId: 'it-drill0' }),
  'photo.delete': ({ maya }) => (
    maya('photo.add', { id: 'ph-gone00', workspaceId: 'ws-house0', kind: 'item', ownerId: 'it-drill0' }),
    { id: 'ph-gone00' }
  ),
  'comment.add': () => ({ id: 'co-new000', itemId: 'it-drill0', text: 'Back on Sunday' }),
  'comment.delete': ({ sam }) => (sam('comment.add', { id: 'co-gone00', itemId: 'it-drill0', text: 'Oops' }), { id: 'co-gone00' }),
  'comment.list': () => ({ placeId: 'pl-kitchen' }),
  'item.add': () => ({ id: 'it-new000', workspaceId: 'ws-house0', name: 'Whisk' }),
  'item.edit': () => ({ id: 'it-drill0', name: 'Drill' }),
  'item.move': () => ({ ids: ['it-drill0'], placeId: 'pl-kitchen' }),
  'item.tag': () => ({ ids: ['it-drill0'], tags: ['loud'] }),
  'item.delete': () => ({ ids: ['it-drill0'] }),
  'item.restore': ({ maya }) => (maya('item.delete', { ids: ['it-drill0'] }), { id: 'it-drill0' }),
  'item.event': () => ({ id: 'it-drill0', type: 'looked' }),
  'ask.send': () => ({ itemId: 'it-drill0', userId: 'user-kid0' }),
  'ask.reply': ({ maya, kid }) => (
    maya('ask.send', { itemId: 'it-drill0', userId: 'user-kid0' }),
    { id: kid('notice.list', {})[0]!.id, answer: 'no' }
  ),
  'notice.read': () => ({ ids: [] }),
  'conflict.resolve': () => ({ id: 'conflict-none', keep: 'mine' }),
  'packing.create': () => ({ id: 'pack-new00', workspaceId: 'ws-house0', name: 'Trip' }),
  'packing.add': (x) => (pack(x), { listId: 'pack-trip0', itemIds: ['it-drill0'] }),
  'packing.tick': (x) => (pack(x), { id: x.maya('packing.get', { id: 'pack-trip0' }).entries[0]!.id, step: 'packed', on: true }),
  'packing.remove': (x) => (pack(x), { listId: 'pack-trip0' }),
  'loan.lend': () => ({ id: 'loan-new00', itemId: 'it-drill0', person: { id: 'person-dave', name: 'Dave' }, startOn: '2026-12-01' }),
  'loan.borrow': () => ({
    id: 'loan-new00',
    workspaceId: 'ws-house0',
    item: { id: 'it-tent00', name: 'Tent' },
    person: { id: 'person-omar', name: 'Omar' },
    startOn: '2026-12-01',
  }),
  'loan.return': (x) => (lend(x), { id: 'loan-old00' }),
  'loan.give_back': ({ maya }) => (
    maya('loan.borrow', {
      id: 'loan-bor00',
      workspaceId: 'ws-house0',
      item: { id: 'it-tent00', name: 'Tent' },
      person: { id: 'person-omar', name: 'Omar' },
      startOn: '2026-12-01',
    }),
    { id: 'loan-bor00' }
  ),
  'loan.edit': (x) => (lend(x), { id: 'loan-old00', note: 'Careful' }),
  'person.save': () => ({ id: 'person-new0', workspaceId: 'ws-house0', name: 'Meera' }),
  'person.delete': ({ maya }) => (
    maya('person.save', { id: 'person-gone', workspaceId: 'ws-house0', name: 'Meera' }),
    { id: 'person-gone' }
  ),
  'transfer.create': () => ({ id: 'transfer-n', sourceId: 'ws-house0', destId: 'ws-cabin0', placeIds: ['pl-drills'], mode: 'transit' }),
  'transfer.arrive': (x) => (incoming(x), { id: 'transfer-i' }),
  'transfer.cancel': ({ maya }) => (
    maya('transfer.create', { id: 'transfer-o', sourceId: 'ws-house0', destId: 'ws-cabin0', placeIds: ['pl-drills'], mode: 'transit' }),
    { id: 'transfer-o' }
  ),
  'scan.create': () => ({ id: 'scan-new00', workspaceId: 'ws-house0', purpose: 'shelf' }),
  'scan.save': (x) => (scan(x), { id: 'scan-open0', title: 'Later' }),
  'scan.discard': (x) => (scan(x), { id: 'scan-open0' }),
  'scan.accept': (x) => (scan(x), { id: 'scan-open0', suggestions: { items: [], places: [], roomType: '', goneItemIds: [] } }),
  'scan.undo': (x) => (
    scan(x),
    x.maya('scan.accept', { id: 'scan-open0', suggestions: { items: [], places: [], roomType: '', goneItemIds: [] } }),
    { id: 'scan-open0' }
  ),
  'workspace.list': () => ({}),
  'workspace.summary': () => ({ workspaceId: 'ws-house0' }),
  'member.list': () => ({ workspaceId: 'ws-house0' }),
  'place.tree': () => ({ workspaceId: 'ws-house0' }),
  'place.get': () => ({ id: 'pl-garage' }),
  'place.recent': () => ({ workspaceId: 'ws-house0' }),
  'place.history': () => ({ id: 'pl-garage' }),
  'item.list': () => ({ workspaceId: 'ws-house0' }),
  'item.get': () => ({ id: 'it-drill0' }),
  'item.history': () => ({ id: 'it-drill0' }),
  'item.missing': () => ({ id: 'it-drill0' }),
  'item.recent': () => ({ workspaceId: 'ws-house0' }),
  'item.trash': () => ({ workspaceId: 'ws-house0' }),
  'item.similar': () => ({ workspaceId: 'ws-house0', name: 'drill' }),
  search: () => ({ q: 'drill', workspaceId: 'ws-house0' }),
  'loan.list': () => ({ workspaceId: 'ws-house0' }),
  'person.list': () => ({ workspaceId: 'ws-house0' }),
  'person.loans': (x) => (lend(x), { id: 'person-dave' }),
  'transfer.list': () => ({ workspaceId: 'ws-house0' }),
  'transfer.preview': () => ({ sourceId: 'ws-house0', destId: 'ws-cabin0', placeIds: ['pl-drills'] }),
  'activity.list': () => ({ workspaceId: 'ws-house0' }),
  'scan.get': (x) => (scan(x), { id: 'scan-open0' }),
  'scan.list': () => ({ workspaceId: 'ws-house0' }),
  'notice.list': () => ({}),
  'conflict.list': () => ({}),
  'packing.list': () => ({ workspaceId: 'ws-house0' }),
  'packing.get': (x) => (pack(x), { id: 'pack-trip0' }),
};
const pack = ({ maya }: World) => {
  maya('packing.create', { id: 'pack-trip0', workspaceId: 'ws-house0', name: 'Trip' });
  maya('packing.add', { listId: 'pack-trip0', itemIds: ['it-drill0'] });
};
const lend = ({ maya }: World) =>
  maya('loan.lend', { id: 'loan-old00', itemId: 'it-drill0', person: { id: 'person-dave', name: 'Dave' }, startOn: '2026-12-01' });
const scan = ({ maya }: World) => maya('scan.create', { id: 'scan-open0', workspaceId: 'ws-house0', purpose: 'shelf' });
const incoming = ({ maya }: World) => {
  maya('item.add', { id: 'it-cabin1', workspaceId: 'ws-cabin0', name: 'Kettle' });
  maya('transfer.create', { id: 'transfer-i', sourceId: 'ws-cabin0', destId: 'ws-house0', items: [{ id: 'it-cabin1' }], mode: 'transit' });
};

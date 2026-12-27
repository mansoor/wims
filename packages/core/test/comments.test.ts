import { describe, expect, it } from 'vitest';
import { collectChanges, schema as s, applyChanges } from '../src/index';
import { code, emptyDb, family } from './world';

const on = { itemId: 'it-drill0' };
const texts = (r: { comments: { text: string }[] }) => r.comments.map((c) => c.text);

describe('MEM-7 comments', () => {
  it('stay with the item, oldest first, and only named people get a message', () => {
    const { w, maya, sam, kid } = family();
    sam('comment.add', { id: 'co-000001', ...on, text: '  I took it to Dad’s, back on Sunday.  ', to: ['user-maya', 'user-sam0'] });
    w.now += 1000;
    maya('comment.add', { id: 'co-000002', ...on, text: 'Thanks!' });
    const seen = maya('comment.list', on);
    expect(seen.comments).toMatchObject([
      { by: 'Sam', to: ['you'], text: 'I took it to Dad’s, back on Sunday.', canDelete: true },
      { by: 'You', to: [], text: 'Thanks!', canDelete: true },
    ]);
    expect(texts(kid('comment.list', on))).toHaveLength(2);
    expect(kid('comment.list', on).comments.some((c) => c.canDelete)).toBe(false);
    expect(maya('notice.list', {})).toMatchObject([
      { type: 'comment', data: { itemId: 'it-drill0', itemName: 'Cordless drill', fromName: 'Sam' } },
    ]);
    expect(JSON.stringify(maya('notice.list', {}))).not.toContain('Dad');
    expect(sam('notice.list', {})).toHaveLength(0);
  });
  it('need exactly one item or place, some text, and people from the same workspace', () => {
    const { sam } = family();
    const add = (a: object) => code(() => sam('comment.add', { id: 'co-000001', text: 'Hi', ...a }));
    expect(add({})).toBe('invalid');
    expect(add({ ...on, placeId: 'pl-kitchen' })).toBe('invalid');
    expect(add({ ...on, text: '   ' })).toBe('invalid');
    expect(add({ ...on, to: ['user-leena'] })).toBe('invalid');
    expect(add({ placeId: 'pl-kitchen' })).toBe('ok');
  });
  it('can be deleted by the writer or an owner, and the words are gone', () => {
    const { w, maya, sam } = family();
    maya('comment.add', { id: 'co-000001', ...on, text: 'Mine' });
    sam('comment.add', { id: 'co-000002', ...on, text: 'Secret words' });
    expect(code(() => sam('comment.delete', { id: 'co-000001' }))).toBe('forbidden');
    maya('comment.delete', { id: 'co-000002' });
    expect(texts(sam('comment.list', on))).toEqual(['Mine']);
    expect(JSON.stringify(w.db.select().from(s.comments).all())).not.toContain('Secret words');
    expect(code(() => maya('comment.delete', { id: 'co-000002' }))).toBe('not_found');
  });
  it('LOC-8 are as private as the place, on the screen, in messages and on phones', () => {
    const { w, maya, sam } = family();
    sam('comment.add', { id: 'co-000001', ...on, text: 'Hidden words' });
    maya('place.edit', { id: 'pl-garage', private: true, allowedUserIds: [] });
    expect(code(() => sam('comment.list', on))).toBe('not_found');
    expect(code(() => sam('comment.add', { id: 'co-000002', ...on, text: 'Hi' }))).toBe('not_found');
    expect(code(() => sam('comment.delete', { id: 'co-000001' }))).toBe('not_found');
    expect(maya('comment.list', on).people.map((p) => p.id)).toEqual([]);
    expect(code(() => maya('comment.add', { id: 'co-000003', ...on, text: 'Hi', to: ['user-sam0'] }))).toBe('invalid');
    expect(JSON.stringify(collectChanges(w.db, 'user-sam0', {}))).not.toContain('Hidden words');
    const phone = emptyDb(false);
    applyChanges(phone, collectChanges(w.db, 'user-maya', {}));
    expect(phone.select().from(s.comments).all()).toHaveLength(1);
  });
  it('MOV-6 travel with the item and the bin to another property', () => {
    const { maya, leena } = family();
    maya('comment.add', { id: 'co-000001', ...on, text: 'About the drill' });
    maya('comment.add', { id: 'co-000002', placeId: 'pl-drills', text: 'About the bin' });
    maya('transfer.create', { id: 'transfer-1', sourceId: 'ws-house0', destId: 'ws-cabin0', placeIds: ['pl-drills'], mode: 'now' });
    expect(texts(leena('comment.list', on))).toEqual(['About the drill']);
    expect(texts(leena('comment.list', { placeId: 'pl-drills' }))).toEqual(['About the bin']);
  });
});

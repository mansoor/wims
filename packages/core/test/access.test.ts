import { describe, expect, it } from 'vitest';
import { registry, ROLES } from '../src/index';
import { requests } from './access';
import { code, family } from './world';

/** Sending somewhere needs a role at both ends, so a house member who doesn't know the cabin gets "not found". */
const needsBoth = new Set(['transfer.create', 'transfer.preview']);
/** These read or change only the asker's own records and leave out what they cannot see. */
const ownOnly = new Set(['workspace.create', 'workspace.list', 'notice.list', 'notice.read', 'conflict.list']);

describe('WS-4 every command and query, as every role', () => {
  it('has a request for each one', () => {
    expect(Object.keys(requests).sort()).toEqual(Object.keys(registry).sort());
  });
  for (const [name, def] of Object.entries(registry)) {
    it(`${name}: stranger, viewer, member, owner`, () => {
      const outcome = (role: 'nosy' | 'kid' | 'sam' | 'maya') => {
        const x = family();
        const args = requests[name]!(x);
        if (name === 'workspace.restore') x.maya('workspace.delete', { id: 'ws-house0' });
        if (name === 'scan.undo' && role !== 'maya') return code(() => x[role](name as never, args as never));
        return code(() => x[role](name as never, args as never));
      };
      const stranger = outcome('nosy');
      if (ownOnly.has(name)) expect(stranger).toBe('ok');
      else expect(stranger).toBe('not_found');
      if (def.role === 'user') return;
      const needed = ROLES.indexOf(def.role);
      const allowed = needsBoth.has(name) ? 'not_found' : 'ok';
      expect(outcome('kid')).toBe(needed > 0 ? 'forbidden' : name === 'member.remove' ? 'forbidden' : 'ok');
      const member = outcome('sam');
      if (name === 'scan.undo')
        expect(member).toBe('invalid'); // only by the person who added them
      else expect(member).toBe(needed > 1 ? 'forbidden' : allowed);
      expect(outcome('maya')).toBe('ok');
    });
  }
  it('BLK-15 a stranger cannot reach another workspace by naming its records in their own', () => {
    const { nosy, w } = family();
    nosy('workspace.create', { id: 'ws-nosy00', name: 'Nosy', type: 'other' });
    const mine = { workspaceId: 'ws-nosy00' };
    expect(code(() => nosy('item.add', { id: 'it-nosy00', ...mine, name: 'X', placeId: 'pl-garage' }))).toBe('not_found');
    nosy('item.add', { id: 'it-nosy00', ...mine, name: 'X' });
    expect(code(() => nosy('item.move', { ids: ['it-nosy00', 'it-drill0'], placeId: null }))).toBe('not_found');
    expect(code(() => nosy('item.move', { ids: ['it-nosy00'], placeId: 'pl-garage' }))).toBe('not_found');
    expect(code(() => nosy('photo.add', { id: 'ph-nosy00', ...mine, kind: 'item', ownerId: 'it-drill0' }))).toBe('not_found');
    expect(code(() => nosy('item.add', { id: 'it-drill0', ...mine, name: 'Mine now' }))).toBe('invalid');
    expect(
      code(() =>
        nosy('transfer.create', { id: 'transfer-x', sourceId: 'ws-house0', destId: 'ws-nosy00', placeIds: ['pl-drills'], mode: 'now' }),
      ),
    ).toBe('not_found');
    nosy('scan.create', { id: 'scan-nosy0', ...mine, purpose: 'shelf' });
    expect(code(() => nosy('scan.save', { id: 'scan-nosy0', placeId: 'pl-garage' }))).toBe('not_found');
    void w;
  });
});

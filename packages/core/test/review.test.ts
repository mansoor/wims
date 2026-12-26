import { describe, expect, it } from 'vitest';
import {
  clearFrames,
  confirmItem,
  drawnItem,
  drawnPlace,
  itemNote,
  momentsIn,
  moveAll,
  placeNote,
  reviewGroups,
  samePlace,
  tickAll,
  tickedCount,
} from '../src/index';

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

import { AiError, type AiProvider } from './types';

const px = (w: number, h: number) => (x: number, y: number, right: number, bottom: number) => ({
  left: Math.round((x / w) * 1000),
  top: Math.round((y / h) * 1000),
  right: Math.round((right / w) * 1000),
  bottom: Math.round((bottom / h) * 1000),
});
const s = px(700, 400);
const r = px(700, 480);
const item = (photo: number, name: string, category: string, shelf: number, box: object, more: object = {}) => ({
  photo,
  name,
  category,
  quantity: 1,
  color: '',
  brand: '',
  tags: [] as string[],
  search_words: '',
  shelf,
  closed_container: false,
  confidence: 0.93,
  box,
  ...more,
});
/** The eight things drawn in the sample shelf photo (see `shelfPicture` in sample.ts). */
const FIRST = [
  item(1, 'Spray paint cans', 'Paint', 1, s(24, 80, 148, 188), { quantity: 3, search_words: 'aerosol graffiti color touch up' }),
  item(1, 'Wood glue', 'Tools', 1, s(182, 80, 250, 188), { color: 'Yellow', search_words: 'stick carpentry adhesive' }),
  item(1, 'Duct tape rolls', 'Tools', 1, s(278, 110, 402, 188), { quantity: 2, color: 'Gray', search_words: 'sticky repair fix' }),
  item(1, 'Work gloves', 'Tools', 1, s(432, 124, 656, 188), { color: 'Tan', search_words: 'hands protect garden' }),
  item(1, 'Red toolbox', 'Tools', 2, s(20, 236, 244, 376), { color: 'Red', search_words: 'tools hammer screwdriver' }),
  item(1, 'Extension cord', 'Electronics', 2, s(280, 256, 404, 376), { color: 'Orange', search_words: 'power cable plug' }),
  item(1, 'Jar of screws', 'Hardware', 2, s(436, 262, 524, 376), { confidence: 0.41, search_words: 'nails bolts' }),
  item(1, 'Safety goggles', 'Tools', 2, s(540, 312, 688, 376), { search_words: 'glasses eyes protect' }),
];
/** Overlaps the first photo: two things are seen again. */
const SECOND = [
  item(2, 'Work gloves', 'Tools', 1, s(20, 124, 200, 188), { color: 'Tan', confidence: 0.8 }),
  item(2, 'Safety goggles', 'Tools', 2, s(20, 312, 160, 376), { confidence: 0.8 }),
  item(2, 'Paint roller', 'Paint', 1, s(260, 90, 420, 188), { search_words: 'walls brush' }),
  item(2, 'Storage box', 'Other', 2, s(300, 240, 520, 376), { color: 'Gray', closed_container: true }),
];
const ONE = item(1, 'Headlamp, orange strap', 'Camping', 0, s(160, 76, 540, 240), {
  color: 'Orange',
  tags: ['light', 'camping'],
  search_words: 'flashlight torch head light night',
});
const unit = (photo: number, kind: string, color: string, box: object, more: object) => ({
  photo,
  type: 'unit',
  kind,
  color,
  label: '',
  wall: '',
  side: '',
  landmark: '',
  section_kind: 'shelf',
  section_count: 0,
  sections: [] as object[],
  confidence: 0.94,
  box,
  ...more,
});
/** The garage drawn in the sample room photo (see `garagePicture` in sample.ts). */
const ROOM = [
  unit(1, 'metal rack', '', r(32, 94, 280, 410), {
    landmark: 'left of the water heater',
    section_count: 4,
    sections: [r(44, 104, 268, 188), r(44, 188, 268, 259), r(44, 259, 268, 330), r(44, 330, 268, 402)],
  }),
  unit(1, 'cabinet', 'White', r(416, 154, 560, 408), { landmark: 'right of the water heater', section_kind: 'door', section_count: 2 }),
  unit(1, 'bin', 'Blue', r(122, 272, 189, 328), { type: 'container', section_kind: '', confidence: 0.45 }),
];
const SECOND_RACK = unit(2, 'metal rack', '', r(120, 94, 420, 410), {
  wall: 'back wall',
  section_count: 3,
  sections: [r(130, 104, 410, 206), r(130, 206, 410, 308), r(130, 308, 410, 402)],
});

let turn = 0;
/**
 * Made-up answers for development and tests, always the same for the same number of photos.
 * The model name picks a behavior: "malformed", "flaky" (malformed every other time), "down", "refuses", "empty" or "slow".
 */
export function fake(model: string): AiProvider {
  return {
    units: 'thousand',
    fit: (w, h) => [w, h],
    async ask(q) {
      if (model === 'slow') await new Promise((done) => setTimeout(done, 3000));
      if (model === 'down') throw new AiError('busy', 'made-up outage');
      if (model === 'refuses') throw new AiError('refused');
      if (model === 'malformed' || (model === 'flaky' && ++turn % 2)) return { sorry: 'I see a shelf.' };
      if (model === 'empty') return q.task === 'room' ? { room_type: '', places: [] } : { items: [] };
      if (q.task === 'one') return { items: [ONE] };
      if (q.task === 'room') return { room_type: 'Garage', places: [...ROOM, ...(q.pictures.length > 1 ? [SECOND_RACK] : [])] };
      return { items: [...FIRST, ...(q.pictures.length > 1 ? SECOND : []), { photo: 1, name: '' }, { photo: 99, name: 'Ghost' }] };
    },
  };
}

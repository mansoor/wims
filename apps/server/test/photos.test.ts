import { existsSync, readdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { cleanPicture } from '../src/photos';
import { purge } from '../src/maintenance';
import { aPicture, household, newId } from './server';

let h: Awaited<ReturnType<typeof household>>;
beforeAll(async () => {
  h = await household();
});
afterAll(() => h.server.stop());

it('ITM-5 turns photos upright and removes location and all other hidden data', async () => {
  const input = await sharp({ create: { width: 300, height: 200, channels: 3, background: '#cc0000' } })
    .jpeg()
    .withExif({
      IFD0: { Make: 'SpyCam' },
      IFD3: { GPSLatitude: '51/1 30/1 0/1', GPSLatitudeRef: 'N', GPSLongitude: '0/1 7/1 0/1', GPSLongitudeRef: 'W' },
    })
    .withMetadata({ orientation: 6 })
    .toBuffer();
  const before = await sharp(input).metadata();
  expect([before.orientation, !!before.exif]).toEqual([6, true]);
  const out = await cleanPicture(input);
  const m = await sharp(out).metadata();
  expect([m.width, m.height, m.exif, m.orientation, m.format]).toEqual([200, 300, undefined, undefined, 'jpeg']);
  expect(out.includes('SpyCam')).toBe(false);
});
it('takes PNG and WebP, shrinks large pictures, and refuses anything else', async () => {
  for (const f of ['png', 'webp'] as const)
    expect(
      (
        await sharp(
          await cleanPicture(
            await sharp(await aPicture(40, 30))
              .toFormat(f)
              .toBuffer(),
          ),
        ).metadata()
      ).format,
    ).toBe('jpeg');
  expect((await sharp(await cleanPicture(await aPicture(5000, 1000))).metadata()).width).toBe(2048);
  for (const bad of [
    Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
    Buffer.from('<html>'),
    Buffer.from('%PDF-1.4'),
    (await aPicture()).subarray(0, 300),
  ])
    await expect(cleanPicture(bad)).rejects.toThrow('isn’t a picture');
});
it('SRV-6 nightly clean-up removes deleted items after 30 days, with their files, and old history', async () => {
  const id = newId('it');
  await h.maya.ok(h.maya.post(`/api/workspaces/${h.house}/items`, { id, name: 'Old vase' }));
  await h.maya.photo(h.house, 'item', id);
  const said = () => (h.server.db.$client.prepare('SELECT count(*) AS n FROM comments').get() as { n: number }).n;
  await h.maya.ok(h.maya.post('/api/comments', { id: newId('co'), itemId: id, text: 'From grandma' }));
  const dir = join(h.server.dataDir, 'photos');
  const files = () => readdirSync(dir).flatMap((d) => readdirSync(join(dir, d)));
  expect(files()).toHaveLength(3);
  await h.maya.ok(h.maya.post('/api/items/delete', { ids: [id] }));
  const day = 86_400_000;
  purge(h.server.db, 12, Date.now() + 29 * day);
  await h.maya.ok(h.maya.post(`/api/items/${id}/restore`)); // ITM-9: still there on day 29
  expect(said()).toBe(1); // MEM-7
  await h.maya.ok(h.maya.post('/api/items/delete', { ids: [id] }));
  purge(h.server.db, 12, Date.now() + 31 * day);
  expect((await h.maya.post(`/api/items/${id}/restore`)).code).toBe('not_found');
  expect(said()).toBe(0);
  for (const d of readdirSync(dir)) for (const f of readdirSync(join(dir, d))) utimesSync(join(dir, d, f), 1, 1);
  await h.server.deps.photos.sweep();
  expect(files()).toEqual([]);
  // AUD-8: history stays for 12 months, or as long as the admin says.
  expect((await h.maya.get(`/api/workspaces/${h.house}/activity`)).body.entries.length).toBeGreaterThan(0);
  purge(h.server.db, 12, Date.now() + 400 * day);
  expect(h.server.db.$client.prepare('SELECT count(*) AS n FROM events').get()).toEqual({ n: 0 });
  expect(existsSync(dir)).toBe(true);
});

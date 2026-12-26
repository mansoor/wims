import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { and, eq, isNotNull, isNull } from 'drizzle-orm';
import heicConvert from 'heic-convert';
import sharp from 'sharp';
import { AppError, invalid, t } from '@wims/core';
import type { ServerDb } from './db';
import * as s from './schema';

export const SIZES = { full: 2048, large: 1280, small: 400 } as const;
export type Size = keyof typeof SIZES;
const MAX_PIXELS = 100_000_000;
sharp.cache(false);
sharp.concurrency(2);

const isHeic = (b: Buffer) =>
  b.subarray(4, 8).toString() === 'ftyp' && /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(b.subarray(8, 12).toString());

/** Turns any upload into an upright JPEG without location or other hidden data. */
export async function cleanPicture(input: Buffer): Promise<Buffer> {
  try {
    const picture = isHeic(input)
      ? Buffer.from(await heicConvert({ buffer: input as unknown as ArrayBuffer, format: 'JPEG', quality: 0.92 }))
      : input;
    const image = sharp(picture, { limitInputPixels: MAX_PIXELS, failOn: 'error' });
    const { format } = await image.metadata();
    if (!format || !['jpeg', 'png', 'webp', 'heif', 'gif', 'tiff'].includes(format)) throw new Error('type');
    // Hidden data is dropped, because it is only kept when asked for.
    return await image
      .rotate()
      .resize(SIZES.full, SIZES.full, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' })
      .jpeg({ quality: 84, mozjpeg: true })
      .toBuffer();
  } catch {
    throw invalid(t('That file isn’t a picture this server can read. Try a JPEG, PNG, WebP or HEIC photo.'));
  }
}

/** Picture files, under random names, outside the web folder. */
export class Photos {
  constructor(
    private readonly db: ServerDb,
    readonly dir: string,
  ) {}
  path = (key: string, size: Size) => join(this.dir, key.slice(0, 2), `${key}-${SIZES[size]}.jpg`);

  private async write(full: Buffer): Promise<{ key: string; width: number; height: number }> {
    const key = randomBytes(16).toString('hex');
    await mkdir(join(this.dir, key.slice(0, 2)), { recursive: true });
    const { width, height } = await sharp(full).metadata();
    for (const size of Object.keys(SIZES) as Size[]) {
      const data =
        size === 'full'
          ? full
          : await sharp(full)
              .resize(SIZES[size], SIZES[size], { fit: 'inside', withoutEnlargement: true })
              .jpeg({ quality: 80, mozjpeg: true })
              .toBuffer();
      const to = this.path(key, size);
      await writeFile(`${to}.part`, data);
      await rename(`${to}.part`, to);
    }
    return { key, width: width!, height: height! };
  }
  async save(photoId: string, input: Buffer) {
    const { key, width, height } = await this.write(await cleanPicture(input));
    const done = this.db
      .update(s.photos)
      .set({ fileKey: key, width, height })
      .where(and(eq(s.photos.id, photoId), isNull(s.photos.fileKey)))
      .run();
    // The same photo arrived twice; the first copy stays.
    if (!done.changes) await this.remove(key);
    await this.fillCrops();
  }
  private filling = Promise.resolve();
  /** Cuts out the item and place pictures that were saved from a larger photo. */ // BLK-10
  fillCrops(): Promise<void> {
    this.filling = this.filling.then(() => this.cut()).catch(() => undefined);
    return this.filling;
  }
  private async cut() {
    const waiting = this.db
      .select()
      .from(s.photos)
      .where(and(isNull(s.photos.fileKey), isNotNull(s.photos.sourcePhotoId), isNull(s.photos.deletedAt)))
      .all();
    for (const p of waiting) {
      const source = this.db.select().from(s.photos).where(eq(s.photos.id, p.sourcePhotoId!)).get();
      if (!source?.fileKey || !p.crop) continue;
      const { x, y, w, h } = p.crop;
      let made = { key: source.fileKey, width: source.width, height: source.height };
      if (w < 1 || h < 1) {
        const file = this.path(source.fileKey, 'full');
        const m = await sharp(file).metadata();
        const left = Math.min(m.width! - 2, Math.round(x * m.width!));
        const top = Math.min(m.height! - 2, Math.round(y * m.height!));
        const width = Math.max(2, Math.min(m.width! - left, Math.round(w * m.width!)));
        const height = Math.max(2, Math.min(m.height! - top, Math.round(h * m.height!)));
        made = await this.write(await sharp(file).extract({ left, top, width, height }).jpeg({ quality: 88 }).toBuffer());
      }
      this.db.update(s.photos).set({ fileKey: made.key, width: made.width, height: made.height }).where(eq(s.photos.id, p.id)).run();
    }
  }
  async file(photo: s.Photo, size: Size): Promise<string> {
    let key = photo.fileKey;
    if (!key && photo.sourcePhotoId) {
      await this.fillCrops();
      key = this.db.select().from(s.photos).where(eq(s.photos.id, photo.id)).get()?.fileKey ?? null;
    }
    const path = key && this.path(key, size);
    if (!path || !existsSync(path)) throw new AppError('not_found', t('That photo hasn’t arrived yet.'));
    return path;
  }
  private async remove(key: string) {
    for (const size of Object.keys(SIZES) as Size[]) await rm(this.path(key, size), { force: true });
  }
  /** Deletes files that no record uses any more. New files are left alone, because their record may still be on its way. */
  async sweep(olderThan = Date.now() - 86_400_000): Promise<number> {
    if (!existsSync(this.dir)) return 0;
    const used = new Set(
      this.db
        .select({ key: s.photos.fileKey })
        .from(s.photos)
        .where(isNotNull(s.photos.fileKey))
        .all()
        .map((p) => p.key),
    );
    let count = 0;
    for (const folder of await readdir(this.dir)) {
      for (const name of await readdir(join(this.dir, folder))) {
        const path = join(this.dir, folder, name);
        if (used.has(name.split('-')[0]!) || (await stat(path)).mtimeMs > olderThan) continue;
        await rm(path, { force: true });
        count++;
      }
    }
    return count;
  }
}

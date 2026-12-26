import { readFile } from 'node:fs/promises';
import { eq, sql } from 'drizzle-orm';
import sharp from 'sharp';
import { AppError, monthText, t, type FoundItem, type FoundPlace } from '@wims/core';
import type { ServerDb } from '../db';
import * as s from '../schema';
import type { AiChoice, SettingsStore } from '../settings';
import { fake } from './fake';
import { anthropic, compatible, google, openai, type Access } from './providers';
import {
  AiError,
  itemsPrompt,
  itemsSchema,
  readItems,
  readRoom,
  roomPrompt,
  roomSchema,
  type AiProvider,
  type Picture,
  type Task,
} from './types';

export const thisMonth = () => new Date().toISOString().slice(0, 7);
const NAMES = { anthropic: 'Anthropic', google: 'Google', openai: 'OpenAI' } as const;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

/** The only way to an AI service. It reads the settings each time, so changing the provider works at once. */ // AI-1, AI-2
export class Ai {
  /** Tests point these at a stand-in server on this machine. */
  bases: { anthropic?: string; google?: string; openai?: string } = {};
  pauseMs = 2000;
  constructor(
    private readonly db: ServerDb,
    private readonly settings: SettingsStore,
  ) {}

  private choice(kind: 'rooms' | 'items'): AiChoice {
    const ai = this.settings.get('ai');
    return kind === 'items' && ai.items ? ai.items : ai.rooms; // AI-8
  }
  /** What everyone may know: whether AI is on, and who gets the photos. Never the key. */ // AI-5, AI-6
  about() {
    const both = [this.choice('rooms'), this.choice('items')];
    const on = both.filter((c) => c.provider !== 'none');
    const name = (c: AiChoice) =>
      c.provider === 'compatible'
        ? t('the AI server at {address}', { address: hostOf(c.address) })
        : c.provider === 'fake'
          ? t('a pretend service for testing')
          : NAMES[c.provider as keyof typeof NAMES];
    return {
      rooms: both[0]!.provider !== 'none',
      items: both[1]!.provider !== 'none',
      names: [...new Set(on.map(name))],
      /** A person agrees to exactly this. Another provider or address means asking again. */
      consent: [...new Set(on.map((c) => (c.provider === 'compatible' ? `compatible ${c.address}` : c.provider)))]
        .sort()
        .join(', ')
        .slice(0, 200),
    };
  }
  private provider(c: AiChoice): AiProvider {
    const access: Access = { model: c.model, address: c.address, key: this.settings.secret(`ai.${c.provider}`) };
    if (c.provider !== 'fake' && c.provider !== 'compatible' && !access.key) throw new AiError('key', 'no key is saved');
    switch (c.provider) {
      case 'anthropic':
        return anthropic(access, this.bases.anthropic);
      case 'google':
        if (!c.model) throw new AiError('model', 'no model name is set');
        return google(access, this.bases.google);
      case 'openai':
        if (!c.model) throw new AiError('model', 'no model name is set');
        return openai(access, this.bases.openai);
      case 'compatible':
        if (!c.address) throw new AiError('rejected', 'no address is set');
        return compatible(access);
      case 'fake':
        return fake(c.model);
      case 'none':
        throw new AppError('invalid', t('AI is off on this server.'));
    }
  }

  used = () => this.db.select().from(s.aiUsage).where(eq(s.aiUsage.month, thisMonth())).get()?.photos ?? 0;
  /** Counts every photo that is sent, also when it is sent again. */ // AI-7
  private count(photos: number) {
    this.db.transaction((tx) => {
      const month = thisMonth();
      const used = tx.select().from(s.aiUsage).where(eq(s.aiUsage.month, month)).get()?.photos ?? 0;
      if (used + photos > this.settings.get('ai').monthlyLimit)
        throw new AppError(
          'conflict',
          t('This server has reached its photo limit for {month}. Type the names yourself, or ask the admin to raise it.', {
            month: monthText(Date.now()),
          }),
        );
      tx.insert(s.aiUsage)
        .values({ month, photos })
        .onConflictDoUpdate({ target: s.aiUsage.month, set: { photos: sql`${s.aiUsage.photos} + ${photos}` } })
        .run();
    });
  }

  private async run<T>(
    kind: 'rooms' | 'items',
    task: Task,
    files: (string | Buffer)[],
    prompt: (units: AiProvider['units'], pictures: Picture[]) => string,
    read: (raw: unknown, units: AiProvider['units'], pictures: Picture[]) => T,
  ): Promise<T> {
    const provider = this.provider(this.choice(kind));
    const pictures: Picture[] = [];
    for (const f of files) {
      const image = sharp(typeof f === 'string' ? await readFile(f) : f);
      const m = await image.metadata();
      const [width, height] = provider.fit(m.width, m.height);
      pictures.push({ jpeg: await image.resize(width, height, { fit: 'fill' }).jpeg({ quality: 85 }).toBuffer(), width, height });
    }
    const question = { task, pictures, prompt: prompt(provider.units, pictures), schema: task === 'room' ? roomSchema : itemsSchema };
    const once = async () => {
      this.count(pictures.length);
      return read(await provider.ask(question), provider.units, pictures);
    };
    try {
      return await once();
    } catch (e) {
      // One more try for a garbled answer or a busy service. Anything else would only fail again.
      if (!(e instanceof AiError) || (e.problem !== 'unclear' && e.problem !== 'busy')) throw e;
      if (e.problem === 'busy') await wait(this.pauseMs);
      return once();
    }
  }
  findItems = (files: (string | Buffer)[], o: { one?: boolean; shelves?: number } = {}): Promise<FoundItem[]> =>
    this.run('items', o.one ? 'one' : 'items', files, (u, p) => itemsPrompt(u, p, o), readItems);
  mapRoom = (files: (string | Buffer)[]): Promise<{ roomType: string; places: FoundPlace[] }> =>
    this.run('rooms', 'room', files, roomPrompt, readRoom);

  /** Sends a drawn picture and says in plain words how it went. */ // AI-3
  async test(sample: Buffer): Promise<{ ok: boolean; message: string }> {
    const kinds = this.settings.get('ai').items ? (['rooms', 'items'] as const) : (['items'] as const);
    let found = 0;
    for (const kind of kinds) {
      const which = kinds.length > 1 ? (kind === 'rooms' ? t('Room scans: ') : t('Item photos: ')) : '';
      try {
        const list = kind === 'rooms' ? (await this.mapRoom([sample])).places : await this.findItems([sample]);
        if (!list.length) return { ok: false, message: which + t('It answered, but saw nothing in the sample photo. Try another model.') };
        if (!list.some((x) => x.box))
          return { ok: false, message: which + t('It can name things, but not show where they are. Try another model.') };
        found = list.length;
      } catch (e) {
        return { ok: false, message: which + adminMessage(e) };
      }
    }
    return { ok: true, message: t('It works. It found {n} things in the sample photo.', { n: found }) };
  }
}
const hostOf = (address: string) => (URL.canParse(address) ? new URL(address).host : address);

/** What a person who took a photo reads. It never blames them, and says what they can do. */
export function personMessage(e: unknown): string {
  if (e instanceof AppError) return e.message;
  switch (e instanceof AiError ? e.problem : 'busy') {
    case 'busy':
      return t('The AI service didn’t answer. Try again in a minute, or type the names yourself.');
    case 'refused':
      return t('The AI service wouldn’t look at this photo. Try another photo, or type the names yourself.');
    case 'unclear':
      return t('The AI service gave an answer we couldn’t use. Try again, or type the names yourself.');
    default:
      return t('AI isn’t set up correctly on this server. Tell the admin, and type the names yourself for now.');
  }
}
export function adminMessage(e: unknown): string {
  if (!(e instanceof AiError)) return e instanceof AppError ? e.message : personMessage(e);
  const main = {
    key: t('The key was not accepted.'),
    model: t('That model wasn’t found. Check its name.'),
    busy: t('The AI service didn’t answer.'),
    refused: t('The AI service refused the sample photo.'),
    unclear: t('It answered, but not in a way we can use. Try another model.'),
    rejected: t('The AI service didn’t accept the request. The model may not read pictures.'),
  }[e.problem];
  return e.detail ? `${main} ${t('It said: {why}', { why: e.detail })}` : main;
}

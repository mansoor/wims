import { type Db, type Reminder } from '@wims/core';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { Opened } from '../../src/platform/db';

/** Stand-ins for what a phone has and a test doesn't: a database file, a keychain, saved pictures, reminders. */
export const files = new Map<string, Database.Database>();
export const db = {
  loadDb: async () => undefined,
  openDb: (name: string): Opened => {
    const raw = files.get(name) ?? new Database(':memory:');
    files.set(name, raw);
    return { db: drizzle(raw) as unknown as Db, run: (sql) => void raw.exec(sql), remove: () => void files.delete(name) };
  },
};
const kept = new Map<string, string>();
export const secret = {
  secret: {
    get: (k: string) => kept.get(k) ?? null,
    set: (k: string, v: string) => void kept.set(k, v),
    remove: (k: string) => void kept.delete(k),
  },
};
export const sentPhotos: string[] = [];
export const photos = {
  keepPhoto: async (uri: string) => `new-${uri}`,
  sendPhoto: async (name: string, to: { url: string }) => (sentPhotos.push(`${name} ${to.url}`), { status: 200, body: '' }),
  photoSent: () => undefined,
  localPhoto: (name: string) => `file:///${name}`,
  savedPhoto: () => null,
  fetchPhoto: async () => null,
  forgetPhotos: () => undefined,
  forgetAllPhotos: () => undefined,
};
export const scheduled: { list: Reminder[] } = { list: [] };
export const notify = {
  askToNotify: async () => true,
  scheduleReminders: async (list: Reminder[]) => void (scheduled.list = list),
  onReminder: () => () => undefined,
};
export const contacts = { pickContact: async () => ({ name: 'Omar', phone: '+1 555 0101', email: '' }) };
export const reset = () => {
  files.clear();
  kept.clear();
  sentPhotos.length = 0;
  scheduled.list = [];
};

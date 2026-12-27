import {
  AppError,
  PhoneStore,
  commands,
  defaultPrefs,
  planReminders,
  schema,
  t,
  wantedNotices,
  type Addresses,
  type ArgsOf,
  type CommandName,
  type ErrorCode,
  type NotificationPrefs,
  type QueryName,
  type ResultOf,
  type SyncReply,
} from '@wims/core';
import { useCallback, useMemo, useSyncExternalStore, useState } from 'react';
import { newId } from './ids';
import { Connection, offline, request } from './net';
import { loadDb, openDb, type Opened } from './platform/db';
import { scheduleReminders } from './platform/notify';
import * as photos from './platform/photos';
import { secret } from './platform/secret';

export type Me = {
  id: string;
  name: string;
  email: string;
  isAdmin: boolean;
  hasPassword: boolean;
  /** Missing when the server, or what this phone remembers of it, is older. */
  twoStep?: { on: boolean; codesLeft: number };
  prefs: NotificationPrefs & { lastWorkspaceId: string | null; aiConsent: string };
  emailOn: boolean;
  addresses: Addresses;
  serverId: string;
  historyMonths: number;
  ai: { rooms: boolean; items: boolean; names: string[]; consent: string };
};
export type Suggested = {
  name: string;
  category: string;
  quantity: number;
  color: string;
  brand: string;
  tags: string[];
  keywords: string;
};
export type Server = {
  addresses: Addresses;
  key: string;
  id: string;
  /** The address that was typed first. It stays as a last resort. */ typed: string;
};
type Saved = { server: Server | null; token: string; me: Me | null };

const noAi: Me['ai'] = { rooms: false, items: false, names: [], consent: '' };

/** Everything the screens share. There is one, and it outlives every screen. */
class AppState {
  ready = false;
  server: Server | null = null;
  me: Me | null = null;
  net: Connection | null = null;
  store: PhoneStore | null = null;
  spaceId: string | null = null;
  syncing = false;
  /** Why the last sync didn't work, if it didn't. */
  problem: ErrorCode | null = null;
  problemText = '';
  lastSync = 0;
  /** The session ended elsewhere. The data stays until someone signs in. */
  signedOut = false;
  toast: { text: string; undo?: () => void } | null = null;
  version = 0;
  private opened: Opened | null = null;
  private watchers = new Set<() => void>();
  private timer: ReturnType<typeof setTimeout> | null = null;

  watch = (w: () => void) => {
    this.watchers.add(w);
    return () => void this.watchers.delete(w);
  };
  bump = () => {
    this.version++;
    for (const w of this.watchers) w();
  };
  private save() {
    secret.set('app', JSON.stringify({ server: this.server, token: this.net?.token ?? '', me: this.me } satisfies Saved));
  }
  async start() {
    await loadDb();
    const text = secret.get('app');
    if (text) {
      const saved = JSON.parse(text) as Saved;
      this.server = saved.server;
      if (saved.server && saved.me) this.open(saved.server, saved.token, { ...saved.me, ai: saved.me.ai ?? noAi });
    }
    this.ready = true;
    this.bump();
    if (this.net) void this.sync();
  }
  setServer(server: Server | null) {
    this.server = server;
    this.save();
    this.bump();
  }
  private open(server: Server, token: string, me: Me) {
    this.me = me;
    this.signedOut = !token;
    this.net = new Connection(server.addresses, server.key, token, this.bump, server.typed);
    this.opened = openDb(`${server.id}-${me.id}.db`.replace(/[^\w.-]/g, ''));
    const run = this.opened.run;
    const store = new PhoneStore(this.opened.db, me.id, newId);
    let known: string | null = null;
    try {
      known = store.getMeta<string | null>('schema', null);
    } catch {
      // A brand new file has no tables yet.
    }
    const made = PhoneStore.prepare(run, known);
    store.setMeta('schema', made.version);
    this.store = store;
    this.lastSync = store.getMeta('lastSync', 0);
    // WS-3
    this.spaceId = store.getMeta<string | null>('space', null) ?? me.prefs.lastWorkspaceId;
  }
  /** After signing in, joining, or changing the password. */
  async signedIn(r: { token: string; me: Me }) {
    this.meAt = Date.now();
    if (this.store && this.me?.id !== r.me.id) this.erase();
    if (this.store) {
      this.me = r.me;
      this.net!.token = r.token;
      this.signedOut = false;
    } else this.open(this.server!, r.token, r.me);
    this.save();
    await this.sync();
    this.bump();
  }
  private erase() {
    this.opened?.remove();
    this.opened = null;
    this.store = null;
    this.me = null;
    this.net = null;
    this.spaceId = null;
    this.lastSync = 0;
    photos.forgetAllPhotos();
    secret.remove('lock');
    void scheduleReminders([]);
  }
  /** Ends the session on the server too, if it can be reached. */
  async signOut() {
    await this.net?.call('POST', '/auth/sign-out').catch(() => undefined);
    this.erase();
    this.save();
    this.bump();
  }
  setMe(me: Me) {
    this.me = me;
    this.save();
    this.bump();
  }
  /** Addresses can be typed by hand too. */ // NET-3
  setAddresses(a: Addresses) {
    if (!this.server || (a.home === this.server.addresses.home && a.public === this.server.addresses.public)) return;
    this.server = { ...this.server, addresses: a };
    if (this.net) {
      this.net.addresses = a;
      this.net.forget();
    }
    this.save();
    this.bump();
  }
  switchTo = (id: string) => {
    this.spaceId = id;
    this.store!.setMeta('space', id);
    this.bump();
    if (this.me) {
      const me = { ...this.me, prefs: { ...this.me.prefs, lastWorkspaceId: id } };
      this.setMe(me);
      void this.net!.call('PATCH', '/me', { prefs: { lastWorkspaceId: id } }).catch(() => undefined);
    }
  };

  syncSoon(ms = 400) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), ms);
  }
  // NET-8, AUD-9
  async sync(): Promise<boolean> {
    const { store, net } = this;
    if (!store || !net || !net.token) return false;
    this.syncing = true;
    this.bump();
    try {
      const { refused, addresses } = await store.sync({
        sync: (body) => net.call<SyncReply>('POST', '/sync', body),
        upload: async (id, file) => {
          const r = await photos.sendPhoto(file, { url: `${await net.base()}/api/photos/${id}/file`, token: net.token }).catch(() => {
            throw offline();
          });
          if (r.status >= 300 && r.status !== 410) throw new AppError(statusCode(r.status), t('The photo couldn’t be sent.'));
          photos.photoSent(file, id);
        },
        identify: async (id) => void (await net.call('POST', `/scans/${id}/identify`, {})),
      });
      if (this.store !== store) return false;
      if (addresses && (addresses.home || addresses.public)) this.setAddresses(addresses);
      this.lastSync = Date.now();
      store.setMeta('lastSync', this.lastSync);
      this.problem = null;
      if (refused.length) this.say(refused.map((r) => r.message || t('One change couldn’t be saved.')).join(' '));
      void this.remind();
      void this.fetchPhotos();
      void this.refreshMe();
      if (store.looking()) this.syncSoon(1500);
      return true;
    } catch (e) {
      const code = e instanceof AppError ? e.code : 'unavailable';
      if (!(e instanceof AppError)) console.warn(e);
      this.problem = code;
      this.problemText = (e as Error).message;
      if (code === 'unauthorized') {
        net.token = '';
        this.signedOut = true;
        this.save();
      }
      return false;
    } finally {
      this.syncing = false;
      this.bump();
    }
  }
  /** The admin may have turned AI on or off, or changed who gets the photos. */
  private meAt = 0;
  private async refreshMe() {
    if (!this.net || Date.now() - this.meAt < 60_000) return;
    this.meAt = Date.now();
    const id = this.me?.id;
    const me = await this.net.call<Me>('GET', '/me').catch(() => null);
    if (me && this.me?.id === id && me.id === id && JSON.stringify(me) !== JSON.stringify(this.me)) this.setMe(me);
  }
  /** Asks for suggestions now, or as soon as there is a connection. */ // BLK-13
  identify(scanId: string) {
    this.store!.identifyLater(scanId);
    this.bump();
    this.syncSoon(50);
  }
  /** Places and items keep their pictures on the phone, so that directions work without a connection. */ // NET-8
  private fetching = false;
  private async fetchPhotos() {
    const { store, net } = this;
    if (!store || !net || this.fetching) return;
    this.fetching = true;
    try {
      const all = store.db.select().from(schema.photos).all() as (typeof schema.photos.$inferSelect)[];
      photos.forgetPhotos(new Set(all.map((p) => p.id)), new Set(store.waitingFiles()));
      let got = 0;
      for (const p of all) {
        const sizes = p.kind === 'place' ? (['large', 'small'] as const) : p.kind === 'item' ? (['small'] as const) : [];
        for (const size of sizes) {
          if (this.store !== store || photos.savedPhoto(p.id, size) || store.fileFor(p.id)) continue;
          if (await photos.fetchPhoto(p.id, size, await this.photoFrom(p.id, size))) got++;
          else if (this.net?.which === null) return;
        }
      }
      if (got) this.bump();
    } catch {
      // The next sync tries again.
    } finally {
      this.fetching = false;
    }
  }
  photoFrom = async (id: string, size: photos.Size) => ({
    url: `${await this.net!.base()}/api/photos/${id}/${size}`,
    token: this.net!.token,
  });
  async remind() {
    const { store, me } = this;
    if (!store) return;
    const loans = store.read('loan.list', {});
    const moves = store.db.select().from(schema.transfers).all() as (typeof schema.transfers.$inferSelect)[];
    await scheduleReminders(planReminders([...loans.lent, ...loans.borrowed], moves, me?.prefs ?? defaultPrefs)).catch(() => undefined);
  }

  /** Changes something here at once and sends it when it can. A few things only the server can do. */
  async change<N extends CommandName>(name: N, args: ArgsOf<N>, file?: string): Promise<ResultOf<N>> {
    const def = commands[name] as { online?: boolean };
    if (def.online) {
      const r = await this.net!.run(name, args as never);
      await this.sync();
      return r as ResultOf<N>;
    }
    const r = this.store!.change(name, args, file);
    this.bump();
    this.syncSoon();
    if (name.startsWith('loan.')) void this.remind();
    return r;
  }
  /** What one photo shows. Nothing is stored. */ // ITM-1
  async askAbout(workspaceId: string, uri: string): Promise<Suggested | null> {
    const r = await photos
      .askAbout(uri, { url: `${await this.net!.base()}/api/workspaces/${workspaceId}/identify-item`, token: this.net!.token })
      .catch(() => {
        throw offline();
      });
    const body = JSON.parse(r.body || '{}') as { item?: Suggested | null; error?: { message: string } };
    if (r.status >= 300) throw new AppError(statusCode(r.status), body.error?.message ?? t('Something went wrong. Please try again.'));
    return body.item ?? null;
  }
  async addPhoto(workspaceId: string, kind: 'place' | 'item' | 'loan' | 'scan' | 'cover', ownerId: string, uri: string): Promise<string> {
    const id = newId();
    const file = await photos.keepPhoto(uri);
    await this.change('photo.add', { id, workspaceId, kind, ownerId }, file);
    return id;
  }
  say = (text: string, undo?: () => void) => {
    this.toast = { text, undo };
    this.bump();
  };
}
const statusCode = (n: number): ErrorCode => (n === 401 ? 'unauthorized' : n === 429 ? 'too_many' : n >= 500 ? 'unavailable' : 'invalid');

export const app = new AppState();
export const useApp = () => {
  useSyncExternalStore(app.watch, () => app.version);
  return app;
};
/** Reads from the phone's own copy, so the answer is there at once. It follows every change. */
export function useRead<N extends QueryName>(name: N, args: ArgsOf<N>, enabled = true): { data?: ResultOf<N>; error?: AppError } {
  const version = useSyncExternalStore(app.watch, () => app.version);
  const key = JSON.stringify(args);
  return useMemo(() => {
    if (!enabled || !app.store) return {};
    try {
      return { data: app.store.read(name, args) };
    } catch (e) {
      if (e instanceof AppError) return { error: e };
      throw e;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name, key, version, enabled]);
}
export type Space = ResultOf<'workspace.list'>['workspaces'][number];
export function useSpace() {
  const a = useApp();
  const spaces = useRead('workspace.list', {}).data?.workspaces ?? [];
  const space = (spaces.find((s) => s.id === a.spaceId) ?? spaces[0])!;
  return { me: a.me!, spaces, space, edits: canEdit(space?.role), owns: space?.role === 'owner' };
}
/** Messages of the kinds this person wants. */ // MEM-5
export const useNotices = () => {
  const { me } = useApp();
  const list = useRead('notice.list', {}).data ?? [];
  return wantedNotices(list, me?.prefs ?? defaultPrefs);
};
export const canEdit = (role: string | undefined) => role === 'member' || role === 'owner';

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [ask, setAsk] = useState<{ message: string; yes: () => void } | null>(null);
  const run = useCallback(async (work: (confirmed: boolean) => Promise<unknown>, confirmed = false): Promise<boolean> => {
    setBusy(true);
    setError(null);
    setAsk(null);
    try {
      await work(confirmed);
      return true;
    } catch (e) {
      if (!(e instanceof AppError)) {
        console.warn(e);
        setError(new AppError('unavailable', t('Something went wrong. Please try again.')));
      } else if (e.code === 'needs_confirmation' && !confirmed) setAsk({ message: e.message, yes: () => void run(work, true) });
      else setError(e);
      return false;
    } finally {
      setBusy(false);
    }
  }, []);
  return { busy, error, ask, run, clear: () => (setError(null), setAsk(null)) };
}
export type Action = ReturnType<typeof useAction>;
export { request };

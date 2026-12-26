import { and, asc, count, eq, inArray, lt } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { createTablesSql, searchSql, syncedTables } from './ddl';
import { AppError, execute, stableId, type Db } from './engine';
import type { Addresses } from './identity';
import { registry, type ArgsOf, type CommandName, type QueryName, type ResultOf } from './registry';
import * as s from './schema';
import { applyChanges, type Op, type OpResult, type Pull } from './sync';

/** Changes made on this phone that the server hasn't confirmed yet. */
export const queue = sqliteTable('queue', {
  n: integer('n').primaryKey({ autoIncrement: true }),
  id: text('id').notNull(),
  name: text('name').notNull(),
  args: text('args', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  at: integer('at').notNull(),
});
/** Photo files still to be sent, and photos waiting to be looked at by AI. */ // BLK-13
export const outbox = sqliteTable('outbox', {
  n: integer('n').primaryKey({ autoIncrement: true }),
  kind: text('kind').$type<'photo' | 'identify'>().notNull(),
  ref: text('ref').notNull(),
  scanId: text('scan_id').notNull().default(''),
  file: text('file').notNull().default(''),
  tries: integer('tries').notNull().default(0),
});
export const meta = sqliteTable('meta', { key: text('key').primaryKey(), value: text('value').notNull() });

export type SyncBody = { cursors: Record<string, string>; ops: Op[] };
export type SyncReply = { results: OpResult[]; pull: Pull; addresses: Addresses; historyMonths: number; now: number };
export type Net = {
  sync: (body: SyncBody) => Promise<SyncReply>;
  upload: (photoId: string, file: string) => Promise<void>;
  identify: (scanId: string) => Promise<void>;
};
export type Refused = { name: string; message: string };
export type SyncOutcome = { refused: Refused[]; addresses: Addresses | null };
const AT_ONCE = 100;

/** The phone's own copy of the data. Everything works from it, with or without a connection. */ // NET-8
export class PhoneStore {
  constructor(
    readonly db: Db,
    readonly userId: string,
    private readonly newId: () => string,
    private readonly now: () => number = Date.now,
  ) {}

  /** Makes the tables. After an app update that changes them, the copy is fetched again; waiting changes are kept. */
  static prepare(run: (sql: string) => void, savedVersion: string | null): { version: string; fresh: boolean } {
    const tables = createTablesSql();
    const version = stableId(tables.join(';') + searchSql.join(';'));
    const fresh = savedVersion !== version;
    for (const q of createTablesSql([queue, outbox, meta])) run(q);
    if (fresh) {
      for (const t of ['search_fts', 'search_docs']) run(`DROP TABLE IF EXISTS ${t}`);
      for (const q of tables) {
        const name = /^CREATE TABLE IF NOT EXISTS "(\w+)"/.exec(q)?.[1];
        if (name) run(`DROP TABLE IF EXISTS "${name}"`);
      }
      run(`DELETE FROM meta WHERE key = 'cursors'`);
    }
    for (const q of [...tables, ...searchSql]) run(q);
    return { version, fresh };
  }

  getMeta<T>(key: string, fallback: T): T {
    const row = this.db.select().from(meta).where(eq(meta.key, key)).get() as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as T) : fallback;
  }
  setMeta(key: string, value: unknown) {
    const text = JSON.stringify(value);
    this.db
      .insert(meta)
      .values({ key, value: text })
      .onConflictDoUpdate({ target: meta.key, set: { value: text } })
      .run();
  }

  read<N extends QueryName>(name: N, args: ArgsOf<N>): ResultOf<N> {
    return execute(registry[name]!, { db: this.db, userId: this.userId, opId: '', now: this.now(), server: false }, args) as ResultOf<N>;
  }
  /** Applies a change here at once, and keeps it to send. */
  change<N extends CommandName>(name: N, args: ArgsOf<N>, file?: string): ResultOf<N> {
    const def = registry[name]!;
    if (def.online) throw new AppError('offline', 'online only');
    const op: Op = { id: this.newId(), name, args: args as Record<string, unknown>, at: this.now() };
    return this.db.transaction((tx) => {
      const db = tx as unknown as Db;
      const result = this.apply(db, op) as ResultOf<N>;
      db.insert(queue).values(op).run();
      const a = args as { id?: string; kind?: string; ownerId?: string };
      if (file !== undefined)
        db.insert(outbox)
          .values({ kind: 'photo', ref: a.id!, scanId: a.kind === 'scan' ? a.ownerId! : '', file })
          .run();
      return result;
    });
  }
  private apply = (db: Db, op: Op) =>
    execute(
      registry[op.name]!,
      { db, userId: this.userId, opId: op.id, at: op.at, now: Math.max(op.at, this.now()), server: false },
      op.args,
    );
  identifyLater(scanId: string) {
    this.db.insert(outbox).values({ kind: 'identify', ref: scanId, scanId }).run();
  }
  private readonly forScan = (scanId: string) => and(eq(outbox.kind, 'identify'), eq(outbox.ref, scanId));
  /** Whether a scan still waits on this phone for a connection. */
  isWaiting = (scanId: string) => !!this.db.select().from(outbox).where(this.forScan(scanId)).get();
  stopWaiting(scanId: string) {
    this.db.delete(outbox).where(this.forScan(scanId)).run();
  }
  /** Scans the server is busy with, so that the phone asks again soon. */
  looking = () =>
    !!this.db
      .select()
      .from(s.scans)
      .where(inArray(s.scans.status, ['queued', 'working']))
      .get();
  /** How much is waiting to be sent. */
  waiting(): number {
    const n = (t: typeof queue | typeof outbox) => (this.db.select({ n: count() }).from(t).get() as { n: number }).n;
    return n(queue) + n(outbox);
  }
  waitingFiles = () => (this.db.select({ file: outbox.file }).from(outbox).all() as { file: string }[]).map((x) => x.file).filter(Boolean);
  fileFor(photoId: string): string | null {
    return (this.db.select().from(outbox).where(eq(outbox.ref, photoId)).get() as { file: string } | undefined)?.file || null;
  }

  private busy: Promise<SyncOutcome> | null = null;
  /** Sends what is waiting, fetches what is new. Calling it twice at once does it once. */
  sync(net: Net): Promise<SyncOutcome> {
    this.busy ??= this.run(net).finally(() => (this.busy = null));
    return this.busy;
  }
  private async run(net: Net): Promise<SyncOutcome> {
    const refused: Refused[] = [];
    let addresses: Addresses | null = null;
    for (let round = 0; round < 50; round++) {
      const ops = this.db.select().from(queue).orderBy(asc(queue.n)).limit(AT_ONCE).all() as (Op & { n: number })[];
      const reply = await net.sync({
        cursors: this.getMeta('cursors', {}),
        ops: ops.map(({ id, name, args, at }) => ({ id, name, args, at })),
      });
      addresses = reply.addresses;
      const again = this.take(reply, ops, refused);
      if (!again) {
        if (!(await this.sendFiles(net, refused))) break;
      }
    }
    return { refused, addresses };
  }
  /** Saves a reply. True when there is more to do at once. */
  private take(reply: SyncReply, ops: (Op & { n: number })[], refused: Refused[]): boolean {
    let again = false;
    this.db.transaction((tx) => {
      const db = tx as unknown as Db;
      const store = new PhoneStore(db, this.userId, this.newId, this.now);
      const no = reply.results.filter((r) => !r.ok);
      for (const r of no) refused.push({ name: ops.find((o) => o.id === r.id)?.name ?? '', message: r.message ?? '' });
      const done = ops.filter((o) => reply.results.some((r) => r.id === o.id));
      if (done.length)
        db.delete(queue)
          .where(
            inArray(
              queue.n,
              done.map((o) => o.n),
            ),
          )
          .run();
      // A photo whose record was refused has nowhere to go.
      for (const r of no) {
        const op = ops.find((o) => o.id === r.id);
        if (op?.name === 'photo.add')
          db.delete(outbox)
            .where(eq(outbox.ref, op.args.id as string))
            .run();
      }
      applyChanges(db, reply.pull);
      const cursors: Record<string, string> = { me: reply.pull.me.cursor };
      for (const w of reply.pull.workspaces) cursors[w.id] = w.cursor;
      // What this phone showed was wrong, so its copy is fetched again.
      store.setMeta('cursors', no.length ? {} : cursors);
      if (reply.historyMonths > 0) {
        const from = new Date(this.now());
        from.setMonth(from.getMonth() - reply.historyMonths);
        db.delete(s.events).where(lt(s.events.at, +from)).run();
      }
      const left = db.select().from(queue).orderBy(asc(queue.n)).all() as (Op & { n: number })[];
      for (const op of left) {
        try {
          this.apply(db, op);
        } catch (e) {
          if (!(e instanceof AppError) && !/UNIQUE|constraint/i.test(String(e) + String((e as Error).cause ?? ''))) throw e;
          // Already there, or no longer possible: the server decides when it is sent.
        }
      }
      if (!left.length && !no.length)
        // Every real record has a number from the server. One without never happened there.
        for (const table of syncedTables)
          if (table !== s.profiles && table !== s.workspaces)
            db.delete(table)
              .where(eq((table as typeof s.items).rev, 0))
              .run();
      again = left.length > 0 || no.length > 0;
    });
    return again;
  }
  /** Sends one photo at a time. True when something reached the server, so that there may be news. */
  private async sendFiles(net: Net, refused: Refused[]): Promise<boolean> {
    let sent = false;
    for (;;) {
      // Changes made during an upload go first: the server refuses a file of a photo it has not heard of.
      if (this.db.select({ n: queue.n }).from(queue).limit(1).get()) return true;
      const all = this.db.select().from(outbox).orderBy(asc(outbox.n)).all() as (typeof outbox.$inferSelect)[];
      const next = all.find((x) => x.kind === 'photo') ?? all[0];
      if (!next) return sent;
      try {
        if (next.kind === 'photo') await net.upload(next.ref, next.file);
        else await net.identify(next.ref);
        this.db.delete(outbox).where(eq(outbox.n, next.n)).run();
        sent = true;
      } catch (e) {
        if (e instanceof AppError && ['offline', 'unavailable', 'unauthorized', 'version', 'too_many'].includes(e.code)) throw e;
        // The server refused this one file; the rest must not wait for it for ever.
        if (next.tries >= 2) {
          this.db.delete(outbox).where(eq(outbox.n, next.n)).run();
          refused.push({ name: next.kind, message: e instanceof AppError ? e.message : '' });
        } else
          this.db
            .update(outbox)
            .set({ tries: next.tries + 1 })
            .where(eq(outbox.n, next.n))
            .run();
      }
    }
  }
}

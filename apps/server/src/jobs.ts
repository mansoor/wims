import { and, asc, eq, isNull, lt, lte, or } from 'drizzle-orm';
import type { ServerDb } from './db';
import type { Keys } from './keys';
import * as s from './schema';

export type JobKind = 'mail' | 'identify' | 'nightly' | 'backup';
type Handler = (payload: Record<string, unknown>, attempt: number) => Promise<void>;
/** An error that trying again won't fix. */
export class GiveUp extends Error {}

/** A small queue in the database, so work survives a restart. */
export class Jobs {
  private handlers: Partial<Record<JobKind, Handler>> = {};
  private busy = new Set<Promise<void>>();
  private timer: NodeJS.Timeout | undefined;
  private stopped = false;
  constructor(
    private readonly db: ServerDb,
    private readonly keys: Keys,
    private readonly warn: (message: string) => void,
  ) {}
  handle(kind: JobKind, handler: Handler) {
    this.handlers[kind] = handler;
  }
  /** Mail holds sign-in links, so its content is stored encrypted. */
  add(kind: JobKind, payload: Record<string, unknown>, runAt = Date.now()) {
    const stored = kind === 'mail' ? { sealed: this.keys.encrypt(JSON.stringify(payload)) } : payload;
    this.db.insert(s.jobs).values({ kind, payload: stored, runAt }).run();
    this.wake();
  }
  start() {
    // Whatever was running when the server stopped starts again.
    this.db.update(s.jobs).set({ lockedAt: null }).where(isNull(s.jobs.doneAt)).run();
    this.timer = setInterval(() => this.wake(), 5000);
    this.timer.unref();
    this.wake();
  }
  async stop() {
    this.stopped = true;
    clearInterval(this.timer);
    await Promise.allSettled(this.busy);
  }
  /** For tests: waits until nothing is due. */
  async idle() {
    do {
      this.wake();
      await Promise.allSettled(this.busy);
      await new Promise((r) => setImmediate(r));
    } while (this.busy.size);
  }
  private wake() {
    while (!this.stopped && this.busy.size < 3) {
      const now = Date.now();
      const job = this.db
        .select()
        .from(s.jobs)
        .where(and(isNull(s.jobs.doneAt), isNull(s.jobs.lockedAt), lte(s.jobs.runAt, now)))
        .orderBy(asc(s.jobs.runAt), asc(s.jobs.id))
        .get();
      if (!job) return;
      this.db
        .update(s.jobs)
        .set({ lockedAt: now, attempts: job.attempts + 1 })
        .where(eq(s.jobs.id, job.id))
        .run();
      const p: Promise<void> = this.run(job).finally(() => {
        this.busy.delete(p);
        setImmediate(() => this.wake());
      });
      this.busy.add(p);
    }
  }
  private async run(job: typeof s.jobs.$inferSelect) {
    const done = (error: string) =>
      this.db.update(s.jobs).set({ doneAt: Date.now(), lockedAt: null, payload: {}, error }).where(eq(s.jobs.id, job.id)).run();
    try {
      const handler = this.handlers[job.kind as JobKind];
      if (!handler) throw new GiveUp(`No handler for ${job.kind}`);
      const payload =
        typeof job.payload.sealed === 'string'
          ? (JSON.parse(this.keys.decrypt(job.payload.sealed)) as Record<string, unknown>)
          : job.payload;
      await handler(payload, job.attempts + 1);
      done('');
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      this.warn(`Job ${job.kind} failed: ${message}`);
      if (e instanceof GiveUp || job.attempts + 1 >= 5) done(message);
      else
        this.db
          .update(s.jobs)
          .set({ lockedAt: null, runAt: Date.now() + 30_000 * 4 ** job.attempts, error: message })
          .where(eq(s.jobs.id, job.id))
          .run();
    }
  }
  tidy(before: number) {
    this.db
      .delete(s.jobs)
      .where(or(lt(s.jobs.doneAt, before)))
      .run();
  }
}

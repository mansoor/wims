import { and, eq, isNull } from 'drizzle-orm';
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import { ROLES, type Role } from './config';
import { t } from './i18n';
import * as s from './schema';
import { Tree } from './tree';

// The driver differs between server and phone; only the shared, synchronous part is used here.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Db = BaseSQLiteDatabase<'sync', any, any>;

export type ErrorCode =
  | 'not_found'
  | 'forbidden'
  | 'invalid'
  | 'conflict'
  | 'needs_confirmation'
  | 'unauthorized'
  | 'too_many'
  | 'unavailable'
  | 'offline'
  | 'version'
  /** The password was right, and a code from the authenticator app comes next. */
  | 'second_step'
  /** The password was given by someone else, and must be replaced first. */
  | 'new_password';
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly data?: Record<string, unknown>,
  ) {
    super(message);
  }
}
export const notFound = () => new AppError('not_found', t('We couldn’t find that. It may have been deleted or moved.'));
export const invalid = (message: string) => new AppError('invalid', message);

/** A repeatable 128-bit ID made from text. Not for secrets. */
export function stableId(text: string): string {
  let [a, b, c, d] = [1779033703, 3144134277, 1013904242, 2773480762];
  for (let i = 0; i < text.length; i++) {
    const k = text.charCodeAt(i);
    a = b ^ Math.imul(a ^ k, 597399067);
    b = c ^ Math.imul(b ^ k, 2869860233);
    c = d ^ Math.imul(c ^ k, 951274213);
    d = a ^ Math.imul(d ^ k, 2716044179);
  }
  a = Math.imul(c ^ (a >>> 18), 597399067);
  b = Math.imul(d ^ (b >>> 22), 2869860233);
  c = Math.imul(a ^ (c >>> 17), 951274213);
  d = Math.imul(b ^ (d >>> 19), 2716044179);
  return [a ^ b ^ c ^ d, b ^ a, c ^ a, d ^ a].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}

export type CtxOptions = {
  db: Db;
  userId: string;
  /** When the person did it, by their own clock. */
  at?: number;
  /** When it is being recorded. */
  now?: number;
  opId: string;
  server: boolean;
};

export class Ctx {
  readonly db: Db;
  readonly userId: string;
  readonly at: number;
  readonly now: number;
  readonly opId: string;
  readonly server: boolean;
  checked = false;
  private trees = new Map<string, Tree>();
  private everTrees = new Map<string, Tree>();
  private roles = new Map<string, Role | null>();
  private names = new Map<string, string>();

  constructor(o: CtxOptions) {
    this.db = o.db;
    this.userId = o.userId;
    this.now = o.now ?? Date.now();
    // A phone clock set in the future must not win every later edit.
    // One set far in the past must not slip in below what people still look at. (AUD-8)
    this.at = Math.max(Math.min(o.at ?? this.now, this.now + 60_000), this.now - 180 * 86_400_000);
    this.opId = o.opId;
    this.server = o.server;
  }

  /** The same on phone and server, so side records are never doubled. */
  id = (suffix: string) => stableId(`${this.opId}.${suffix}`);

  roleIn(workspaceId: string, includeDeleted = false): Role | null {
    const key = workspaceId + includeDeleted;
    let role = this.roles.get(key);
    if (role === undefined) {
      const m = this.db
        .select({ role: s.memberships.role, deletedAt: s.workspaces.deletedAt })
        .from(s.memberships)
        .innerJoin(s.workspaces, eq(s.workspaces.id, s.memberships.workspaceId))
        .where(and(eq(s.memberships.workspaceId, workspaceId), eq(s.memberships.userId, this.userId), isNull(s.memberships.removedAt)))
        .get();
      role = m && (includeDeleted || !m.deletedAt) ? m.role : null;
      this.roles.set(key, role);
    }
    return role;
  }
  /** The single access check. Strangers get the same answer as for something that does not exist. */ // WS-4
  need(workspaceId: string, role: Role, includeDeleted = false): void {
    const mine = this.roleIn(workspaceId, includeDeleted);
    this.checked = true;
    if (!mine) throw notFound();
    if (ROLES.indexOf(mine) < ROLES.indexOf(role)) {
      throw new AppError('forbidden', role === 'owner' ? t('Only an owner can do that.') : t('You can look, but not change things here.'));
    }
  }
  myWorkspaceIds(): string[] {
    this.checked = true;
    return this.db
      .select({ id: s.workspaces.id })
      .from(s.memberships)
      .innerJoin(s.workspaces, eq(s.workspaces.id, s.memberships.workspaceId))
      .where(and(eq(s.memberships.userId, this.userId), isNull(s.memberships.removedAt), isNull(s.workspaces.deletedAt)))
      .all()
      .map((w) => w.id);
  }
  /** Says that a handler only touches the signed-in person's own records. */
  ownRecordsOnly() {
    this.checked = true;
  }

  tree(workspaceId: string): Tree {
    let tree = this.trees.get(workspaceId);
    if (!tree) {
      tree = new Tree(
        this.db
          .select()
          .from(s.places)
          .where(and(eq(s.places.workspaceId, workspaceId), isNull(s.places.deletedAt)))
          .all(),
      );
      this.trees.set(workspaceId, tree);
    }
    return tree;
  }
  placesChanged(workspaceId: string) {
    this.trees.delete(workspaceId);
    this.everTrees.delete(workspaceId);
  }
  /** Deleted places and places that moved to another workspace stay as private as they were. */ // LOC-8
  canSee = (workspaceId: string, placeId: string | null, userId = this.userId): boolean => {
    if (!placeId) return true;
    if (this.tree(workspaceId).get(placeId)) return this.tree(workspaceId).canSee(placeId, userId);
    const home = this.db.select({ id: s.places.workspaceId }).from(s.places).where(eq(s.places.id, placeId)).get()?.id;
    if (!home) return true; // Gone for good. The nightly clean-up took the private entries with it.
    let all = this.everTrees.get(home);
    if (!all) this.everTrees.set(home, (all = new Tree(this.db.select().from(s.places).where(eq(s.places.workspaceId, home)).all())));
    return all.canSee(placeId, userId);
  };

  item(id: string, role: Role, withDeleted = false): s.Item {
    const item = this.db.select().from(s.items).where(eq(s.items.id, id)).get();
    if (!item) {
      this.checked = true;
      throw notFound();
    }
    this.need(item.workspaceId, role);
    if ((item.deletedAt && !withDeleted) || !this.canSee(item.workspaceId, item.placeId)) throw notFound();
    return item;
  }
  place(id: string, role: Role): s.Place {
    const place = this.db.select().from(s.places).where(eq(s.places.id, id)).get();
    if (!place) {
      this.checked = true;
      throw notFound();
    }
    this.need(place.workspaceId, role);
    if (place.deletedAt || !this.canSee(place.workspaceId, place.id)) throw notFound();
    return place;
  }
  /** A place that must be in the given workspace. */
  placeIn(id: string, workspaceId: string, role: Role): s.Place {
    const place = this.place(id, role);
    if (place.workspaceId !== workspaceId) throw invalid(t('That place is in another workspace.'));
    return place;
  }

  userName(id: string | null): string {
    if (!id) return t('Someone');
    let name = this.names.get(id);
    if (name === undefined) {
      name = this.db.select().from(s.profiles).where(eq(s.profiles.id, id)).get()?.name ?? t('Former member');
      this.names.set(id, name);
    }
    return name;
  }
  log(e: Partial<s.Event> & Pick<s.Event, 'workspaceId' | 'type'>, suffix = e.type as string) {
    const add = this.db
      .insert(s.events)
      .values({ id: this.id(`e.${suffix}`), actorId: this.userId, at: this.at, receivedAt: this.now, ...e });
    // A phone runs waiting changes again on top of newer data; their entries are already there.
    if (this.server) add.run();
    else add.onConflictDoNothing().run();
  }
  /** In-app messages are made on the server only; phones receive them by sync. */ // MEM-5
  notify(userId: string, n: Pick<s.Notice, 'type' | 'data'> & { workspaceId?: string | null }, suffix: string) {
    if (!this.server) return;
    this.db
      .insert(s.notices)
      .values({ id: this.id(`n.${suffix}.${userId}`), userId, createdAt: this.now, ...n })
      .onConflictDoNothing()
      .run();
  }
  membersOf = (workspaceId: string) =>
    this.db
      .select()
      .from(s.memberships)
      .where(and(eq(s.memberships.workspaceId, workspaceId), isNull(s.memberships.removedAt)))
      .all();
}

export type Def<A extends z.ZodType, R> = {
  kind: 'command' | 'query';
  args: A;
  /** The lowest role that may use it. `user` means any signed-in person, for their own records. */
  role: Role | 'user';
  route: `${'GET' | 'POST' | 'PATCH' | 'DELETE'} /${string}`;
  /** Needs the server, so phones refuse it while offline. */
  online?: boolean;
  run: (ctx: Ctx, args: z.output<A>) => R;
};
export const command = <A extends z.ZodType, R>(d: Omit<Def<A, R>, 'kind'>): Def<A, R> => ({ kind: 'command', ...d });
export const query = <A extends z.ZodType, R>(d: Omit<Def<A, R>, 'kind'>): Def<A, R> => ({ kind: 'query', ...d });

/** The only way to run a command or query, on the server and on the phone. */
export function execute<A extends z.ZodType, R>(def: Def<A, R>, options: CtxOptions, args: unknown): R {
  const parsed = def.args.safeParse(args);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new AppError('invalid', issue?.message ?? t('Something in that request isn’t right.'), { field: issue?.path.join('.') });
  }
  const run = (db: Db) => {
    const ctx = new Ctx({ ...options, db });
    const result = def.run(ctx, parsed.data);
    if (!ctx.checked) throw new Error('A handler finished without an access check');
    return result;
  };
  return def.kind === 'query' ? run(options.db) : options.db.transaction((tx) => run(tx as unknown as Db));
}

/** Applies an edit field by field. The later clock time wins, and the other value is reported for the history. */
export function mergeEdit<T extends { fieldTimes: Record<string, number> }>(row: T, patch: Partial<T>, at: number) {
  const set: Partial<T> = {};
  const fieldTimes = { ...row.fieldTimes };
  const changes: NonNullable<s.EventData['changes']> = {};
  for (const key of Object.keys(patch) as (keyof T & string)[]) {
    const to = patch[key];
    const from = row[key];
    if (to === undefined || JSON.stringify(from) === JSON.stringify(to)) continue;
    if ((fieldTimes[key] ?? 0) > at) {
      changes[key] = { from, to, kept: 'from' };
      continue;
    }
    set[key] = to;
    fieldTimes[key] = at;
    changes[key] = { from, to, kept: 'to' };
  }
  const changed = Object.keys(set).length > 0;
  if (changed) set.fieldTimes = fieldTimes;
  return { set, changes, changed, noted: Object.keys(changes).length > 0 };
}

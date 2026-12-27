import { integer, index, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import type { NotificationPrefs, Role } from '@wims/core';

export * from '../../../packages/core/src/schema';

const date = (name: string) => integer(name, { mode: 'timestamp_ms' });
const flag = (name: string) => integer(name, { mode: 'boolean' });

// The next four belong to the sign-in library.
export const user = sqliteTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: flag('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
});
export const session = sqliteTable(
  'session',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    expiresAt: date('expires_at').notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    createdAt: date('created_at').notNull(),
    updatedAt: date('updated_at').notNull(),
  },
  (x) => [index('session_user').on(x.userId)],
);
export const account = sqliteTable(
  'account',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: date('access_token_expires_at'),
    refreshTokenExpiresAt: date('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: date('created_at').notNull(),
    updatedAt: date('updated_at').notNull(),
  },
  (x) => [index('account_user').on(x.userId)],
);
export const verification = sqliteTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: date('expires_at').notNull(),
  createdAt: date('created_at').notNull(),
  updatedAt: date('updated_at').notNull(),
});

export type Prefs = NotificationPrefs & { lastWorkspaceId: string | null; aiConsent: string };
export const accounts = sqliteTable('accounts', {
  userId: text('user_id').primaryKey(),
  isAdmin: flag('is_admin').notNull().default(false),
  disabled: flag('disabled').notNull().default(false),
  /** Someone else chose the password, so it only opens the page to choose another. */ // ACC-14
  mustChange: flag('must_change').notNull().default(false),
  prefs: text('prefs', { mode: 'json' }).$type<Partial<Prefs>>().notNull().default({}),
  createdAt: integer('created_at').notNull(),
});

/** Two-step sign-in. The secret is encrypted with a key kept outside the database, and codes are only hashes. */ // ACC-13
export const twoStep = sqliteTable('two_step', {
  userId: text('user_id')
    .primaryKey()
    .references(() => user.id, { onDelete: 'cascade' }),
  secret: text('secret').notNull(),
  /** Null until the first code was typed. */
  onSince: integer('on_since'),
  /** The latest half minute whose code was used. */
  lastStep: integer('last_step').notNull().default(0),
  codes: text('codes', { mode: 'json' }).$type<string[]>().notNull().default([]),
});

export type Grant = { workspaceId: string; role: Role };
export const invitations = sqliteTable(
  'invitations',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull(),
    email: text('email').notNull().default(''),
    /** True when the link was sent to that address, so opening it proves the address. */
    emailed: flag('emailed').notNull().default(false),
    grants: text('grants', { mode: 'json' }).$type<Grant[]>().notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    usedAt: integer('used_at'),
    usedBy: text('used_by'),
    revokedAt: integer('revoked_at'),
  },
  (x) => [uniqueIndex('invitations_token').on(x.tokenHash)],
);
/** Reset links, one-time codes and address checks. Only hashes are kept. */
export const oneTimeTokens = sqliteTable(
  'one_time_tokens',
  {
    id: text('id').primaryKey(),
    kind: text('kind').$type<'reset' | 'code' | 'verify' | 'email' | 'family' | 'second' | 'new-password'>().notNull(),
    tokenHash: text('token_hash').notNull(),
    userId: text('user_id').notNull(),
    data: text('data').notNull().default(''),
    attempts: integer('attempts').notNull().default(0),
    createdAt: integer('created_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
    usedAt: integer('used_at'),
  },
  (x) => [index('one_time_tokens_hash').on(x.tokenHash), index('one_time_tokens_user').on(x.userId)],
);
/** Plain settings, and secrets encrypted with a key kept outside the database. */
export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  secret: flag('secret').notNull().default(false),
});
export const jobs = sqliteTable(
  'jobs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    kind: text('kind').notNull(),
    payload: text('payload', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
    runAt: integer('run_at').notNull(),
    attempts: integer('attempts').notNull().default(0),
    lockedAt: integer('locked_at'),
    doneAt: integer('done_at'),
    error: text('error').notNull().default(''),
  },
  (x) => [index('jobs_waiting').on(x.doneAt, x.runAt)],
);
export const appliedOps = sqliteTable('applied_ops', {
  opId: text('op_id').primaryKey(),
  userId: text('user_id').notNull(),
  result: text('result').notNull(),
  at: integer('at').notNull(),
});
/** Photos sent to the AI provider each month. */
export const aiUsage = sqliteTable('ai_usage', { month: text('month').primaryKey(), photos: integer('photos').notNull().default(0) });

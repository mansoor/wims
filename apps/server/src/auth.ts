import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { and, eq, gt, isNull, ne } from 'drizzle-orm';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { API_LEVEL, AppError, MIN_APP_API_LEVEL, t } from '@wims/core';
import type { ServerDb } from './db';
import type { Keys } from './keys';
import * as s from './schema';
import { TwoStep } from './two-step';

export const COOKIE = 'home_session';
const DAYS = 90;
const DAY = 86_400_000;
export type SignedIn = { userId: string; sessionId: string; isAdmin: boolean; email: string };
export const newId = () => randomBytes(16).toString('hex');
export const newToken = () => randomBytes(24).toString('base64url');
export const cleanEmail = (e: string) => e.trim().toLowerCase();

/** Accounts and sessions. The library keeps passwords and sessions; the family's own rules are added here. */
export class Auth {
  readonly lib;
  readonly twoStep: TwoStep;
  private dummyHash: Promise<string>;
  constructor(
    readonly db: ServerDb,
    readonly keys: Keys,
  ) {
    this.twoStep = new TwoStep(db, keys);
    this.lib = betterAuth({
      baseURL: 'http://localhost',
      secret: keys.authSecret,
      telemetry: { enabled: false }, // SRV-8
      database: drizzleAdapter(db, { provider: 'sqlite', schema: s }),
      emailAndPassword: { enabled: true, disableSignUp: true },
      session: { expiresIn: DAYS * 86_400, updateAge: 86_400 },
      logger: { disabled: true },
    });
    this.dummyHash = this.lib.$context.then((c) => c.password.hash('nobody has this password'));
  }

  // --- Accounts ---
  user = (id: string) => this.db.select().from(s.user).where(eq(s.user.id, id)).get();
  byEmail = (email: string) =>
    this.db
      .select()
      .from(s.user)
      .where(eq(s.user.email, cleanEmail(email)))
      .get();
  info = (id: string) => this.db.select().from(s.accounts).where(eq(s.accounts.userId, id)).get();
  get setupDone() {
    return !!this.db.select({ id: s.accounts.userId }).from(s.accounts).limit(1).get();
  }
  /** `claim` runs in the same step, right after the account is saved, so an invitation or the setup page can only be used once. */
  async createAccount(
    a: { name: string; email: string; password: string | null; emailVerified: boolean },
    claim: (userId: string) => { isAdmin: boolean },
  ): Promise<string> {
    const email = cleanEmail(a.email);
    const hash = a.password === null ? null : await (await this.lib.$context).password.hash(a.password);
    const id = newId();
    const now = new Date();
    this.db.transaction((tx) => {
      if (tx.select().from(s.user).where(eq(s.user.email, email)).get())
        throw new AppError('conflict', t('There is already an account with that email. Sign in instead.'), { field: 'email' });
      tx.insert(s.user).values({ id, name: a.name, email, emailVerified: a.emailVerified, createdAt: now, updatedAt: now }).run();
      if (hash)
        tx.insert(s.account)
          .values({ id: newId(), userId: id, accountId: id, providerId: 'credential', password: hash, createdAt: now, updatedAt: now })
          .run();
      tx.insert(s.profiles).values({ id, name: a.name }).run();
      const { isAdmin } = claim(id);
      tx.insert(s.accounts).values({ userId: id, isAdmin, createdAt: +now }).run();
    });
    return id;
  }
  /** Checking a password takes a lot of memory and time on purpose, so only a few run at once. */
  private checking = 0;
  private waiting: (() => void)[] = [];
  private async inTurn<T>(run: () => Promise<T>): Promise<T> {
    if (this.waiting.length >= 40)
      throw new AppError('too_many', t('The server is busy. Please try again in a moment.'), { retryAfter: 5 });
    if (this.checking >= 3) await new Promise<void>((go) => this.waiting.push(go));
    else this.checking++;
    try {
      return await run();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.checking--;
    }
  }
  /** Takes as long for an unknown email as for a wrong password. */ // ACC-5
  async passwordMatches(userId: string | undefined, password: string): Promise<boolean> {
    const row =
      userId &&
      this.db
        .select()
        .from(s.account)
        .where(and(eq(s.account.userId, userId), eq(s.account.providerId, 'credential')))
        .get();
    const { password: p } = await this.lib.$context;
    const hash = (row && row.password) || (await this.dummyHash);
    const ok = await this.inTurn(() => p.verify({ hash, password }));
    return ok && !!row;
  }
  hasPassword = (userId: string) =>
    !!this.db
      .select()
      .from(s.account)
      .where(and(eq(s.account.userId, userId), eq(s.account.providerId, 'credential')))
      .get();
  /** `mustChange` marks a password that someone else chose. */ // ACC-14
  async setPassword(userId: string, password: string, mustChange = false) {
    const hash = await (await this.lib.$context).password.hash(password);
    const now = new Date();
    const where = and(eq(s.account.userId, userId), eq(s.account.providerId, 'credential'));
    if (this.db.select().from(s.account).where(where).get())
      this.db.update(s.account).set({ password: hash, updatedAt: now }).where(where).run();
    else
      this.db
        .insert(s.account)
        .values({ id: newId(), userId, accountId: userId, providerId: 'credential', password: hash, createdAt: now, updatedAt: now })
        .run();
    this.db.update(s.accounts).set({ mustChange }).where(eq(s.accounts.userId, userId)).run();
  }

  // --- Sessions ---
  private sign = (token: string) => createHmac('sha256', this.keys.authSecret).update(token).digest('base64url');
  async startSession(userId: string, req: FastifyRequest, device?: string): Promise<string> {
    const ctx = await this.lib.$context;
    const session = await ctx.internalAdapter.createSession(userId, false, {
      ipAddress: req.ip,
      userAgent: (device || req.headers['user-agent'] || '').slice(0, 300),
    });
    return `${session.token}.${this.sign(session.token)}`;
  }
  private read(value: string): SignedIn | null {
    const [token, mark] = value.split('.');
    if (!token || !mark) return null;
    const a = Buffer.from(mark);
    const b = Buffer.from(this.sign(token));
    if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
    const row = this.db
      .select({ session: s.session, user: s.user, info: s.accounts })
      .from(s.session)
      .innerJoin(s.user, eq(s.user.id, s.session.userId))
      .innerJoin(s.accounts, eq(s.accounts.userId, s.session.userId))
      .where(and(eq(s.session.token, token), gt(s.session.expiresAt, new Date())))
      .get();
    if (!row || row.info.disabled) return null;
    if (Date.now() - +row.session.updatedAt > DAY)
      this.db
        .update(s.session)
        .set({ updatedAt: new Date(), expiresAt: new Date(Date.now() + DAYS * DAY) })
        .where(eq(s.session.id, row.session.id))
        .run();
    return { userId: row.user.id, sessionId: row.session.id, isAdmin: row.info.isAdmin, email: row.user.email };
  }
  maybeUser(req: FastifyRequest): SignedIn | null {
    const bearer = /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];
    const value = bearer ?? req.cookies[COOKIE];
    return value ? this.read(value) : null;
  }
  requireUser(req: FastifyRequest): SignedIn {
    const who = this.maybeUser(req);
    if (!who) throw new AppError('unauthorized', t('Please sign in.'));
    return who;
  }
  requireAdmin(req: FastifyRequest): SignedIn {
    const who = this.requireUser(req);
    if (!who.isAdmin) throw new AppError('forbidden', t('Only the server admin can do that.')); // WEB-4
    return who;
  }
  endSessions(userId: string, exceptId?: string) {
    this.db
      .delete(s.session)
      .where(and(eq(s.session.userId, userId), exceptId ? ne(s.session.id, exceptId) : undefined))
      .run();
  }
  setCookie(req: FastifyRequest, reply: FastifyReply, value: string) {
    void reply.setCookie(COOKIE, value, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: req.protocol === 'https',
      maxAge: DAYS * 86_400,
    });
  }

  // --- Links and codes that work once --- // ACC-6
  makeToken(
    kind: 'reset' | 'code' | 'verify' | 'email' | 'family' | 'second' | 'new-password',
    userId: string,
    minutes: number,
    data = '',
  ): string {
    // Letters and digits that are hard to mix up when read aloud.
    const alphabet = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const token = kind === 'code' ? Array.from(randomBytes(10), (b) => alphabet[b % 31]).join('') : newToken();
    const now = Date.now();
    this.db.transaction((tx) => {
      // Asking for a second reset link must not break the first, or a stranger could keep breaking them.
      if (kind !== 'reset')
        tx.update(s.oneTimeTokens)
          .set({ usedAt: now })
          .where(and(eq(s.oneTimeTokens.userId, userId), eq(s.oneTimeTokens.kind, kind), isNull(s.oneTimeTokens.usedAt)))
          .run();
      tx.insert(s.oneTimeTokens)
        .values({
          id: newId(),
          kind,
          tokenHash: this.keys.hashToken(token),
          userId,
          data,
          createdAt: now,
          expiresAt: now + minutes * 60_000,
        })
        .run();
    });
    return kind === 'code' ? `${token.slice(0, 5)}-${token.slice(5)}` : token;
  }
  /** After a new password or email address, links that were sent before stop working. */
  dropTokens(userId: string) {
    this.db
      .update(s.oneTimeTokens)
      .set({ usedAt: Date.now() })
      .where(and(eq(s.oneTimeTokens.userId, userId), isNull(s.oneTimeTokens.usedAt)))
      .run();
  }
  findToken(kinds: string[], token: string, userId?: string) {
    const clean = kinds.includes('code') ? token.toUpperCase().replace(/[^A-Z0-9]/g, '') : token;
    const row = this.db
      .select()
      .from(s.oneTimeTokens)
      .where(eq(s.oneTimeTokens.tokenHash, this.keys.hashToken(clean)))
      .get();
    if (!row || !kinds.includes(row.kind) || (userId && row.userId !== userId) || row.usedAt || row.expiresAt < Date.now()) return null;
    return row;
  }
  /** False if someone else used it a moment earlier. */
  useToken = (id: string) =>
    this.db
      .update(s.oneTimeTokens)
      .set({ usedAt: Date.now() })
      .where(and(eq(s.oneTimeTokens.id, id), isNull(s.oneTimeTokens.usedAt)))
      .run().changes === 1;
}

/** Stops other websites from making changes with someone's cookie. */
export function sameSiteOnly(req: FastifyRequest) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.headers.authorization) return;
  const site = req.headers['sec-fetch-site'];
  const origin = req.headers.origin;
  if (site === 'same-origin' || site === 'none') return;
  if (!site && !origin) return; // Not a browser, so there is no cookie to misuse.
  if (origin && origin !== 'null' && new URL(origin).host === req.headers.host) return;
  throw new AppError('forbidden', t('That request came from another website, so it was refused.'));
}
/** An app that is too old, or too new, is told so instead of failing in odd ways. */ // SRV-7
export function versionsMatch(req: FastifyRequest) {
  const level = Number(req.headers['x-api-level'] ?? API_LEVEL);
  if (level < MIN_APP_API_LEVEL) throw new AppError('version', t('This app is older than the server. Please update the app.'));
  if (level > API_LEVEL) throw new AppError('version', t('The server is older than this app. Ask the server admin to update it.'));
}

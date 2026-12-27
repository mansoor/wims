import { createReadStream, createWriteStream } from 'node:fs';
import { rm } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Readable } from 'node:stream';
import { and, count, eq, isNull, max, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError, checkServer, cleanAddress, fields as f, isLocalAddress, notFound, t } from '@wims/core';
import { stageRestore } from './backup';
import type { Deps, Req } from './deps';
import { sendMail } from './mail';
import { email, parse, password } from './parse';
import { newToken } from './auth';
import { shelfPicture } from './sample';
import { AI_PROVIDERS, type SecretName } from './settings';
import * as s from './schema';

const address = z
  .string()
  .max(300)
  .transform((v, ctx) => {
    try {
      return cleanAddress(v);
    } catch (e) {
      ctx.addIssue({ code: 'custom', message: (e as Error).message });
      return z.NEVER;
    }
  });
const webAddress = z.union([
  z.literal(''),
  z
    .string()
    .max(300)
    .regex(/^https?:\/\/[^\s]+$/, { error: () => t('That doesn’t look like a web address.') }),
]);
/** The family sign-in decides who gets in, so nobody may be able to listen or change what it says. */ // NET-5
const signInAddress = webAddress.refine((a) => !a.startsWith('http://') || isLocalAddress(a), {
  error: () => t('The address must start with https:// so that sign-in details stay private.'),
});
const aiChoice = z.object({ provider: z.enum(AI_PROVIDERS), model: z.string().trim().max(200), address: webAddress });
const settingsBody = z
  .object({
    addresses: z.object({ home: address, public: address }),
    signupOpen: z.boolean(),
    smtp: z.object({
      host: z.string().trim().max(200),
      port: z.number().int().min(1).max(65535),
      secure: z.boolean(),
      user: z.string().max(200),
      from: z.union([email, z.literal('')]),
    }),
    ai: z.object({ rooms: aiChoice, items: aiChoice.nullable(), monthlyLimit: z.number().int().min(0).max(1_000_000) }),
    oidc: z.object({ issuer: signInAddress, clientId: z.string().trim().max(300), label: f.short }),
    historyMonths: z.number().int().min(0).max(1200),
    backups: z.object({ on: z.boolean() }),
    /** Written, never read back. An empty text removes one. */
    secrets: z.partialRecord(z.enum(['smtp', 'oidc', ...AI_PROVIDERS.map((p) => `ai.${p}` as const)]), z.string().max(1000)),
  })
  .partial();

/** Everything on the Server settings page. */ // WEB-4
export function adminRoutes(app: FastifyInstance, d: Deps) {
  const { db, auth, settings } = d;
  const admin = (req: Req) => auth.requireAdmin(req);
  const view = () => ({
    addresses: settings.get('addresses'),
    signupOpen: settings.get('signupOpen'),
    smtp: settings.get('smtp'),
    ai: settings.get('ai'),
    oidc: settings.get('oidc'),
    historyMonths: settings.get('historyMonths'),
    backups: settings.get('backups'),
    secrets: Object.fromEntries(
      (['smtp', 'oidc', ...AI_PROVIDERS.map((p) => `ai.${p}`)] as SecretName[]).map((n) => [n, settings.hasSecret(n)]),
    ),
    lastBackup: d.backups.list()[0]?.at ?? null,
    emailOn: settings.emailOn,
    fakeAllowed: d.config.allowFakeAi,
    aiUsed: d.ai.used(),
  });
  app.get('/api/admin/settings', (req: Req) => (admin(req), view()));
  app.patch('/api/admin/settings', (req: Req) => {
    admin(req);
    const { secrets, ...a } = parse(settingsBody, req.body);
    if ([a.ai?.rooms, a.ai?.items].some((x) => x?.provider === 'fake') && !d.config.allowFakeAi)
      throw new AppError('invalid', t('That provider is only for testing.'));
    const at = a.addresses ?? settings.get('addresses');
    if (a.smtp?.host && !at.home && !at.public)
      throw new AppError('invalid', t('Save this server’s address first. Messages contain links to it.'));
    // Sending saved keys to a new address could give them away, so changing one asks for the key again.
    const old = settings.get('ai');
    if (a.ai && secrets?.['ai.compatible'] === undefined) {
      const before = new Set([old.rooms, old.items].filter((x) => x?.provider === 'compatible').map((x) => x!.address));
      if ([a.ai.rooms, a.ai.items].some((x) => x?.provider === 'compatible' && !before.has(x.address)))
        settings.setSecret('ai.compatible', '');
    }
    if (a.smtp && a.smtp.host !== settings.get('smtp').host && secrets?.smtp === undefined) settings.setSecret('smtp', '');
    if (a.oidc && a.oidc.issuer !== settings.get('oidc').issuer && secrets?.oidc === undefined) settings.setSecret('oidc', '');
    for (const [key, value] of Object.entries(a)) if (value !== undefined) settings.set(key as 'signupOpen', value as boolean);
    for (const [name, value] of Object.entries(secrets ?? {})) settings.setSecret(name as SecretName, value);
    return view();
  });
  /** Asks the address to prove that it is this server. */ // NET-4
  app.post('/api/admin/test-address', async (req: Req) => {
    admin(req);
    const a = parse(z.object({ address }), req.body);
    if (!a.address) throw new AppError('invalid', t('Type an address first.'));
    try {
      await checkServer(a.address, {
        fetch: (url, init) => fetch(url, { ...init, redirect: 'error' }),
        nonce: newToken(),
        knownKey: d.keys.publicKey,
        timeoutMs: 6000,
        anyAddress: true,
      });
      return { ok: true, message: t('Reaches this server securely') };
    } catch (e) {
      return { ok: false, message: (e as Error).message };
    }
  });
  app.post('/api/admin/test-ai', async (req: Req) => {
    admin(req);
    return d.ai.test(await shelfPicture());
  });
  app.post('/api/admin/test-email', async (req: Req) => {
    const who = admin(req);
    try {
      await sendMail(settings, { to: who.email, subject: t('Test message'), lines: [t('Email from your server works.')] });
      return { ok: true, message: t('Sent to {email}', { email: who.email }) };
    } catch (e) {
      return { ok: false, message: t('The mail server said: {why}', { why: (e as Error).message.slice(0, 200) }) };
    }
  });

  // --- Accounts ---
  app.get('/api/admin/accounts', (req: Req) => {
    const who = admin(req);
    const seen = new Map(
      db
        .select({ id: s.session.userId, at: max(s.session.updatedAt) })
        .from(s.session)
        .groupBy(s.session.userId)
        .all()
        .map((x) => [x.id, x.at]),
    );
    const spaces = new Map(
      db
        .select({ id: s.memberships.userId, n: count() })
        .from(s.memberships)
        .where(isNull(s.memberships.removedAt))
        .groupBy(s.memberships.userId)
        .all()
        .map((x) => [x.id, x.n]),
    );
    const secured = auth.twoStep.everyone();
    return db
      .select({ user: s.user, info: s.accounts })
      .from(s.accounts)
      .innerJoin(s.user, eq(s.user.id, s.accounts.userId))
      .orderBy(s.user.name)
      .all()
      .map(({ user, info }) => ({
        id: user.id,
        name: user.name,
        email: user.email,
        isAdmin: info.isAdmin,
        disabled: info.disabled,
        twoStep: secured.has(user.id),
        workspaces: spaces.get(user.id) ?? 0,
        lastUsed: seen.get(user.id) ? +seen.get(user.id)! : null,
        me: user.id === who.userId,
      }));
  });
  app.patch('/api/admin/accounts/:id', (req: Req) => {
    const who = admin(req);
    const a = parse(z.object({ isAdmin: z.boolean(), disabled: z.boolean() }).partial(), req.body);
    const id = req.params.id!;
    if (!auth.info(id)) throw notFound();
    if (id === who.userId && a.disabled) throw new AppError('conflict', t('You can’t turn off your own account.'));
    if (a.isAdmin === false || a.disabled) {
      const others = db
        .select()
        .from(s.accounts)
        .where(and(eq(s.accounts.isAdmin, true), eq(s.accounts.disabled, false), ne(s.accounts.userId, id)))
        .get();
      if (!others) throw new AppError('conflict', t('A server needs at least one admin.'));
    }
    db.update(s.accounts).set(a).where(eq(s.accounts.userId, id)).run();
    if (a.disabled) auth.endSessions(id);
    return { ok: true };
  });
  /** Works without email. The admin reads the code out to the person. */ // ACC-5
  app.post('/api/admin/accounts/:id/reset-code', (req: Req) => {
    admin(req);
    const user = auth.user(req.params.id!);
    if (!user) throw notFound();
    return { code: auth.makeToken('code', user.id, 30), email: user.email, minutes: 30 };
  });

  // --- Backups --- // SRV-6
  /** A backup holds everything, so taking one away or replacing all data needs the password again. */
  const passes = new Map<string, { userId: string; until: number }>();
  const usePass = (req: Req, given: string | undefined) => {
    const who = admin(req);
    const pass = passes.get(given ?? '');
    passes.delete(given ?? '');
    if (!pass || pass.userId !== who.userId || pass.until < Date.now())
      throw new AppError('forbidden', t('Please type your password again.'));
  };
  app.post('/api/admin/confirm', async (req: Req) => {
    const who = admin(req);
    const a = parse(z.object({ current: password }), req.body);
    d.throttle.begin('confirm', who.userId, req.ip);
    if (!(await auth.passwordMatches(who.userId, a.current))) {
      throw new AppError('invalid', t('That isn’t your current password.'), { field: 'current' });
    }
    const pass = newToken();
    passes.set(pass, { userId: who.userId, until: Date.now() + 5 * 60_000 });
    return { pass };
  });
  app.get('/api/admin/backups', (req: Req) => (admin(req), d.backups.list()));
  app.post('/api/admin/backups', async (req: Req) => {
    admin(req);
    return { name: await d.backups.create() };
  });
  app.get('/api/admin/backups/:name', (req: Req, reply) => {
    usePass(req, req.query.pass);
    const path = d.backups.path(req.params.name!);
    void reply
      .header('content-disposition', `attachment; filename="${req.params.name}"`)
      .header('cache-control', 'no-store')
      .type('application/gzip');
    return reply.send(createReadStream(path));
  });
  const restore = async (file: string) => {
    const manifest = await stageRestore(d.config.dataDir, file);
    setTimeout(d.restart, 300).unref();
    return { ok: true, madeAt: manifest.createdAt };
  };
  app.post('/api/admin/backups/:name/restore', async (req: Req) => {
    usePass(req, req.headers['x-pass'] as string);
    return restore(d.backups.path(req.params.name!));
  });
  app.addContentTypeParser('application/gzip', (_req, body, done) => done(null, body));
  // Checked before the body, which has no size limit because it goes straight to the disk. Other kinds would be held in memory.
  const mayRestore = (req: Req, _reply: unknown, done: () => void) => {
    admin(req);
    if (req.headers['content-type'] !== 'application/gzip') throw new AppError('invalid', t('That isn’t a backup file.'));
    usePass(req, req.headers['x-pass'] as string);
    done();
  };
  app.post('/api/admin/restore', { bodyLimit: 1024 ** 4, onRequest: mayRestore }, async (req: Req) => {
    const file = join(d.config.dataDir, 'restore-upload.tar.gz');
    try {
      await pipeline(req.body as Readable, createWriteStream(file, { mode: 0o600 }));
      return await restore(file);
    } finally {
      await rm(file, { force: true });
    }
  });
}

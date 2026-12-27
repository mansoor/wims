import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { AppError, LIMITS, WORKSPACE_COLORS, addMember, defaultPrefs, fields as f, invalid, notFound, t, type Role } from '@wims/core';
import { COOKIE, cleanEmail, newId, newToken, type SignedIn } from './auth';
import { ctxFor, type Deps, type Req } from './deps';
import { email, parse, password, personName } from './parse';
import { checkPassword } from './passwords';
import { familyRoutes } from './routes-family';
import * as s from './schema';
import { temporaryPassword } from './two-step';

const DAY = 86_400_000;
const roleWord = (r: Role) => (r === 'owner' ? t('owner') : r === 'member' ? t('member') : t('viewer'));

export function authRoutes(app: FastifyInstance, d: Deps) {
  const { db, auth, settings, throttle, jobs } = d;
  const mail = (to: string, subject: string, lines: string[], button?: { text: string; url: string }) => {
    if (settings.emailOn) jobs.add('mail', { to, subject, lines, button });
  };
  /** Phones ask for a token to keep in secure storage. Browsers get a cookie that scripts can't read. */
  const signedIn = async (req: Req, reply: Parameters<Deps['auth']['setCookie']>[1], userId: string) => {
    const device = typeof req.headers['x-device'] === 'string' ? decodeURIComponent(req.headers['x-device']) : undefined;
    const token = await auth.startSession(userId, req, device);
    if (req.headers['x-client'] === 'app') return { token, me: me(userId) };
    auth.setCookie(req, reply, token);
    return { me: me(userId) };
  };
  /**
   * What still stands between a proven person and a session. Until all of it is done there is no session at all,
   * only a ticket that is good for the next step.
   */ // ACC-13, ACC-14
  const letIn = async (
    req: Req,
    reply: Parameters<Deps['auth']['setCookie']>[1],
    userId: string,
    o: { byPassword?: boolean; second?: boolean } = {},
  ) => {
    if (!o.second && auth.twoStep.isOn(userId))
      throw new AppError('second_step', t('Type the code from your authenticator app. If you can’t type it here, update this app.'), {
        ticket: auth.makeToken('second', userId, 10, o.byPassword ? 'password' : ''),
      });
    if (o.byPassword && auth.info(userId)!.mustChange)
      throw new AppError('new_password', t('Choose your own password first. If you can’t do that here, use the web app.'), {
        ticket: auth.makeToken('new-password', userId, 15),
      });
    return signedIn(req, reply, userId);
  };
  const me = (userId: string) => {
    const user = auth.user(userId)!;
    const info = auth.info(userId)!;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      emailVerified: user.emailVerified,
      isAdmin: info.isAdmin,
      hasPassword: auth.hasPassword(userId),
      twoStep: auth.twoStep.about(userId),
      family: familyOf(userId),
      prefs: { ...defaultPrefs, lastWorkspaceId: null, aiConsent: '', ...info.prefs },
      emailOn: settings.emailOn,
      addresses: settings.get('addresses'),
      serverId: d.keys.serverId,
      historyMonths: settings.get('historyMonths'),
      ai: d.ai.about(),
    };
  };
  /** The family sign-in, and whether this account is connected to it. */ // ACC-11
  const familyOf = (userId: string) => {
    const { issuer, label } = settings.get('oidc');
    if (!issuer) return null;
    const row = db
      .select()
      .from(s.account)
      .where(and(eq(s.account.userId, userId), eq(s.account.providerId, `family:${issuer}`.slice(0, 320))))
      .get();
    return { label: label || t('Family sign-in'), connected: !!row };
  };
  /** Tells the person inside the app, and by email if it is set up. */ // ACC-7
  const tellPerson = (userId: string, type: s.NoticeType, to: string, line: string, fromName?: string) => {
    db.insert(s.notices)
      .values({ id: newId(), userId, type, data: { email: auth.user(userId)!.email, fromName }, createdAt: Date.now() })
      .run();
    mail(to, line, [line, t('If this wasn’t you, reset your password now and tell the server admin.')]);
  };
  const sendVerification = (userId: string) => {
    const user = auth.user(userId)!;
    if (!settings.emailOn || user.emailVerified) return;
    const token = auth.makeToken('verify', userId, 7 * 24 * 60, user.email);
    mail(
      user.email,
      t('Confirm your email address'),
      [t('Hello {name}. Please confirm that this is your email address.', { name: user.name })],
      {
        text: t('Confirm'),
        url: settings.link(`/confirm-email#${token}`),
      },
    );
  };

  // --- Setup --- // SRV-2
  app.get('/api/state', () => {
    const oidc = settings.get('oidc');
    return {
      setupDone: auth.setupDone,
      signupOpen: settings.get('signupOpen'),
      emailOn: settings.emailOn,
      familySignIn: oidc.issuer ? oidc.label || t('Family sign-in') : '',
    };
  });
  app.post('/api/setup', async (req: Req, reply) => {
    if (auth.setupDone) throw new AppError('forbidden', t('This server is already set up. Sign in instead.'));
    const a = parse(
      z.object({ name: personName, email, password, workspace: z.object({ name: f.name, type: f.workspaceType }).optional() }),
      req.body,
    );
    await checkPassword(a.password, [a.name, a.email.split('@')[0]!], d.leaked);
    const id = await auth.createAccount({ ...a, emailVerified: false }, () => {
      if (auth.setupDone) throw new AppError('forbidden', t('This server is already set up. Sign in instead.'));
      return { isAdmin: true };
    });
    if (a.workspace) {
      const ctx = ctxFor(db, id, newId());
      const workspaceId = newId();
      db.insert(s.workspaces)
        .values({ id: workspaceId, ...a.workspace, color: WORKSPACE_COLORS[0], createdAt: Date.now() })
        .run();
      addMember(ctx, workspaceId, id, 'owner');
    }
    return signedIn(req, reply, id);
  });

  // --- Signing in and out --- // WEB-1
  app.post('/api/auth/sign-in', async (req: Req, reply) => {
    const a = parse(z.object({ email, password }), req.body);
    throttle.begin('sign-in', a.email, req.ip);
    const user = auth.byEmail(a.email);
    const ok = await auth.passwordMatches(user?.id, a.password);
    if (!ok || !user) throw new AppError('unauthorized', t('That email and password don’t match.'));
    if (auth.info(user.id)?.disabled) throw new AppError('forbidden', t('This account is turned off. Ask the server admin.'));
    throttle.clear('sign-in', a.email, req.ip);
    return letIn(req, reply, user.id, { byPassword: true });
  });
  /** After five wrong codes the ticket or link is used up, and the person starts again. */
  const countWrongCode = (row: { id: string; attempts: number }) => {
    if (row.attempts >= 4) auth.useToken(row.id);
    db.update(s.oneTimeTokens)
      .set({ attempts: row.attempts + 1 })
      .where(eq(s.oneTimeTokens.id, row.id))
      .run();
  };
  const tooLate = () => new AppError('unauthorized', t('That took too long. Please sign in again.'));
  /** The code after the password, or a recovery code. */ // ACC-13
  app.post('/api/auth/second', async (req: Req, reply) => {
    const a = parse(z.object({ ticket: z.string().max(100), code: z.string().max(40) }), req.body);
    throttle.check('second', '', req.ip);
    const row = auth.findToken(['second'], a.ticket);
    if (!row || auth.info(row.userId)?.disabled) {
      throttle.fail('second', '', req.ip);
      throw tooLate();
    }
    throttle.begin('second', row.userId, req.ip);
    const how = auth.twoStep.check(row.userId, a.code);
    if (!how) {
      countWrongCode(row);
      throw wrongCode();
    }
    if (!auth.useToken(row.id)) throw tooLate();
    throttle.clear('second', row.userId, req.ip);
    if (how === 'recovery') tellPerson(row.userId, 'recovery_used', auth.user(row.userId)!.email, t('A recovery code was used to sign in'));
    return letIn(req, reply, row.userId, { byPassword: row.data === 'password', second: true });
  });
  /** Replaces a password that someone else chose. */ // ACC-14
  app.post('/api/auth/new-password', async (req: Req, reply) => {
    const a = parse(z.object({ ticket: z.string().max(100), password }), req.body);
    throttle.check('new-password', '', req.ip);
    const row = auth.findToken(['new-password'], a.ticket);
    if (!row || auth.info(row.userId)?.disabled) {
      throttle.fail('new-password', '', req.ip);
      throw tooLate();
    }
    const user = auth.user(row.userId)!;
    await checkPassword(a.password, [user.name, user.email.split('@')[0]!], d.leaked);
    if (await auth.passwordMatches(user.id, a.password))
      throw new AppError('invalid', t('That is the password you were given. Please choose another.'), { field: 'password' });
    if (!auth.useToken(row.id)) throw tooLate();
    await auth.setPassword(user.id, a.password);
    auth.endSessions(user.id);
    auth.dropTokens(user.id);
    tellPerson(user.id, 'password_changed', user.email, t('Your password was changed'));
    return signedIn(req, reply, user.id);
  });
  app.post('/api/auth/sign-out', (req: Req, reply) => {
    const who = auth.maybeUser(req);
    if (who) db.delete(s.session).where(eq(s.session.id, who.sessionId)).run();
    void reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });
  app.post('/api/auth/sign-up', async (req: Req, reply) => {
    // SRV-4: closed unless the admin opens it.
    if (!settings.get('signupOpen'))
      throw new AppError('forbidden', t('Accounts here are by invitation. Ask someone in the family for one.'));
    const a = parse(z.object({ name: personName, email, password }), req.body);
    throttle.check('sign-up', '', req.ip);
    throttle.fail('sign-up', '', req.ip);
    await checkPassword(a.password, [a.name, a.email.split('@')[0]!], d.leaked);
    const id = await auth.createAccount({ ...a, emailVerified: false }, () => ({ isAdmin: false }));
    sendVerification(id);
    return signedIn(req, reply, id);
  });

  // --- Passwords ---
  const sendReset = (userId: string) => {
    const user = auth.user(userId)!;
    const token = auth.makeToken('reset', userId, LIMITS.resetMinutes, user.email);
    mail(
      user.email,
      t('Reset your password'),
      [
        t('Hello {name}. Use this link to choose a new password. It works once, for {n} minutes.', {
          name: user.name,
          n: LIMITS.resetMinutes,
        }),
        t('If you didn’t ask for this, you can ignore it.'),
      ],
      { text: t('Choose a new password'), url: settings.link(`/reset#${token}`) },
    );
  };
  const resetsThisHour = (userId: string) =>
    db
      .select()
      .from(s.oneTimeTokens)
      .where(
        and(eq(s.oneTimeTokens.userId, userId), eq(s.oneTimeTokens.kind, 'reset'), gt(s.oneTimeTokens.createdAt, Date.now() - 3_600_000)),
      )
      .all().length;
  /** The same answer whether or not the account exists. */ // ACC-5
  app.post('/api/auth/forgot', (req: Req) => {
    const a = parse(z.object({ email }), req.body);
    throttle.check('forgot', a.email, req.ip);
    throttle.fail('forgot', a.email, req.ip);
    const user = auth.byEmail(a.email);
    // A few an hour is plenty, and a stranger can't fill someone's mailbox.
    if (user && settings.emailOn && resetsThisHour(user.id) < 5) sendReset(user.id);
    return { ok: true, emailOn: settings.emailOn };
  });
  /** With a link from an email, or an email address plus the admin's one-time code. */ // ACC-6
  app.post('/api/auth/reset', async (req: Req) => {
    const a = parse(
      z.object({ token: z.string().max(100), email: email.optional(), password, second: z.string().max(40).optional() }),
      req.body,
    );
    const account = a.email ?? '';
    throttle.check('reset', account, req.ip);
    const user = a.email ? auth.byEmail(a.email) : undefined;
    const row = a.email && !user ? null : auth.findToken(a.email ? ['code'] : ['reset'], a.token, user?.id);
    if (!row) {
      throttle.fail('reset', account, req.ip);
      throw invalid(
        a.email
          ? t('That code is wrong, used or expired. Ask the admin for a new one.')
          : t('This link was already used or has expired. Ask for a new one.'),
      );
    }
    const owner = auth.user(row.userId)!;
    await checkPassword(a.password, [owner.name, owner.email.split('@')[0]!], d.leaked);
    // Reading someone's mail is not enough. This comes after the password check, because a code works only once. (ACC-13)
    if (auth.twoStep.isOn(owner.id)) {
      if (!a.second)
        throw new AppError('second_step', t('Type the code from your authenticator app. If you can’t type it here, update this app.'));
      throttle.begin('reset-second', owner.id, req.ip);
      const how = auth.twoStep.check(owner.id, a.second);
      if (!how) {
        countWrongCode(row);
        throw wrongCode('second');
      }
      throttle.clear('reset-second', owner.id, req.ip);
      if (how === 'recovery') tellPerson(owner.id, 'recovery_used', owner.email, t('A recovery code was used to reset your password'));
    }
    if (!auth.useToken(row.id)) throw invalid(t('This link was already used or has expired. Ask for a new one.'));
    await auth.setPassword(owner.id, a.password);
    auth.endSessions(owner.id);
    auth.dropTokens(owner.id);
    // The link proves only the address it was sent to.
    if (row.kind === 'reset' && row.data === owner.email)
      db.update(s.user).set({ emailVerified: true }).where(eq(s.user.id, owner.id)).run();
    throttle.clear('sign-in', owner.email, req.ip);
    tellPerson(owner.id, 'password_changed', owner.email, t('Your password was changed'));
    return { ok: true };
  });
  app.post('/api/me/password', async (req: Req) => {
    const who = auth.requireUser(req);
    const a = parse(z.object({ current: z.string().max(200).default(''), password }), req.body);
    // Someone who came in through the family sign-in has none yet, so a fresh sign-in counts instead. (ACC-11)
    if (auth.hasPassword(who.userId)) await confirmPassword(who, a.current, req.ip);
    else needFreshSession(who);
    const user = auth.user(who.userId)!;
    await checkPassword(a.password, [user.name, user.email.split('@')[0]!], d.leaked);
    await auth.setPassword(who.userId, a.password);
    auth.dropTokens(who.userId);
    auth.endSessions(who.userId, who.sessionId); // ACC-3
    tellPerson(who.userId, 'password_changed', user.email, t('Your password was changed'));
    return { ok: true };
  });
  const needFreshSession = (who: SignedIn) => {
    const row = db.select().from(s.session).where(eq(s.session.id, who.sessionId)).get();
    if (!row || Date.now() - +row.createdAt > 15 * 60_000)
      throw new AppError('invalid', t('To set your first password, sign out and in again, then come back here.'));
  };
  const confirmPassword = async (who: SignedIn, value: string, ip: string) => {
    if (!auth.hasPassword(who.userId)) throw invalid(t('You have no password here yet. Set one first, then try again.'));
    throttle.begin('confirm', who.userId, ip);
    if (await auth.passwordMatches(who.userId, value)) return throttle.clear('confirm', who.userId, ip);
    throw new AppError('invalid', t('That isn’t your current password.'), { field: 'current' });
  };
  /** The password, or a fresh sign-in where there is none. */
  const confirmPerson = async (who: SignedIn, current: string, ip: string) =>
    auth.hasPassword(who.userId) ? confirmPassword(who, current, ip) : needFreshSession(who);

  // --- Two-step sign-in --- // ACC-13
  const wrongCode = (field = 'code') =>
    new AppError('invalid', t('That code isn’t right, or was used already. Wait for the next one and try again.'), { field });
  const confirmCode = (who: SignedIn, code: string, ip: string) => {
    throttle.begin('second', who.userId, ip);
    if (!auth.twoStep.check(who.userId, code)) throw wrongCode();
    throttle.clear('second', who.userId, ip);
  };
  const currentAndCode = z.object({ current: z.string().max(200).default(''), code: z.string().max(40).default('') });
  app.post('/api/me/two-step/start', async (req: Req) => {
    const who = auth.requireUser(req);
    const a = parse(currentAndCode, req.body);
    await confirmPerson(who, a.current, req.ip);
    if (auth.twoStep.isOn(who.userId)) throw invalid(t('Two-step sign-in is already on.'));
    return auth.twoStep.start(who.userId, who.email);
  });
  app.post('/api/me/two-step/confirm', (req: Req) => {
    const who = auth.requireUser(req);
    const a = parse(currentAndCode, req.body);
    throttle.begin('second', who.userId, req.ip);
    const codes = auth.twoStep.confirm(who.userId, a.code);
    if (!codes) throw wrongCode();
    throttle.clear('second', who.userId, req.ip);
    // Whoever was already in with only the password has to come back with a code.
    auth.endSessions(who.userId, who.sessionId);
    tellPerson(who.userId, 'two_step_on', who.email, t('Two-step sign-in was turned on'));
    return { codes };
  });
  app.post('/api/me/two-step/codes', async (req: Req) => {
    const who = auth.requireUser(req);
    const a = parse(currentAndCode, req.body);
    await confirmPerson(who, a.current, req.ip);
    confirmCode(who, a.code, req.ip);
    return { codes: auth.twoStep.newCodes(who.userId) };
  });
  app.post('/api/me/two-step/off', async (req: Req) => {
    const who = auth.requireUser(req);
    const a = parse(currentAndCode, req.body);
    await confirmPerson(who, a.current, req.ip);
    confirmCode(who, a.code, req.ip);
    auth.twoStep.off(who.userId);
    tellPerson(who.userId, 'two_step_off', who.email, t('Two-step sign-in was turned off'));
    return { ok: true };
  });
  /** For someone who lost both the phone and the recovery codes. */
  app.post('/api/admin/accounts/:id/two-step-off', async (req: Req) => {
    const who = auth.requireAdmin(req);
    const user = auth.user(req.params.id!);
    if (!user || user.id === who.userId) throw notFound();
    const a = parse(currentAndCode, req.body);
    await confirmPerson(who, a.current, req.ip);
    if (auth.twoStep.off(user.id)) tellPerson(user.id, 'two_step_off', user.email, t('Two-step sign-in was turned off'));
    return { ok: true };
  });

  // --- A new password for someone else --- // MEM-6, ACC-14
  /**
   * Whoever sets a password can sign in with it. So an owner may do that only for someone whose every workspace the
   * owner owns too. Otherwise inviting a person would be enough to take over their other workspaces. What is left is
   * the member's own private places (LOC-8): they are told each time, and two-step sign-in keeps the owner out.
   */
  const mayReset = (ownerId: string, userId: string) => {
    if (ownerId === userId || auth.info(userId)?.isAdmin) return false;
    const owner = ctxFor(db, ownerId);
    return db
      .select({ id: s.memberships.workspaceId })
      .from(s.memberships)
      .where(and(eq(s.memberships.userId, userId), isNull(s.memberships.removedAt)))
      .all()
      .every((m) => owner.roleIn(m.id, true) === 'owner');
  };
  const givePassword = async (who: SignedIn, userId: string, mustChange: boolean) => {
    const user = auth.user(userId)!;
    const temporary = temporaryPassword();
    await auth.setPassword(userId, temporary, mustChange);
    auth.endSessions(userId);
    auth.dropTokens(userId);
    const by = auth.user(who.userId)!.name;
    tellPerson(userId, 'password_set', user.email, t('{name} gave you a new password', { name: by }), by);
    return { password: temporary, email: user.email };
  };
  const newPasswordBody = z.object({ current: z.string().max(200).default(''), mustChange: z.boolean().default(true) });
  /** What only owners see about members. */
  app.get('/api/workspaces/:workspaceId/accounts', (req: Req) => {
    const who = auth.requireUser(req);
    const ctx = ctxFor(db, who.userId);
    ctx.need(req.params.workspaceId!, 'owner');
    const secured = auth.twoStep.everyone();
    return ctx
      .membersOf(req.params.workspaceId!)
      .map((m) => ({ userId: m.userId, twoStep: secured.has(m.userId), canReset: mayReset(who.userId, m.userId) }));
  });
  app.post('/api/workspaces/:workspaceId/members/:userId/password', async (req: Req) => {
    const who = auth.requireUser(req);
    const ctx = ctxFor(db, who.userId);
    ctx.need(req.params.workspaceId!, 'owner');
    const userId = req.params.userId!;
    if (!ctx.membersOf(req.params.workspaceId!).some((m) => m.userId === userId)) throw notFound();
    const a = parse(newPasswordBody, req.body);
    await confirmPerson(who, a.current, req.ip);
    if (!mayReset(who.userId, userId))
      throw new AppError('forbidden', t('They also belong to a workspace you don’t own, or run the server. Ask the server admin.'));
    return givePassword(who, userId, a.mustChange);
  });
  app.post('/api/admin/accounts/:id/password', async (req: Req) => {
    const who = auth.requireAdmin(req);
    if (req.params.id === who.userId || !auth.user(req.params.id!)) throw notFound();
    const a = parse(newPasswordBody, req.body);
    await confirmPerson(who, a.current, req.ip);
    return givePassword(who, req.params.id!, a.mustChange);
  });
  /** For someone signed in who forgot the current password. */ // ACC-4
  app.post('/api/me/reset-link', (req: Req) => {
    const who = auth.requireUser(req);
    if (!settings.emailOn) throw new AppError('unavailable', t('This server can’t send email. Ask the server admin for a one-time code.'));
    throttle.check('forgot', who.email, req.ip);
    throttle.fail('forgot', who.email, req.ip);
    sendReset(who.userId);
    return { ok: true };
  });

  // --- My account ---
  app.get('/api/me', (req: Req) => me(auth.requireUser(req).userId));
  app.patch('/api/me', (req: Req) => {
    const { userId } = auth.requireUser(req);
    const a = parse(
      z.object({
        name: personName.optional(),
        prefs: z
          .object({
            loans: z.boolean(),
            transfers: z.boolean(),
            invitations: z.boolean(),
            comments: z.boolean(),
            lastWorkspaceId: f.id.nullable(),
            aiConsent: z.string().max(200),
          })
          .partial()
          .optional(),
      }),
      req.body,
    );
    if (a.name) {
      db.update(s.user).set({ name: a.name, updatedAt: new Date() }).where(eq(s.user.id, userId)).run();
      db.update(s.profiles).set({ name: a.name }).where(eq(s.profiles.id, userId)).run();
    }
    if (a.prefs)
      db.update(s.accounts)
        .set({ prefs: { ...auth.info(userId)!.prefs, ...a.prefs } })
        .where(eq(s.accounts.userId, userId))
        .run();
    return me(userId);
  });
  app.post('/api/me/email', async (req: Req) => {
    const who = auth.requireUser(req);
    const a = parse(z.object({ email, current: password }), req.body);
    await confirmPassword(who, a.current, req.ip);
    if (a.email === who.email) return me(who.userId);
    const taken = () => new AppError('conflict', t('Another account already uses that email.'), { field: 'email' });
    if (auth.byEmail(a.email)) throw taken();
    auth.dropTokens(who.userId);
    db.update(s.user).set({ email: a.email, emailVerified: false, updatedAt: new Date() }).where(eq(s.user.id, who.userId)).run();
    tellPerson(who.userId, 'email_changed', who.email, t('Your email address was changed to {email}', { email: a.email }));
    sendVerification(who.userId);
    return me(who.userId);
  });
  app.post('/api/me/verify', (req: Req) => {
    sendVerification(auth.requireUser(req).userId);
    return { ok: true };
  });
  app.post('/api/auth/verify', (req: Req) => {
    const a = parse(z.object({ token: z.string().max(100) }), req.body);
    const row = auth.findToken(['verify'], a.token);
    const user = row && auth.user(row.userId);
    if (!row || !user || user.email !== row.data || !auth.useToken(row.id))
      throw invalid(t('This link was already used or has expired. Ask for a new one.'));
    db.update(s.user).set({ emailVerified: true }).where(eq(s.user.id, user.id)).run();
    return { ok: true };
  });
  // ACC-9
  app.get('/api/me/sessions', (req: Req) => {
    const who = auth.requireUser(req);
    return db
      .select()
      .from(s.session)
      .where(and(eq(s.session.userId, who.userId), gt(s.session.expiresAt, new Date())))
      .orderBy(desc(s.session.updatedAt))
      .all()
      .map((x) => ({
        id: x.id,
        device: x.userAgent ?? '',
        address: x.ipAddress ?? '',
        since: +x.createdAt,
        lastUsed: +x.updatedAt,
        current: x.id === who.sessionId,
      }));
  });
  app.delete('/api/me/sessions/:id', (req: Req) => {
    const who = auth.requireUser(req);
    const done = db
      .delete(s.session)
      .where(and(eq(s.session.id, req.params.id!), eq(s.session.userId, who.userId)))
      .run();
    if (!done.changes) throw notFound();
    return { ok: true };
  });
  /** Workspaces that would be left without an owner. */
  const soleOwnerOf = (userId: string) =>
    db
      .select({ id: s.workspaces.id, name: s.workspaces.name })
      .from(s.memberships)
      .innerJoin(s.workspaces, eq(s.workspaces.id, s.memberships.workspaceId))
      .where(
        and(
          eq(s.memberships.userId, userId),
          eq(s.memberships.role, 'owner'),
          isNull(s.memberships.removedAt),
          isNull(s.workspaces.deletedAt),
        ),
      )
      .all()
      .filter(
        (w) =>
          !db
            .select()
            .from(s.memberships)
            .where(
              and(
                eq(s.memberships.workspaceId, w.id),
                eq(s.memberships.role, 'owner'),
                isNull(s.memberships.removedAt),
                ne(s.memberships.userId, userId),
              ),
            )
            .get(),
      );
  // ACC-10
  app.delete('/api/me', async (req: Req, reply) => {
    const who = auth.requireUser(req);
    const a = parse(z.object({ current: password }), req.body);
    await confirmPassword(who, a.current, req.ip);
    const owned = soleOwnerOf(who.userId);
    if (owned.length)
      throw new AppError(
        'conflict',
        t('You are the only owner of {names}. Make someone else an owner, or delete it, first.', {
          names: owned.map((w) => w.name).join(', '),
        }),
        { workspaces: owned },
      );
    if (
      who.isAdmin &&
      !db
        .select()
        .from(s.accounts)
        .where(and(eq(s.accounts.isAdmin, true), eq(s.accounts.disabled, false), ne(s.accounts.userId, who.userId)))
        .get()
    )
      throw new AppError('conflict', t('You are the only server admin. Make someone else an admin first.'));
    db.transaction((tx) => {
      const now = Date.now();
      tx.update(s.memberships)
        .set({ removedAt: now })
        .where(and(eq(s.memberships.userId, who.userId), isNull(s.memberships.removedAt)))
        .run();
      // History keeps its entries, but no longer says who it was.
      tx.update(s.profiles)
        .set({ name: t('Former member') })
        .where(eq(s.profiles.id, who.userId))
        .run();
      tx.delete(s.notices).where(eq(s.notices.userId, who.userId)).run();
      tx.delete(s.oneTimeTokens).where(eq(s.oneTimeTokens.userId, who.userId)).run();
      tx.delete(s.accounts).where(eq(s.accounts.userId, who.userId)).run();
      tx.delete(s.user).where(eq(s.user.id, who.userId)).run();
    });
    void reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  // --- Invitations --- // MEM-1
  /** An invitation is worth no more than the person behind it: it opens only what they still own. */ // MEM-2
  const usable = (i: typeof s.invitations.$inferSelect | undefined) => {
    if (!i || i.usedAt || i.revokedAt || i.expiresAt <= Date.now()) return null;
    const inviter = ctxFor(db, i.createdBy);
    const grants = i.grants.filter((g) => inviter.roleIn(g.workspaceId) === 'owner');
    return grants.length && !auth.info(i.createdBy)?.disabled ? { ...i, grants } : null;
  };
  /** Goes only into the email, so whoever brings it back has read that mailbox. The person who invited never sees it. */
  const mailProof = (token: string) => d.keys.hashToken(`mailed:${token}`).slice(0, 32);
  const names = (grants: s.Grant[]) =>
    grants.flatMap((g) => {
      const w = db
        .select()
        .from(s.workspaces)
        .where(and(eq(s.workspaces.id, g.workspaceId), isNull(s.workspaces.deletedAt)))
        .get();
      return w ? [{ ...g, name: w.name }] : [];
    });
  const byToken = (token: string) =>
    usable(
      db
        .select()
        .from(s.invitations)
        .where(eq(s.invitations.tokenHash, d.keys.hashToken(token.split('.')[0]!)))
        .get(),
    );
  const gone = () => new AppError('not_found', t('This invitation was already used, taken back or has expired. Ask for a new one.'));

  app.post('/api/workspaces/:workspaceId/invitations', (req: Req) => {
    const who = auth.requireUser(req);
    const a = parse(
      z.object({
        email: z.union([email, z.literal('')]).default(''),
        grants: z
          .array(z.object({ workspaceId: f.id, role: f.role }))
          .min(1)
          .max(20),
      }),
      req.body,
    );
    const ctx = ctxFor(db, who.userId, newId());
    ctx.need(req.params.workspaceId!, 'owner');
    for (const g of a.grants) ctx.need(g.workspaceId, 'owner');
    const token = newToken();
    const id = newId();
    const emailed = !!a.email && settings.emailOn;
    const now = Date.now();
    db.insert(s.invitations)
      .values({
        id,
        tokenHash: d.keys.hashToken(token),
        email: a.email,
        emailed,
        grants: a.grants,
        createdBy: who.userId,
        createdAt: now,
        expiresAt: now + LIMITS.inviteDays * DAY,
      })
      .run();
    const url = settings.link(`/join#${token}`);
    const inviter = auth.user(who.userId)!.name;
    const list = names(a.grants);
    const existing = a.email ? auth.byEmail(a.email) : undefined;
    // Anyone can type any address into their account, so only a confirmed one counts.
    if (existing?.emailVerified)
      ctx.notify(
        existing.id,
        { type: 'invited', data: { fromName: inviter, workspace: list.map((g) => g.name).join(', '), invitationId: id } },
        'invited',
      );
    if (emailed)
      mail(
        a.email,
        t('{name} invited you', { name: inviter }),
        [
          t('{name} invited you to {places}.', { name: inviter, places: list.map((g) => `${g.name} (${roleWord(g.role)})`).join(', ') }),
          t('The link works once, for {n} days.', { n: LIMITS.inviteDays }),
        ],
        { text: t('Join'), url: `${url}.${mailProof(token)}` },
      );
    // The link is shown once, to be shared by hand. Only a hash of it is kept.
    return { id, link: url, token, emailed };
  });
  app.get('/api/workspaces/:workspaceId/invitations', (req: Req) => {
    const who = auth.requireUser(req);
    ctxFor(db, who.userId).need(req.params.workspaceId!, 'owner');
    return db
      .select()
      .from(s.invitations)
      .where(and(isNull(s.invitations.usedAt), isNull(s.invitations.revokedAt), gt(s.invitations.expiresAt, Date.now())))
      .all()
      .flatMap((row) => {
        const i = usable(row);
        const g = i?.grants.find((x) => x.workspaceId === req.params.workspaceId);
        return i && g ? [{ id: i.id, email: i.email, role: g.role, expiresAt: i.expiresAt }] : [];
      });
  });
  app.delete('/api/invitations/:id', (req: Req) => {
    const who = auth.requireUser(req);
    const i = db.select().from(s.invitations).where(eq(s.invitations.id, req.params.id!)).get();
    if (!i) throw notFound();
    // Any owner of any workspace it opens may take it back.
    const ctx = ctxFor(db, who.userId);
    if (!i.grants.some((g) => ctx.roleIn(g.workspaceId) === 'owner')) throw notFound();
    db.update(s.invitations).set({ revokedAt: Date.now() }).where(eq(s.invitations.id, i.id)).run();
    return { ok: true };
  });
  app.post('/api/invitations/look', (req: Req) => {
    const { token } = parse(z.object({ token: z.string().max(100) }), req.body);
    throttle.check('invite', '', req.ip);
    const i = byToken(token);
    if (!i) {
      throttle.fail('invite', '', req.ip);
      throw gone();
    }
    return {
      email: i.email,
      from: db.select().from(s.profiles).where(eq(s.profiles.id, i.createdBy)).get()?.name ?? t('Someone'),
      workspaces: names(i.grants),
      hasAccount: !!i.email && i.emailed && !!auth.byEmail(i.email),
    };
  });
  const join = (i: typeof s.invitations.$inferSelect, userId: string) => {
    const claimed = db
      .update(s.invitations)
      .set({ usedAt: Date.now(), usedBy: userId })
      .where(and(eq(s.invitations.id, i.id), isNull(s.invitations.usedAt), isNull(s.invitations.revokedAt)))
      .run();
    if (claimed.changes !== 1) throw gone();
    const ctx = ctxFor(db, userId, `join.${i.id}`);
    for (const g of names(i.grants)) {
      if (ctx.roleIn(g.workspaceId)) continue;
      addMember(ctx, g.workspaceId, userId, g.role);
      ctx.log(
        {
          workspaceId: g.workspaceId,
          type: 'member_added',
          data: { person: db.select().from(s.profiles).where(eq(s.profiles.id, userId)).get()?.name, role: g.role },
        },
        `joined.${g.workspaceId}`,
      );
    }
    return names(i.grants)[0]?.workspaceId ?? null;
  };
  /** Someone new makes an account; someone signed in just joins. */ // ACC-1
  app.post('/api/invitations/accept', async (req: Req, reply) => {
    const a = parse(
      z.object({
        token: z.string().max(100).optional(),
        id: f.id.optional(),
        account: z.object({ name: personName, email, password }).optional(),
      }),
      req.body,
    );
    const who = auth.maybeUser(req);
    if (a.id) {
      // From the message inside the app, which only the invited account can see.
      const user = auth.requireUser(req);
      const i = usable(db.select().from(s.invitations).where(eq(s.invitations.id, a.id)).get());
      if (!i || cleanEmail(i.email) !== user.email || !auth.user(user.userId)!.emailVerified) throw gone();
      return { workspaceId: db.transaction(() => join(i, user.userId)) };
    }
    const i = byToken(a.token ?? '');
    if (!i) throw gone();
    if (!a.account) {
      const user = who ?? auth.requireUser(req);
      return { workspaceId: db.transaction(() => join(i, user.userId)) };
    }
    const address = i.email || a.account.email;
    await checkPassword(a.account.password, [a.account.name, address.split('@')[0]!], d.leaked);
    const [token, proof] = (a.token ?? '').split('.');
    const proven = i.emailed && !!i.email && proof === mailProof(token!);
    let workspaceId: string | null = null;
    // Joining is part of making the account, so one link can never make two accounts.
    const id = await auth.createAccount({ ...a.account, email: address, emailVerified: proven }, (userId) => {
      workspaceId = join(i, userId);
      return { isAdmin: false };
    });
    sendVerification(id);
    return { ...(await signedIn(req, reply, id)), workspaceId };
  });

  familyRoutes(app, d, {
    letIn,
    confirm: confirmPerson,
    join,
    invited: (address) =>
      db
        .select()
        .from(s.invitations)
        .where(eq(s.invitations.email, address))
        .all()
        .filter((i) => usable(i)),
  });
}

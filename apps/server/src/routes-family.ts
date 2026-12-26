import { createHash, timingSafeEqual } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply } from 'fastify';
import * as oidc from 'openid-client';
import { z } from 'zod';
import { AppError, isLocalAddress, t } from '@wims/core';
import { cleanEmail, newId } from './auth';
import type { Deps, Req } from './deps';
import { parse } from './parse';
import * as s from './schema';

const COOKIE = 'home_family';
const PATH = '/api/auth/family';
/** Where the phone app takes over again. The scheme is in `app.config.ts`. */
const APP = 'homeitems://family';
type Started = { state: string; nonce: string; verifier: string; back: string; app: string; until: number };
export type FamilyHelp = {
  signedIn: (req: Req, reply: FastifyReply, userId: string) => Promise<unknown>;
  /** Invitations that were made for this address and still work. */
  invited: (email: string) => (typeof s.invitations.$inferSelect)[];
  join: (i: typeof s.invitations.$inferSelect, userId: string) => unknown;
};
const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** Signing in through the family's own OpenID Connect server. */ // ACC-11
export function familyRoutes(app: FastifyInstance, d: Deps, help: FamilyHelp) {
  const { db, auth, settings, throttle, keys } = d;
  const connect = async () => {
    const { issuer, clientId } = settings.get('oidc');
    const secret = settings.secret('oidc');
    // Without HTTPS only on this same machine, for development and tests.
    const execute = isLocalAddress(issuer) ? [oidc.allowInsecureRequests] : [];
    const found = await oidc.discovery(new URL(issuer), clientId, undefined, oidc.None(), { execute, timeout: 10 });
    const ways = found.serverMetadata().token_endpoint_auth_methods_supported;
    const prove = !secret
      ? oidc.None()
      : !ways || ways.includes('client_secret_basic')
        ? oidc.ClientSecretBasic(secret)
        : oidc.ClientSecretPost(secret);
    const config = new oidc.Configuration(found.serverMetadata(), clientId, undefined, prove);
    config.timeout = 10;
    for (const f of execute) f(config);
    return config;
  };
  /** The address this browser is using, if it is one of ours. A made-up host name is never sent on. */
  const here = (req: Req) => {
    const a = settings.get('addresses');
    const known = [a.public, a.home].filter(Boolean);
    const used = `${req.protocol}://${req.host}`;
    return known.length && !known.includes(used) ? known[0]! : used;
  };
  const finish = (reply: FastifyReply, forApp: boolean, name: string, value: string) =>
    reply.redirect(`${forApp ? APP : '/'}?${name}=${encodeURIComponent(value)}`);

  app.get(PATH, async (req: Req, reply) => {
    // The phone sends a fingerprint of a secret that only it knows, and shows the secret when it collects its session.
    const forApp = /^[0-9a-f]{64}$/.test(req.query.app ?? '') ? req.query.app! : '';
    if (!settings.get('oidc').issuer) return finish(reply, !!forApp, 'signin-error', 'failed');
    try {
      const config = await connect();
      const start: Started = {
        state: oidc.randomState(),
        nonce: oidc.randomNonce(),
        verifier: oidc.randomPKCECodeVerifier(),
        back: `${here(req)}${PATH}/done`,
        app: forApp,
        until: Date.now() + 10 * 60_000,
      };
      const to = oidc.buildAuthorizationUrl(config, {
        redirect_uri: start.back,
        scope: 'openid email profile',
        state: start.state,
        nonce: start.nonce,
        code_challenge: await oidc.calculatePKCECodeChallenge(start.verifier),
        code_challenge_method: 'S256',
      });
      void reply.setCookie(COOKIE, keys.encrypt(JSON.stringify(start)), {
        path: PATH,
        httpOnly: true,
        sameSite: 'lax',
        secure: req.protocol === 'https',
        maxAge: 600,
      });
      return await reply.redirect(to.href);
    } catch (e) {
      req.log.warn({ reason: (e as Error).message }, 'family sign-in could not start');
      return finish(reply, !!forApp, 'signin-error', 'failed');
    }
  });

  app.get(`${PATH}/done`, async (req: Req, reply) => {
    let start: Started | null = null;
    try {
      start = JSON.parse(keys.decrypt(req.cookies[COOKIE] ?? '')) as Started;
    } catch {
      // Missing or changed. Handled below.
    }
    void reply.clearCookie(COOKIE, { path: PATH });
    const refuse = (why: 'failed' | 'no-account' | 'unverified' | 'disabled') => finish(reply, !!start?.app, 'signin-error', why);
    if (!start || start.until < Date.now()) return refuse('failed');
    let claims: { sub: string; email?: unknown; email_verified?: unknown; name?: unknown };
    try {
      const config = await connect();
      const url = new URL(start.back);
      url.search = new URL(req.url, start.back).search;
      const tokens = await oidc.authorizationCodeGrant(config, url, {
        pkceCodeVerifier: start.verifier,
        expectedState: start.state,
        expectedNonce: start.nonce,
        idTokenExpected: true,
      });
      claims = tokens.claims()!;
      // Many servers give the email address only when asked separately.
      if (!claims.email && config.serverMetadata().userinfo_endpoint)
        claims = { ...claims, ...(await oidc.fetchUserInfo(config, tokens.access_token, claims.sub)) };
    } catch (e) {
      req.log.warn({ reason: (e as Error).message }, 'family sign-in failed');
      return refuse('failed');
    }
    const who = await findPerson(claims);
    if (typeof who === 'string') return refuse(who);
    if (start.app) return finish(reply, true, 'code', auth.makeToken('family', who.id, 2, start.app));
    await help.signedIn(req, reply, who.id);
    return reply.redirect('/');
  });

  /** The phone swaps its one-time code for a session. */
  app.post(`${PATH}/token`, async (req: Req, reply) => {
    const a = parse(z.object({ code: z.string().max(100), verifier: z.string().min(32).max(200) }), req.body);
    throttle.check('family', '', req.ip);
    const row = auth.findToken(['family'], a.code);
    const mark = createHash('sha256').update(a.verifier).digest('hex');
    if (!row || !same(row.data, mark) || !auth.useToken(row.id)) {
      throttle.fail('family', '', req.ip);
      throw new AppError('unauthorized', t('The family sign-in didn’t work. Please try again.'));
    }
    return help.signedIn(req, reply, row.userId);
  });

  async function findPerson(c: {
    sub: string;
    email?: unknown;
    email_verified?: unknown;
    name?: unknown;
  }): Promise<{ id: string } | 'no-account' | 'unverified' | 'disabled'> {
    const providerId = `family:${settings.get('oidc').issuer}`.slice(0, 320);
    const link = (userId: string) => {
      const now = new Date();
      db.insert(s.account).values({ id: newId(), userId, accountId: c.sub, providerId, createdAt: now, updatedAt: now }).run();
    };
    const linked = db
      .select()
      .from(s.account)
      .where(and(eq(s.account.providerId, providerId), eq(s.account.accountId, c.sub)))
      .get();
    let id = linked?.userId;
    if (!id) {
      const email = typeof c.email === 'string' ? cleanEmail(c.email) : '';
      if (!email) return 'no-account';
      const known = auth.byEmail(email);
      const invites = known ? [] : help.invited(email);
      if (!known && !invites.length) return 'no-account';
      // Otherwise anyone who can type an address there could open someone else's account here.
      if (c.email_verified !== true) return 'unverified';
      // With open sign-up, a stranger could have made that account first and still know its password.
      if (known && !known.emailVerified && settings.get('signupOpen')) return 'unverified';
      if (known) {
        id = known.id;
        link(id);
      } else {
        const name = (typeof c.name === 'string' && c.name.trim().slice(0, 80)) || email.split('@')[0]!;
        id = await auth.createAccount({ name, email, password: null, emailVerified: true }, (userId) => {
          for (const i of invites) help.join(i, userId);
          return { isAdmin: false };
        });
        link(id);
      }
    }
    return auth.info(id)?.disabled ? 'disabled' : { id };
  }
}

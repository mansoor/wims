import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer, type Server as Http } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { codeAt, stepNow } from '../src/two-step';
import { household, PASSWORD, type Client, type Server } from './server';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
type Person = { sub: string; email?: string; email_verified?: boolean; name?: string };

/** Plays a family's own sign-in server. It checks what a real one would check. */
class Issuer {
  who: Person = { sub: 'nobody' };
  /** What a dishonest or broken one would change in its answer. */
  bend: Record<string, unknown> = {};
  private codes = new Map<string, { nonce: string; challenge: string; back: string }>();
  private http!: Http;
  async start() {
    this.http = createServer((req, res) => {
      const url = new URL(req.url!, this.url);
      const send = (v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
      if (url.pathname === '/.well-known/openid-configuration')
        return void send({
          issuer: this.url,
          authorization_endpoint: `${this.url}/authorize`,
          token_endpoint: `${this.url}/token`,
          jwks_uri: `${this.url}/keys`,
          response_types_supported: ['code'],
          subject_types_supported: ['public'],
          id_token_signing_alg_values_supported: ['RS256'],
        });
      if (url.pathname === '/keys')
        return void send({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'one', alg: 'RS256', use: 'sig' }] });
      let text = '';
      req.on('data', (d: Buffer) => (text += d.toString()));
      req.on('end', () => {
        const body = new URLSearchParams(text);
        const code = this.codes.get(body.get('code') ?? '');
        this.codes.delete(body.get('code') ?? '');
        const proof = createHash('sha256')
          .update(body.get('code_verifier') ?? '')
          .digest('base64url');
        // The standard form-encodes both halves (RFC 6749, 2.3.1).
        const client = decodeURIComponent(Buffer.from(req.headers.authorization?.split(' ')[1] ?? '', 'base64').toString());
        if (!code || proof !== code.challenge || client !== 'home:family-secret' || body.get('redirect_uri') !== code.back)
          return send({ error: 'invalid_grant' }, 400);
        const now = Math.floor(Date.now() / 1000);
        const head = b64({ alg: 'RS256', kid: 'one' });
        const claims = b64({ iss: this.url, aud: 'home', iat: now, exp: now + 60, nonce: code.nonce, ...this.who, ...this.bend });
        const mark = createSign('RSA-SHA256').update(`${head}.${claims}`).sign(privateKey, 'base64url');
        send({ access_token: 'x', token_type: 'Bearer', id_token: `${head}.${claims}.${mark}` });
      });
    });
    await new Promise<void>((done) => this.http.listen(0, '127.0.0.1', done));
    return this;
  }
  get url() {
    return `http://127.0.0.1:${(this.http.address() as AddressInfo).port}`;
  }
  /** The person signs in there, and is sent back. */
  approve(address: string) {
    const q = new URL(address).searchParams;
    const code = randomBytes(8).toString('hex');
    this.codes.set(code, { nonce: q.get('nonce')!, challenge: q.get('code_challenge')!, back: q.get('redirect_uri')! });
    return `/api/auth/family/done?code=${code}&state=${q.get('state')!}`;
  }
  stop = () => new Promise((done) => (this.http.closeAllConnections(), this.http.close(done)));
}

let server: Server;
let maya: Client;
let house: string;
let issuer: Issuer;
let sam: Client;
beforeAll(async () => {
  issuer = await new Issuer().start();
  const h = await household();
  ({ server, maya, house } = h);
  sam = await h.invite('Sam', 'member');
  await maya.ok(
    maya.patch('/api/admin/settings', {
      addresses: { home: 'https://home.example.test', public: 'https://wims.example.test' },
      oidc: { issuer: issuer.url, clientId: 'home', label: 'Our family' },
      secrets: { oidc: 'family-secret' },
    }),
  );
});
afterAll(async () => {
  await server.stop();
  await issuer.stop();
});
beforeEach(() => (issuer.bend = {}));

const FROM = { host: 'home.example.test', 'x-forwarded-proto': 'https' };
/** A browser goes there and back. Gives where it ends, and with which session. */
async function visit(who: Person, o: { app?: string; host?: string; keepCookie?: boolean } = {}) {
  issuer.who = who;
  const c = server.client('127.0.0.1');
  const headers = { ...FROM, host: o.host ?? FROM.host };
  const out = await c.send('GET', `/api/auth/family${o.app ? `?app=${o.app}` : ''}`, undefined, headers);
  const to = out.raw.headers.location as string;
  const cookie = out.raw.cookies.find((x) => x.name === 'home_family');
  const back = await c.send('GET', issuer.approve(to), undefined, {
    ...headers,
    ...(o.keepCookie === false ? {} : { cookie: `home_family=${cookie!.value}` }),
  });
  return { to: new URL(to), cookie: cookie!, end: back.raw.headers.location as string, c };
}

describe('ACC-11 the family’s own sign-in server', () => {
  it('never opens an account whose own address was not confirmed, until its owner connects it', async () => {
    const claims = { sub: 'sam-1', email: 'sam@example.test', email_verified: true };
    const before = await visit(claims);
    expect([before.end, before.c.cookie]).toEqual(['/?signin-error=not-connected', '']);
    const c = server.client('127.0.0.1');
    await c.ok(c.signIn('sam@example.test'));
    expect((await c.post('/api/me/family', { current: 'not my password' })).code).toBe('invalid');
    const connect = async (who: Client, sub: string, back = who) => {
      issuer.who = { sub };
      const out = await who.send('POST', '/api/me/family', { current: PASSWORD }, FROM);
      const mark = out.raw.cookies.find((x) => x.name === 'home_family')!.value;
      const r = await back.send('GET', issuer.approve(out.body.url), undefined, { ...FROM, cookie: `${back.cookie}; home_family=${mark}` });
      return r.raw.headers.location;
    };
    // Someone else's browser can't finish it.
    expect(await connect(c, 'eve-1', maya)).toBe('/account?family=failed');
    expect((await c.get('/api/me')).body.family).toEqual({ label: 'Our family', connected: false });
    expect(await connect(c, 'sam-1')).toBe('/account?family=connected');
    expect((await c.get('/api/me')).body.family.connected).toBe(true);
    expect(await connect(maya, 'sam-1')).toBe('/account?family=taken');
    expect((await visit(claims)).end).toBe('/');
  });
  it('signs in the person with that confirmed address, and remembers them when the address changes', async () => {
    server.db.$client.prepare('UPDATE user SET email_verified = 1 WHERE email = ?').run('sam@example.test');
    server.db.$client.prepare(`DELETE FROM account WHERE provider_id LIKE 'family:%'`).run();
    const r = await visit({ sub: 'sam-1', email: 'Sam@example.test', email_verified: true });
    expect(r.end).toBe('/');
    expect(r.to.searchParams.get('redirect_uri')).toBe('https://home.example.test/api/auth/family/done');
    expect(r.cookie).toMatchObject({ httpOnly: true, sameSite: 'Lax', secure: true });
    expect(r.cookie.value).not.toContain(r.to.searchParams.get('state')!);
    expect((await r.c.get('/api/me')).body.id).toBe(sam.me!.id);
    const later = await visit({ sub: 'sam-1', email: 'sam.new@example.test', email_verified: true });
    expect((await later.c.get('/api/me')).body.id).toBe(sam.me!.id);
  });
  it('ACC-13 asks for the code from the authenticator app too, in a browser and on a phone', async () => {
    const me = server.client('127.0.0.1');
    await me.ok(me.signIn('sam@example.test'));
    const { secret } = await me.ok(me.post('/api/me/two-step/start', { current: PASSWORD }));
    await me.ok(me.post('/api/me/two-step/confirm', { code: codeAt(secret, stepNow()) }));
    const again = () => server.db.$client.prepare('UPDATE two_step SET last_step = 0').run();
    again();
    const r = await visit({ sub: 'sam-1' });
    expect([r.end.startsWith('/#second='), r.c.cookie]).toEqual([true, '']);
    await r.c.ok(r.c.post('/api/auth/second', { ticket: r.end.split('=')[1], code: codeAt(secret, stepNow()) }));
    expect((await r.c.get('/api/me')).body.id).toBe(sam.me!.id);
    again();
    const verifier = randomBytes(32).toString('hex');
    const phone = await visit({ sub: 'sam-1' }, { app: createHash('sha256').update(verifier).digest('hex') });
    const code = new URLSearchParams(phone.end.split('?')[1]).get('code');
    const swap = await phone.c.post('/api/auth/family/token', { code, verifier }, { 'x-client': 'app' });
    expect([swap.code, swap.body.token]).toEqual(['second_step', undefined]);
    server.db.$client.prepare('DELETE FROM two_step').run();
  });
  it('uses a known address for the way back, whatever name the browser claims', async () => {
    const r = await visit({ sub: 'sam-1' }, { host: 'evil.example.test' });
    expect(r.to.searchParams.get('redirect_uri')).toBe('https://wims.example.test/api/auth/family/done');
  });
  it('lets nobody in without an account or invitation, or with an address that isn’t confirmed', async () => {
    const stranger = await visit({ sub: 'x', email: 'stranger@example.test', email_verified: true });
    expect(stranger.end).toBe('/?signin-error=no-account');
    expect(stranger.c.cookie).toBe('');
    const claims = await visit({ sub: 'y', email: 'maya@example.test', email_verified: false });
    expect(claims.end).toBe('/?signin-error=unverified');
    expect((await visit({ sub: 'z', email: 'maya@example.test' })).end).toBe('/?signin-error=unverified');
    expect((await visit({ sub: 'none' })).end).toBe('/?signin-error=no-account');
  });
  it('refuses answers that were changed, meant for another app, or belong to another browser', async () => {
    const me = { sub: 'sam-1' };
    for (const bend of [{ nonce: 'other' }, { aud: 'another-app' }, { iss: 'https://evil.example.test' }, { exp: 1000 }]) {
      issuer.bend = bend;
      expect((await visit(me)).end, JSON.stringify(bend)).toBe('/?signin-error=failed');
    }
    issuer.bend = {};
    expect((await visit(me, { keepCookie: false })).end).toBe('/?signin-error=failed');
  });
  it('makes an account for someone who was invited, and they can set a password later', async () => {
    await maya.ok(
      maya.post(`/api/workspaces/${house}/invitations`, {
        email: 'leena@example.test',
        grants: [{ workspaceId: house, role: 'viewer' }],
      }),
    );
    const r = await visit({ sub: 'leena', email: 'leena@example.test', email_verified: true, name: 'Aunt Leena' });
    expect(r.end).toBe('/');
    expect((await r.c.get('/api/me')).body).toMatchObject({ name: 'Aunt Leena', hasPassword: false, isAdmin: false });
    expect((await r.c.get('/api/workspaces')).body.workspaces).toMatchObject([{ id: house, role: 'viewer' }]);
    expect((await r.c.del('/api/me', { current: PASSWORD })).message).toMatch(/no password here yet/);
    expect((await r.c.post('/api/me/password', { password: 'green-kettle-sings-4' })).code).toBe('ok');
    expect((await server.client().signIn('leena@example.test', 'green-kettle-sings-4')).code).toBe('ok');
    // From now on the old one is needed.
    expect((await r.c.post('/api/me/password', { password: 'other-kettle-sings-5' })).code).toBe('invalid');
  });
  it('gives a phone a code that works once, and only with the phone’s own secret', async () => {
    const verifier = randomBytes(32).toString('hex');
    const app = createHash('sha256').update(verifier).digest('hex');
    const code = async () => {
      const { end, c } = await visit({ sub: 'sam-1' }, { app });
      expect(end).toMatch(/^homeitems:\/\/family\?code=/);
      expect(c.cookie).toBe('');
      return new URL(end).searchParams.get('code')!;
    };
    const swap = (body: object) => server.client().post('/api/auth/family/token', body, { 'x-client': 'app' });
    const one = await code();
    expect((await swap({ code: one, verifier: randomBytes(32).toString('hex') })).code).toBe('unauthorized');
    const r = await swap({ code: one, verifier });
    expect(r.body).toMatchObject({ me: { id: sam.me!.id } });
    expect(r.body.token).toBeTruthy();
    expect((await swap({ code: one, verifier })).code).toBe('unauthorized');
    expect((await visit({ sub: 'who' }, { app })).end).toBe('homeitems://family?signin-error=no-account');
  });
  it('refuses an account that was turned off', async () => {
    await maya.ok(maya.patch(`/api/admin/accounts/${sam.me!.id}`, { disabled: true }));
    expect((await visit({ sub: 'sam-1' })).end).toBe('/?signin-error=disabled');
    await maya.ok(maya.patch(`/api/admin/accounts/${sam.me!.id}`, { disabled: false }));
  });
  it('only accepts an issuer with HTTPS, and explains when it can’t be reached', async () => {
    const save = (address: string) => maya.patch('/api/admin/settings', { oidc: { issuer: address, clientId: 'home', label: '' } });
    expect((await save('http://auth.example.test')).message).toMatch(/https/);
    await maya.ok(save('http://127.0.0.1:9'));
    const r = await server.client().send('GET', '/api/auth/family', undefined, FROM);
    expect(r.raw.headers.location).toBe('/?signin-error=failed');
  });
});

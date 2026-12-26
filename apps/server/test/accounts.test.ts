import net from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { household, newId, PASSWORD, startServer, type Client, type Server } from './server';

const NEW = 'green-kettle-sings-4';
const servers: Server[] = [];
const home = async (o?: Parameters<typeof household>[0]) => {
  const h = await household(o);
  servers.push(h.server);
  return h;
};
afterAll(async () => {
  for (const s of servers) await s.stop();
});
const tokenIn = (url: string) => url.split('#')[1]!;

describe('setup', () => {
  it('SRV-2 AT-12 a fresh server asks for its first account, then setup closes for good', async () => {
    const server = await startServer();
    servers.push(server);
    const c = server.client();
    expect((await c.get('/api/state')).body).toMatchObject({ setupDone: false, signupOpen: false });
    const house = await c.setup();
    expect(house).toBeTruthy();
    expect((await c.get('/api/me')).body).toMatchObject({ isAdmin: true, email: 'maya@example.test' });
    expect((await c.get('/api/state')).body.setupDone).toBe(true);
    const again = await server.client().post('/api/setup', { name: 'X', email: 'x@example.test', password: PASSWORD });
    expect(again.code).toBe('forbidden');
  });
  it('SRV-2 two people setting up at the same moment leaves one admin', async () => {
    const server = await startServer();
    servers.push(server);
    const all = await Promise.all(
      ['a', 'b', 'c'].map((x) => server.client().post('/api/setup', { name: x, email: `${x}@example.test`, password: PASSWORD })),
    );
    expect(all.filter((r) => r.status === 200)).toHaveLength(1);
  });
});

describe('invitations and accounts', () => {
  let h: Awaited<ReturnType<typeof household>>;
  let sam: Client;
  beforeAll(async () => {
    h = await home();
    sam = await h.invite('Sam', 'member');
  });
  it('SRV-4 sign-up is closed until the admin opens it', async () => {
    const body = { name: 'Zoe', email: 'zoe@example.test', password: PASSWORD };
    expect((await h.server.client().post('/api/auth/sign-up', body)).code).toBe('forbidden');
    await h.maya.ok(h.maya.patch('/api/admin/settings', { signupOpen: true }));
    expect((await h.server.client('10.9.0.1').post('/api/auth/sign-up', body)).code).toBe('ok');
    await h.maya.ok(h.maya.patch('/api/admin/settings', { signupOpen: false }));
  });
  it('ACC-1 MEM-1 an invitation works once, for its workspaces and roles', async () => {
    const w2 = newId('ws');
    await h.maya.ok(h.maya.post('/api/workspaces', { id: w2, name: 'Vacation home', type: 'vacation_home' }));
    const { token, link } = await h.maya.ok(
      h.maya.post(`/api/workspaces/${h.house}/invitations`, {
        grants: [
          { workspaceId: h.house, role: 'viewer' },
          { workspaceId: w2, role: 'member' },
        ],
      }),
    );
    expect(link).toContain('/join#');
    const priya = h.server.client('10.0.0.8');
    expect((await priya.post('/api/invitations/look', { token })).body).toMatchObject({
      from: 'Maya',
      workspaces: [{ role: 'viewer' }, { role: 'member', name: 'Vacation home' }],
    });
    await priya.ok(
      priya.post('/api/invitations/accept', { token, account: { name: 'Priya', email: 'priya@example.test', password: PASSWORD } }),
    );
    const spaces = (await priya.get('/api/workspaces')).body.workspaces as { name: string; role: string }[];
    expect(spaces.map((w) => [w.name, w.role]).sort()).toEqual([
      ['Primary house', 'viewer'],
      ['Vacation home', 'member'],
    ]);
    expect(
      (
        await h.server
          .client()
          .post('/api/invitations/accept', { token, account: { name: 'Eve', email: 'eve@example.test', password: PASSWORD } })
      ).code,
    ).toBe('not_found');
    expect(h.server.deps.auth.byEmail('eve@example.test')).toBeUndefined();
  });
  it('MEM-1 expires after 7 days, can be taken back, and only owners may invite', async () => {
    const make = () =>
      h.maya.ok(h.maya.post(`/api/workspaces/${h.house}/invitations`, { grants: [{ workspaceId: h.house, role: 'member' }] }));
    const a = await make();
    h.server.db.$client.prepare('UPDATE invitations SET expires_at = ? WHERE id = ?').run(Date.now() - 1, a.id);
    expect((await sam.post('/api/invitations/look', { token: a.token })).code).toBe('not_found');
    const row = h.server.db.$client.prepare('SELECT expires_at - created_at AS d FROM invitations WHERE id = ?').get((await make()).id) as {
      d: number;
    };
    expect(row.d).toBe(7 * 86_400_000);
    const b = await make();
    expect((await h.maya.get(`/api/workspaces/${h.house}/invitations`)).body.length).toBeGreaterThan(0);
    expect((await sam.del(`/api/invitations/${b.id}`)).code).toBe('not_found');
    await h.maya.ok(h.maya.del(`/api/invitations/${b.id}`));
    expect((await sam.post('/api/invitations/look', { token: b.token })).code).toBe('not_found');
    expect((await sam.post(`/api/workspaces/${h.house}/invitations`, { grants: [{ workspaceId: h.house, role: 'owner' }] })).code).toBe(
      'forbidden',
    );
  });
  it('MEM-1 an owner cannot invite into a workspace they do not own', async () => {
    const other = newId('ws');
    await sam.ok(sam.post('/api/workspaces', { id: other, name: 'Office', type: 'office' }));
    expect((await h.maya.post(`/api/workspaces/${h.house}/invitations`, { grants: [{ workspaceId: other, role: 'owner' }] })).code).toBe(
      'not_found',
    );
  });
  it('MEM-5 an invitation for someone with an account also appears in their app', async () => {
    // Only an address that was confirmed counts, because anyone can type any address into their account.
    h.server.db.$client.prepare('UPDATE user SET email_verified = 1 WHERE email = ?').run('sam@example.test');
    const w = newId('ws');
    await h.maya.ok(h.maya.post('/api/workspaces', { id: w, name: 'Storage', type: 'storage_unit' }));
    await h.maya.ok(
      h.maya.post(`/api/workspaces/${w}/invitations`, { email: 'SAM@example.test', grants: [{ workspaceId: w, role: 'member' }] }),
    );
    const notice = ((await sam.get('/api/notices')).body as { type: string; data: { invitationId: string; workspace: string } }[]).find(
      (x) => x.type === 'invited',
    )!;
    expect(notice.data.workspace).toBe('Storage');
    const kim = await h.invite('Kim', 'viewer');
    expect((await kim.post('/api/invitations/accept', { id: notice.data.invitationId })).code).toBe('not_found');
    expect((await sam.post('/api/invitations/accept', { id: notice.data.invitationId })).body.workspaceId).toBe(w);
  });
  it('MEM-2 a removed member is locked out at once', async () => {
    const lee = await h.invite('Lee', 'member');
    expect((await lee.get(`/api/workspaces/${h.house}/places`)).status).toBe(200);
    await h.maya.ok(h.maya.del(`/api/workspaces/${h.house}/members/${lee.me!.id}`));
    expect((await lee.get(`/api/workspaces/${h.house}/places`)).status).toBe(404);
  });
  it('ACC-2 refuses short, common and leaked passwords', async () => {
    const s = await startServer({ leaked: async (p) => p === 'was-in-a-leak-2024' });
    servers.push(s);
    const tryIt = (password: string) => s.client().post('/api/setup', { name: 'Maya', email: 'maya@example.test', password });
    for (const p of [
      'short',
      'elevenchars',
      'password1234',
      'P@ssw0rd2024!!',
      'aaaaaaaaaaaaaa',
      '123456789012',
      'abcabcabcabc',
      'qwertyuiop12',
      'welcomehome1',
      'was-in-a-leak-2024',
    ])
      expect([p, (await tryIt(p)).code]).toEqual([p, 'invalid']);
    expect((await tryIt(NEW)).code).toBe('ok');
  });
  it('ACC-9 shows signed-in devices and signs one out', async () => {
    const phone = h.server.client('10.0.0.50');
    const r = await phone.post(
      '/api/auth/sign-in',
      { email: 'sam@example.test', password: PASSWORD },
      { 'x-client': 'app', 'x-device': encodeURIComponent('Sam’s iPhone') },
    );
    expect(r.body.token).toBeTruthy();
    expect(r.raw.headers['set-cookie']).toBeUndefined();
    const bearer = { authorization: `Bearer ${r.body.token}` };
    expect((await phone.send('GET', '/api/me', undefined, bearer)).status).toBe(200);
    const list = (await sam.get('/api/me/sessions')).body as { id: string; device: string; current: boolean }[];
    const it = list.find((x) => x.device === 'Sam’s iPhone')!;
    expect(list.filter((x) => x.current)).toHaveLength(1);
    expect((await h.maya.del(`/api/me/sessions/${it.id}`)).status).toBe(404);
    await sam.ok(sam.del(`/api/me/sessions/${it.id}`));
    expect((await phone.send('GET', '/api/me', undefined, bearer)).status).toBe(401);
    expect((await phone.send('GET', '/api/me', undefined, { authorization: `Bearer ${r.body.token}x` })).status).toBe(401);
  });
  it('ACC-10 deletes an account, but not the only owner of a workspace', async () => {
    const ana = await h.invite('Ana', 'member');
    const w = newId('ws');
    await ana.ok(ana.post('/api/workspaces', { id: w, name: 'Ana’s flat', type: 'other' }));
    expect((await ana.del('/api/me', { current: 'wrong-password' })).code).toBe('invalid');
    const no = await ana.del('/api/me', { current: PASSWORD });
    expect([no.code, no.message]).toEqual(['conflict', expect.stringContaining('Ana’s flat')]);
    await ana.ok(ana.del(`/api/workspaces/${w}`));
    await ana.ok(ana.del('/api/me', { current: PASSWORD }));
    expect((await h.server.client('10.0.0.51').signIn('ana@example.test')).code).toBe('unauthorized');
    expect((await h.maya.del('/api/me', { current: PASSWORD })).code).toBe('conflict');
  });
});

describe('passwords', () => {
  it('AT-9 ACC-5 ACC-6 a reset link works once, expires, and signs out every device', async () => {
    const h = await home();
    h.server.emailOn();
    await h.maya.ok(
      h.maya.patch('/api/admin/settings', { addresses: { home: 'https://home.example.test', public: 'https://out.example.test' } }),
    );
    const sam = await h.invite('Sam', 'member');
    const phone = h.server.client('10.0.0.60');
    await phone.ok(phone.signIn('sam@example.test'));
    const link = async () => {
      h.server.mails.length = 0;
      await h.server.client(`10.7.${Math.floor(Math.random() * 250)}.1`).post('/api/auth/forgot', { email: 'sam@example.test' });
      await h.server.deps.jobs.idle();
      return h.server.mails[0]!;
    };
    const first = await link();
    // NET-6: the public address is used when there is one.
    expect(first.button!.url).toMatch(/^https:\/\/out\.example\.test\/reset#/);
    const second = await link();
    const reset = (url: string, password = NEW) => h.server.client('10.0.0.61').post('/api/auth/reset', { token: tokenIn(url), password });
    expect((await reset(second.button!.url)).code).toBe('ok');
    expect((await reset(first.button!.url)).code).toBe('invalid'); // Using one ends the others.
    expect((await reset(second.button!.url, 'another-long-one-5')).code).toBe('invalid');
    expect([(await sam.get('/api/me')).status, (await phone.get('/api/me')).status]).toEqual([401, 401]);
    expect((await phone.signIn('sam@example.test')).code).toBe('unauthorized');
    expect((await phone.signIn('sam@example.test', NEW)).code).toBe('ok');
    const third = await link();
    h.server.db.$client.prepare('UPDATE one_time_tokens SET expires_at = ?').run(Date.now() - 1);
    expect((await reset(third.button!.url)).code).toBe('invalid');
  });
  it('NET-6 uses the home address for links when there is no public one', async () => {
    const h = await home({ env: { WIMS_HOME_ADDRESS: 'https://home.example.test' } });
    expect(
      (await h.maya.post(`/api/workspaces/${h.house}/invitations`, { grants: [{ workspaceId: h.house, role: 'viewer' }] })).body.link,
    ).toMatch(/^https:\/\/home\.example\.test\/join#/);
  });
  it('ACC-5 says the same whether or not the account exists', async () => {
    const h = await home();
    h.server.emailOn();
    const c = h.server.client('10.0.0.70');
    const known = await c.post('/api/auth/forgot', { email: 'maya@example.test' });
    const unknown = await c.post('/api/auth/forgot', { email: 'nobody@example.test' });
    expect(known.raw.body).toBe(unknown.raw.body);
    expect((await c.signIn('maya@example.test', 'wrong')).message).toBe((await c.signIn('nobody@example.test', 'wrong')).message);
  });
  it('AT-10 ACC-3 ACC-7 changing a password needs the old one and signs out other devices only', async () => {
    const h = await home();
    h.server.emailOn();
    const phone = h.server.client('10.0.0.80');
    await phone.ok(phone.signIn('maya@example.test'));
    expect((await h.maya.post('/api/me/password', { current: 'not-the-password', password: NEW })).code).toBe('invalid');
    expect((await phone.get('/api/me')).status).toBe(200);
    await h.maya.ok(h.maya.post('/api/me/password', { current: PASSWORD, password: NEW }));
    expect([(await h.maya.get('/api/me')).status, (await phone.get('/api/me')).status]).toEqual([200, 401]);
    await h.server.deps.jobs.idle();
    expect(h.server.mails.map((m) => [m.to, m.subject])).toEqual([['maya@example.test', 'Your password was changed']]);
    expect((await h.maya.get('/api/notices')).body[0].type).toBe('password_changed');
  });
  it('ACC-7 tells the old address when the email changes', async () => {
    const h = await home();
    h.server.emailOn();
    expect((await h.maya.post('/api/me/email', { email: 'new@example.test', current: 'nope' })).code).toBe('invalid');
    await h.maya.ok(h.maya.post('/api/me/email', { email: 'new@example.test', current: PASSWORD }));
    await h.server.deps.jobs.idle();
    expect(h.server.mails.map((m) => m.to).sort()).toEqual(['maya@example.test', 'new@example.test']);
    // ACC-1: the new address is confirmed with a link.
    const confirm = h.server.mails.find((m) => m.to === 'new@example.test')!;
    await h.maya.ok(h.maya.post('/api/auth/verify', { token: tokenIn(confirm.button!.url) }));
    expect((await h.maya.get('/api/me')).body.emailVerified).toBe(true);
  });
  it('ACC-1 asks someone new to confirm their email if the server can send it', async () => {
    const h = await home();
    h.server.emailOn();
    await h.invite('Sam', 'member');
    await h.server.deps.jobs.idle();
    expect(h.server.mails[0]).toMatchObject({ to: 'sam@example.test', subject: 'Confirm your email address' });
  });
  it('AT-15 ACC-4 without email, the admin’s one-time code resets a password', async () => {
    const h = await home();
    const sam = await h.invite('Sam', 'member');
    expect((await sam.post('/api/me/reset-link')).message).toContain('one-time code');
    expect((await sam.post(`/api/admin/accounts/${sam.me!.id}/reset-code`)).code).toBe('forbidden');
    const { code } = await h.maya.ok(h.maya.post(`/api/admin/accounts/${sam.me!.id}/reset-code`));
    const c = h.server.client('10.0.0.90');
    expect((await c.post('/api/auth/reset', { email: 'maya@example.test', token: code, password: NEW })).code).toBe('invalid');
    expect((await c.post('/api/auth/reset', { email: 'sam@example.test', token: code.toLowerCase(), password: NEW })).code).toBe('ok');
    expect((await c.post('/api/auth/reset', { email: 'sam@example.test', token: code, password: PASSWORD })).code).toBe('invalid');
    expect((await c.signIn('sam@example.test', NEW)).code).toBe('ok');
  });
  it('ACC-4 with email, someone signed in can ask for a link', async () => {
    const h = await home();
    h.server.emailOn();
    await h.maya.ok(h.maya.post('/api/me/reset-link'));
    await h.server.deps.jobs.idle();
    expect(h.server.mails[0]!.subject).toBe('Reset your password');
  });
  it('ACC-8 slows down guessing by account and by address', async () => {
    const h = await home();
    const thief = h.server.client('203.0.113.5');
    for (let i = 0; i < 5; i++) expect((await thief.signIn('maya@example.test', `guess-${i}`)).code).toBe('unauthorized');
    const blocked = await thief.signIn('maya@example.test', PASSWORD);
    expect([blocked.code, blocked.message]).toEqual(['too_many', expect.stringContaining('Please wait')]);
    // The real person, at home, is not locked out by it.
    expect((await h.server.client('10.0.0.2').signIn('maya@example.test')).code).toBe('ok');
    const spray = h.server.client('203.0.113.6');
    const codes: string[] = [];
    for (let i = 0; i < 32; i++) codes.push((await spray.signIn(`person${i}@example.test`, 'guess')).code);
    expect(codes.at(-1)).toBe('too_many');
    const codeThief = h.server.client('203.0.113.7');
    for (let i = 0; i < 6; i++)
      await codeThief.post('/api/auth/reset', { email: 'maya@example.test', token: `ABCDE-${i}2345`, password: NEW });
    expect((await codeThief.post('/api/auth/reset', { email: 'maya@example.test', token: 'ABCDE-22345', password: NEW })).code).toBe(
      'too_many',
    );
  });
});

describe('privacy', () => {
  it('SRV-8 contacts nobody while people set up, sign in, sync and add things', async () => {
    const called: string[] = [];
    const watch = (self: { host?: string } | string | URL | undefined) =>
      void called.push(String((self as { host?: string })?.host ?? self));
    const spies = [
      vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(function (this: net.Socket, ...a: unknown[]) {
        watch(a[0] as string);
        return this;
      }),
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (to) => (watch(to as URL), new Response('{}'))),
    ];
    try {
      const { maya, house: ws } = await home();
      await maya.ok(maya.post(`/api/workspaces/${ws}/items`, { id: newId(), name: 'Lamp' }));
      await maya.ok(maya.post('/api/sync', { ops: [], cursors: {} }));
      expect(called).toEqual([]);
    } finally {
      for (const s of spies) s.mockRestore();
    }
  });
});
describe('protection', () => {
  it('refuses changes from other websites, and keeps passwords and tokens unreadable in the database', async () => {
    const h = await home();
    const evil = await h.maya.post(
      '/api/workspaces',
      { id: newId('ws'), name: 'X', type: 'other' },
      { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' },
    );
    expect(evil.code).toBe('forbidden');
    const sibling = await h.maya.post(
      '/api/workspaces',
      { id: newId('ws'), name: 'X', type: 'other' },
      { origin: 'https://evil.example', host: 'home.example' },
    );
    expect(sibling.code).toBe('forbidden');
    const { token } = await h.maya.ok(
      h.maya.post(`/api/workspaces/${h.house}/invitations`, { grants: [{ workspaceId: h.house, role: 'viewer' }] }),
    );
    const dump = JSON.stringify(
      ['account', 'invitations', 'session'].map((x) => h.server.db.$client.prepare(`SELECT * FROM "${x}"`).all()),
    );
    expect(dump).not.toContain(PASSWORD);
    expect(dump).not.toContain(token);
    expect(dump).not.toContain(h.maya.cookie.split('=')[1]);
  });
  it('sets a cookie that scripts and other sites cannot use', async () => {
    const h = await home();
    const cookie = async (from: string) => {
      const body = { email: 'maya@example.test', password: PASSWORD };
      return (await h.server.client(from).post('/api/auth/sign-in', body, { 'x-forwarded-proto': 'https' })).raw.headers['set-cookie'];
    };
    expect(await cookie('127.0.0.1')).toMatch(/HttpOnly.*Secure.*SameSite=Lax/i);
    // Only a proxy named in the settings is believed.
    expect(await cookie('192.168.1.9')).not.toMatch(/Secure/i);
  });
  it('SRV-7 tells an app that is too new or too old what to update', async () => {
    const h = await home();
    expect((await h.maya.send('GET', '/api/me', undefined, { 'x-api-level': '99' })).message).toContain('server is older');
    expect((await h.maya.send('GET', '/api/me', undefined, { 'x-api-level': '0' })).message).toContain('update the app');
  });
});

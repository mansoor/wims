import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { registry } from '@wims/core';
import { household, newId, startServer, type Client } from './server';

let h: Awaited<ReturnType<typeof household>>;
let sam: Client, kid: Client, nosy: Client;
beforeAll(async () => {
  h = await household();
  sam = await h.invite('Sam', 'member');
  kid = await h.invite('Kid', 'viewer');
  nosy = await h.invite('Nosy', 'viewer');
  await h.maya.ok(h.maya.del(`/api/workspaces/${h.house}/members/${nosy.me!.id}`));
});
afterAll(() => h.server.stop());

describe('every route', () => {
  it('WS-4 needs a sign-in, whichever route it is', async () => {
    const stranger = h.server.client();
    const routes = h.server.app.printRoutes({ commonPrefix: false });
    expect(routes).toContain('sync');
    for (const [name, def] of Object.entries(registry)) {
      const [method, path] = def.route.split(' ') as [string, string];
      const r = await stranger.send(method, `/api${path.replace(/:\w+/g, 'someid-00001')}`, method === 'GET' ? undefined : {});
      expect([name, r.status]).toEqual([name, 401]);
    }
    for (const [method, url] of [
      ['POST', '/api/sync'],
      ['GET', '/api/me'],
      ['PATCH', '/api/me'],
      ['DELETE', '/api/me'],
      ['GET', '/api/me/sessions'],
      ['DELETE', '/api/me/sessions/x'],
      ['POST', '/api/me/password'],
      ['POST', '/api/me/email'],
      ['POST', '/api/me/reset-link'],
      ['POST', '/api/me/verify'],
      ['GET', '/api/photos/someid-0001/small'],
      ['PUT', '/api/photos/someid-0001/file'],
      ['GET', `/api/workspaces/${h.house}/invitations`],
      ['POST', `/api/workspaces/${h.house}/invitations`],
      ['DELETE', '/api/invitations/x'],
    ] as const)
      expect([url, (await stranger.send(method, url, method === 'GET' ? undefined : {})).status]).toEqual([url, 401]);
  });
  it('WEB-4 admin routes refuse everyone but the admin', async () => {
    const urls = [
      ['GET', '/api/admin/settings'],
      ['PATCH', '/api/admin/settings'],
      ['POST', '/api/admin/test-address'],
      ['POST', '/api/admin/test-email'],
      ['GET', '/api/admin/accounts'],
      ['PATCH', '/api/admin/accounts/x'],
      ['POST', '/api/admin/accounts/x/reset-code'],
      ['POST', '/api/admin/confirm'],
      ['GET', '/api/admin/backups'],
      ['POST', '/api/admin/backups'],
      ['GET', '/api/admin/backups/x'],
      ['POST', '/api/admin/backups/x/restore'],
      ['POST', '/api/admin/restore'],
    ] as const;
    for (const [method, url] of urls) {
      expect([url, (await sam.send(method, url, method === 'GET' ? undefined : {})).status]).toEqual([url, 403]);
      expect([url, (await h.server.client().send(method, url, method === 'GET' ? undefined : {})).status]).toEqual([url, 401]);
    }
  });
  it('WS-4 a viewer reads but never writes, and a former member sees nothing', async () => {
    const id = newId('it');
    expect((await kid.post(`/api/workspaces/${h.house}/items`, { id, name: 'Drill' })).code).toBe('forbidden');
    expect((await nosy.post(`/api/workspaces/${h.house}/items`, { id, name: 'Drill' })).code).toBe('not_found');
    await sam.ok(sam.post(`/api/workspaces/${h.house}/items`, { id, name: 'Cordless drill' }));
    expect((await kid.get(`/api/items/${id}`)).body.name ?? (await kid.get(`/api/items/${id}`)).body.item?.name).toBe('Cordless drill');
    const missing = await nosy.get('/api/items/does-not-exist');
    const hidden = await nosy.get(`/api/items/${id}`);
    expect([hidden.status, hidden.raw.body]).toEqual([404, missing.raw.body]);
  });
});

describe('photos', () => {
  it('ITM-5 WS-4 only people in the workspace can open a photo', async () => {
    const id = newId('it');
    await sam.ok(sam.post(`/api/workspaces/${h.house}/items`, { id, name: 'Lamp' }));
    const photo = await sam.photo(h.house, 'item', id);
    const seen = await kid.get(`/api/photos/${photo}/small`);
    expect([seen.status, seen.raw.headers['content-type'], seen.raw.headers['cache-control']]).toEqual([
      200,
      'image/jpeg',
      'private, max-age=86400',
    ]);
    expect((await nosy.get(`/api/photos/${photo}/small`)).status).toBe(404);
    expect((await h.server.client().get(`/api/photos/${photo}/small`)).status).toBe(401);
    expect((await kid.send('PUT', `/api/photos/${photo}/file`, Buffer.from('x'), { 'content-type': 'image/jpeg' })).status).toBe(403);
    expect((await kid.get(`/api/photos/${photo}/..%2f..%2fserver-keys.json`)).status).toBe(404);
  });
});

describe('settings', () => {
  it('NET-1 SRV-3 changes the addresses at once, without a restart, and only takes HTTPS', async () => {
    expect((await h.maya.patch('/api/admin/settings', { addresses: { home: 'http://192.168.1.9', public: '' } })).message).toContain(
      'https://',
    );
    await h.maya.ok(h.maya.patch('/api/admin/settings', { addresses: { home: 'HTTPS://Wims.Home.Example/', public: 'wims.example' } }));
    expect((await sam.get('/api/me')).body.addresses).toEqual({ home: 'https://wims.home.example', public: 'https://wims.example' });
  });
  it('AT-20 NET-3 NET-7 a phone learns the new address at its next sync, and labels still work', async () => {
    const bin = newId('pl');
    await sam.ok(sam.post(`/api/workspaces/${h.house}/places`, { id: bin, type: 'container', name: 'Camping bin' }));
    await h.maya.ok(
      h.maya.patch('/api/admin/settings', { addresses: { home: 'https://wims.home.example', public: 'https://moved.example' } }),
    );
    expect((await sam.post('/api/sync', {})).body.addresses.public).toBe('https://moved.example');
    // A label holds only the ID.
    expect((await sam.get(`/api/places/${bin}`)).status).toBe(200);
  });
  it('AI-5 stores keys encrypted and never sends them back', async () => {
    const key = 'test-key-1234567890';
    const r = await h.maya.ok(
      h.maya.patch('/api/admin/settings', {
        ai: { rooms: { provider: 'openai', model: 'm', address: '' }, items: null, monthlyLimit: 10 },
        secrets: { 'ai.openai': key, smtp: 'mail-secret-1' },
      }),
    );
    expect(r.secrets).toMatchObject({ 'ai.openai': true, smtp: true, 'ai.google': false });
    expect(JSON.stringify(r)).not.toContain(key);
    expect(JSON.stringify(h.server.db.$client.prepare('SELECT * FROM settings').all())).not.toMatch(/test-key|mail-secret/);
    expect(h.server.deps.settings.secret('ai.openai')).toBe(key);
    expect((await sam.get('/api/me')).raw.body).not.toContain(key);
  });
  it('SRV-5 email needs an address first, because messages contain links', async () => {
    const smtp = { host: 'mail.test', port: 25, secure: false, user: '', from: 'home@example.test' };
    h.server.deps.settings.set('addresses', { home: '', public: '' });
    expect((await h.maya.patch('/api/admin/settings', { smtp })).code).toBe('invalid');
    const r = await h.maya.ok(h.maya.patch('/api/admin/settings', { smtp, addresses: { home: 'https://home.example.test', public: '' } }));
    expect(r.emailOn).toBe(true);
  });
  it('drops a saved key when its address changes, so it cannot be sent somewhere else', async () => {
    const ai = (address: string) => ({ rooms: { provider: 'compatible', model: 'm', address }, items: null, monthlyLimit: 10 });
    await h.maya.ok(h.maya.patch('/api/admin/settings', { ai: ai('http://192.168.1.20/v1'), secrets: { 'ai.compatible': 'k1' } }));
    expect((await h.maya.patch('/api/admin/settings', { ai: ai('http://evil.example/v1') })).body.secrets['ai.compatible']).toBe(false);
  });
  it('WEB-4 the admin turns accounts off, but a server always keeps an admin', async () => {
    const bob = await h.invite('Bob', 'viewer');
    await h.maya.ok(h.maya.patch(`/api/admin/accounts/${bob.me!.id}`, { disabled: true }));
    expect((await bob.get('/api/me')).status).toBe(401);
    expect((await bob.signIn('bob@example.test')).message).toContain('turned off');
    expect((await h.maya.patch(`/api/admin/accounts/${h.maya.me!.id}`, { isAdmin: false })).code).toBe('conflict');
    const list = (await h.maya.get('/api/admin/accounts')).body as { name: string; disabled: boolean }[];
    expect(list.find((x) => x.name === 'Bob')?.disabled).toBe(true);
  });
  it('the fake AI can only be chosen on a test server', async () => {
    const s = await startServer({ env: { WIMS_ALLOW_FAKE_AI: '' } });
    const c = s.client();
    await c.setup();
    const r = await c.patch('/api/admin/settings', {
      ai: { rooms: { provider: 'fake', model: '', address: '' }, items: null, monthlyLimit: 1 },
    });
    expect(r.code).toBe('invalid');
    await s.stop();
  });
});

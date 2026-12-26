import { gzipSync } from 'node:zlib';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { nearby } from '../src/mail';
import { purge } from '../src/maintenance';
import * as s from '../src/schema';
import { household, newId, PASSWORD, type Client, type Server } from './server';

let server: Server;
let maya: Client;
let house: string;
let invite: Awaited<ReturnType<typeof household>>['invite'];
let sam: Client;
beforeAll(async () => {
  ({ server, maya, house, invite } = await household());
  sam = await invite('Sam', 'member');
});
afterAll(() => server.stop());
const outsider = () => server.client(`203.0.113.${Math.floor(Math.random() * 250)}`);
const mailed = async (to: string, subject: string) => {
  await server.deps.jobs.idle();
  return server.mails.filter((m) => m.to === to && m.subject.includes(subject)).map((m) => m.button!.url.split('#')[1]!);
};

describe('strangers', () => {
  it('are turned away before anything they send is read', async () => {
    const big = 'x'.repeat(9 * 1024 * 1024);
    // Without a session the answer is "sign in", not "too large", so the size was never looked at.
    for (const [method, url] of [
      ['POST', '/api/sync'],
      ['PUT', '/api/photos/ph-000001/file'],
      ['POST', '/api/admin/restore'],
    ] as const) {
      const r = await outsider().send(method, url, big, { 'content-type': 'application/json' });
      expect([url, r.status]).toEqual([url, 401]);
    }
    for (const url of ['/api/auth/sign-in', '/api/setup', '/api/invitations/accept'])
      expect((await outsider().send('POST', url, 'x'.repeat(70_000), { 'content-type': 'application/json' })).status).toBe(413);
  });
  it('can’t send something small that unfolds into something huge', async () => {
    const small = gzipSync(`{"email":"maya@example.test","password":"${' '.repeat(5_000_000)}"}`);
    const r = await outsider().send('POST', '/api/auth/sign-in', small, { 'content-type': 'application/json', 'content-encoding': 'gzip' });
    expect(r.status).toBe(400);
  });
  it('ACC-8 can’t get more guesses by sending them all at once', async () => {
    const c = outsider();
    const all = await Promise.all(Array.from({ length: 30 }, () => c.signIn('sam@example.test', 'wrong guess here')));
    const codes = all.map((r) => r.code);
    expect(codes.filter((x) => x === 'unauthorized')).toHaveLength(5);
    expect(codes.filter((x) => x === 'too_many')).toHaveLength(25);
  });
  it('ACC-8 can’t slow down links for everyone else', async () => {
    for (let i = 0; i < 15; i++) {
      await server.client(`198.51.100.${i}`).post('/api/invitations/look', { token: 'nonsense' });
      await server.client(`198.51.100.${i}`).post('/api/auth/reset', { token: 'nonsense', password: PASSWORD });
    }
    const { token } = await maya.ok(
      maya.post(`/api/workspaces/${house}/invitations`, { grants: [{ workspaceId: house, role: 'viewer' }] }),
    );
    expect((await outsider().post('/api/invitations/look', { token })).status).toBe(200);
  });
  it('only takes a backup file for a restore, and only with the password', async () => {
    const { pass } = await maya.ok(maya.post('/api/admin/confirm', { current: PASSWORD }));
    const as = (type: string, p = '') => maya.send('POST', '/api/admin/restore', 'x', { 'content-type': type, 'x-pass': p });
    expect((await as('application/json', pass)).status).toBe(400);
    expect((await as('application/gzip')).status).toBe(403);
    expect((await sam.send('POST', '/api/admin/restore', 'x', { 'content-type': 'application/gzip', 'x-pass': pass })).status).toBe(403);
  });
});

describe('email addresses nobody confirmed', () => {
  it('MEM-1 don’t open an invitation that was meant for someone else', async () => {
    const eve = await invite('Eve', 'viewer');
    await eve.ok(eve.post('/api/me/email', { email: 'gran@example.test', current: PASSWORD }));
    const { id } = await maya.ok(
      maya.post(`/api/workspaces/${house}/invitations`, { email: 'gran@example.test', grants: [{ workspaceId: house, role: 'owner' }] }),
    );
    expect((await eve.ok(eve.get('/api/notices'))).map((x: { type: string }) => x.type)).not.toContain('invited');
    expect((await eve.post('/api/invitations/accept', { id })).status).toBe(404);
  });
  it('MEM-1 are confirmed by the emailed link, but not by the copy the inviter sees', async () => {
    server.emailOn();
    const accept = async (name: string, pick: (own: string, emailed: string) => string) => {
      const email = `${name}@example.test`;
      const { token } = await maya.ok(
        maya.post(`/api/workspaces/${house}/invitations`, { email, grants: [{ workspaceId: house, role: 'viewer' }] }),
      );
      const [emailed] = await mailed(email, 'invited');
      const c = outsider();
      return (await c.ok(c.post('/api/invitations/accept', { token: pick(token, emailed!), account: { name, email, password: PASSWORD } })))
        .me;
    };
    expect((await accept('ann', (_own, emailed) => emailed)).emailVerified).toBe(true);
    expect((await accept('ben', (own) => own)).emailVerified).toBe(false);
    expect((await accept('cat', (own) => `${own}.${'0'.repeat(32)}`)).emailVerified).toBe(false);
  });
  it('ACC-6 aren’t confirmed by a link that went to the address before', async () => {
    server.emailOn();
    const dan = await invite('Dan', 'viewer');
    await dan.ok(dan.post('/api/me/reset-link'));
    const [link] = await mailed('dan@example.test', 'Reset');
    await dan.ok(dan.post('/api/me/email', { email: 'victim@example.test', current: PASSWORD }));
    expect((await outsider().post('/api/auth/reset', { token: link, password: 'green-kettle-sings-4' })).status).toBe(400);
    expect((await dan.ok(dan.get('/api/me'))).emailVerified).toBe(false);
  });
  it('ACC-5 a second reset link leaves the first one working, and only a few go out in an hour', async () => {
    server.emailOn();
    for (let i = 0; i < 9; i++) await server.client(`192.0.2.${i}`).post('/api/auth/forgot', { email: 'sam@example.test' });
    const links = await mailed('sam@example.test', 'Reset');
    expect(links).toHaveLength(5);
    expect((await outsider().post('/api/auth/reset', { token: links[0], password: PASSWORD })).status).toBe(200);
    // Using one ends the others.
    expect((await outsider().post('/api/auth/reset', { token: links[1], password: PASSWORD })).status).toBe(400);
    await sam.ok(sam.signIn('sam@example.test'));
  });
});

it('MEM-2 someone who was removed can’t come back with an invitation they made before', async () => {
  const olaf = await invite('Olaf', 'owner');
  const { token } = await olaf.ok(olaf.post(`/api/workspaces/${house}/invitations`, { grants: [{ workspaceId: house, role: 'owner' }] }));
  await maya.ok(maya.del(`/api/workspaces/${house}/members/${olaf.me!.id}`));
  expect((await olaf.post('/api/invitations/accept', { token })).status).toBe(404);
  expect((await outsider().post('/api/invitations/look', { token })).status).toBe(404);
});
it('LOC-8 AUD-8 history of a private place goes when the place goes, and nobody can hide a change by backdating it', async () => {
  const [room, item] = [newId('pl'), newId('it')];
  await maya.ok(maya.post(`/api/workspaces/${house}/places`, { id: room, type: 'room', kind: 'office', name: 'Hideout', private: true }));
  await maya.ok(maya.post(`/api/workspaces/${house}/items`, { id: item, name: 'Diary', placeId: room }));
  await maya.ok(maya.post('/api/items/delete', { ids: [item] }));
  await maya.ok(maya.del(`/api/places/${room}`));
  const seen = async () => JSON.stringify(await sam.ok(sam.get(`/api/workspaces/${house}/activity`)));
  expect(await seen()).not.toMatch(/Hideout|Diary/);
  purge(server.db, 12, Date.now() + 31 * 86_400_000);
  expect(await seen()).not.toMatch(/Hideout|Diary/);
  // A phone that claims it happened in 1970.
  const hammer = newId('it');
  const op = { id: newId('op'), name: 'item.add', at: 1, args: { id: hammer, workspaceId: house, name: 'Hammer' } };
  await sam.ok(sam.post('/api/sync', { ops: [op] }));
  purge(server.db, 1);
  expect(server.db.select().from(s.events).where(eq(s.events.itemId, hammer)).all()).toHaveLength(1);
});
it('SRV-5 insists on encryption for a mail server outside the house', () => {
  expect(['mailpit', 'localhost', '127.0.0.1', '192.168.1.5', 'nas.lan'].map(nearby)).toEqual([true, true, true, true, true]);
  expect(['smtp.example.com', '8.8.8.8', '10.example.com'].map(nearby)).toEqual([false, false, false]);
});

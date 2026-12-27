import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { codeAt, stepNow } from '../src/two-step';
import { household, newId, PASSWORD, type Client, type Server } from './server';

const NEW = 'green-kettle-sings-4';
const servers: Server[] = [];
let h: Awaited<ReturnType<typeof household>>;
let sam: Client;
beforeEach(async () => {
  h = await household();
  servers.push(h.server);
  sam = await h.invite('Sam', 'member');
});
afterAll(async () => {
  for (const s of servers) await s.stop();
});
const SAM = 'sam@example.test';
const stranger = () => h.server.client(`10.7.0.${Math.ceil(Math.random() * 250)}`);
/** Lets a code be used again, as if half a minute had passed. */
const later = () => h.server.db.$client.prepare('UPDATE two_step SET last_step = 0').run();
async function turnOn(c: Client) {
  const { secret, url } = await c.ok(c.post('/api/me/two-step/start', { current: PASSWORD }));
  const { codes } = await c.ok(c.post('/api/me/two-step/confirm', { code: codeAt(secret, stepNow()) }));
  later();
  return { secret: secret as string, url: url as string, codes: codes as string[] };
}
const notices = async (c: Client) => ((await c.get('/api/notices')).body as { type: string }[]).map((n) => n.type);
const signIn = async (email: string, password = PASSWORD) => {
  const c = stranger();
  const r = await c.signIn(email, password);
  return { c, r, ticket: r.body.error?.data?.ticket as string };
};

describe('ACC-13 two-step sign-in', () => {
  it('makes the same codes as the standard', () => {
    // RFC 6238, appendix B, cut to six digits.
    const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';
    for (const [seconds, code] of [
      [59, '287082'],
      [1111111109, '081804'],
      [1111111111, '050471'],
      [1234567890, '005924'],
      [2000000000, '279037'],
      [20000000000, '353130'],
    ] as const)
      expect(codeAt(secret, Math.floor(seconds / 30))).toBe(code);
  });
  it('needs the password and a first code before it counts, and signs out other devices', async () => {
    const other = await signIn(SAM);
    expect((await sam.post('/api/me/two-step/start', { current: 'not my password' })).code).toBe('invalid');
    const { secret, url } = await sam.ok(sam.post('/api/me/two-step/start', { current: PASSWORD }));
    expect(url).toContain(`secret=${secret}`);
    expect((await signIn(SAM)).r.code).toBe('ok');
    expect((await sam.post('/api/me/two-step/confirm', { code: '000000' })).code).toBe('invalid');
    expect((await sam.get('/api/me')).body.twoStep).toEqual({ on: false, codesLeft: 0 });
    const { codes } = await sam.ok(sam.post('/api/me/two-step/confirm', { code: codeAt(secret, stepNow()) }));
    expect(new Set(codes).size).toBe(8);
    expect((await sam.get('/api/me')).body.twoStep).toEqual({ on: true, codesLeft: 8 });
    expect((await other.c.get('/api/me')).status).toBe(401);
    expect(await notices(sam)).toContain('two_step_on');
    const kept = JSON.stringify(h.server.db.$client.prepare('SELECT * FROM two_step').all());
    for (const x of [secret, ...codes, ...codes.map((c: string) => c.replaceAll('-', ''))]) expect(kept).not.toContain(x);
    expect((await sam.post('/api/me/two-step/start', { current: PASSWORD })).code).toBe('invalid');
  });
  it('gives no session for the password alone, and takes each code once', async () => {
    const { secret } = await turnOn(sam);
    const a = await signIn(SAM);
    expect([a.r.status, a.r.code, a.c.cookie]).toEqual([403, 'second_step', '']);
    expect((await a.c.get('/api/items/x')).status).toBe(401);
    const code = codeAt(secret, stepNow());
    expect((await a.c.post('/api/auth/second', { ticket: 'made-up', code })).code).toBe('unauthorized');
    expect((await a.c.post('/api/auth/second', { ticket: a.ticket, code })).code).toBe('ok');
    expect((await a.c.get('/api/me')).body.email).toBe(SAM);
    expect((await a.c.post('/api/auth/second', { ticket: a.ticket, code })).code).toBe('unauthorized');
    const b = await signIn(SAM);
    expect((await b.c.post('/api/auth/second', { ticket: b.ticket, code })).code).toBe('invalid');
    expect((await signIn(SAM, 'wrong password')).r.code).toBe('unauthorized');
  });
  it('phones get their token only after the code', async () => {
    const { secret } = await turnOn(sam);
    const c = stranger();
    const app = { 'x-client': 'app' };
    const r = await c.post('/api/auth/sign-in', { email: SAM, password: PASSWORD }, app);
    expect(r.body.token).toBeUndefined();
    const done = await c.post('/api/auth/second', { ticket: r.body.error.data.ticket, code: codeAt(secret, stepNow()) }, app);
    expect(done.body.token).toBeTruthy();
  });
  it('ACC-8 asks for the password again after five wrong codes, and slows down more', async () => {
    const { secret } = await turnOn(sam);
    const a = await signIn(SAM);
    for (let i = 0; i < 5; i++) expect((await a.c.post('/api/auth/second', { ticket: a.ticket, code: '000000' })).code).toBe('invalid');
    expect((await h.server.client('10.8.0.1').post('/api/auth/second', { ticket: a.ticket, code: codeAt(secret, stepNow()) })).code).toBe(
      'unauthorized',
    );
    let last = '';
    for (let i = 0; i < 12 && last !== 'too_many'; i++) {
      const b = await signIn(SAM);
      last = (await h.server.client(`10.8.1.${i}`).post('/api/auth/second', { ticket: b.ticket, code: '000000' })).code;
    }
    expect(last).toBe('too_many');
  });
  it('a recovery code works once, and the person is told', async () => {
    const { codes } = await turnOn(sam);
    const a = await signIn(SAM);
    await a.c.ok(a.c.post('/api/auth/second', { ticket: a.ticket, code: codes[0]!.toUpperCase().replaceAll('-', ' ') }));
    expect((await a.c.get('/api/me')).body.twoStep.codesLeft).toBe(7);
    expect(await notices(a.c)).toContain('recovery_used');
    const b = await signIn(SAM);
    expect((await b.c.post('/api/auth/second', { ticket: b.ticket, code: codes[0] })).code).toBe('invalid');
  });
  it('is turned off, or gets new recovery codes, only with password and code', async () => {
    const { secret, codes } = await turnOn(sam);
    const now = () => (later(), codeAt(secret, stepNow()));
    expect((await sam.post('/api/me/two-step/off', { current: PASSWORD, code: '000000' })).code).toBe('invalid');
    expect((await sam.post('/api/me/two-step/off', { current: 'not my password', code: now() })).code).toBe('invalid');
    const fresh = await sam.ok(sam.post('/api/me/two-step/codes', { current: PASSWORD, code: now() }));
    expect((await sam.post('/api/me/two-step/off', { current: PASSWORD, code: codes[1] })).code).toBe('invalid');
    await sam.ok(sam.post('/api/me/two-step/off', { current: PASSWORD, code: fresh.codes[1] }));
    expect((await signIn(SAM)).r.code).toBe('ok');
  });
  it('ACC-6 the admin’s reset code changes nothing without the code from the app', async () => {
    const { secret } = await turnOn(sam);
    const { code: token } = await h.maya.ok(h.maya.post(`/api/admin/accounts/${sam.me!.id}/reset-code`));
    const c = stranger();
    const reset = (more: object = {}) => c.post('/api/auth/reset', { token, email: SAM, password: NEW, ...more });
    expect((await reset()).code).toBe('second_step');
    const wrong = await reset({ second: '000000' });
    expect([wrong.code, wrong.body.error.data.field]).toEqual(['invalid', 'second']);
    // Still signed in, with the old password.
    expect((await sam.get('/api/me')).status).toBe(200);
    expect((await signIn(SAM)).r.code).toBe('second_step');
    const second = codeAt(secret, stepNow());
    // A password that is refused does not use up the code.
    expect((await reset({ second, password: 'short' })).code).toBe('invalid');
    expect((await reset({ second })).code).toBe('ok');
    expect((await sam.get('/api/me')).status).toBe(401);
    expect((await signIn(SAM)).r.code).toBe('unauthorized');
    expect((await signIn(SAM, NEW)).r.code).toBe('second_step');
  });
  it('ACC-5 ACC-6 an emailed link takes a recovery code too, and ends after five wrong codes', async () => {
    const { codes } = await turnOn(sam);
    h.server.emailOn();
    const link = async () => {
      h.server.mails.length = 0;
      await stranger().post('/api/auth/forgot', { email: SAM });
      await h.server.deps.jobs.idle();
      return h.server.mails[0]!.button!.url.split('#')[1]!;
    };
    const reset = (token: string, second?: string) => h.server.client('10.9.0.1').post('/api/auth/reset', { token, password: NEW, second });
    const first = await link();
    for (let i = 0; i < 5; i++) expect((await reset(first, '000000')).code).toBe('invalid');
    expect((await stranger().post('/api/auth/reset', { token: first, password: NEW, second: codes[0] })).message).toContain('already used');
    // Someone who has only the mailbox can't hold up the person's own sign-in.
    const own = await signIn(SAM);
    await own.c.ok(own.c.post('/api/auth/second', { ticket: own.ticket, code: codes[1] }));
    const next = await link();
    const c = stranger();
    expect((await c.post('/api/auth/reset', { token: next, password: NEW })).code).toBe('second_step');
    await c.ok(c.post('/api/auth/reset', { token: next, password: NEW, second: codes[2] }));
    expect((await signIn(SAM, NEW)).r.code).toBe('second_step');
  });
  it('ACC-8 wrong codes at a reset slow down more, also with a new link each time', async () => {
    await turnOn(sam);
    let last = '';
    for (let i = 0; i < 16 && last !== 'too_many'; i++) {
      const { code: token } = await h.maya.ok(h.maya.post(`/api/admin/accounts/${sam.me!.id}/reset-code`));
      last = (await h.server.client(`10.9.1.${i}`).post('/api/auth/reset', { token, email: SAM, password: NEW, second: '000000' })).code;
    }
    expect(last).toBe('too_many');
  });
  it('only an admin with the right password turns it off for someone else', async () => {
    await turnOn(sam);
    const url = `/api/admin/accounts/${sam.me!.id}/two-step-off`;
    expect((await sam.post(`/api/admin/accounts/${h.maya.me!.id}/two-step-off`, { current: PASSWORD })).code).toBe('forbidden');
    expect((await h.maya.post(url, { current: 'not my password' })).code).toBe('invalid');
    expect((await h.maya.get('/api/admin/accounts')).body.find((a: { id: string }) => a.id === sam.me!.id).twoStep).toBe(true);
    await h.maya.ok(h.maya.post(url, { current: PASSWORD }));
    expect((await signIn(SAM)).r.code).toBe('ok');
    expect(await notices(sam)).toContain('two_step_off');
  });
});

describe('MEM-6 an owner gives a member a new password', () => {
  const reset = (who: Client, id: string, body: object = {}, house = h.house) =>
    who.post(`/api/workspaces/${house}/members/${id}/password`, { current: PASSWORD, ...body });

  it('ACC-14 it opens only the page to choose their own', async () => {
    const r = await reset(h.maya, sam.me!.id);
    expect(r.code).toBe('ok');
    expect((await sam.get('/api/me')).status).toBe(401);
    expect((await signIn(SAM)).r.code).toBe('unauthorized');
    const given = r.body.password as string;
    const a = await signIn(SAM, given);
    expect([a.r.code, a.c.cookie]).toEqual(['new_password', '']);
    expect((await a.c.post('/api/auth/new-password', { ticket: a.ticket, password: given })).code).toBe('invalid');
    expect((await a.c.post('/api/auth/new-password', { ticket: a.ticket, password: 'password1234' })).code).toBe('invalid');
    await a.c.ok(a.c.post('/api/auth/new-password', { ticket: a.ticket, password: NEW }));
    expect((await a.c.get('/api/me')).body.email).toBe(SAM);
    expect(await notices(a.c)).toEqual(expect.arrayContaining(['password_set', 'password_changed']));
    expect((await stranger().post('/api/auth/new-password', { ticket: a.ticket, password: 'other-kettle-sings-5' })).code).toBe(
      'unauthorized',
    );
    expect((await signIn(SAM, given)).r.code).toBe('unauthorized');
    expect((await signIn(SAM, NEW)).r.code).toBe('ok');
  });
  it('without the choice to force it, the password works right away', async () => {
    const r = await reset(h.maya, sam.me!.id, { mustChange: false });
    expect((await signIn(SAM, r.body.password)).r.code).toBe('ok');
  });
  it('ACC-13 two-step sign-in stays on, and comes first', async () => {
    const { secret } = await turnOn(sam);
    const r = await reset(h.maya, sam.me!.id);
    const a = await signIn(SAM, r.body.password);
    expect(a.r.code).toBe('second_step');
    const next = await a.c.post('/api/auth/second', { ticket: a.ticket, code: codeAt(secret, stepNow()) });
    expect([next.code, a.c.cookie]).toEqual(['new_password', '']);
  });
  it('is refused to members, for strangers, with a wrong password, and for the owner’s own account', async () => {
    const eve = await h.invite('Eve', 'owner');
    expect((await reset(sam, eve.me!.id)).code).toBe('forbidden');
    expect((await sam.get(`/api/workspaces/${h.house}/accounts`)).code).toBe('forbidden');
    expect((await reset(h.maya, sam.me!.id, { current: 'not my password' })).code).toBe('invalid');
    expect((await reset(h.maya, 'nobody')).code).toBe('not_found');
    expect((await reset(h.maya, h.maya.me!.id)).code).toBe('forbidden');
    expect((await sam.get('/api/me')).status).toBe(200);
  });
  it('can’t be used to take over a server admin or someone’s other workspaces', async () => {
    const eve = await h.invite('Eve', 'owner');
    expect((await reset(eve, h.maya.me!.id)).code).toBe('forbidden');
    const flat = newId('ws');
    await sam.ok(sam.post('/api/workspaces', { id: flat, name: 'Sam’s flat', type: 'house' }));
    expect((await reset(eve, sam.me!.id)).code).toBe('forbidden');
    // A deleted workspace can be restored, so it counts too.
    await sam.ok(sam.del(`/api/workspaces/${flat}`));
    expect((await reset(eve, sam.me!.id)).code).toBe('forbidden');
    const list = (await eve.get(`/api/workspaces/${h.house}/accounts`)).body as { userId: string; canReset: boolean }[];
    expect(list.filter((x) => x.canReset)).toEqual([]);
    // The server admin still can.
    const url = `/api/admin/accounts/${sam.me!.id}/password`;
    expect((await eve.post(url, { current: PASSWORD })).code).toBe('forbidden');
    const r = await h.maya.ok(h.maya.post(url, { current: PASSWORD }));
    expect((await signIn(SAM, r.password)).r.code).toBe('new_password');
  });
});

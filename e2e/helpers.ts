import { createHmac } from 'node:crypto';
import AxeBuilder from '@axe-core/playwright';
import { expect, type APIRequestContext, type Browser, type Page } from '@playwright/test';

/** Made-up accounts for a throwaway server. */
export const PASSWORD = 'violet kettle ninety moss';
export const OWNER = { name: 'Maya', email: 'maya@example.com' };
export const SAM = { name: 'Sam', email: 'sam@example.com' };
export const KID = { name: 'Kid', email: 'kid@example.com' };

export const newId = () => crypto.randomUUID().replaceAll('-', '');

export async function signIn(page: Page, email = OWNER.email, password = PASSWORD) {
  await page.goto('/');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}
export async function as(browser: Browser, email: string, options: Parameters<Browser['newContext']>[0] = {}) {
  const ctx = await browser.newContext(options);
  const page = await ctx.newPage();
  await signIn(page, email);
  await page.getByRole('heading', { name: 'What are you looking for?' }).waitFor();
  return page;
}
/** Talks to the server as the person signed in on this page. */
export class Api {
  constructor(private request: APIRequestContext) {}
  async send<T = Record<string, never>>(method: string, url: string, data?: unknown): Promise<T> {
    const r = await this.request.fetch(`/api${url}`, { method, data, headers: { 'x-op-id': newId() } });
    expect(r.ok(), `${method} ${url}: ${r.status()} ${await r.text()}`).toBe(true);
    return (await r.json()) as T;
  }
  get = <T>(url: string) => this.send<T>('GET', url);
  async space(name: string) {
    const { workspaces } = await this.get<{ workspaces: { id: string; name: string }[] }>('/workspaces');
    return workspaces.find((w) => w.name === name)!.id;
  }
  async place(workspaceId: string, name: string) {
    const { places } = await this.get<{ places: { id: string; name: string }[] }>(`/workspaces/${workspaceId}/places`);
    return places.find((p) => p.name === name)!.id;
  }
}
/** Makes sure the server has its first account, and optionally a small furnished house. Each test file can run alone. */
export async function ready(browser: Browser, furnished = false) {
  const first = await browser.newContext();
  const state = (await (await first.request.get('/api/state')).json()) as { setupDone: boolean };
  if (!state.setupDone) {
    const api = new Api(first.request);
    await api.send('POST', '/setup', { ...OWNER, password: PASSWORD, workspace: { name: 'Primary house', type: 'house' } });
    for (const [name, type] of [
      ['Vacation home', 'vacation_home'],
      ['Office', 'office'],
    ])
      await api.send('POST', '/workspaces', { id: newId(), name, type });
    await api.send('PATCH', '/me', { prefs: { lastWorkspaceId: await api.space('Primary house') } });
  }
  await first.close();
  const page = await as(browser, OWNER.email);
  const api = new Api(page.request);
  const home = await api.space('Primary house');
  if (furnished) {
    const found = await api.get<{ total: number }>(`/workspaces/${home}/items?q=cordless drill`);
    if (!found.total) {
      // Someone else lives here too, so that pages show what they show for other people.
      const { token } = await api.send<{ token: string }>('POST', `/workspaces/${home}/invitations`, {
        grants: [{ workspaceId: home, role: 'member' }],
      });
      const guest = await browser.newContext();
      const account = { name: 'Priya', email: 'priya@example.com', password: PASSWORD };
      await new Api(guest.request).send('POST', '/invitations/accept', { token, account });
      await guest.close();
      const [garage, rack] = [newId(), newId()];
      await api.send('POST', `/workspaces/${home}/places`, { id: garage, type: 'room', kind: 'garage', name: 'Garage' });
      await api.send('POST', `/workspaces/${home}/places`, {
        id: rack,
        parentId: garage,
        type: 'unit',
        kind: 'rack',
        name: 'Metal rack 1',
        landmark: 'left of the water heater',
        sections: { kind: 'shelf', count: 3 },
      });
      await api.send('POST', `/workspaces/${home}/items`, {
        id: newId(),
        name: 'Cordless drill',
        placeId: await api.place(home, 'Shelf 2'),
      });
    }
  }
  return { page, api, home };
}
/** Accessibility rules that every page must pass, and what breaks them here. */
export async function violations(page: Page) {
  const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return r.violations.flatMap((v) => v.nodes.map((n) => `${v.id}: ${n.html.replace(/ (class|style)="[^"]*"/g, '').slice(0, 200)}`));
}
export const accessible = async (page: Page) => expect(await violations(page)).toEqual([]);
/** What an authenticator app shows, now or some half minutes later. */
export function appCode(secret: string, later = 0) {
  const bits = [...secret].map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((x) => parseInt(x, 2)));
  const step = Buffer.alloc(8);
  step.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000) + later));
  const mac = createHmac('sha1', key).update(step).digest();
  return String((mac.readUInt32BE(mac[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}
/** The newest message to an address, from the test mail server. */
export async function mailTo(page: Page, email: string, subject: RegExp): Promise<string> {
  const base = process.env.WIMS_MAIL!;
  let text = '';
  await expect
    .poll(async () => {
      const found = (await (await page.request.get(`${base}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json()) as {
        messages: { ID: string; Subject: string }[];
      };
      const m = found.messages.find((x) => subject.test(x.Subject));
      if (!m) return false;
      text = ((await (await page.request.get(`${base}/api/v1/message/${m.ID}`)).json()) as { Text: string }).Text;
      return true;
    })
    .toBe(true);
  return text;
}

const pages = [
  '/',
  '/?q=drill',
  '/places',
  '/items',
  '/items/deleted',
  '/add',
  '/loans',
  '/transfers',
  '/packing',
  '/activity',
  '/messages',
  '/workspace',
  '/workspaces/new',
  '/account',
  '/labels',
  '/more',
  '/admin',
];
/** Opens every page in a window of this size: nothing may stick out, fail or break the accessibility rules. */
export async function everyPage(browser: Browser, viewport: { width: number; height: number }) {
  const { home } = await ready(browser, true);
  const page = await as(browser, OWNER.email, { viewport });
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`${page.url()}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && errors.push(`${page.url()}: ${m.text().slice(0, 200)}`));
  const garage = await new Api(page.request).place(home, 'Garage');
  for (const url of [...pages, `/places/${garage}`]) {
    await page.goto(url);
    await page.getByRole('heading', { level: 1 }).waitFor();
    await page.waitForLoadState('networkidle');
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(wide, `${url} is ${wide}px too wide`).toBeLessThanOrEqual(0);
    await accessible(page);
  }
  expect(errors).toEqual([]);
}

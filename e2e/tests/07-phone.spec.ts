import { spawn, type ChildProcess } from 'node:child_process';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { accessible, ready, violations, OWNER, PASSWORD, type Api } from '../helpers';

// The phone app's own code, in its browser build, against a real server. Phones run the short Maestro test as well.
test.describe.configure({ mode: 'serial' });
const HOST = 'http://localhost:7449';
let host: ChildProcess;
let api: Api;
let home: string;
let maya: Page;
let priya: Page;

const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).filter({ visible: true }).last();
/** Goes back to the tabs first, when a screen is open on top of them. */
const tab = async (page: Page, name: RegExp) => {
  const target = page.getByRole('tab', { name }).filter({ visible: true });
  await expect(async () => {
    if (!(await target.count())) await button(page, 'Back').click({ timeout: 1000 });
    await target.click({ timeout: 1000 });
  }).toPass();
};
async function phone(browser: Browser, email: string) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(HOST);
  await page.getByLabel('Server address').fill(HOST);
  await accessible(page);
  await button(page, 'Connect').click();
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await accessible(page);
  await button(page, 'Sign in').click();
  await expect(page.getByText('What are you looking for?')).toBeVisible();
  expect(errors).toEqual([]);
  return page;
}
const find = async (page: Page, words: string, name: RegExp) => {
  await tab(page, /^Find/);
  await page.getByPlaceholder('Drill, passport, blue bin…').fill(words);
  await button(page, name).click();
};
const back = (page: Page) => button(page, 'Back').click();
const syncNow = async (page: Page) => {
  await tab(page, /^More/);
  await button(page, /^Connection/).click();
  await button(page, 'Sync now').click();
  await expect(page.getByText(/Everything is sent/)).toBeVisible();
  await back(page);
};

test.beforeAll(async ({ browser }) => {
  host = spawn(process.execPath, ['phone-host.mjs', '7449', process.env.WIMS_URL ?? 'http://localhost:7441'], { stdio: 'inherit' });
  ({ api, home } = await ready(browser, true));
  await expect
    .poll(() =>
      fetch(`${HOST}/health`).then(
        (r) => r.ok,
        () => false,
      ),
    )
    .toBe(true);
  [maya, priya] = [await phone(browser, OWNER.email), await phone(browser, 'priya@example.com')];
});
test.afterAll(() => void host.kill());

test('AT-21, NET-8 an item added on one phone is found on the other', async () => {
  await tab(priya, /^Add/);
  await button(priya, /^One item/).click();
  await priya.getByLabel('Name', { exact: true }).fill('Head torch');
  await button(priya, 'Choose place').click();
  await button(priya, 'Look inside Garage').click();
  await button(priya, 'Choose Garage').click();
  await button(priya, 'Save item').click();
  await expect(priya.getByText('Go to the garage. The head torch is there.')).toBeVisible();
  await syncNow(priya);
  await syncNow(maya);
  await find(maya, 'head torhc', /^Head torch/);
  await expect(maya.getByText(/In the garage|Go to the garage/).first()).toBeVisible();
  await back(maya);
});
test('AT-11, AUD-9 two phones move one item offline, and the second person chooses', async () => {
  for (const [page, place] of [
    [maya, /^Garage/],
    [priya, /^Garage/],
  ] as const) {
    await find(page, 'drill', /^Cordless drill/);
    await expect(page.getByText('Who has looked for it')).toBeVisible();
    await page.context().setOffline(true);
    await button(page, 'Move').click();
    if (page === maya) await button(page, place).click();
    else {
      await button(page, 'Look inside Garage').click();
      await button(page, /^Metal rack 1/).click();
    }
    await expect(page.getByText(/^Moved to/)).toBeVisible();
    await back(page);
  }
  await maya.context().setOffline(false);
  await syncNow(maya);
  await priya.context().setOffline(false);
  await expect(priya.getByText('Where should it be?')).toBeVisible({ timeout: 20_000 });
  await accessible(priya);
  await button(priya, /^Your choice/).click();
  await expect
    .poll(async () => (await api.get<{ items: { path: string }[] }>(`/workspaces/${home}/items?q=cordless drill`)).items[0]!.path)
    .toBe('Garage › Metal rack 1');
});
test('WEB-8 every phone screen opens and passes the accessibility rules', async () => {
  test.setTimeout(120_000);
  const problems: string[] = [];
  const seen = async () => {
    await maya.waitForTimeout(300);
    problems.push(...(await violations(maya)));
  };
  await syncNow(maya);
  for (const name of [/^Find/, /^Places/, /^Add/, /^Loans/, /^More/]) {
    await tab(maya, name);
    await seen();
  }
  for (const name of [
    /^Messages/,
    /^All items/,
    /^Transfers/,
    /^Activity/,
    /^Deleted items/,
    /^Workspace and members/,
    /^Your account/,
    /^Connection/,
  ]) {
    await tab(maya, /^More/);
    await button(maya, name).click();
    await seen();
    await back(maya);
  }
  await find(maya, 'drill', /^Cordless drill/);
  await seen();
  await button(maya, 'Lend').click();
  await seen();
  await button(maya, 'Close').click();
  await button(maya, 'Edit').click();
  await seen();
  await back(maya);
  await button(maya, 'It’s not here').click();
  await seen();
  expect([...new Set(problems)]).toEqual([]);
});
test('MEM-2 a removed member loses the workspace on their phone', async () => {
  const list = await api.get<{ members: { userId: string; name: string }[] } | { userId: string; name: string }[]>(
    `/workspaces/${home}/members`,
  );
  const members = Array.isArray(list) ? list : list.members;
  await api.send('DELETE', `/workspaces/${home}/members/${members.find((m) => m.name === 'Priya')!.userId}`);
  await priya.reload();
  await expect(priya.getByText('Primary house')).toHaveCount(0, { timeout: 20_000 });
  await expect(priya.getByText('Create your first workspace')).toBeVisible();
});

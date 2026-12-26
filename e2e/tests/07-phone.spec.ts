import { expect, test, type Page } from '@playwright/test';
import { accessible, ready, violations, OWNER, type Api } from '../helpers';
import { button, phone, phoneHost, syncNow, tab } from '../phone';

// The phone app's own code, in its browser build, against a real server. Phones run the short Maestro test as well.
test.describe.configure({ mode: 'serial' });
let host: Awaited<ReturnType<typeof phoneHost>>;
let api: Api;
let home: string;
let maya: Page;
let priya: Page;

const find = async (page: Page, words: string, name: RegExp) => {
  await tab(page, /^Find/);
  await page.getByPlaceholder('Drill, passport, blue bin…').fill(words);
  await button(page, name).click();
};
const back = (page: Page) => button(page, 'Back').click();

test.beforeAll(async ({ browser }) => {
  ({ api, home } = await ready(browser, true));
  host = await phoneHost(7438);
  [maya, priya] = [await phone(browser, host.url, OWNER.email), await phone(browser, host.url, 'priya@example.com')];
});
test.afterAll(() => host.stop());

test('AT-21, NET-8 an item added on one phone is found on the other', async () => {
  await tab(priya, /^Add/);
  await button(priya, 'Other ways to add').click();
  await button(priya, /^Type one item/).click();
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
    /^Packing lists/,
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
  await tab(maya, /^Places/);
  await maya
    .getByRole('button', { name: /^Garage/ })
    .first()
    .click();
  await seen();
  await button(maya, 'Label').click();
  await seen();
  await button(maya, 'Close').click();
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

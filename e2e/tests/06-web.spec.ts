import { expect, test } from '@playwright/test';
import { Api, as, OWNER, ready } from '../helpers';

test.beforeAll(async ({ browser }) => {
  await (await ready(browser, true)).page.context().close();
});

test('WEB-7 when the server can’t be reached, the page says so, stops changes, and recovers by itself', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto('/items');
  await page.getByRole('link', { name: /Cordless drill/ }).click();
  await page.getByRole('button', { name: 'Took it' }).waitFor();
  await page.waitForLoadState('networkidle');
  await page.context().setOffline(true);
  await page.getByRole('button', { name: 'Took it' }).click();
  // Shown after the second try, so nothing is still on its way when the connection returns.
  await expect(page.getByRole('alert').getByText(/Can’t reach the server\. Check your connection/)).toBeVisible();
  await expect(page.getByText('Can’t reach the server. Trying again…')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Took it' })).toBeDisabled();
  await page.context().setOffline(false);
  await expect(page.getByText('Can’t reach the server. Trying again…')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Took it' })).toBeEnabled();
});

test('WEB-9, LOC-7, NET-7 a sheet of labels holds only the permanent place ID', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  const api = new Api(page.request);
  const home = await api.space('Primary house');
  const rack = await api.place(home, 'Metal rack 1');
  await page.goto(`/labels?place=${rack}`);
  const label = page.locator('.sticker img').first();
  await expect(label).toHaveAttribute('data-place', rack);
  await page.getByRole('button', { name: 'Tick all', exact: true }).click();
  expect(await page.locator('.sticker').count()).toBeGreaterThan(2);
  const pdf = await page.pdf({ preferCSSPageSize: true });
  expect(pdf.length).toBeGreaterThan(1000);
});

test('WEB-8 a person can find things from the keyboard alone', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.getByLabel('Search items and places').first().focus();
  await page.keyboard.type('drill');
  // The item is also in the list of recent ones, which the results replace.
  await expect(page.getByRole('heading', { name: 'Found in Primary house' })).toBeVisible();
  await expect(page.getByRole('link', { name: /Cordless drill/ })).toBeVisible();
  for (let n = 0; n < 12; n++) {
    await page.keyboard.press('Tab');
    if (/Cordless drill/.test((await page.locator(':focus').textContent()) ?? '')) break;
  }
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { level: 1, name: 'Cordless drill' })).toBeVisible();
});

import { readFile } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { accessible, Api, as, OWNER, ready } from '../helpers';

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

test('MOV-11 a packing list for a trip is made, packed, ticked off on arrival and deleted', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto('/packing');
  await page.getByLabel('Name of the trip').fill('Lake weekend');
  await page.getByRole('button', { name: 'Make a list' }).click();
  await page.getByRole('heading', { level: 1, name: 'Lake weekend' }).waitFor();
  await page.getByRole('button', { name: 'Add things' }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Cordless drill/ })
    .click();
  await expect(page.getByText('Cordless drill is on the list.')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  await expect(page.getByText('0 of 1 packed')).toBeVisible();
  const box = page.getByRole('checkbox', { name: 'Cordless drill' });
  await box.click();
  await expect(page.getByText('1 of 1 packed')).toBeVisible();
  await expect(box).toBeChecked();
  // Opened again at the other end, it is ready for the arrival.
  await page.reload();
  await expect(box).not.toBeChecked();
  await box.click();
  await expect(page.getByText('1 of 1 arrived')).toBeVisible();
  await accessible(page);
  await page.screenshot({ path: 'test-results/shots/web-packing.png', fullPage: true });
  await page.getByRole('button', { name: 'Delete this list' }).click();
  await expect(page.getByText('No packing lists yet.')).toBeVisible();
});

test('ITM-10 an owner downloads everything as a file', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto('/items');
  const waiting = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Export as a file' }).click();
  const file = await waiting;
  expect(file.suggestedFilename()).toMatch(/^Primary house .*\.zip$/);
  expect((await readFile(await file.path())).subarray(0, 2).toString()).toBe('PK');
});

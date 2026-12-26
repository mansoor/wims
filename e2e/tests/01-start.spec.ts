import { expect, test } from '@playwright/test';
import { accessible, as, OWNER, PASSWORD, signIn } from '../helpers';

test.describe.configure({ mode: 'serial' });

test('SRV-1, SRV-2, WEB-1, AT-12 a new server opens on its setup page and makes the first account', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Set up WIMS' })).toBeVisible();
  await accessible(page);
  await page.getByLabel('Your name').fill(OWNER.name);
  await page.getByLabel('Email').fill(OWNER.email);
  await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await page.getByLabel('Password again').fill('something else entirely');
  await page.getByLabel('Name', { exact: true }).fill('Primary house');
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByText('The two passwords aren’t the same.')).toBeVisible();
  await page.getByLabel('Password again').fill(PASSWORD);
  await page.getByRole('button', { name: 'Finish' }).click();
  await expect(page.getByRole('heading', { name: 'What are you looking for?' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Switch workspace. Now in Primary house' })).toBeVisible();
});

test('WEB-1 signing in with a wrong password says so, and signing out ends the session', async ({ page }) => {
  await signIn(page, OWNER.email, 'not the password');
  await expect(page.getByRole('alert')).toBeVisible();
  await accessible(page);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'What are you looking for?' })).toBeVisible();
  await page.goto('/account');
  await page.getByRole('button', { name: 'Sign out', exact: true }).first().click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('WS-1, WS-2, WS-3 workspaces are created, switched in two taps and remembered', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  for (const [name, type] of [
    ['Vacation home', 'vacation_home'],
    ['Office', 'office'],
  ] as const) {
    await page.goto('/workspaces/new');
    await page.getByLabel('Name', { exact: true }).fill(name);
    await page.getByLabel('Type').selectOption(type);
    await page.getByLabel('Address (optional)').fill('1 Lake Road');
    await page.getByRole('button', { name: 'Create workspace' }).click();
    await expect(page.getByRole('button', { name: `Switch workspace. Now in ${name}` })).toBeVisible();
  }
  await page.getByRole('button', { name: /^Switch workspace/ }).click();
  await accessible(page);
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Vacation home/ })
    .click();
  await expect(page.getByRole('button', { name: 'Switch workspace. Now in Vacation home' })).toBeVisible();
  // A new browser opens where this person was last.
  await expect(async () => {
    const other = await as(browser, OWNER.email);
    await expect(other.getByRole('button', { name: 'Switch workspace. Now in Vacation home' })).toBeVisible({ timeout: 2000 });
    await other.context().close();
  }).toPass();
  await page.getByRole('button', { name: /^Switch workspace/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Primary house/ })
    .click();
  await page.goto('/workspace');
  await page.getByRole('button', { name: 'Edit', exact: true }).click();
  await page.getByLabel('Add a cover photo').setInputFiles('fixtures/garage.jpg');
  await expect(page.getByRole('img', { name: 'Photo of Primary house' })).toBeAttached();
});

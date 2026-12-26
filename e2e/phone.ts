import { spawn } from 'node:child_process';
import { expect, type Browser, type Page } from '@playwright/test';
import { accessible, PASSWORD } from './helpers';

/** The phone app's own code, in its browser build, passed on to the test server. Each test file uses its own port. */
export async function phoneHost(port: number) {
  const url = `http://localhost:${port}`;
  const host = spawn(process.execPath, ['phone-host.mjs', String(port), process.env.WIMS_URL ?? 'http://localhost:7441'], {
    stdio: 'inherit',
  });
  await expect
    .poll(() =>
      fetch(`${url}/health`).then(
        (r) => r.ok,
        () => false,
      ),
    )
    .toBe(true);
  return { url, stop: () => void host.kill() };
}
export const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name }).filter({ visible: true }).last();
/** Goes back to the tabs first, when a screen is open on top of them. */
export const tab = async (page: Page, name: RegExp) => {
  const target = page.getByRole('tab', { name }).filter({ visible: true });
  await expect(async () => {
    if (!(await target.count())) await button(page, 'Back').click({ timeout: 1000 });
    await target.click({ timeout: 1000 });
  }).toPass();
};
export async function phone(browser: Browser, url: string, email: string) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(url);
  await page.getByLabel('Server address').fill(url);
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
export const syncNow = async (page: Page) => {
  await tab(page, /^More/);
  await button(page, /^Connection/).click();
  await button(page, 'Sync now').click();
  await expect(page.getByText(/Everything is sent/)).toBeVisible();
  await button(page, 'Back').click();
};

import { expect, test, type Page } from '@playwright/test';
import { accessible, Api, as, ready, KID, mailTo, OWNER, PASSWORD, SAM, signIn } from '../helpers';

test.describe.configure({ mode: 'serial' });
let page: Page;
let api: Api;
test.beforeAll(async ({ browser }) => {
  ({ page, api } = await ready(browser, true));
});

async function invite(browser: import('@playwright/test').Browser, who: typeof SAM, role: string) {
  await page.goto('/workspace');
  await page.getByRole('button', { name: 'Invite someone' }).click();
  await page.getByLabel('Role in Primary house').selectOption(role);
  await accessible(page);
  await page.getByRole('button', { name: 'Create invitation' }).click();
  const link = await page.getByLabel('Link').inputValue();
  const ctx = await browser.newContext();
  const guest = await ctx.newPage();
  const url = new URL(link);
  await guest.goto(url.pathname + url.search + url.hash);
  await guest.getByLabel('Your name').fill(who.name);
  await guest.getByLabel('Email').fill(who.email);
  await guest.getByLabel('Password', { exact: true }).fill(PASSWORD);
  await guest.getByLabel('Password again').fill(PASSWORD);
  await accessible(guest);
  await guest.getByRole('button', { name: /Join|Create/ }).click();
  await expect(guest.getByRole('button', { name: 'Switch workspace. Now in Primary house' })).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  return guest;
}

test('MEM-1, ACC-1, WEB-2 a member joins by link and can add and move, but not manage members', async ({ browser }) => {
  const sam = await invite(browser, SAM, 'member');
  await sam.goto('/items');
  await expect(sam.getByRole('link', { name: 'Add item' })).toBeVisible();
  await sam.goto('/workspace');
  await expect(sam.getByText('Maya')).toBeVisible();
  await expect(sam.getByRole('button', { name: 'Invite someone' })).toHaveCount(0);
  await sam.goto('/admin');
  await expect(sam.getByRole('heading', { name: 'Nothing here' })).toBeVisible();
});

test('AUD-7, WEB-2 a viewer can search and look, and sees no buttons that change things', async ({ browser }) => {
  const kid = await invite(browser, KID, 'viewer');
  await kid.getByLabel('Search items and places').first().fill('drill');
  await kid
    .getByRole('link', { name: /Cordless drill/ })
    .first()
    .click();
  await expect(kid.getByRole('heading', { level: 1, name: 'Cordless drill' })).toBeVisible();
  for (const name of ['Took it', 'Move', 'Lend', 'Delete', 'Edit'])
    await expect(kid.getByRole('button', { name, exact: true })).toHaveCount(0);
  await expect(kid.getByRole('link', { name: 'Activity' })).toHaveCount(0);
});

test('AUD-2, AUD-10 the person who comes up empty sees who looked last and asks them', async ({ browser }) => {
  await signIn(page).catch(() => undefined);
  const sam = await as(browser, SAM.email);
  await sam.getByLabel('Search items and places').first().fill('drill');
  await sam
    .getByRole('link', { name: /Cordless drill/ })
    .first()
    .click();
  await expect(sam.getByRole('heading', { level: 1, name: 'Cordless drill' })).toBeVisible();
  await page.goto('/items');
  await page.getByRole('link', { name: /Cordless drill/ }).click();
  await page
    .getByRole('link', { name: 'It’s not here' })
    .or(page.getByRole('button', { name: 'It’s not here' }))
    .click();
  await expect(page.getByText('Last person to look for it')).toBeVisible();
  await page.getByRole('button', { name: 'Ask Sam “Do you have this?”' }).click();
  await sam.goto('/messages');
  await accessible(sam);
  await sam.getByRole('button', { name: 'Yes' }).click();
  await expect(sam.getByText('You answered yes')).toBeVisible();
  await page.reload();
  await expect(page.getByText('Sam answered: yes, I have it.')).toBeVisible();
});

test('MEM-2, MEM-4 an owner changes a role, and activity shows who did what', async () => {
  await page.goto('/workspace');
  await page.getByLabel('Role of Sam').selectOption('viewer');
  await expect(page.getByText('Can search and look')).toHaveCount(2);
  await page.getByLabel('Role of Sam').selectOption('member');
  await expect(page.getByText('Can search and look')).toHaveCount(1);
  await page.goto('/activity');
  await expect(page.getByText(/added Cordless drill/)).toBeVisible();
  await accessible(page);
});

test('WS-6 the owner sees what a deleted workspace holds, and can restore it', async () => {
  await page.getByRole('button', { name: /^Switch workspace/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Office/ })
    .click();
  await page.goto('/workspace');
  await page.getByRole('button', { name: 'Delete workspace' }).click();
  await expect(page.getByRole('dialog').getByText('0 open loans')).toBeVisible();
  await page.getByLabel('Type “Office” to confirm').fill('Office');
  await page.getByRole('dialog').getByRole('button', { name: 'Delete workspace' }).click();
  await expect(page.getByRole('heading', { name: 'What are you looking for?' })).toBeVisible();
  await page.goto('/workspace');
  await page.getByRole('button', { name: 'Restore' }).click();
  await expect.poll(() => api.space('Office')).toBeTruthy();
});

test('WEB-4, SRV-5, ACC-5, ACC-6, AT-9 email is set up in the browser, and a reset link then works once', async ({ browser }) => {
  test.skip(!process.env.WIMS_MAIL, 'Needs the test mail server, which the Docker run has');
  await page.goto('/admin');
  await accessible(page);
  await page.getByLabel('Home address').fill(process.env.WIMS_URL!);
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved.')).toBeVisible();
  await page.getByRole('button', { name: 'Set up email' }).click();
  await page.getByLabel('Mail server').fill(new URL(process.env.WIMS_MAIL!).hostname);
  await page.getByLabel('Port', { exact: true }).fill('1025');
  await page.getByLabel('Send from').fill('home@example.com');
  await page.getByRole('button', { name: 'Save and send a test to me' }).click();
  await expect(page.getByRole('dialog').getByText(/sent/i).last()).toBeVisible();
  await mailTo(page, OWNER.email, /test/i);

  const ctx = await browser.newContext();
  const kid = await ctx.newPage();
  await kid.goto('/');
  await kid.getByRole('link', { name: 'Forgot password?' }).click();
  await kid.getByRole('heading', { name: 'Forgot password' }).waitFor();
  await kid.getByLabel('Email').fill(KID.email);
  await kid.getByRole('button', { name: 'Send me a link' }).click();
  await expect(kid.getByText(/a link is on its way/)).toBeVisible();
  const text = await mailTo(page, KID.email, /password/i);
  const link = new URL(/https?:\/\/\S+\/reset#\S+/.exec(text)![0]);
  const open = async () => {
    await kid.goto('about:blank');
    await kid.goto(link.pathname + link.hash);
    await kid.getByLabel('New password', { exact: true }).fill(`${PASSWORD} two`);
    await kid.getByLabel('Password again').fill(`${PASSWORD} two`);
    await kid.getByRole('button', { name: 'Change password' }).click();
  };
  await open();
  await expect(kid.getByRole('heading', { name: 'Password changed' })).toBeVisible();
  await open();
  await expect(kid.getByRole('alert')).toBeVisible();
});

test('WEB-4, ACC-5, AT-15 the admin makes a one-time code, which resets a password without email', async ({ browser }) => {
  await page.goto('/admin');
  await page.getByRole('button', { name: 'Reset code for Kid' }).click();
  await page.getByRole('button', { name: 'Create code' }).click();
  const code = (await page.getByRole('dialog').locator('.code').textContent())!.trim();
  const kid = await (await browser.newContext()).newPage();
  await kid.goto('/forgot');
  await kid.getByRole('button', { name: 'I have a one-time code' }).click();
  await kid.getByLabel('Email').fill(KID.email);
  await kid.getByLabel('Code').fill(code);
  await kid.getByLabel('New password', { exact: true }).fill(PASSWORD);
  await kid.getByLabel('Password again').fill(PASSWORD);
  await kid.getByRole('button', { name: 'Change password' }).click();
  await expect(kid.getByRole('heading', { name: 'Password changed' })).toBeVisible();
  await signIn(kid, KID.email);
  await expect(kid.getByRole('heading', { name: 'What are you looking for?' })).toBeVisible();
});

test('ACC-3, ACC-4, ACC-9, AT-10 changing the password and signing out another device', async ({ browser }) => {
  const sam = await as(browser, SAM.email);
  const other = await as(browser, SAM.email);
  await sam.goto('/account');
  await accessible(sam);
  await sam.getByRole('button', { name: 'Change password' }).click();
  await sam.getByLabel('Current password').fill('wrong one here');
  await sam.getByLabel('New password', { exact: true }).fill(`${PASSWORD} three`);
  await sam.getByLabel('Password again').fill(`${PASSWORD} three`);
  await sam.getByRole('dialog').getByRole('button', { name: 'Change password' }).click();
  await expect(sam.getByRole('dialog').locator('.field-error')).toBeVisible();
  await sam.getByLabel('Current password').fill(PASSWORD);
  await sam.getByRole('dialog').getByRole('button', { name: 'Change password' }).click();
  await expect(sam.getByText(/Password changed/)).toBeVisible();
  await other.reload();
  await expect(other.getByRole('heading', { name: 'Sign in' })).toBeVisible();
  await expect(sam.getByText('This device')).toBeVisible();
});

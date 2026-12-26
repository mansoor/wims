// Pictures of the phone app's screens, from its browser build.
// BROWSER_CHANNEL=msedge WIMS_SAMPLE_PASSWORD=… node phone-shots.mjs <phone host address> <folder> [names]
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';

const [address, folder, ...only] = process.argv.slice(2);
mkdirSync(folder, { recursive: true });
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || undefined });
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
page.on('pageerror', (e) => console.log('ERROR', e.message));
page.on('console', (m) => m.type() === 'error' && console.log('CONSOLE', m.text().slice(0, 300)));
const shot = async (name) => {
  await page.waitForTimeout(500);
  if (!only.length || only.some((o) => name.includes(o))) await page.screenshot({ path: `${folder}/${name}.png` });
};
const button = (name) => page.getByRole('button', { name, exact: true }).filter({ visible: true }).last();
const tab = (name) => page.getByRole('tab', { name }).click();
const back = () => button('Back').click();
const steps = [
  async () => {
    await page.goto(address);
    await page.getByLabel('Server address').waitFor({ timeout: 20000 });
    await shot('server-address');
    await page.getByLabel('Server address').fill(address);
    await button('Connect').click();
    await page.getByLabel('Email').waitFor();
    await shot('sign-in');
    await page.getByLabel('Email').fill('maya@example.com');
    await page.getByLabel('Password', { exact: true }).fill(process.env.WIMS_SAMPLE_PASSWORD);
    await button('Sign in').click();
    await page.getByText('What are you looking for?').waitFor();
    await page.waitForTimeout(2500);
  },
  async () => {
    await shot('01-find');
    await page.getByRole('button', { name: /^Switch workspace/ }).click();
    await shot('01b-find-switch-workspace');
    await button('Close').click();
  },
  async () => {
    await page.getByPlaceholder('Drill, passport, blue bin…').fill('drill');
    await shot('find-results');
    await page
      .getByRole('button', { name: /^Cordless drill/ })
      .first()
      .click();
    await shot('02-directions-rack');
    await button('2. Shelf').click();
    await shot('02b-directions-shelf');
    await button('3. Bin').click();
    await shot('02c-directions-bin');
    await page.mouse.move(200, 500);
    await page.mouse.wheel(0, 700);
    await shot('item-more');
    await button('It’s not here').click();
    await shot('03-not-here');
    await back();
    await button('Edit').click();
    await shot('item-edit');
    await back();
    await button('Lend').click();
    await shot('lend');
    await button('Close').click();
    await button('Move').click();
    await shot('place-picker');
    await button('Close').click();
    await back();
  },
  async () => {
    await tab('Places');
    await shot('places');
    await page.getByRole('button', { name: /^Garage/ }).click();
    await shot('place-garage');
    await page.mouse.wheel(0, 900);
    await shot('place-garage-2');
    await back();
    await button('Add a place').click();
    await shot('place-new');
    await back();
  },
  async () => {
    await tab('Add');
    await shot('add');
    await page.getByRole('button', { name: /^One item/ }).click();
    await shot('05-add-one-item');
    await back();
  },
  async () => {
    await tab('Loans');
    await shot('07-loans-lent');
    await page.getByRole('tab', { name: /^Borrowed/ }).click();
    await shot('07b-loans-borrowed');
    await tab('Loans');
  },
  async () => {
    await tab(/^More/);
    await shot('more');
    for (const [link, name] of [
      ['Messages', 'messages'],
      ['All items', 'items'],
      ['Transfers', 'transfers'],
      ['Activity', 'activity'],
      ['Workspace and members', 'workspace'],
      ['Your account', 'account'],
      ['Connection', 'connection'],
    ]) {
      await page
        .getByRole('button', { name: new RegExp(`^${link}`) })
        .filter({ visible: true })
        .last()
        .click();
      await page.waitForTimeout(700);
      await shot(name);
      if (name === 'transfers') {
        await button('Send something').click();
        await page.getByPlaceholder('Search items').fill('tent');
        await page
          .getByRole('button', { name: /^Four-person tent/ })
          .last()
          .click();
        await shot('06-send-to-another-property');
        await back();
      }
      await back();
    }
  },
];
for (const step of steps) {
  try {
    await step();
  } catch (e) {
    console.log('STEP FAILED', e.message.split('\n').slice(0, 6).join('\n'));
    await page.screenshot({ path: `${folder}/failed.png` });
    break;
  }
}
await browser.close();

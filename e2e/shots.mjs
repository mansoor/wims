// Takes a picture of every web screen: node shots.mjs <address> <folder> [desktop|phone] [name...]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';

const [base, out, only, ...names] = process.argv.slice(2);
const password = process.env.WIMS_SAMPLE_PASSWORD;
mkdirSync(out, { recursive: true });
const browser = await chromium.launch(process.env.BROWSER_CHANNEL ? { channel: process.env.BROWSER_CHANNEL } : {});
const sizes = { desktop: { width: 1360, height: 900 }, phone: { width: 390, height: 844 } };
const problems = [];
async function shoot(kind) {
  const ctx = await browser.newContext({
    viewport: sizes[kind],
    deviceScaleFactor: 1.5,
    reducedMotion: 'reduce',
    ...(kind === 'phone' ? { hasTouch: true } : {}),
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`${page.url()}: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && problems.push(`${page.url()}: ${m.text().slice(0, 200)}`));
  const snap = async (name, full = false) => {
    if (names.length && !names.includes(name)) return;
    await page.waitForLoadState('networkidle');
    await page.screenshot({ path: `${out}/${kind}-${name}.png`, fullPage: full });
  };
  await page.goto(base);
  await page.getByRole('button', { name: 'Sign in' }).waitFor();
  await snap('sign-in');
  await page.getByLabel('Email').fill('maya@example.com');
  await page.getByLabel('Password').fill(password);
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByRole('heading', { name: 'What are you looking for?' }).waitFor();
  const get = (url) => page.evaluate((u) => fetch(`/api${u}`).then((r) => r.json()), url);
  const { workspaces } = await get('/workspaces');
  const house = workspaces.find((w) => w.name === 'Primary house').id;
  const { places } = await get(`/workspaces/${house}/places`);
  const place = (name) => places.find((p) => p.name === name).id;
  const drill = (await get('/search?q=cordless')).items[0].id;
  const pages = {
    find: '/',
    search: '/?q=dril',
    item: `/items/${drill}`,
    missing: `/items/${drill}/missing`,
    places: '/places',
    garage: `/places/${place('Garage')}`,
    items: '/items',
    add: '/add',
    loans: '/loans',
    transfers: '/transfers',
    send: `/transfers/new?places=${place('Camping bin')}&from=${house}`,
    activity: '/activity',
    messages: '/messages',
    workspace: '/workspace',
    account: '/account',
    labels: '/labels',
    more: '/more',
    admin: '/admin',
  };
  for (const [name, url] of Object.entries(pages)) {
    if (names.length && !names.includes(name)) continue;
    await page.goto(base + url);
    await page.getByRole('heading', { level: 1 }).waitFor();
    if (name === 'garage' && kind === 'desktop') await page.getByRole('button', { name: 'Metal rack 1' }).click();
    if (name === 'items' && kind === 'desktop')
      for (const i of ['Cordless drill', 'Headlamp', 'Four-person tent']) await page.getByLabel(`Select ${i}`).check();
    await snap(name, true);
  }
  await ctx.close();
}
await Promise.all((only && sizes[only] ? [only] : ['desktop', 'phone']).map(shoot));
await browser.close();
console.log(problems.length ? [...new Set(problems)].join('\n') : 'No errors in the console.');

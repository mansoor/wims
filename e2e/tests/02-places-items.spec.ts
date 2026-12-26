import { expect, test, type Page } from '@playwright/test';
import { accessible, Api, ready, newId } from '../helpers';

test.describe.configure({ mode: 'serial' });
let page: Page;
let api: Api;
test.beforeAll(async ({ browser }) => {
  ({ page, api } = await ready(browser));
});

async function addPlace(button: string, kind: RegExp, name: string, more?: () => Promise<void>) {
  await page.getByRole('button', { name: button, exact: true }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: kind }).check({ force: true });
  await dialog.getByLabel('Name', { exact: true }).fill(name);
  await more?.();
  await dialog.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(dialog).toBeHidden();
}

test('AT-14, AI-4, LOC-1, LOC-2 with AI off, a room, a rack, its shelves and a bin are typed in', async () => {
  const settings = await api.get<{ ai: { rooms: { provider: string } } }>('/admin/settings');
  expect(settings.ai.rooms.provider).toBe('none');
  await page.goto('/places');
  await addPlace('Add a place', /Room/, 'Garage');
  await expect(page.getByRole('heading', { level: 1, name: 'Garage' })).toBeVisible();
  await addPlace('Add a place', /Furniture/, 'Metal rack 1', async () => {
    await page.getByLabel('How many inside?').fill('3');
    await page.getByText('Help people find it').click();
    await page.getByLabel('Next to what?').fill('left of the water heater');
    await accessible(page);
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Metal rack 1' })).toBeVisible();
  const home = await api.space('Primary house');
  const { places } = await api.get<{ places: { name: string; parentId: string | null }[] }>(`/workspaces/${home}/places`);
  expect(places.filter((p) => p.name.startsWith('Shelf')).length).toBe(3);
  await page
    .getByRole('link', { name: /^Garage/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Garage' })).toBeVisible();
  await accessible(page);
});

test('SCN-6, LOC-4 a photo of the room gets an outline drawn by hand', async () => {
  await page.getByLabel('Add a photo').setInputFiles('fixtures/garage.jpg');
  await expect(page.getByRole('img', { name: 'Photo of Garage' })).toBeVisible();
  await page.getByRole('button', { name: 'Fix outlines' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Which place?').selectOption({ index: 1 });
  // The upload may still be on its way. The page asks again until the photo is there.
  const photo = dialog.getByRole('img', { name: 'Photo of Garage' });
  await expect
    .poll(() => photo.evaluate((i: HTMLImageElement) => i.naturalWidth, null, { timeout: 5000 }).catch(() => 0))
    .toBeGreaterThan(0);
  const layer = dialog.locator('.draw-layer');
  const box = (await layer.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.08, box.y + box.height * 0.18);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.88, { steps: 6 });
  await page.mouse.up();
  await dialog.getByRole('button', { name: 'Save outline' }).click();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('button', { name: /Metal rack 1/ }).first()).toBeVisible();
});

test('AT-14, ITM-2, ITM-3, ITM-5, ITM-6 an item is typed in with a photo, and the next one keeps the place', async () => {
  await page.goto('/add');
  await page.getByLabel('Name', { exact: true }).fill('Cordless drill');
  await page.getByLabel(/^Add a photo/).setInputFiles('fixtures/drill.jpg');
  await page.getByRole('button', { name: /^(Choose|Change) place/ }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Search places').fill('shelf 2');
  await dialog
    .getByRole('button', { name: /Shelf 2/ })
    .first()
    .click();
  const choose = dialog.getByRole('button', { name: 'Choose Shelf 2' });
  if (await choose.isVisible().catch(() => false)) await choose.click();
  await expect(dialog).toBeHidden();
  await page.getByLabel('Tags').fill('power tool, blue');
  await accessible(page);
  await page.getByRole('button', { name: 'Save, add next' }).click();
  await expect(page.getByText('Cordless drill was added.')).toBeVisible();
  await expect(page.getByLabel('Name', { exact: true })).toHaveValue('');
  await expect(page.getByText(/Garage › Metal rack 1 › Shelf 2|Shelf 2/).first()).toBeVisible();
  await page.getByLabel('Name', { exact: true }).fill('Drill bits');
  await page.getByRole('button', { name: 'Save item' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Drill bits' })).toBeVisible();
});

test('FND-1, FND-2, AT-2 searching finds it despite a typo, and shows the way with words and photos', async () => {
  await page.goto('/');
  await page.getByLabel('Search items and places').first().fill('cordles dril');
  await page
    .getByRole('link', { name: /Cordless drill/ })
    .first()
    .click();
  await expect(page.getByRole('heading', { level: 1, name: 'Cordless drill' })).toBeVisible();
  await expect(page.getByText(/water heater/).first()).toBeVisible();
  await expect(page.locator('.steps .mark').first()).toBeVisible();
  await accessible(page);
});

test('ITM-9 a deleted item can be brought back', async () => {
  await page.goto('/items');
  await page.getByRole('link', { name: /Drill bits/ }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('Deleted. You can restore it for 30 days.')).toBeVisible();
  await page.goto('/items/deleted');
  await accessible(page);
  await page.getByRole('button', { name: /Restore/ }).click();
  await expect(page.getByText('Drill bits is back.')).toBeVisible();
});

test('WEB-3, AT-22 ten items are ticked in the table and sent to the vacation home in one action', async () => {
  const home = await api.space('Primary house');
  const away = await api.space('Vacation home');
  for (let n = 1; n <= 10; n++)
    await api.send('POST', `/workspaces/${home}/items`, { id: newId(), name: `Camp plate ${n}`, placeId: null });
  await page.goto('/items');
  await page.getByLabel('Filter by words').fill('camp plate');
  await expect(page.getByRole('row')).toHaveCount(11);
  await page.getByLabel('Select all on this page').check();
  await expect(page.getByText('10 items selected')).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Send to another property' }).click();
  await page.getByLabel('To', { exact: true }).selectOption({ label: 'Vacation home' });
  await accessible(page);
  await page.getByRole('button', { name: 'Send 10 items' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Transfers' })).toBeVisible();
  await expect(page.getByText('On the way from here')).toBeVisible();
  const found = await api.get<{ items: { status: { kind?: string; text: string } }[] }>(`/workspaces/${home}/items?q=camp plate`);
  expect(found.items.length).toBe(10);
  for (const i of found.items) expect(i.status.text).toMatch(/transit|way/i);

  // MOV-3, MOV-4: someone there confirms it arrived.
  await page.getByRole('button', { name: /^Switch workspace/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Vacation home/ })
    .click();
  await page.goto('/transfers');
  await page.getByRole('button', { name: /^Arrived/ }).click();
  await page.getByRole('button', { name: 'Confirm it arrived' }).click();
  await expect(page.getByText('Saved that it arrived.')).toBeVisible();
  const there = await api.get<{ total: number }>(`/workspaces/${away}/items?q=camp plate&status=unsorted`);
  expect(there.total).toBe(10);
  await page.getByRole('button', { name: /^Switch workspace/ }).click();
  await page
    .getByRole('dialog')
    .getByRole('button', { name: /Primary house/ })
    .click();
});

test('AUD-4, FND-7 took it, put back, not here and missing', async () => {
  await page.goto('/items');
  await page.getByRole('link', { name: /Cordless drill/ }).click();
  await page.getByRole('button', { name: 'Took it' }).click();
  await expect(page.getByText('Saved that you have it.')).toBeVisible();
  await page.getByRole('button', { name: 'Put back' }).click();
  await expect(page.getByText('Saved that it’s back.')).toBeVisible();
  await page
    .getByRole('link', { name: 'It’s not here' })
    .or(page.getByRole('button', { name: 'It’s not here' }))
    .click();
  await expect(page.getByRole('heading', { level: 1, name: /Cordless drill is not in/ })).toBeVisible();
  await accessible(page);
  await page.getByRole('button', { name: 'Mark missing' }).click();
  await expect(page.getByText(/Marked missing\. You’ll be told/)).toBeVisible();
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Missing' })).toBeVisible();
  await page.goto('/items');
  await page.getByRole('link', { name: /Cordless drill/ }).click();
  await page.getByRole('button', { name: 'Found it' }).click();
  await expect(page.getByText('In place').first()).toBeVisible();
});

test('LON-1, LON-4, LON-5 lending, the loan list and a return with its condition', async () => {
  await page.getByRole('button', { name: 'Lend', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Who is borrowing it?').fill('Dave');
  await dialog.getByLabel(/Due back/).fill('2030-01-05');
  await accessible(page);
  await dialog.getByRole('button', { name: 'Lend it', exact: true }).click();
  await expect(page.getByText('Lent to Dave').first()).toBeVisible();
  await page.goto('/loans');
  await accessible(page);
  await page.getByRole('button', { name: 'Returned: Cordless drill' }).click();
  await page.getByLabel('What condition is it in?').fill('Good');
  await expect(
    page
      .getByRole('dialog')
      .getByText(/Shelf 2/)
      .first(),
  ).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Saved that it’s back.')).toBeVisible();
  await expect(page.getByText('Nothing is lent out.')).toBeVisible();
});

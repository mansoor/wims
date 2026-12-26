import { expect, test, type Page } from '@playwright/test';
import { accessible, Api, as, newId, OWNER, ready } from '../helpers';

test.describe.configure({ mode: 'serial' });
let home: string;
let cabinet: string;
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${name}.png` });
const fake = (model = '') => ({
  ai: { rooms: { provider: 'fake', model, address: '' }, items: null, monthlyLimit: 500 },
});

test.beforeAll(async ({ browser }) => {
  const r = await ready(browser, true);
  home = r.home;
  cabinet = newId();
  await r.api.send('POST', `/workspaces/${home}/places`, {
    id: cabinet,
    parentId: await r.api.place(home, 'Garage'),
    type: 'unit',
    kind: 'cabinet',
    name: 'White cabinet 1',
    sections: { kind: 'shelf', count: 2 },
  });
  await r.api.send('POST', `/workspaces/${home}/items`, { id: newId(), name: 'Wood glue' });
  await r.page.context().close();
});

const row = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });
/** Drags a box over part of the photo in the open dialog. */
async function drag(page: Page, from: [number, number], to: [number, number]) {
  const layer = page.getByTestId('draw');
  await layer.scrollIntoViewIfNeeded();
  const b = (await layer.boundingBox())!;
  await page.mouse.move(b.x + b.width * from[0], b.y + b.height * from[1]);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width * to[0], b.y + b.height * to[1], { steps: 5 });
  await page.mouse.up();
}

test('AI-3 the admin chooses a provider and tests it with a sample photo', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto('/admin');
  await page.getByText('Test pictures', { exact: true }).first().click();
  await page.getByRole('button', { name: 'Save and test with a sample photo' }).click();
  await expect(page.getByText('It works. It found 8 things in the sample photo.')).toBeVisible();
  await page.context().close();
});

test('ITM-4, AT-23, WEB-6, AI-6, BLK-3 to BLK-12 one photo of a cabinet adds seven items after a review', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto(`/places/${cabinet}`);
  await page.getByRole('link', { name: 'Add items here' }).click();
  await expect(page.getByText('Garage › White cabinet 1')).toBeVisible();
  await page.getByLabel('Add a photo of the shelf').setInputFiles('fixtures/shelf.jpg');
  await accessible(page);
  await page.getByRole('button', { name: 'Find items' }).click();
  // Nothing is sent before the person agrees to who gets it.
  const question = page.getByRole('dialog', { name: 'Let AI look at your photos?' });
  await expect(question).toContainText('a pretend service for testing');
  await accessible(page);
  await question.getByRole('button', { name: 'I agree' }).click();
  await expect(page.getByRole('heading', { name: 'We found 8 things' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await shot(page, 'review');
  await accessible(page);

  const first = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Check these first' }) });
  await expect(first.getByRole('listitem')).toHaveCount(2);
  await expect(first).toContainText('You have 1 in Unsorted');
  await expect(first).toContainText('Not sure what this is');
  await expect(page.getByRole('checkbox', { name: 'Add Wood glue' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Add 6 items' })).toBeVisible();

  // An outline and its row light up together.
  await page.getByRole('button', { name: '5. Red toolbox' }).click();
  await expect(row(page, 'Red toolbox')).toHaveClass(/chosen/);
  await row(page, 'Extension cord').getByRole('button', { name: 'Extension cord Shelf 2' }).click();
  await expect(page.locator('.mark.selected')).toHaveCount(1);
  await expect(row(page, 'Red toolbox')).not.toHaveClass(/chosen/);

  await page.getByRole('button', { name: 'Change Jar of screws' }).click();
  await shot(page, 'fix-one');
  await accessible(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Looks right' }).click();
  await page.getByRole('button', { name: 'Change Extension cord' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Orange extension cord');
  await page.getByRole('dialog').getByRole('button', { name: 'Looks right' }).click();
  await page.getByRole('button', { name: 'Add 7 items' }).click();
  await expect(page.getByRole('heading', { name: '7 items added' })).toBeVisible();
  await expect(page.getByText('They’re in Garage › White cabinet 1, and your family can find them now.')).toBeVisible();
  await shot(page, 'added');
  await accessible(page);

  const api = new Api(page.request);
  const { items } = await api.get<{ items: { name: string; path: string; photoId: string | null; quantity: number }[] }>(
    `/workspaces/${home}/items?sort=newest`,
  );
  const cord = items.find((i) => i.name === 'Orange extension cord')!;
  expect(cord.path).toBe('Garage › White cabinet 1 › Shelf 2');
  expect(items.find((i) => i.name === 'Spray paint cans')).toMatchObject({ quantity: 3, path: 'Garage › White cabinet 1 › Shelf 1' });
  expect(new Set(items.filter((i) => i.path.includes('White cabinet')).map((i) => i.photoId)).size).toBe(7);

  // BLK-15
  await page.getByRole('button', { name: 'Undo all' }).click();
  await expect(page.getByRole('button', { name: 'Add 7 items' })).toBeVisible();
  await page.context().close();
});

test('AT-24, BLK-8, BLK-9, BLK-13 a missed item is drawn, others are merged and split, and the draft survives', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto(`/add/shelf?place=${cabinet}`);
  await expect(page.getByRole('heading', { name: 'Not finished yet' })).toBeVisible();
  await page.getByLabel('Add a photo of the shelf').setInputFiles(['fixtures/shelf.jpg', 'fixtures/shelf.jpg']);
  await page.getByRole('button', { name: 'Find items' }).click();
  // Things in both photos are listed once. (BLK-2, BLK-12)
  await expect(page.getByRole('heading', { name: 'We found 10 things' })).toBeVisible();

  await page.getByRole('button', { name: 'Draw one it missed' }).click();
  await drag(page, [0.05, 0.05], [0.3, 0.3]);
  await page.getByRole('dialog').getByLabel('Name').fill('Step stool');
  await accessible(page);
  await page.getByRole('dialog').getByRole('button', { name: 'Add to the list' }).click();
  await expect(page.getByRole('heading', { name: 'We found 11 things' })).toBeVisible();

  await page.getByRole('button', { name: 'Change several' }).click();
  await page.getByRole('checkbox', { name: 'Choose Work gloves' }).check();
  await page.getByRole('checkbox', { name: 'Choose Safety goggles' }).check();
  await page.getByRole('button', { name: 'Merge into one' }).click();
  await page.getByRole('dialog').getByLabel('Name').fill('Safety kit');
  await page.getByRole('dialog').getByRole('button', { name: 'Merge', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'We found 10 things' })).toBeVisible();

  await page.getByRole('button', { name: 'Change Duct tape rolls' }).click();
  await page.getByRole('button', { name: 'Split into several' }).click();
  await page.getByLabel('Thing 1').fill('Duct tape');
  await page.getByLabel('Thing 2').fill('Masking tape');
  await page.getByRole('button', { name: 'Split', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'We found 11 things' })).toBeVisible();

  await page.getByRole('button', { name: 'Change several' }).click();
  await page.getByRole('checkbox', { name: 'Choose Masking tape' }).check();
  await page.getByLabel('Shelf', { exact: true }).selectOption('Shelf 2');
  await expect(row(page, 'Masking tape')).toContainText('Shelf 2');

  // Closing the page loses nothing.
  await page.waitForLoadState('networkidle');
  await page.reload();
  await expect(row(page, 'Step stool')).toBeVisible();
  await expect(row(page, 'Masking tape')).toContainText('Shelf 2');
  await page.getByRole('button', { name: /^Add \d+ items$/ }).click();
  await expect(page.getByRole('heading', { name: /items added/ })).toBeVisible();
  // A closed box became a place, and the next photo can be of what's inside. (BLK-16)
  await page.getByRole('link', { name: /Photograph what’s inside Storage box/ }).click();
  await expect(page.getByText(/White cabinet 1 › .*Storage box/)).toBeVisible();
  await page.goto('/?q=step stool');
  await expect(page.getByRole('link', { name: /Step stool/ })).toBeVisible();
  await page.context().close();
});

test('ITM-1, ITM-2 a photo fills in the details of one item, and what was typed stays', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  await page.goto('/add');
  await page
    .getByLabel('Category')
    .selectOption('Tools')
    .catch(() => page.getByLabel('Category').fill('Tools'));
  await page.getByLabel('Add a photo').setInputFiles('fixtures/drill.jpg');
  await expect(page.getByText('Suggested from your photo. Please check it.')).toBeVisible();
  await expect(page.getByLabel('Name')).toHaveValue('Headlamp, orange strap');
  await expect(page.getByLabel('Category')).toHaveValue('Tools');
  await shot(page, 'one-item');
  await page.getByRole('button', { name: 'Save item' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Headlamp, orange strap' })).toBeVisible();
  await page.context().close();
});

test('WEB-5, SCN-5, AT-1 a room scanned on a phone is corrected and saved in the web app', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  const api = new Api(page.request);
  const id = newId();
  await api.send('POST', `/workspaces/${home}/scans`, { id, purpose: 'room' });
  const { readFileSync } = await import('node:fs');
  for (let n = 0; n < 2; n++) {
    const photo = newId();
    await api.send('POST', `/workspaces/${home}/photos`, { id: photo, kind: 'scan', ownerId: id });
    const r = await page.request.put(`/api/photos/${photo}/file`, {
      data: readFileSync('fixtures/room.jpg'),
      headers: { 'content-type': 'image/jpeg' },
    });
    expect(r.ok()).toBe(true);
  }
  await page.goto('/add/shelf');
  await page.getByRole('link', { name: /A new room/ }).click();
  await page.getByRole('button', { name: 'Suggest names' }).click();
  await expect(page.getByRole('heading', { name: 'Check the garage' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await shot(page, 'room');
  await accessible(page);
  await expect(row(page, 'Metal rack 1')).toContainText('4 shelves');
  await expect(row(page, 'Blue bin 1')).toContainText('Please check');
  await page.getByRole('button', { name: 'Accept Blue bin 1' }).click();
  await page.getByRole('button', { name: 'Change Metal rack 2' }).click();
  await accessible(page);
  await page.getByRole('dialog').getByLabel('Name').fill('Tall rack');
  await page.getByRole('dialog').getByRole('button', { name: 'Looks right' }).click();
  await page.getByRole('button', { name: 'Add a missed one' }).click();
  await drag(page, [0.8, 0.2], [0.95, 0.6]);
  await page.getByRole('dialog').getByLabel('Name').fill('Tool wall');
  await page.getByRole('dialog').getByLabel('What is it?').selectOption('pegboard');
  await page.getByRole('dialog').getByRole('button', { name: 'Add to the list' }).click();
  await page.getByRole('button', { name: 'Save garage' }).click();
  await expect(page.getByRole('heading', { name: /Garage.* is saved/ })).toBeVisible();
  await page.getByRole('link', { name: /^Open Garage/ }).click();
  for (const name of ['Tall rack', 'Metal rack 1', 'White cabinet', 'Tool wall']) await expect(page.getByText(name).first()).toBeVisible();
  await page.context().close();
});

test('AT-14, BLK-14, AI-4 with AI off, a person draws around items on the photo and types their names', async ({ browser }) => {
  const page = await as(browser, OWNER.email);
  const api = new Api(page.request);
  await api.send('PATCH', '/admin/settings', {
    ai: { rooms: { provider: 'none', model: '', address: '' }, items: null, monthlyLimit: 500 },
  });
  await page.goto(`/add/shelf?place=${cabinet}`);
  await page.getByLabel('Add a photo of the shelf').setInputFiles('fixtures/shelf.jpg');
  await page.getByRole('button', { name: 'Mark the items' }).click();
  await expect(page.getByText('Draw around each thing and type its name.')).toBeVisible();
  for (const [name, x] of [
    ['Drill bits', 0.1],
    ['Sandpaper', 0.5],
  ] as const) {
    await page.getByRole('button', { name: 'Draw one it missed' }).click();
    await drag(page, [x, 0.2], [x + 0.2, 0.5]);
    await page.getByRole('dialog').getByLabel('Name').fill(name);
    await page.getByRole('dialog').getByRole('button', { name: 'Add to the list' }).click();
  }
  await page.getByRole('button', { name: 'Add 2 items' }).click();
  await expect(page.getByRole('heading', { name: '2 items added' })).toBeVisible();
  await api.send('PATCH', '/admin/settings', fake());
  await page.context().close();
});

test('AI trouble is explained, and trying again works', async ({ browser }) => {
  const page = await as(browser, OWNER.email, { viewport: { width: 390, height: 844 } });
  const api = new Api(page.request);
  await api.send('PATCH', '/admin/settings', fake('malformed'));
  await page.goto('/add/shelf');
  await page.getByLabel('Add a photo of the shelf').setInputFiles('fixtures/shelf.jpg');
  await page.getByRole('button', { name: 'Find items' }).click();
  await expect(page.getByText(/gave an answer we couldn’t use/)).toBeVisible();
  await api.send('PATCH', '/admin/settings', fake());
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'We found 8 things' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await shot(page, 'review-narrow');
  await accessible(page);
  await page.getByRole('button', { name: 'Throw away' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Throw away' }).click();
  await expect(page.getByRole('heading', { name: 'Add items' })).toBeVisible();
  await page.context().close();
});

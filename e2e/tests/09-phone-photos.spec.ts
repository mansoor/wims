import { expect, test, type Locator, type Page } from '@playwright/test';
import { accessible, newId, OWNER, ready, type Api } from '../helpers';
import { button, phone, phoneHost, tab } from '../phone';

// Photos of shelves and rooms on the phone. The browser build has no camera, so saved pictures are chosen instead.
test.describe.configure({ mode: 'serial' });
let host: Awaited<ReturnType<typeof phoneHost>>;
let api: Api;
let home: string;
let maya: Page;
const shot = (name: string) => maya.screenshot({ path: `test-results/shots/phone-${name}.png` });
const text = (t: string | RegExp) => maya.getByText(t).filter({ visible: true }).last();
const tick = (name: string) => maya.getByRole('checkbox', { name, exact: true }).filter({ visible: true });
const field = (name: string) => maya.getByLabel(name, { exact: true }).filter({ visible: true }).last();
async function choose(from: Locator, files: string | string[]) {
  const [chooser] = await Promise.all([maya.waitForEvent('filechooser'), from.click()]);
  await chooser.setFiles(files);
}
async function drag(from: [number, number], to: [number, number]) {
  const layer = maya.getByTestId('draw');
  await layer.scrollIntoViewIfNeeded();
  const b = (await layer.boundingBox())!;
  await maya.mouse.move(b.x + b.width * from[0], b.y + b.height * from[1]);
  await maya.mouse.down();
  await maya.mouse.move(b.x + b.width * to[0], b.y + b.height * to[1], { steps: 6 });
  await maya.mouse.up();
}
/** Where things with exactly this name are. Searching alone also finds similar names. */
const paths = async (name: string) =>
  (await api.get<{ items: { name: string; path: string }[] }>(`/workspaces/${home}/items?q=${encodeURIComponent(name)}`)).items.filter(
    (i) => i.name === name,
  );

test.beforeAll(async ({ browser }) => {
  ({ api, home } = await ready(browser, true));
  await api.send('POST', `/workspaces/${home}/places`, {
    id: newId(),
    parentId: await api.place(home, 'Garage'),
    type: 'unit',
    kind: 'cabinet',
    name: 'White cabinet 1',
    sections: { kind: 'shelf', count: 2 },
  });
  await api.send('POST', `/workspaces/${home}/items`, { id: newId(), name: 'Wood glue' });
  await api.send('PATCH', '/admin/settings', {
    ai: { rooms: { provider: 'fake', model: '', address: '' }, items: null, monthlyLimit: 500 },
  });
  host = await phoneHost(7439);
  maya = await phone(browser, host.url, OWNER.email);
});
test.afterAll(() => host.stop());

test('ITM-4, BLK-1, BLK-2, AT-23 the Add button opens the camera for a whole shelf, and seven items are added after a review', async () => {
  await tab(maya, /^Add/);
  await expect(text('Photograph a shelf')).toBeVisible();
  await expect(maya.getByRole('tab', { name: 'Whole shelf' })).toHaveAttribute('aria-selected', 'true');
  await button(maya, 'Change place').click();
  await button(maya, 'Look inside Garage').click();
  await button(maya, /^White cabinet 1/).click();
  await expect(text('Garage › White cabinet 1')).toBeVisible();
  await choose(button(maya, 'Choose from your photos'), 'fixtures/shelf.jpg');
  await expect(button(maya, /^1 photo taken/)).toBeVisible();
  await shot('camera');
  await accessible(maya);
  await button(maya, 'Find items').click();
  // AI-6
  await expect(text('Let AI look at your photos?')).toBeVisible();
  await accessible(maya);
  await button(maya, 'I agree').click();
  await expect(text('We found 8 things')).toBeVisible({ timeout: 30_000 });
  await maya.waitForTimeout(500);
  await shot('review');
  await accessible(maya);
  await expect(tick('Add Wood glue')).toHaveAttribute('aria-checked', 'false');
  await expect(text('You have 1 in Unsorted')).toBeVisible();
  await expect(button(maya, 'Add 6 items')).toBeVisible();
  await button(maya, 'Change Jar of screws').click();
  await maya.waitForTimeout(300);
  await shot('fix-one');
  await accessible(maya);
  await button(maya, 'Looks right').click();
  await button(maya, 'Change Extension cord').click();
  await field('Name').fill('Orange extension cord');
  await button(maya, 'Looks right').click();
  await button(maya, 'Add 7 items').click();
  await expect(text('7 items added')).toBeVisible();
  await shot('added');
  await accessible(maya);
  await expect.poll(async () => (await paths('Orange extension cord'))[0]?.path).toBe('Garage › White cabinet 1 › Shelf 2');
  // BLK-15
  await button(maya, 'Undo all').click();
  await expect(button(maya, 'Add 7 items')).toBeVisible();
  await expect.poll(async () => (await paths('Orange extension cord')).length).toBe(0);
});

test('AT-24, BLK-8, BLK-9, BLK-13 a photo taken offline waits, then a missed item is drawn and others are merged and split', async () => {
  await button(maya, 'Back').click();
  await tab(maya, /^Add/);
  await maya.context().setOffline(true);
  await choose(button(maya, 'Choose from your photos'), 'fixtures/shelf.jpg');
  await button(maya, 'Find items').click();
  await expect(text('Waiting for a connection')).toBeVisible({ timeout: 20_000 });
  await accessible(maya);
  await maya.context().setOffline(false);
  await expect(text('We found 8 things')).toBeVisible({ timeout: 80_000 });

  await button(maya, 'Draw one it missed').click();
  await drag([0.05, 0.05], [0.3, 0.3]);
  await field('Name').fill('Step stool');
  await accessible(maya);
  await button(maya, 'Add to the list').click();
  await expect(text('We found 9 things')).toBeVisible();

  await button(maya, 'Change several').click();
  await tick('Choose Work gloves').click();
  await tick('Choose Safety goggles').click();
  await button(maya, 'Merge into one').click();
  await field('Name').fill('Safety kit');
  await button(maya, 'Merge').click();
  await expect(text('We found 8 things')).toBeVisible();

  await button(maya, 'Change Duct tape rolls').click();
  await button(maya, 'Split into several').click();
  await field('Thing 1').fill('Duct tape');
  await field('Thing 2').fill('Masking tape');
  await button(maya, 'Split').click();
  await expect(text('We found 9 things')).toBeVisible();

  // Leaving loses nothing.
  await maya.waitForTimeout(900);
  await button(maya, 'Back').click();
  await button(maya, 'Other ways to add').click();
  await button(maya, /^Not finished yet/).click();
  await accessible(maya);
  await button(maya, /9 things to check/).click();
  await expect(tick('Add Step stool')).toBeVisible();
  await button(maya, /^Add \d+ items$/).click();
  await expect(text(/items added/)).toBeVisible();
  await expect.poll(async () => (await paths('Step stool')).length).toBe(1);
});

test('ITM-1 one item is one tap away, and its photo fills in the details', async () => {
  await tab(maya, /^Add/);
  await maya.getByRole('tab', { name: 'One item' }).filter({ visible: true }).click();
  await choose(button(maya, 'Choose from your photos'), 'fixtures/drill.jpg');
  await expect(text('Suggested from your photo. Please check it.')).toBeVisible({ timeout: 20_000 });
  await expect(field('Name')).toHaveValue('Headlamp, orange strap');
  await shot('one-item');
  await accessible(maya);
  await button(maya, 'Save item').click();
  await expect.poll(async () => (await paths('Headlamp, orange strap')).length).toBe(1);
});

test('SCN-1, SCN-2, SCN-5, SCN-7, LOC-1, AT-1 a room is scanned, left, picked up again, corrected and saved', async () => {
  await button(maya, 'Back').click();
  await tab(maya, /^Add/);
  await button(maya, 'Other ways to add').click();
  await button(maya, /^Scan a room/).click();
  await expect(text('Record a video')).toBeVisible();
  await shot('room-start');
  await accessible(maya);
  await choose(button(maya, 'Choose from your photos'), 'fixtures/room.jpg');
  await expect(button(maya, 'Remove photo 1')).toBeVisible();
  await button(maya, 'Go on later').click();
  await button(maya, 'Other ways to add').click();
  await button(maya, /^Not finished yet/).click();
  await button(maya, /^.*A new room/).click();
  await button(maya, 'Go on scanning this room').click();
  await choose(button(maya, 'Choose from your photos'), 'fixtures/room.jpg');
  await expect(button(maya, 'Remove photo 2')).toBeVisible();
  await button(maya, 'Find the places').click();
  await expect(text('Check the garage')).toBeVisible({ timeout: 30_000 });
  await maya.waitForTimeout(500);
  await shot('room');
  await accessible(maya);
  await tick('Accept Blue bin 1').click();
  await button(maya, 'Change Metal rack 2').click();
  await field('Name').fill('Tall rack');
  await accessible(maya);
  await button(maya, 'Looks right').click();
  await button(maya, 'Add a missed one').click();
  await drag([0.8, 0.2], [0.95, 0.6]);
  await field('Name').fill('Tool wall');
  await button(maya, 'Add to the list').click();
  await button(maya, 'Save garage').click();
  await expect(text(/Garage.* is saved/)).toBeVisible();
  await button(maya, /^Open Garage/).click();
  for (const name of ['Tall rack', 'Metal rack 1', 'White cabinet 1', 'Tool wall'])
    await expect(button(maya, new RegExp(name))).toBeVisible();
  // The pictures come from the server once it has the new places.
  await expect(text('The photo hasn’t arrived yet.')).toHaveCount(0, { timeout: 20_000 });
  await shot('room-saved');
});

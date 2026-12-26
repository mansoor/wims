import { expect, test } from '@playwright/test';
import { accessible, Api, as, OWNER, PASSWORD, ready, SAM, signIn } from '../helpers';

// One long path through the parts that are tested on their own elsewhere, the way a family would go through them.
test('SRV-1, SRV-6, AT-7, AUD-6, FND-1 a family settles in, lends, loses everything and gets it back', async ({ browser }) => {
  const { page, api, home } = await ready(browser, true);

  await test.step('Sam joins with a link, on a phone browser', async () => {
    await page.goto('/workspace');
    await page.getByRole('button', { name: 'Invite someone' }).click();
    await page.getByLabel('Role in Primary house').selectOption('member');
    await page.getByRole('button', { name: 'Create invitation' }).click();
    const link = new URL(await page.getByLabel('Link').inputValue());
    const guest = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
    await guest.goto(link.pathname + link.hash);
    await guest.getByLabel('Your name').fill(SAM.name);
    await guest.getByLabel('Email').fill(SAM.email);
    await guest.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await guest.getByLabel('Password again').fill(PASSWORD);
    await guest.getByRole('button', { name: /Join|Create/ }).click();
    await expect(guest.getByRole('heading', { name: 'What are you looking for?' })).toBeVisible();
    await guest.context().close();
  });
  const sam = await as(browser, SAM.email);

  await test.step('Sam finds the drill, takes it and lends it to a neighbor', async () => {
    await sam.getByLabel('Search items and places').first().fill('cordles dril');
    await sam
      .getByRole('link', { name: /Cordless drill/ })
      .first()
      .click();
    await expect(sam.getByText(/water heater/).first()).toBeVisible();
    await sam.getByRole('button', { name: 'Took it' }).click();
    await expect(sam.getByText('Saved that you have it.')).toBeVisible();
    await sam.getByRole('button', { name: 'Lend', exact: true }).click();
    await sam.getByRole('dialog').getByLabel('Who is borrowing it?').fill('Dave');
    await sam.getByRole('dialog').getByRole('button', { name: 'Lend it', exact: true }).click();
    await expect(sam.getByText('Lent to Dave').first()).toBeVisible();
  });
  await test.step('Maya sees who has it, and gets it back', async () => {
    await page.goto('/?q=drill');
    await expect(page.getByText(/Lent to Dave/).first()).toBeVisible();
    await page.goto('/loans');
    await page.getByRole('button', { name: 'Returned: Cordless drill' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Nothing is lent out.')).toBeVisible();
  });
  await test.step('The shelf remembers all of it', async () => {
    await page.goto(`/places/${await api.place(home, 'Shelf 2')}`);
    await page.getByRole('button', { name: 'History' }).click();
    await expect(page.getByRole('dialog').getByText(/Sam: took it/)).toBeVisible();
    await accessible(page);
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
  });
  await test.step('Maya makes a backup', async () => {
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Back up now' }).click();
    await expect(page.getByText('Backup saved.')).toBeVisible();
  });
  await test.step('Then a whole rack is deleted by mistake', async () => {
    await api.send('DELETE', `/places/${await api.place(home, 'Metal rack 1')}`, { contents: 'unsorted' });
    await sam.goto('/?q=drill');
    await expect(sam.getByText(/Unsorted/).first()).toBeVisible();
  });
  await test.step('Maya loads the backup, and the server comes back by itself', async () => {
    await page.goto('/admin');
    await page.getByRole('button', { name: 'Download or restore' }).click();
    await page.getByLabel('Which backup?').selectOption({ index: 1 });
    await page.getByLabel('Password of Maya').fill(PASSWORD);
    await page.getByLabel(/Replace everything on this server/).check();
    await page.getByRole('dialog').getByRole('button', { name: 'Restore', exact: true }).click();
    await expect(page.getByText(/The backup is good/)).toBeVisible();
    await expect(page.getByRole('heading', { name: 'What are you looking for?' }).or(page.getByLabel('Email'))).toBeVisible({
      timeout: 30_000,
    });
  });
  await test.step('Everything is where it was, for both of them', async () => {
    for (const email of [OWNER.email, SAM.email]) {
      const again = await (await browser.newContext()).newPage();
      await signIn(again, email);
      await again.getByLabel('Search items and places').first().fill('drill');
      await expect(again.getByText(/Metal rack 1/).first()).toBeVisible();
      const { entries } = await new Api(again.request).get<{ entries: { type: string }[] }>(`/workspaces/${home}/activity`);
      expect(entries.map((e) => e.type)).toEqual(expect.arrayContaining(['lent', 'returned']));
      await again.context().close();
    }
  });
});

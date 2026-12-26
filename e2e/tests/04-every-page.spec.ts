import { test } from '@playwright/test';
import { everyPage } from '../helpers';

test('WEB-8 every page works on a computer: nothing sticks out, and it passes the accessibility rules', async ({ browser }) => {
  test.setTimeout(120_000);
  await everyPage(browser, { width: 1360, height: 900 });
});

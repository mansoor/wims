import { test } from '@playwright/test';
import { everyPage } from '../helpers';

test('WEB-8 every page works on a phone browser: nothing sticks out, and it passes the accessibility rules', async ({ browser }) => {
  test.setTimeout(120_000);
  await everyPage(browser, { width: 360, height: 740 });
});

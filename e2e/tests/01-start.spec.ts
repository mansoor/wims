import { expect, test } from '@playwright/test';

test('SRV-1 the container serves the web app, which reads the server version', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText(/Connected to server version \d/)).toBeVisible();
});

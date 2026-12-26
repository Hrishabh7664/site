import { test, expect } from '@playwright/test';

test('arcade requires the unified student session and Slither loads', async ({ page }) => {
  await page.goto('/gaming');
  await expect(page.getByRole('button', { name: 'Sign up' })).toBeVisible();
  await expect(page).toHaveURL(/\/$/);

  await page.goto('/games/slither/');
  await expect(page.getByRole('button', { name: /CREATE ONLINE ROOM/i })).toBeVisible();
  await expect(page.getByRole('link', { name: /SIGN IN WITH CAMPUS ACCOUNT/i })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
});

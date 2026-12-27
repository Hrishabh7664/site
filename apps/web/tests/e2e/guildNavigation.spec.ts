import { test, expect } from '@playwright/test';

test('Guild branding and navigation fit desktop and mobile', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Guild/);
  await expect(page.getByRole('link', { name: /Guild/i }).first()).toBeVisible();

  await page.addInitScript(() => localStorage.setItem('campus_session_token', 'navigation-fixture'));
  await page.route('**/api/me', route => route.fulfill({ json: { id: '00000000-0000-4000-8000-000000000001', username: 'guild_test', name: 'Guild Test', visibleName: 'PixelFox', avatarUrl: '', flair: null } }));
  await page.goto('/leaderboards');
  await expect(page.getByRole('heading', { name: 'Leaderboards' })).toBeVisible();
  await expect(page.getByText('YOUR CIRCLES')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Friends', exact: true })).toHaveCount(0);

  if (page.viewportSize()!.width <= 760) {
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Discover students' })).toBeVisible();
  } else {
    const links = page.locator('.app-shell > .sidebar nav .nav-item');
    await expect(page.getByRole('link', { name: 'Discover students' })).toBeVisible();
    const boxes = await links.evaluateAll(nodes => nodes.map(node => {
      const rect = node.getBoundingClientRect();
      return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right };
    }));
    expect(boxes.length).toBeGreaterThan(5);
    for (let index = 1; index < boxes.length; index++) expect(boxes[index]!.top).toBeGreaterThanOrEqual(boxes[index - 1]!.bottom);
    expect(boxes.every(box => box.left >= 0 && box.right <= page.viewportSize()!.width)).toBe(true);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)).toBe(false);
});

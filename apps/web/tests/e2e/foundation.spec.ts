import { test, expect } from '@playwright/test';

const domain = process.env.TEST_COLLEGE_DOMAIN;
if (!domain) throw new Error('TEST_COLLEGE_DOMAIN is required');

test('signup, verify, profile edit, communities, and login', async ({ page, request }) => {
  const email = `test.browser${Date.now()}_it_2025@${domain}`;
  const password = 'Browser-PhaseOne-2026!';
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign up' }).click();
  await page.getByLabel('College email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByLabel('Confirm password').fill(password);
  await page.getByLabel('Real name').fill('Browser Probe');
  await page.getByLabel('Visible name').fill('BrowserProbe');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByLabel('Eight-digit code')).toBeVisible();
  const message = await request.get(`http://localhost:8025/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  expect(message.ok()).toBeTruthy();
  const code = /\b\d{8}\b/.exec(await message.text())?.[0];
  expect(code).toBeTruthy();
  await page.getByLabel('Eight-digit code').fill(code!);
  await page.getByRole('button', { name: 'Verify email' }).click();
  await expect(page).toHaveURL(/\/feed$/);
  if (page.viewportSize()!.width <= 650) await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('link', { name: 'My profile' }).click();
  await expect(page.getByRole('heading', { name: 'BrowserProbe' })).toBeVisible();
  await page.getByLabel('Biography').fill('Browser verified biography');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Biography')).toHaveValue('Browser verified biography');
  if (page.viewportSize()!.width <= 650) {
    await page.getByRole('button', { name: 'More' }).click();
    await page.getByRole('link', { name: 'Search students' }).click();
  } else {
    await page.goto('/search');
  }
  await expect(page.getByRole('heading', { name: 'Search students' })).toBeVisible();
  await page.getByRole('textbox', { name: 'Search students' }).last().fill('BrowserProbe');
  await expect(page.getByRole('link', { name: /BrowserProbe/ }).last()).toBeVisible();
  await page.goto('/communities');
  await expect(page.getByRole('heading', { name: 'Find your communities' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Campus' })).toBeVisible();
  await page.getByRole('link', { name: 'Campus', exact: true }).click();
  await expect(page.getByText('Community posts are coming later')).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  expect(overflow).toBeFalsy();
  if (page.viewportSize()!.width <= 650) await page.getByRole('button', { name: 'More' }).click();
  await page.getByRole('button', { name: 'Sign out' }).last().click();
  await page.getByLabel('College email').fill(email);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log in', exact: true }).last().click();
  await expect(page).toHaveURL(/\/feed$/);
});

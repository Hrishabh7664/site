import { expect, test } from '@playwright/test';

test('Campus Head identity is visible without academic profile fields', async ({ page }) => {
  const profile = {
    id: '11111111-1111-4111-8111-111111111111', email: 'campus.guide@tsdcem.ac.in', name: 'Campus Guide',
    username: 'student_11111111', visibleName: 'KernelWolf', avatarUrl: null, flair: 'Campus Head',
    branch: null, admissionYear: null, academicYear: null, division: null, bio: null,
    interests: [], skills: [], latestSgpa: null, latestSgpaSemester: null,
    privacyProfile: 'college', role: 'student', discoverByName: false, emailVerified: true, legacyApproved: false
  };
  await page.addInitScript(() => localStorage.setItem('campus_session_token', 'fixture-token'));
  await page.route('**/api/me', route => route.fulfill({ json: profile }));
  await page.route('**/api/profile/me', async route => {
    if (route.request().method() === 'PATCH') {
      const body = route.request().postDataJSON();
      expect(body).not.toHaveProperty('division');
      expect(body).not.toHaveProperty('latestSgpa');
      expect(body).not.toHaveProperty('latestSgpaSemester');
      Object.assign(profile, body);
    }
    await route.fulfill({ json: profile });
  });
  await page.route('**/api/profile/search?*', route => route.fulfill({ json: { items: [profile] } }));
  await page.goto('/profile/me');
  await expect(page.getByRole('heading', { name: 'KernelWolf' })).toBeVisible();
  await expect(page.getByText('Campus Head', { exact: true }).last()).toBeVisible();
  await expect(page.getByText('College account', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Division')).toHaveCount(0);
  await expect(page.getByLabel('Latest semester SGPA (self-reported)')).toHaveCount(0);
  await page.getByLabel('Biography').fill('Campus Head browser fixture');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  if ((page.viewportSize()?.width ?? 1280) < 650) await page.goto('/search');
  await page.getByRole('textbox', { name: 'Search students' }).last().fill('KernelWolf');
  await expect(page.getByRole('link', { name: /KernelWolf Campus Head/ })).toBeVisible();
  await expect(page.getByText('College account', { exact: true }).last()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true);
});

import { expect, test } from '@playwright/test';

test('social pages defer game bundles and the profile export downloads', async ({ page }) => {
  const email = process.env.TEST_PROFILE_EMAIL;
  const password = process.env.TEST_PROFILE_PASSWORD;
  test.skip(!email || !password, 'Requires a verified local account');
  const requestedScripts: string[] = [];
  page.on('request', request => {
    if (request.resourceType() === 'script') requestedScripts.push(new URL(request.url()).pathname);
  });
  await page.goto('/');
  const landing = await page.evaluate(() => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming;
    const scripts = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    return {
      domContentLoadedMs: Math.round(nav.domContentLoadedEventEnd),
      decodedScriptBytes: scripts.filter(entry => entry.initiatorType === 'script')
        .reduce((total, entry) => total + entry.decodedBodySize, 0),
    };
  });
  await page.getByLabel('College email').fill(email!);
  await page.getByLabel('Password', { exact: true }).fill(password!);
  await page.getByRole('button', { name: 'Log in', exact: true }).last().click();
  await expect(page).toHaveURL(/\/feed$/);
  await expect(page.getByText('Your campus, in conversation.')).toBeVisible();
  const feedScripts = requestedScripts.filter(path => path.includes('FeedPage')).length;
  expect(feedScripts).toBeGreaterThan(0);
  expect(requestedScripts.filter(path => /GamingLobby|SlitherLaunch|PaperLaunch|ChessLaunch|TanksLaunch/.test(path))).toEqual([]);
  await page.goto('/profile/me');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download JSON' }).click(),
  ]);
  expect(download.suggestedFilename()).toBe('guild-profile-1.json');
  console.log(JSON.stringify({ project: test.info().project.name, ...landing, feedScripts }));
});

import { test, expect } from '@playwright/test';

test('an existing pending signup can resume verification after a 409', async ({ page }) => {
  await page.route('**/api/auth/register', route => route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: { code: 'ACCOUNT_CONFLICT', message: 'Invalid email.', field: 'email' } }) }));
  await page.route('**/api/auth/verification/resend', route => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true }) }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign up' }).click();
  await page.getByLabel('College email').fill('test.ui_it_2025@tsdcem.ac.in');
  await page.getByLabel('Password', { exact: true }).fill('Otp-Ui-2026!');
  await page.getByLabel('Confirm password').fill('Otp-Ui-2026!');
  await page.getByLabel('Real name').fill('OTP UI');
  await page.getByLabel('Visible name').fill('OtpUi');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toContainText('already exists');
  await page.getByRole('button', { name: 'Continue email verification' }).click();
  await expect(page.getByLabel('Six-digit code')).toBeVisible();
  await page.getByRole('button', { name: 'Resend verification code' }).click();
  await expect(page.getByRole('status')).toContainText('If this account is pending');
  await expect(page.getByRole('button', { name: /Resend in \d+s/ })).toBeDisabled();
});

test('verification screen shows countdown, invalid and expired code errors', async ({ page }) => {
  await page.route('**/api/auth/register', route => route.fulfill({ status: 202, contentType: 'application/json', body: JSON.stringify({ pendingVerification: true }) }));
  await page.route('**/api/auth/verification/confirm', route => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 'INVALID_OR_EXPIRED_CODE', message: 'Invalid code' } }) }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign up' }).click();
  await page.getByLabel('College email').fill('test.ui_it_2025@tsdcem.ac.in');
  await page.getByLabel('Password', { exact: true }).fill('Otp-Ui-2026!');
  await page.getByLabel('Confirm password').fill('Otp-Ui-2026!');
  await page.getByLabel('Real name').fill('OTP UI');
  await page.getByLabel('Visible name').fill('OtpUi');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('button', { name: /Resend in \d+s/ })).toBeDisabled();
  await page.getByLabel('Six-digit code').fill('123456');
  await page.getByRole('button', { name: 'Verify email' }).click();
  await expect(page.getByRole('alert')).toContainText('incorrect or expired');
  await page.unroute('**/api/auth/verification/confirm');
  await page.route('**/api/auth/verification/confirm', route => route.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: { code: 'CODE_EXPIRED', message: 'Expired' } }) }));
  await page.getByRole('button', { name: 'Verify email' }).click();
  await expect(page.getByRole('alert')).toContainText('expired. Request a new code');
});

test('email delivery failure offers a resend and reports resend failures', async ({ page }) => {
  await page.route('**/api/auth/register', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'EMAIL_DELIVERY_FAILED', message: 'Email unavailable' } }) }));
  await page.route('**/api/auth/verification/resend', route => route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: { code: 'EMAIL_DELIVERY_FAILED', message: 'Email unavailable' } }) }));
  await page.goto('/');
  await page.getByRole('button', { name: 'Sign up' }).click();
  await page.getByLabel('College email').fill('test.ui_it_2025@tsdcem.ac.in');
  await page.getByLabel('Password', { exact: true }).fill('Otp-Ui-2026!');
  await page.getByLabel('Confirm password').fill('Otp-Ui-2026!');
  await page.getByLabel('Real name').fill('OTP UI');
  await page.getByLabel('Visible name').fill('OtpUi');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('alert')).toContainText('account was created');
  await page.getByRole('button', { name: 'Resend verification code' }).click();
  await expect(page.getByRole('alert')).toContainText('email service could not send');
});

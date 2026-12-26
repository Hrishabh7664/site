import test from 'node:test';
import assert from 'node:assert/strict';

const api = process.env.TEST_API_BASE ?? 'http://localhost:8080';
const mailpit = process.env.TEST_MAILPIT_BASE ?? 'http://localhost:8025';
const domain = process.env.TEST_COLLEGE_DOMAIN;
if (!domain) throw new Error('TEST_COLLEGE_DOMAIN is required');

async function request(path, body, token, cookie) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (cookie) headers.Cookie = cookie;
  const response = await fetch(`${api}/api${path}`, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, json: await response.json(), cookie: response.headers.get('set-cookie')?.split(';')[0] };
}
async function latestCode(email) {
  const response = await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  assert.equal(response.status, 200, 'verification mail delivered');
  const code = /\b\d{6}\b/.exec(await response.text())?.[0];
  assert.ok(code, 'mail contains an six-digit code');
  return code;
}

test('email verification, recovery, rotation, revocation, and rate limiting', { timeout: 90000 }, async () => {
  const email = `test.flow${Date.now()}_it_2025@${domain}`;
  const password = 'PhaseOne-Initial-2026!';
  const registered = await request('/auth/register', { email, password, name: 'Test Flow', visibleName: 'TestFlow' });
  assert.equal(registered.status, 202);
  assert.equal(registered.json.pendingVerification, true);
  assert.equal((await request('/auth/login', { email, password })).status, 403);
  const code = await latestCode(email);
  assert.equal((await request('/auth/verification/confirm', { email, code: code === '000000' ? '111111' : '000000' })).status, 400);
  const verified = await request('/auth/verification/confirm', { email, code });
  assert.equal(verified.status, 200);
  assert.ok(verified.json.token);
  assert.equal((await request('/me', undefined, verified.json.token)).json.id, verified.json.user.id);

  const login = await request('/auth/login', { email, password });
  assert.equal(login.status, 200);
  const refreshed = await request('/auth/refresh', {}, undefined, login.cookie);
  assert.equal(refreshed.status, 200);
  assert.notEqual(refreshed.json.token, login.json.token);
  assert.equal((await request('/me', undefined, login.json.token)).status, 401);

  assert.equal((await request('/auth/recovery/request', { email })).status, 200);
  const recoveryCode = await latestCode(email);
  const newPassword = 'PhaseOne-Changed-2026!';
  assert.equal((await request('/auth/recovery/complete', { email, code: recoveryCode, password: newPassword })).status, 200);
  assert.equal((await request('/me', undefined, refreshed.json.token)).status, 401);
  assert.equal((await request('/auth/login', { email, password })).status, 401);
  const relogin = await request('/auth/login', { email, password: newPassword });
  assert.equal(relogin.status, 200);
  assert.equal((await request('/auth/logout', {}, relogin.json.token, relogin.cookie)).status, 200);
  assert.equal((await request('/me', undefined, relogin.json.token)).status, 401);

  const rateEmail = `rate.probe${Date.now()}_it_2025@${domain}`;
  let final;
  for (let index = 0; index < 11; index++) final = await request('/auth/login', { email: rateEmail, password: 'wrong-password' });
  assert.equal(final.status, 429);
});

test('verification code stops working after five wrong attempts', { timeout: 30000 }, async () => {
  const email = `test.limit${Date.now()}_it_2025@${domain}`;
  const registered = await request('/auth/register', { email, password: 'Attempt-Limit-2026!', name: 'Test Limit', visibleName: 'TestLimit' });
  assert.equal(registered.status, 202);
  const correctCode = await latestCode(email);
  const wrongCode = correctCode === '000000' ? '111111' : '000000';
  for (let index = 0; index < 5; index++) {
    assert.equal((await request('/auth/verification/confirm', { email, code: wrongCode })).status, 400);
  }
  assert.equal((await request('/auth/verification/confirm', { email, code: correctCode })).status, 400);
});

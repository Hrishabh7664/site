import test from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';

const api = process.env.TEST_API_BASE ?? 'http://localhost:8080';
const mailpit = process.env.TEST_MAILPIT_BASE ?? 'http://localhost:8025';
const domain = process.env.TEST_COLLEGE_DOMAIN;
if (!domain) throw new Error('TEST_COLLEGE_DOMAIN is required');

async function call(path, body, token) {
  const response = await fetch(`${api}/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  return { status: response.status, data: await response.json() };
}
async function codeFor(email) {
  const response = await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  assert.equal(response.status, 200);
  const text = await response.text();
  const code = /\b\d{6}\b/.exec(text)?.[0];
  assert.ok(code);
  assert.match(text, /expires in 5 minutes/i);
  assert.match(text, /do not share/i);
  assert.match(text, /ignore it/i);
  return code;
}
async function register(label) {
  const email = `test.otp${Date.now()}${label}_it_2025@${domain}`;
  const password = 'Otp-Flow-2026!';
  const result = await call('/auth/register', { email, password, name: 'OTP Probe', visibleName: `Otp${label}` });
  assert.equal(result.status, 202, JSON.stringify(result.data));
  return { email, password };
}

test('verification code expires, resends invalidate prior code, and a confirmed code is single use', { timeout: 30000 }, async () => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for isolated challenge time travel');
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    const account = await register('lifecycle');
    const first = await codeFor(account.email);
    assert.equal((await call('/auth/verification/resend', { email: account.email })).status, 429);
    assert.equal((await call('/auth/login', account)).status, 403);
    const { rows: [user] } = await client.query('SELECT id,email_verified_at FROM users WHERE email=$1', [account.email]);
    assert.equal(user.email_verified_at, null);
    await client.query("UPDATE auth_challenges SET expires_at=now()-interval '1 second',created_at=now()-interval '61 seconds' WHERE user_id=$1 AND purpose='verify_email'", [user.id]);
    const expired = await call('/auth/verification/confirm', { email: account.email, code: first });
    assert.equal(expired.status, 400);
    assert.equal(expired.data.error.code, 'CODE_EXPIRED');
    assert.equal((await call('/auth/verification/resend', { email: account.email })).status, 200);
    const second = await codeFor(account.email);
    assert.equal((await call('/auth/verification/confirm', { email: account.email, code: first })).status, 400);
    const verified = await call('/auth/verification/confirm', { email: account.email, code: second });
    assert.equal(verified.status, 200);
    assert.ok(verified.data.token);
    assert.equal((await call('/auth/verification/confirm', { email: account.email, code: second })).status, 400);
    const persisted = await client.query('SELECT email_verified_at FROM users WHERE id=$1', [user.id]);
    assert.ok(persisted.rows[0].email_verified_at);
    assert.equal((await call('/me', undefined, verified.data.token)).status, 200);
  } finally { await client.end(); }
});

test('verification attempts are bounded independently for one account', { timeout: 30000 }, async () => {
  const account = await register('rate');
  const correct = await codeFor(account.email);
  const wrong = correct === '000000' ? '111111' : '000000';
  for (let index = 0; index < 12; index++) {
    assert.equal((await call('/auth/verification/confirm', { email: account.email, code: wrong })).status, 400);
  }
  const limited = await call('/auth/verification/confirm', { email: account.email, code: wrong });
  assert.equal(limited.status, 429);
  assert.equal(limited.data.error.code, 'RATE_LIMITED');
});

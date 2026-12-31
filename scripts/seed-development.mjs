import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';

const base = 'http://127.0.0.1:8180';
const mailpit = 'http://127.0.0.1:8125';
const password = process.env.GUILD_DEV_SEED_PASSWORD;
if (process.env.NODE_ENV === 'production' || !password || password.length < 16) {
  throw Error('Set GUILD_DEV_SEED_PASSWORD to a development-only password of at least 16 characters.');
}
const suffix = randomBytes(4).toString('hex');
const request = (route, data) => fetch(base + '/api/auth/' + route, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(data),
  signal: AbortSignal.timeout(5000),
});
for (const name of ['ada', 'grace']) {
  const email = `${name}.fixture${suffix}_it_2025@guild.test`;
  const registration = await request('register', { email, password });
  assert.equal(registration.status, 202, 'Registration must succeed on the isolated development stack');
  const params = new URLSearchParams({ query: 'to:' + email });
  const mail = await fetch(mailpit + '/view/latest.txt?' + params, { signal: AbortSignal.timeout(5000) });
  const code = mail.ok ? (await mail.text()).match(/\b\d{6}\b/)?.[0] : undefined;
  assert.ok(code, 'Development OTP did not reach Mailpit');
  const verification = await request('verification/confirm', { email, code });
  assert.ok(verification.ok, 'Could not verify the development account');
  console.log(email);
}

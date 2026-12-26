import test from 'node:test';
import assert from 'node:assert/strict';
import Fastify from 'fastify';
import cookie from '@fastify/cookie';
import jwt from '@fastify/jwt';
import { randomUUID } from 'node:crypto';
import { authRoutes } from '../dist/auth.js';
import { jwtSecret } from '../dist/config.js';
import { pool, redis } from '../dist/db/clients.js';
import { profileRoutes } from '../dist/profile.js';

const domain = process.env.TEST_COLLEGE_DOMAIN;
const mailpit = process.env.TEST_MAILPIT_BASE ?? 'http://mailpit:8025';
if (!domain || process.env.EMAIL_PROVIDER !== 'mailpit') throw new Error('Identity integration test requires TEST_COLLEGE_DOMAIN and EMAIL_PROVIDER=mailpit');

const app = Fastify();
await app.register(cookie);
await app.register(jwt, { secret: jwtSecret, sign: { expiresIn: '15m' } });
authRoutes(app);
profileRoutes(app);
await app.ready();

async function call(method, url, payload, token) {
  const response = await app.inject({ method, url, payload, headers: token ? { authorization: `Bearer ${token}` } : undefined });
  return { status: response.statusCode, data: response.json() };
}
async function codeFor(email) {
  const response = await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  assert.equal(response.status, 200);
  const code = /\b\d{6}\b/.exec(await response.text())?.[0];
  assert.ok(code);
  return code;
}

test('new accounts derive real identity and unique visible names; edits reject collisions', { timeout: 30000 }, async () => {
  const nonce = randomUUID().replaceAll('-', '').slice(0, 12);
  const firstEmail = `arjun.probe${nonce}_it_2025@${domain}`;
  const secondEmail = `neha.probe${nonce}_it_2025@${domain}`;
  const password = 'Identity-Test-2026!';
  try {
    const firstSignup = await call('POST', '/api/auth/register', { email: firstEmail, password, name: 'Spoofed Name', visibleName: 'SpoofedAlias' });
    const secondSignup = await call('POST', '/api/auth/register', { email: secondEmail, password });
    assert.equal(firstSignup.status, 202, JSON.stringify(firstSignup.data));
    assert.equal(secondSignup.status, 202, JSON.stringify(secondSignup.data));
    const before = await pool.query('SELECT id,email,name,first_name,last_name,branch,admission_year,visible_name,privacy_profile,email_verified_at FROM users WHERE email=ANY($1) ORDER BY email', [[firstEmail, secondEmail]]);
    assert.equal(before.rowCount, 2);
    const byEmail = new Map(before.rows.map(row => [row.email, row]));
    const first = byEmail.get(firstEmail), second = byEmail.get(secondEmail);
    assert.equal(first.name, `Arjun Probe${nonce}`);
    assert.equal(first.first_name, 'Arjun');
    assert.equal(first.last_name, `Probe${nonce}`);
    assert.equal(first.branch, 'it');
    assert.equal(first.admission_year, 2025);
    assert.equal(first.privacy_profile, 'college');
    assert.equal(first.email_verified_at, null);
    assert.notEqual(first.visible_name.toLowerCase(), second.visible_name.toLowerCase());
    assert.notEqual(first.visible_name, 'SpoofedAlias');
    assert.equal(second.name, `Neha Probe${nonce}`);
    for (const account of [first, second]) assert.match(account.visible_name, /^[A-Z][A-Za-z]+(?:\d{4})?$/);

    const firstVerified = await call('POST', '/api/auth/verification/confirm', { email: firstEmail, code: await codeFor(firstEmail) });
    const secondVerified = await call('POST', '/api/auth/verification/confirm', { email: secondEmail, code: await codeFor(secondEmail) });
    assert.equal(firstVerified.status, 200);
    assert.equal(secondVerified.status, 200);
    const firstLogin = await call('POST', '/api/auth/login', { email: firstEmail, password });
    assert.equal(firstLogin.status, 200);
    assert.equal(firstLogin.data.user.name, first.name);
    const own = await call('GET', '/api/profile/me', undefined, firstLogin.data.token);
    assert.equal(own.data.name, first.name);
    const publicView = await call('GET', `/api/profile/${first.id}`, undefined, secondVerified.data.token);
    assert.equal(publicView.status, 200);
    assert.equal('name' in publicView.data, false);
    assert.equal('email' in publicView.data, false);

    const taken = await call('PATCH', '/api/profile/me', { visibleName: first.visible_name.toLowerCase() }, secondVerified.data.token);
    assert.equal(taken.status, 409);
    assert.equal(taken.data.error.code, 'VISIBLE_NAME_TAKEN');
    const legacyTaken = await call('PATCH', '/api/auth/me', { name: second.name, visibleName: first.visible_name }, secondVerified.data.token);
    assert.equal(legacyTaken.status, 409);
    assert.equal(legacyTaken.data.error.code, 'VISIBLE_NAME_TAKEN');
    const newVisibleName = `Unique${nonce}`;
    const edited = await call('PATCH', '/api/profile/me', { visibleName: newVisibleName }, secondVerified.data.token);
    assert.equal(edited.status, 200);
    assert.equal(edited.data.visibleName, newVisibleName);
    const persisted = await pool.query('SELECT visible_name FROM users WHERE id=$1', [second.id]);
    assert.equal(persisted.rows[0].visible_name, newVisibleName);
  } finally {
    await app.close();
    await pool.end();
    redis.disconnect();
  }
});

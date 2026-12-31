import test from 'node:test';
import assert from 'node:assert/strict';

const api = process.env.TEST_API_BASE ?? 'http://localhost:8080';
const mailpit = process.env.TEST_MAILPIT_BASE ?? 'http://localhost:8025';
const domain = process.env.TEST_COLLEGE_DOMAIN;
const primary = { email: process.env.TEST_PROFILE_EMAIL, password: process.env.TEST_PROFILE_PASSWORD };
const secondary = { email: process.env.TEST_SECOND_EMAIL, password: process.env.TEST_SECOND_PASSWORD };
if (!domain || Object.values(primary).some(value => !value) || Object.values(secondary).some(value => !value)) throw new Error('Community integration environment is incomplete');
async function call(path, method = 'GET', body, token) {
  const response = await fetch(`${api}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}
async function login(pair) { const result = await call('/auth/login', 'POST', pair); assert.equal(result.status, 200); return result.data.token; }

test('community seeds, membership, permissions, and signup auto-join', { timeout: 60000 }, async () => {
  const ownerToken = await login(primary), memberToken = await login(secondary);
  const listed = await call('/communities', 'GET', undefined, ownerToken);
  assert.equal(listed.status, 200);
  for (const slug of ['campus', 'branch-it', 'year-2025']) assert.ok(listed.data.items.some(item => item.slug === slug));
  assert.equal((await call('/communities/campus/leave', 'POST', {}, ownerToken)).status, 400);
  const name = `Community ${Date.now()}`;
  const created = await call('/communities', 'POST', { name, description: 'Integration test', type: 'interest', visibility: 'public' }, ownerToken);
  assert.equal(created.status, 201); assert.equal(created.data.viewerRole, 'member'); assert.equal(created.data.memberCount, 1);
  const duplicate = await call('/communities', 'POST', { name, type: 'interest' }, ownerToken);
  assert.equal(duplicate.status, 201); assert.equal(duplicate.data.slug, `${created.data.slug}-2`);
  const joined = await call(`/communities/${created.data.slug}/join`, 'POST', {}, memberToken);
  assert.equal(joined.status, 201);
  const detail = await call(`/communities/${created.data.slug}`, 'GET', undefined, ownerToken);
  assert.equal(detail.data.memberCount, 2);
  const firstPage = await call(`/communities/${created.data.slug}/members?limit=1`, 'GET', undefined, ownerToken);
  assert.equal(firstPage.status, 200); assert.equal(firstPage.data.items.length, 1); assert.ok(firstPage.data.nextCursor);
  const secondPage = await call(`/communities/${created.data.slug}/members?limit=1&cursor=${encodeURIComponent(firstPage.data.nextCursor)}`, 'GET', undefined, ownerToken);
  assert.equal(secondPage.data.items.length, 1); assert.notEqual(firstPage.data.items[0].id, secondPage.data.items[0].id);
  assert.equal((await call(`/communities/${created.data.slug}/leave`, 'POST', {}, memberToken)).status, 200);
  const privateGroup = await call('/communities', 'POST', { name: `Private ${Date.now()}`, type: 'technical', visibility: 'private' }, ownerToken);
  assert.equal(privateGroup.status, 201);
  assert.equal((await call(`/communities/${privateGroup.data.slug}`, 'GET', undefined, memberToken)).status, 403);
  assert.equal((await call(`/communities/${privateGroup.data.slug}/join`, 'POST', {}, memberToken)).status, 403);
  assert.equal((await call('/communities', 'POST', { name: 'Unauthorized Academic', type: 'division' }, memberToken)).status, 403);

  const email = `test.join${Date.now()}_it_2025@${domain}`;
  const registered = await call('/auth/register', 'POST', { email, password: 'AutoJoin-Test-2026!', name: 'Auto Join', visibleName: 'AutoJoin' });
  assert.equal(registered.status, 202);
  const message = await fetch(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  assert.equal(message.status, 200);
  const code = /\b\d{6}\b/.exec(await message.text())?.[0]; assert.ok(code);
  const verified = await call('/auth/verification/confirm', 'POST', { email, code });
  assert.equal(verified.status, 200);
  const memberships = await call('/communities', 'GET', undefined, verified.data.token);
  for (const slug of ['campus', 'branch-it', 'year-2025']) assert.equal(memberships.data.items.find(item => item.slug === slug)?.viewerRole, 'member');
});

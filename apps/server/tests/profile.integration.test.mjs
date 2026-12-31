import test from 'node:test';
import assert from 'node:assert/strict';

const api = process.env.TEST_API_BASE ?? 'http://localhost:8080';
const primary = { email: process.env.TEST_PROFILE_EMAIL, password: process.env.TEST_PROFILE_PASSWORD };
const secondary = {
  email: process.env.TEST_PROFILE_VIEWER_EMAIL ?? process.env.TEST_SECOND_EMAIL,
  password: process.env.TEST_PROFILE_VIEWER_PASSWORD ?? process.env.TEST_SECOND_PASSWORD
};
if (Object.values(primary).some(value => !value) || Object.values(secondary).some(value => !value)) {
  throw new Error('Two TEST_PROFILE/TEST_SECOND email and password pairs are required');
}
async function call(path, method = 'GET', body, token) {
  const response = await fetch(`${api}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
}
async function token(pair) {
  const result = await call('/auth/login', 'POST', pair);
  assert.equal(result.status, 200);
  return result.data.token;
}

test('profile persistence, field authorization, privacy, and search', { timeout: 30000 }, async () => {
  const ownerToken = await token(primary), viewerToken = await token(secondary);
  const original = (await call('/profile/me', 'GET', undefined, ownerToken)).data;
  assert.equal(original.email, primary.email);
  assert.equal(original.role, 'student');
  assert.equal((await call('/profile/me', 'GET')).status, 401);
  try {
    const changed = await call('/profile/me', 'PATCH', { visibleName: 'ProfileCheck', division: 'D2', bio: 'Persistent profile test', interests: ['games'], skills: ['typescript'], privacyProfile: 'college', discoverByName: false }, ownerToken);
    assert.equal(changed.status, 200);
    assert.equal(changed.data.bio, 'Persistent profile test');
    const reloaded = await call('/profile/me', 'GET', undefined, ownerToken);
    assert.deepEqual(reloaded.data.interests, ['games']);
    assert.deepEqual(reloaded.data.skills, ['typescript']);
    for (const field of ['email', 'branch', 'admissionYear', 'name', 'role']) {
      const denied = await call('/profile/me', 'PATCH', { [field]: 'spoof' }, ownerToken);
      assert.equal(denied.status, 400);
      assert.equal(denied.data.error.field, field);
    }
    const publicView = await call(`/profile/${original.id}`, 'GET', undefined, viewerToken);
    assert.equal(publicView.status, 200);
    for (const field of ['email', 'name', 'password_hash', 'role']) assert.equal(field in publicView.data, false);
    const search = await call('/profile/search?q=ProfileCheck', 'GET', undefined, viewerToken);
    assert.equal(search.status, 200);
    assert.ok(search.data.items.some(item => item.id === original.id));
    for (const item of search.data.items) for (const field of ['email', 'name', 'role']) assert.equal(field in item, false);
    assert.equal((await call('/profile/me', 'PATCH', { privacyProfile: 'friends' }, ownerToken)).status, 200);
    assert.equal((await call(`/profile/${original.id}`, 'GET', undefined, viewerToken)).status, 403);
    assert.equal((await call('/profile/me', 'PATCH', { privacyProfile: 'private' }, ownerToken)).status, 200);
    assert.equal((await call(`/profile/${original.id}`, 'GET', undefined, viewerToken)).status, 403);
    const hidden = await call('/profile/search?q=ProfileCheck', 'GET', undefined, viewerToken);
    assert.ok(!hidden.data.items.some(item => item.id === original.id));
  } finally {
    const restored = await call('/profile/me', 'PATCH', { visibleName: original.visibleName, division: original.division, bio: original.bio, interests: original.interests, skills: original.skills, privacyProfile: original.privacyProfile, discoverByName: original.discoverByName }, ownerToken);
    assert.equal(restored.status, 200);
  }
});

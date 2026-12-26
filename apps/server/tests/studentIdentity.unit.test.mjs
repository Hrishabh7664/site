import test from 'node:test';
import assert from 'node:assert/strict';
import { createWithGeneratedVisibleName, generatedVisibleName, realNameFromCollegeEmail } from '../dist/services/studentIdentity.js';

test('college email name parts become a title-cased private real name', () => {
  assert.equal(realNameFromCollegeEmail('hrishabh', 'soni'), 'Hrishabh Soni');
});

test('securely selected technology and animal names fit profile limits', () => {
  for (let attempt = 0; attempt < 32; attempt++) {
    const name = generatedVisibleName(attempt);
    assert.match(name, /^[A-Z][A-Za-z]+(?:\d{4})?$/);
    assert.ok(name.length >= 3 && name.length <= 20);
    assert.equal(/\d{4}$/.test(name), attempt >= 8);
  }
});

test('a database name collision retries, while unrelated errors propagate', async () => {
  const seen = [];
  const created = await createWithGeneratedVisibleName(async name => {
    seen.push(name);
    if (seen.length === 1) throw { code: '23505', constraint: 'users_visible_name_unique' };
    return 'created';
  });
  assert.equal(created, 'created');
  assert.equal(seen.length, 2);
  await assert.rejects(createWithGeneratedVisibleName(async () => { throw new Error('database offline'); }), /database offline/);
});

test('repeated collisions stop with a retryable error', async () => {
  let attempts = 0;
  await assert.rejects(createWithGeneratedVisibleName(async () => {
    attempts++;
    throw { code: '23505', constraint: 'users_visible_name_unique' };
  }), /VISIBLE_NAME_UNAVAILABLE/);
  assert.equal(attempts, 32);
});

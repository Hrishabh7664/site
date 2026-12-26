import test from 'node:test';
import assert from 'node:assert/strict';

const api = process.env.TEST_API_BASE ?? 'http://localhost:8080';
const domain = process.env.TEST_COLLEGE_DOMAIN;
if (!domain) throw new Error('TEST_COLLEGE_DOMAIN is required');

test('resend requests from one IP are limited across distinct accounts', { timeout: 30000 }, async () => {
  const nonce = Date.now();
  let limited = false;
  for (let index = 0; index < 61; index++) {
    const email = `test.ip${nonce}${index}_it_2025@${domain}`;
    const response = await fetch(`${api}/api/auth/verification/resend`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email })
    });
    if (response.status === 429) {
      assert.equal((await response.json()).error.code, 'RATE_LIMITED');
      limited = true;
      break;
    }
    assert.equal(response.status, 200);
  }
  assert.ok(limited, 'the per-IP limit must apply across different email addresses');
});

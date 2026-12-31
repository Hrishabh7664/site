import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

test('media cleanup settles idempotent deletes and defers a failed storage job', {
  skip: process.env.GUILD_ISOLATED_TEST_STACK !== '1',
}, async () => {
  const { pool, redis } = await import('../dist/db/clients.js');
  const { drainMediaCleanup } = await import('../dist/services/mediaCleanup.js');
  const removed = randomUUID();
  const failing = 'invalid-test-id-' + randomUUID();
  try {
    await pool.query('INSERT INTO media_cleanup_jobs(storage_key) VALUES ($1),($2)', [removed, failing]);
    await Promise.all([drainMediaCleanup(), drainMediaCleanup()]);
    const { rows } = await pool.query(`SELECT storage_key,attempts,next_attempt_at>now() AS deferred
      FROM media_cleanup_jobs WHERE storage_key IN ($1,$2)`, [removed, failing]);
    assert.deepEqual(rows, [{ storage_key: failing, attempts: 1, deferred: true }]);
    await drainMediaCleanup();
    const deferred = await pool.query('SELECT attempts FROM media_cleanup_jobs WHERE storage_key=$1', [failing]);
    assert.equal(deferred.rows[0]?.attempts, 1);
  } finally {
    await pool.query('DELETE FROM media_cleanup_jobs WHERE storage_key IN ($1,$2)', [removed, failing]);
    redis.disconnect();
    await pool.end();
  }
});

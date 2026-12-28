import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { pool, redis } from '../dist/db/clients.js';

after(async()=>{redis.disconnect();await pool.end();});

test('self-reported SGPA requires a valid value and semester', {skip:!process.env.TEST_PROFILE_SGPA}, async () => {
  const client=await pool.connect();
  try {
    await client.query('BEGIN');
    const found=await client.query('SELECT id FROM users WHERE branch IS NOT NULL AND admission_year IS NOT NULL ORDER BY id LIMIT 1');
    assert.equal(found.rows.length,1);
    const id=found.rows[0].id;
    await client.query('UPDATE users SET latest_sgpa=9.25,latest_sgpa_semester=3 WHERE id=$1',[id]);
    const valid=await client.query('SELECT latest_sgpa::float8 AS sgpa,latest_sgpa_semester AS semester FROM users WHERE id=$1',[id]);
    assert.deepEqual(valid.rows[0],{sgpa:9.25,semester:3});
    for (const [value,semester] of [[10.01,3],[9.25,17],[null,3],[9.25,null]]) {
      await client.query('SAVEPOINT invalid_sgpa');
      await assert.rejects(()=>client.query('UPDATE users SET latest_sgpa=$2,latest_sgpa_semester=$3 WHERE id=$1',[id,value,semester]));
      await client.query('ROLLBACK TO SAVEPOINT invalid_sgpa');
    }
  } finally {
    await client.query('ROLLBACK');client.release();
  }
});

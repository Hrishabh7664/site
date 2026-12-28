import assert from 'node:assert/strict';
import {after,test} from 'node:test';
import {pool,redis} from '../dist/db/clients.js';
import {autoJoinDefaults} from '../dist/services/communityService.js';

after(async()=>{redis.disconnect();await pool.end();});

test('academic communities restrict membership and follow student division', {skip:!process.env.TEST_ACADEMIC_COMMUNITIES},async()=>{
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const found=await client.query('SELECT id,branch,admission_year FROM users WHERE branch IS NOT NULL AND admission_year IS NOT NULL AND (email_verified_at IS NOT NULL OR access_approved_at IS NOT NULL) ORDER BY id LIMIT 1');
    assert.equal(found.rowCount,1);
    const {id,branch,admission_year:admissionYear}=found.rows[0];
    await client.query("UPDATE users SET division='TestA' WHERE id=$1",[id]);
    await autoJoinDefaults(id,branch,admissionYear,client);
    const first=await client.query("SELECT c.slug,c.visibility FROM community_memberships m JOIN communities c ON c.id=m.community_id WHERE m.user_id=$1 AND c.type IN ('branch','year','division')",[id]);
    assert.ok(first.rows.some(row=>row.slug.startsWith('academic-year-')));
    assert.ok(first.rows.some(row=>row.slug.endsWith('-testa')));
    assert.ok(first.rows.every(row=>row.visibility==='private'));
    await client.query("UPDATE users SET division='TestB' WHERE id=$1",[id]);
    await autoJoinDefaults(id,branch,admissionYear,client);
    const changed=await client.query("SELECT c.slug FROM community_memberships m JOIN communities c ON c.id=m.community_id WHERE m.user_id=$1 AND c.type='division'",[id]);
    assert.ok(changed.rows.some(row=>row.slug.endsWith('-testb')));
    assert.ok(!changed.rows.some(row=>row.slug.endsWith('-testa')));
  }finally{await client.query('ROLLBACK');client.release();}
});

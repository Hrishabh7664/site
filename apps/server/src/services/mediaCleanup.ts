import type { PoolClient } from 'pg';
import { pool } from '../db/clients.js';
import { mediaStorage } from './mediaStorage.js';

export async function enqueueMediaDeletion(client:PoolClient,keys:string[]){
  if(keys.length)await client.query('INSERT INTO media_cleanup_jobs(storage_key) SELECT unnest($1::text[]) ON CONFLICT DO NOTHING',[keys]);
}

export async function drainMediaCleanup(){
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const stale=await client.query(`SELECT a.id,a.storage_key FROM media_assets a
      LEFT JOIN post_attachments pa ON pa.asset_id=a.id LEFT JOIN posts p ON p.id=pa.post_id
      WHERE (p.deleted_at IS NOT NULL OR (pa.asset_id IS NULL AND a.created_at<now()-interval '7 days'))
        AND NOT EXISTS(SELECT 1 FROM messages m WHERE m.asset_id=a.id)
        AND NOT EXISTS(SELECT 1 FROM conversations c WHERE c.avatar_asset_id=a.id)
      ORDER BY a.created_at LIMIT 50 FOR UPDATE OF a SKIP LOCKED`);
    const keys=stale.rows.map(row=>row.storage_key as string);
    await enqueueMediaDeletion(client,keys);
    if(stale.rowCount)await client.query('DELETE FROM media_assets WHERE id=ANY($1::uuid[])',[stale.rows.map(row=>row.id)]);
    await client.query('COMMIT');
  }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  const pending=await pool.query('SELECT storage_key FROM media_cleanup_jobs ORDER BY created_at LIMIT 50');
  for(const row of pending.rows){const key=row.storage_key as string;try{await mediaStorage.delete(key);await pool.query('DELETE FROM media_cleanup_jobs WHERE storage_key=$1',[key]);}
    catch{await pool.query('UPDATE media_cleanup_jobs SET attempts=attempts+1 WHERE storage_key=$1',[key]);console.error('Media cleanup failed');}}
}

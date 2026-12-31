import type { PoolClient } from 'pg';
import { bannedEmailDigest, lockRegistrationEmail } from './deletedAccountBans.js';
import { enqueueMediaDeletion } from './mediaCleanup.js';
import { lockGamingRankings, updateGamingRankings } from '../gamingRankings.js';

export const deletionReasons = ['privacy_request','policy_violation','duplicate','erroneous_upload','other_moderation'] as const;
export const deletableCommunity = "type IN ('custom','interest','technical') AND slug <> 'tech-hub'";

async function removeMedia(client: PoolClient, ids: string[]) {
  if (!ids.length) return;
  const assets = await client.query('SELECT id,storage_key FROM media_assets WHERE id=ANY($1::uuid[]) FOR UPDATE',[ids]);
  // Keep the sender's caption and conversation history when removing just its attachment.
  await client.query(`UPDATE messages SET kind='text',asset_id=NULL,body=coalesce(body,'[Attachment removed]')
    WHERE asset_id=ANY($1::uuid[])`,[ids]);
  await enqueueMediaDeletion(client,assets.rows.map(row=>row.storage_key));
  await client.query('DELETE FROM media_assets WHERE id=ANY($1::uuid[])',[ids]);
}

async function removeComments(client: PoolClient, ids: string[]) {
  if (!ids.length) return;
  await client.query('SELECT id FROM post_comments WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE',[ids]);
  await client.query('UPDATE post_comments SET parent_id=NULL WHERE parent_id=ANY($1::uuid[])',[ids]);
  await client.query('DELETE FROM anonymous_identity_audit WHERE comment_id=ANY($1::uuid[])',[ids]);
  await client.query('DELETE FROM post_comments WHERE id=ANY($1::uuid[])',[ids]);
}

async function removePosts(client: PoolClient, ids: string[], preserveReplies = false) {
  if (!ids.length) return;
  const attachments = await client.query('SELECT asset_id FROM post_attachments WHERE post_id=ANY($1::uuid[])',[ids]);
  await removeMedia(client,attachments.rows.map(row=>row.asset_id));
  await client.query(`DELETE FROM anonymous_identity_audit WHERE post_id=ANY($1::uuid[])
    OR comment_id IN (SELECT id FROM post_comments WHERE post_id=ANY($1::uuid[]))`,[ids]);
  if (!preserveReplies) {
    await client.query('DELETE FROM posts WHERE id=ANY($1::uuid[])',[ids]);
    return;
  }
  const removed = await client.query(`DELETE FROM posts p WHERE p.id=ANY($1::uuid[])
    AND NOT EXISTS(SELECT 1 FROM post_comments WHERE post_id=p.id)
    AND NOT EXISTS(SELECT 1 FROM corner_official_responses WHERE post_id=p.id)
    RETURNING id`,[ids]);
  const removedIds = new Set(removed.rows.map(row=>row.id));
  const retained = ids.filter(id=>!removedIds.has(id));
  if (!retained.length) return;
  // Retain a content-free parent for other people's replies.
  await client.query('DELETE FROM anonymous_post_authors WHERE post_id=ANY($1::uuid[])',[retained]);
  await client.query('DELETE FROM poll_options WHERE post_id=ANY($1::uuid[])',[retained]);
  await client.query(`UPDATE tech_hub_items SET format='discussion',github_url=NULL,event_at=NULL,team_size=NULL
    WHERE post_id=ANY($1::uuid[])`,[retained]);
  await client.query(`UPDATE posts SET author_id=NULL,body='[Deleted account post]',kind='text',
    anonymous=false,pinned_at=NULL,updated_at=now() WHERE id=ANY($1::uuid[])`,[retained]);
}

const contentTables = {post:'posts',comment:'post_comments',attachment:'media_assets'} as const;
export type DeletableContent = keyof typeof contentTables;
export async function deleteContent(client: PoolClient, type: DeletableContent, id: string) {
  const found = await client.query(`SELECT id FROM ${contentTables[type]} WHERE id=$1 FOR UPDATE`,[id]);
  if (!found.rowCount) return false;
  if (type === 'post') await removePosts(client,[id]);
  if (type === 'comment') await removeComments(client,[id]);
  if (type === 'attachment') await removeMedia(client,[id]);
  return true;
}

export async function deleteCommunity(client: PoolClient, id: string) {
  const found = await client.query(
    `SELECT (${deletableCommunity}) AS deletable FROM communities WHERE id=$1 FOR UPDATE`,
    [id]
  );
  if (!found.rowCount) return 'missing';
  if (!found.rows[0].deletable) return 'protected';

  const posts = await client.query('SELECT id FROM posts WHERE community_id=$1 ORDER BY id FOR UPDATE', [id]);
  await removePosts(client, posts.rows.map(row=>row.id));
  await client.query('DELETE FROM communities WHERE id=$1', [id]);
  return 'deleted';
}

export async function deleteAccount(client: PoolClient, id: string) {
  const initial = await client.query('SELECT email FROM users WHERE id=$1',[id]);
  if (!initial.rowCount) return 'missing';
  if (initial.rows[0].email) await lockRegistrationEmail(client,initial.rows[0].email);
  await lockGamingRankings(client);
  const found = await client.query('SELECT email,role,banned_at FROM users WHERE id=$1 FOR UPDATE',[id]);
  const user = found.rows[0];
  if (!user) return 'missing';
  if (user.role === 'super_admin') return 'protected';
  if (user.banned_at && user.email) {
    await client.query('INSERT INTO deleted_account_bans(email_digest) VALUES($1) ON CONFLICT DO NOTHING',[bannedEmailDigest(user.email)]);
  }

  const posts = await client.query(`SELECT p.id FROM posts p
    WHERE p.author_id=$1 OR EXISTS(SELECT 1 FROM anonymous_post_authors a WHERE a.post_id=p.id AND a.user_id=$1)
    ORDER BY p.id FOR UPDATE`,[id]);
  const comments = await client.query(`SELECT c.id FROM post_comments c
    WHERE c.author_id=$1 OR EXISTS(SELECT 1 FROM anonymous_comment_authors a WHERE a.comment_id=c.id AND a.user_id=$1)`,[id]);
  await removeComments(client,comments.rows.map(row=>row.id));
  await client.query('DELETE FROM corner_official_responses WHERE author_id=$1',[id]);
  await removePosts(client,posts.rows.map(row=>row.id),true);
  const messages = await client.query('DELETE FROM messages WHERE sender_id=$1 RETURNING asset_id',[id]);
  const assets = await client.query('SELECT id FROM media_assets WHERE owner_id=$1',[id]);
  await removeMedia(client,[...new Set([...assets.rows.map(row=>row.id),...messages.rows.flatMap(row=>row.asset_id?[row.asset_id]:[])])]);
  // Keep shared conversations and promote a remaining member when needed.
  const groups = await client.query(`SELECT m.conversation_id FROM conversation_members m
    JOIN conversations c ON c.id=m.conversation_id WHERE m.user_id=$1 AND m.role='admin' AND c.kind='group'
    ORDER BY c.id FOR UPDATE OF c`,[id]);
  await client.query('DELETE FROM conversation_members WHERE user_id=$1',[id]);
  for (const {conversation_id} of groups.rows) {
    await client.query(`UPDATE conversation_members SET role='admin' WHERE (conversation_id,user_id)=(
      SELECT conversation_id,user_id FROM conversation_members WHERE conversation_id=$1
        AND NOT EXISTS(SELECT 1 FROM conversation_members WHERE conversation_id=$1 AND role='admin')
      ORDER BY joined_at,user_id LIMIT 1)`,[conversation_id]);
  }
  await client.query('DELETE FROM notifications WHERE actor_id=$1',[id]);
  await client.query(`UPDATE admin_audit SET reason='Account deleted',details='{}'
    WHERE (target_type='user' AND target_id=$1::text) OR details->>'userId'=$1::text`,[id]);
  const ranked = await client.query('SELECT DISTINCT game_id FROM gaming_ranked_results WHERE user_id=$1',[id]);
  await client.query('DELETE FROM users WHERE id=$1',[id]);
  if (ranked.rowCount) await updateGamingRankings(client,{replayChess:ranked.rows.some(row=>row.game_id==='chess')});
  return 'deleted';
}

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import {setting} from './platformPolicy.js';
import { pool } from './db/clients.js';
import { session } from './auth.js';
import { drainMediaCleanup, enqueueMediaDeletion } from './services/mediaCleanup.js';
import { notify, notifyMentions } from './notifications.js';
import { ensureAcademicMemberships } from './services/communityService.js';

const uuid = z.string().uuid();
const createPost = z.object({body:z.string().trim().min(1).max(10000),kind:z.enum(['text','question','poll']).default('text'),communitySlug:z.string().min(1).max(80).nullable().optional(),anonymous:z.boolean().default(false),pollOptions:z.array(z.string().trim().min(1).max(160)).min(2).max(10).optional(),attachmentIds:z.array(uuid).max(4).default([])}).strict().superRefine((value,context)=>{
  if ((value.kind==='poll')!==Boolean(value.pollOptions)) context.addIssue({code:'custom',message:'Poll options must match post kind'});
  if (value.pollOptions && new Set(value.pollOptions.map(option=>option.toLowerCase())).size!==value.pollOptions.length) context.addIssue({code:'custom',message:'Poll options must be unique'});
  if(new Set(value.attachmentIds).size!==value.attachmentIds.length) context.addIssue({code:'custom',message:'Duplicate attachment'});
});
const voteBody = z.object({value:z.union([z.literal(-1),z.literal(0),z.literal(1)])}).strict();
const commentBody = z.object({body:z.string().trim().min(1).max(4000),parentId:uuid.nullable().optional(),anonymous:z.boolean().default(false)}).strict();
const editBody = z.object({body:z.string().trim().min(1).max(10000)}).strict();
const reasonBody = z.object({reason:z.string().trim().min(3).max(500)}).strict();
type Viewer = {id:string;role:string};
type PostAccess = {id:string;author_id:string|null;anonymous:boolean;community_id:string|null;community_slug:string|null;visibility:string|null;viewer_role:string|null;deleted_at:Date|null;kind:string;is_blocked:boolean};

function error(reply:FastifyReply,status:number,code:string){return reply.code(status).send({error:{code,message:code.replaceAll('_',' ')}});}
async function viewer(app:FastifyInstance,request:FastifyRequest,reply:FastifyReply):Promise<Viewer|null>{
  const user=await session(app,request);if(!user){error(reply,401,'UNAUTHORIZED');return null;}
  await ensureAcademicMemberships(user.id);
  const found=await pool.query('SELECT role FROM users WHERE id=$1',[user.id]);return {id:user.id,role:found.rows[0].role};
}
async function access(postId:string,userId:string):Promise<PostAccess|null>{
  const found=await pool.query(`SELECT p.id,p.author_id,p.anonymous,p.community_id,p.deleted_at,p.kind,c.slug AS community_slug,c.visibility,m.role AS viewer_role,
    EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=coalesce(p.author_id,apa.user_id)) OR (b.blocked_id=$2 AND b.blocker_id=coalesce(p.author_id,apa.user_id))) AS is_blocked
    FROM posts p LEFT JOIN communities c ON c.id=p.community_id
    LEFT JOIN anonymous_post_authors apa ON apa.post_id=p.id
    LEFT JOIN community_memberships m ON m.community_id=p.community_id AND m.user_id=$2
    WHERE p.id=$1`,[postId,userId]);return found.rows[0]??null;
}
function canRead(post:PostAccess){return !post.deleted_at&&!post.is_blocked&&(!post.community_id||post.visibility==='public'||Boolean(post.viewer_role));}
function canInteract(post:PostAccess){return !post.community_id||Boolean(post.viewer_role)||post.community_slug==='tech-hub'||post.community_slug==='campus';}
async function isOwner(post:PostAccess,userId:string){if(post.author_id===userId)return true;if(!post.anonymous)return false;const found=await pool.query('SELECT 1 FROM anonymous_post_authors WHERE post_id=$1 AND user_id=$2',[post.id,userId]);return Boolean(found.rowCount);}
function isModerator(user:Viewer){return user.role==='super_admin';}
function decodeCursor(raw:unknown){if(raw===undefined)return null;if(typeof raw!=='string')return false;try{return uuid.parse(Buffer.from(raw,'base64url').toString());}catch{return false;}}
function encodeCursor(id:string){return Buffer.from(id).toString('base64url');}
function postLink(id:string){return '/posts/'+id;}

async function summaries(ids:string[],userId:string){
  if(!ids.length)return [];
  const found=await pool.query(`SELECT p.id,p.kind,p.body,p.anonymous,p.created_at AS "createdAt",p.updated_at AS "updatedAt",p.pinned_at AS "pinnedAt",
    CASE WHEN p.anonymous THEN NULL ELSE p.author_id END AS "authorId",
    CASE WHEN p.anonymous THEN NULL ELSE u.visible_name END AS "authorName",
    CASE WHEN p.anonymous THEN NULL ELSE guild_primary_flair(u.id,u.flair) END AS "authorFlair",
    CASE WHEN p.anonymous THEN NULL ELSE u.avatar_url END AS "authorAvatarUrl",
    c.slug AS "communitySlug",c.name AS "communityName",m.role AS "viewerCommunityRole",
    EXISTS(SELECT 1 FROM confessions cf WHERE cf.post_id=p.id) AS "isConfession",
    coalesce(p.author_id=$1,false) OR EXISTS(SELECT 1 FROM anonymous_post_authors a WHERE a.post_id=p.id AND a.user_id=$1) AS "viewerIsAuthor",
    (SELECT coalesce(sum(v.value),0)::int FROM post_votes v WHERE v.post_id=p.id) AS score,
    (SELECT count(*)::int FROM post_comments pc WHERE pc.post_id=p.id AND pc.deleted_at IS NULL) AS "commentCount",
    (SELECT value FROM post_votes v WHERE v.post_id=p.id AND v.user_id=$1) AS "viewerVote",
    EXISTS(SELECT 1 FROM saved_posts s WHERE s.post_id=p.id AND s.user_id=$1) AS saved,
    (SELECT option_id FROM poll_ballots b WHERE b.post_id=p.id AND b.user_id=$1) AS "viewerPollOptionId"
    FROM posts p LEFT JOIN users u ON u.id=p.author_id LEFT JOIN communities c ON c.id=p.community_id
    LEFT JOIN anonymous_post_authors apa ON apa.post_id=p.id
    LEFT JOIN community_memberships m ON m.community_id=p.community_id AND m.user_id=$1
    WHERE p.id=ANY($2::uuid[]) AND p.deleted_at IS NULL AND (p.community_id IS NULL OR c.visibility='public' OR m.id IS NOT NULL)
      AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=coalesce(p.author_id,apa.user_id)) OR (b.blocked_id=$1 AND b.blocker_id=coalesce(p.author_id,apa.user_id)))`,[userId,ids]);
  const polls=await pool.query(`SELECT o.id,o.post_id,o.label,o.position,(SELECT count(*)::int FROM poll_ballots b WHERE b.option_id=o.id) AS votes
    FROM poll_options o WHERE o.post_id=ANY($1::uuid[]) ORDER BY o.position`,[ids]);
  const attachments=await pool.query('SELECT pa.post_id,a.id,a.filename,a.mime_type AS "mimeType",a.byte_size AS "byteSize" FROM post_attachments pa JOIN media_assets a ON a.id=pa.asset_id WHERE pa.post_id=ANY($1::uuid[]) ORDER BY a.created_at,a.id',[ids]);
  const byId=new Map<string,any>(found.rows.map(row=>[row.id,{...row,pollOptions:[],attachments:[]}]));
  for(const option of polls.rows){const post=byId.get(option.post_id);if(post)post.pollOptions.push({id:option.id,label:option.label,votes:option.votes});}
  for(const asset of attachments.rows){const post=byId.get(asset.post_id);if(post)post.attachments.push({id:asset.id,filename:asset.filename,mimeType:asset.mimeType,byteSize:asset.byteSize});}
  return ids.map(id=>byId.get(id)).filter(Boolean);
}

export function postRoutes(app:FastifyInstance){
  app.get('/api/posts',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const parsed=z.object({community:z.string().max(80).optional(),sort:z.enum(['recent','trending']).default('recent'),q:z.string().trim().max(100).optional(),saved:z.enum(['true','false']).transform(value=>value==='true').optional(),cursor:z.string().optional(),limit:z.coerce.number().int().min(1).max(30).default(20)}).safeParse(request.query);
    if(!parsed.success)return error(reply,400,'INVALID_QUERY');
    const cursor=decodeCursor(parsed.data.cursor);if(cursor===false)return error(reply,400,'INVALID_CURSOR');
    const {community,sort,q,saved,limit}=parsed.data;
    if(community){const group=await pool.query('SELECT id,visibility FROM communities WHERE slug=$1',[community]);if(!group.rowCount)return error(reply,404,'COMMUNITY_NOT_FOUND');if(group.rows[0].visibility==='private'){const member=await pool.query('SELECT 1 FROM community_memberships WHERE community_id=$1 AND user_id=$2',[group.rows[0].id,user.id]);if(!member.rowCount)return error(reply,403,'COMMUNITY_PRIVATE');}}
    const found=await pool.query(`WITH ranked AS (
      SELECT p.id,p.created_at,CASE WHEN $2::text IS NOT NULL AND p.pinned_at IS NOT NULL THEN 1 ELSE 0 END AS pinned,
        ((SELECT coalesce(sum(v.value),0)::int FROM post_votes v WHERE v.post_id=p.id)
        +(SELECT count(*)::int FROM post_comments pc WHERE pc.post_id=p.id AND pc.deleted_at IS NULL)*2) AS score
      FROM posts p LEFT JOIN communities c ON c.id=p.community_id LEFT JOIN anonymous_post_authors apa ON apa.post_id=p.id
      LEFT JOIN community_memberships m ON m.community_id=p.community_id AND m.user_id=$1
      WHERE p.deleted_at IS NULL AND (p.community_id IS NULL OR c.visibility='public' OR m.id IS NOT NULL)
        AND NOT EXISTS(SELECT 1 FROM confessions cf WHERE cf.post_id=p.id)
        AND NOT EXISTS(SELECT 1 FROM corner_items ci WHERE ci.post_id=p.id)
        AND NOT EXISTS(SELECT 1 FROM tech_hub_items ti WHERE ti.post_id=p.id)
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=coalesce(p.author_id,apa.user_id)) OR (b.blocked_id=$1 AND b.blocker_id=coalesce(p.author_id,apa.user_id)))
        AND ($2::text IS NULL OR c.slug=$2 OR ($2='campus' AND p.community_id IS NULL))
        AND ($3::text IS NULL OR to_tsvector('simple',p.body) @@ plainto_tsquery('simple',$3))
        AND (NOT $4::boolean OR EXISTS(SELECT 1 FROM saved_posts s WHERE s.post_id=p.id AND s.user_id=$1))
    ), anchor AS (SELECT id,created_at,score,pinned FROM ranked WHERE id=$5::uuid)
      SELECT r.id,r.created_at,r.score,r.pinned FROM ranked r LEFT JOIN anchor a ON true WHERE
      ($5::uuid IS NULL OR
        (CASE WHEN $6::text='trending' THEN (r.pinned,r.score,r.created_at,r.id)<(a.pinned,a.score,a.created_at,a.id)
         ELSE (r.pinned,r.created_at,r.id)<(a.pinned,a.created_at,a.id) END))
      ORDER BY r.pinned DESC,${sort==='trending'?'r.score DESC,':''}r.created_at DESC,r.id DESC LIMIT $7`,
      [user.id,community??null,q||null,saved??false,cursor,sort,limit+1]);
    const page=found.rows.slice(0,limit);const items=await summaries(page.map(row=>row.id),user.id);
    return {items,nextCursor:found.rows.length>limit?encodeCursor(page.at(-1).id):null};
  });

  app.post('/api/posts',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const parsed=createPost.safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_POST');
    const {body,kind,communitySlug,anonymous,pollOptions,attachmentIds}=parsed.data;
    let communityId:string|null=null;
    if(communitySlug){const group=await pool.query('SELECT id FROM communities WHERE slug=$1 AND archived_at IS NULL',[communitySlug]);if(!group.rowCount)return error(reply,404,'COMMUNITY_NOT_FOUND');communityId=group.rows[0].id;}
    const client=await pool.connect();try{await client.query('BEGIN');
      if(communityId){
        const member=await client.query('SELECT 1 FROM community_memberships WHERE community_id=$1 AND user_id=$2 FOR SHARE',[communityId,user.id]);
        if(!member.rowCount){await client.query('ROLLBACK');return error(reply,403,'MEMBERSHIP_REQUIRED');}
      }
      const inserted=await client.query('INSERT INTO posts(author_id,community_id,kind,body,anonymous) VALUES($1,$2,$3,$4,$5) RETURNING id',[anonymous?null:user.id,communityId,kind,body,anonymous]);
      const id=inserted.rows[0].id as string;
      if(anonymous)await client.query('INSERT INTO anonymous_post_authors(post_id,user_id) VALUES($1,$2)',[id,user.id]);
      if(pollOptions)for(let i=0;i<pollOptions.length;i++)await client.query('INSERT INTO poll_options(post_id,label,position) VALUES($1,$2,$3)',[id,pollOptions[i],i]);
      for(const assetId of attachmentIds){const linked=await client.query(`INSERT INTO post_attachments(post_id,asset_id)
        SELECT $1,a.id FROM media_assets a WHERE a.id=$2 AND a.owner_id=$3 AND NOT EXISTS(SELECT 1 FROM post_attachments pa WHERE pa.asset_id=a.id) AND NOT EXISTS(SELECT 1 FROM messages msg WHERE msg.asset_id=a.id) AND NOT EXISTS(SELECT 1 FROM conversations c WHERE c.avatar_asset_id=a.id) FOR UPDATE OF a RETURNING asset_id`,[id,assetId,user.id]);if(!linked.rowCount){await client.query('ROLLBACK');return error(reply,400,'INVALID_ATTACHMENT');}}
      await client.query('COMMIT');try{await notifyMentions(body,id,user.id,id,postLink(id));}catch{app.log.error('Mention notification failed');}
      return reply.code(201).send((await summaries([id],user.id))[0]);
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });

  app.get('/api/posts/:id',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post||post.deleted_at)return error(reply,404,'POST_NOT_FOUND');if(!canRead(post))return error(reply,403,'POST_UNAVAILABLE');
    return (await summaries([id],user.id))[0];
  });

  app.patch('/api/posts/:id',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post||post.deleted_at)return error(reply,404,'POST_NOT_FOUND');
    if(!await isOwner(post,user.id))return error(reply,403,'OWNER_REQUIRED');
    const parsed=editBody.safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_POST');
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      if(post.community_slug==='tech-hub'){
        const member=await client.query('SELECT 1 FROM community_memberships WHERE community_id=$1 AND user_id=$2 FOR SHARE',[post.community_id,user.id]);
        if(!member.rowCount){await client.query('ROLLBACK');return error(reply,403,'MEMBERSHIP_REQUIRED');}
      }
      const changed=await client.query('UPDATE posts SET body=$2,updated_at=now() WHERE id=$1 AND body IS DISTINCT FROM $2',[id,parsed.data.body]);
      if(changed.rowCount&&post.community_slug==='tech-hub')await client.query('DELETE FROM technical_reputation_approvals WHERE post_id=$1',[id]);
      await client.query('COMMIT');
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
    return (await summaries([id],user.id))[0];
  });

  app.delete('/api/posts/:id',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post||post.deleted_at)return error(reply,404,'POST_NOT_FOUND');
    if(!await isOwner(post,user.id)&&!isModerator(user))return error(reply,403,'OWNER_REQUIRED');
    const client=await pool.connect();let files:string[]=[];try{await client.query('BEGIN');
      const assets=await client.query('SELECT a.storage_key FROM post_attachments pa JOIN media_assets a ON a.id=pa.asset_id WHERE pa.post_id=$1',[id]);files=assets.rows.map(row=>row.storage_key as string);
      await client.query('UPDATE posts SET deleted_at=now() WHERE id=$1',[id]);
      await enqueueMediaDeletion(client,files);
      await client.query('DELETE FROM media_assets WHERE id IN (SELECT asset_id FROM post_attachments WHERE post_id=$1)',[id]);
      await client.query('COMMIT');
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
    try{await drainMediaCleanup();}catch{app.log.error('Media cleanup scheduling failed');}
    if(!await isOwner(post,user.id)){const owner=await pool.query('SELECT coalesce(p.author_id,a.user_id) AS id FROM posts p LEFT JOIN anonymous_post_authors a ON a.post_id=p.id WHERE p.id=$1',[id]);
      if(owner.rows[0]?.id)await notify(owner.rows[0].id,user.id,'moderation',id,'Your discussion was removed by a moderator.',await postLink(id));}
    return {ok:true};
  });

  app.put('/api/posts/:id/vote',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post||post.deleted_at)return error(reply,404,'POST_NOT_FOUND');if(!canRead(post))return error(reply,403,'COMMUNITY_PRIVATE');if(!canInteract(post))return error(reply,403,'MEMBERSHIP_REQUIRED');
    const parsed=voteBody.safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_VOTE');
    if(parsed.data.value!==0&&await isOwner(post,user.id))return error(reply,403,'SELF_VOTE');
    if(parsed.data.value===0)await pool.query('DELETE FROM post_votes WHERE post_id=$1 AND user_id=$2',[id,user.id]);
    else await pool.query(`INSERT INTO post_votes(post_id,user_id,value) VALUES($1,$2,$3) ON CONFLICT(post_id,user_id)
      DO UPDATE SET value=EXCLUDED.value,credited_at=CASE WHEN post_votes.value<>EXCLUDED.value THEN now() ELSE post_votes.credited_at END`,[id,user.id,parsed.data.value]);
    return (await summaries([id],user.id))[0];
  });

  app.put('/api/posts/:id/save',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post||post.deleted_at)return error(reply,404,'POST_NOT_FOUND');if(!canRead(post))return error(reply,403,'COMMUNITY_PRIVATE');
    const parsed=z.object({saved:z.boolean()}).strict().safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_INPUT');
    if(parsed.data.saved)await pool.query('INSERT INTO saved_posts(post_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[id,user.id]);
    else await pool.query('DELETE FROM saved_posts WHERE post_id=$1 AND user_id=$2',[id,user.id]);return {saved:parsed.data.saved};
  });

  app.post('/api/posts/:id/report',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post||post.deleted_at)return error(reply,404,'POST_NOT_FOUND');if(!canRead(post))return error(reply,403,'COMMUNITY_PRIVATE');
    const parsed=reasonBody.safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_REPORT');
    await pool.query('INSERT INTO post_reports(post_id,reporter_id,reason) VALUES($1,$2,$3) ON CONFLICT(post_id,reporter_id) DO UPDATE SET reason=EXCLUDED.reason',[id,user.id,parsed.data.reason]);return reply.code(202).send({ok:true});
  });

  app.put('/api/posts/:id/poll',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post||post.deleted_at)return error(reply,404,'POST_NOT_FOUND');if(!canRead(post))return error(reply,403,'COMMUNITY_PRIVATE');if(!canInteract(post))return error(reply,403,'MEMBERSHIP_REQUIRED');if(post.kind!=='poll')return error(reply,400,'NOT_A_POLL');
    const parsed=z.object({optionId:uuid}).strict().safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_OPTION');
    const option=await pool.query('SELECT 1 FROM poll_options WHERE post_id=$1 AND id=$2',[id,parsed.data.optionId]);if(!option.rowCount)return error(reply,400,'INVALID_OPTION');
    await pool.query('INSERT INTO poll_ballots(post_id,option_id,user_id) VALUES($1,$2,$3) ON CONFLICT(post_id,user_id) DO UPDATE SET option_id=EXCLUDED.option_id',[id,parsed.data.optionId,user.id]);
    return (await summaries([id],user.id))[0];
  });

  app.get('/api/posts/:id/comments',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post||post.deleted_at)return error(reply,404,'POST_NOT_FOUND');if(!canRead(post))return error(reply,403,'COMMUNITY_PRIVATE');
    const parsed=z.object({cursor:z.string().optional(),limit:z.coerce.number().int().min(1).max(50).default(30),
      parent:z.union([uuid,z.literal('root')]).optional(),sort:z.enum(['best','top','latest','controversial']).optional(),q:z.string().trim().max(100).optional()}).safeParse(request.query);
    if(!parsed.success)return error(reply,400,'INVALID_QUERY');
    const {parent,sort,q,limit}=parsed.data;
    const cursor=decodeCursor(parsed.data.cursor);if(cursor===false)return error(reply,400,'INVALID_CURSOR');
    const ordering=sort==='best'?'score::numeric/(2+extract(epoch FROM now()-created_at)/3600) DESC,created_at DESC,id DESC'
      :sort==='top'?'score DESC,created_at DESC,id DESC'
      :sort==='controversial'?'(vote_count-abs(score)) DESC,vote_count DESC,created_at DESC,id DESC'
      :sort==='latest'?'created_at DESC,id DESC':'created_at,id';
    const found=await pool.query(`WITH visible AS (
      SELECT pc.id,pc.parent_id,pc.post_id,pc.body,pc.anonymous,pc.created_at,pc.author_id,
        u.visible_name,u.avatar_url,u.flair,aca.user_id AS anonymous_id
      FROM post_comments pc LEFT JOIN users u ON u.id=pc.author_id LEFT JOIN anonymous_comment_authors aca ON aca.comment_id=pc.id
      WHERE pc.post_id=$1 AND pc.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM user_blocks b
        WHERE (b.blocker_id=$2 AND b.blocked_id=coalesce(pc.author_id,aca.user_id))
           OR (b.blocked_id=$2 AND b.blocker_id=coalesce(pc.author_id,aca.user_id)))
    ), ranked AS (
      SELECT v.*,coalesce(ballots.score,0)::int AS score,ballots.vote_count,
        (SELECT value FROM comment_votes WHERE comment_id=v.id AND user_id=$2) AS "viewerVote"
      FROM visible v CROSS JOIN LATERAL (
        SELECT sum(value) AS score,count(*) AS vote_count FROM comment_votes WHERE comment_id=v.id
      ) ballots
      WHERE ($5::text IS NULL OR
        CASE WHEN $5='root' THEN NOT EXISTS(SELECT 1 FROM visible parent WHERE parent.id=v.parent_id)
             ELSE v.parent_id::text=$5 END)
        AND ($6::text IS NULL OR strpos(lower(v.body),lower($6))>0)
    ), ordered AS (
      SELECT ranked.*,row_number() OVER(ORDER BY ${ordering}) AS position FROM ranked
    )
    SELECT v.id,v.parent_id AS "parentId",v.body,v.anonymous,v.created_at AS "createdAt",
      CASE WHEN NOT v.anonymous THEN v.author_id END AS "authorId",
      CASE WHEN NOT v.anonymous THEN v.visible_name END AS "authorName",
      CASE WHEN NOT v.anonymous THEN v.avatar_url END AS "authorAvatarUrl",
      CASE WHEN NOT v.anonymous THEN guild_primary_flair(v.author_id,v.flair) END AS "authorFlair",
      coalesce(coalesce(v.author_id,v.anonymous_id)=$2,false) AS "viewerIsAuthor",v.score,v."viewerVote",
      (SELECT count(*)::int FROM visible child WHERE child.parent_id=v.id) AS "replyCount",
      EXISTS(SELECT 1 FROM accepted_answers a WHERE a.post_id=v.post_id AND a.comment_id=v.id) AS "acceptedAnswer"
    FROM ordered v WHERE $3::uuid IS NULL OR v.position>(SELECT position FROM ordered WHERE id=$3)
    ORDER BY v.position LIMIT $4`,[id,user.id,cursor,limit+1,parent??null,q||null]);
    const items=found.rows.slice(0,parsed.data.limit);return {items,nextCursor:found.rows.length>parsed.data.limit?encodeCursor(items.at(-1).id):null};
  });

  app.post('/api/posts/:id/comments',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post||post.deleted_at)return error(reply,404,'POST_NOT_FOUND');if(!canRead(post))return error(reply,403,'COMMUNITY_PRIVATE');if(!canInteract(post))return error(reply,403,'MEMBERSHIP_REQUIRED');
    const parsed=commentBody.safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_COMMENT');
    const {body,parentId}=parsed.data;
    const confession=await pool.query('SELECT 1 FROM confessions WHERE post_id=$1',[id]);
    const anonymous=Boolean(confession.rowCount)||parsed.data.anonymous;
    if(anonymous&&!(await setting('anonymous_posts_enabled')))return error(reply,403,'ANONYMOUS_POSTS_DISABLED');
    if(parentId){
      const parent=await pool.query(`SELECT 1 FROM post_comments c LEFT JOIN anonymous_comment_authors a ON a.comment_id=c.id
        WHERE c.id=$1 AND c.post_id=$2 AND c.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM user_blocks b
          WHERE (b.blocker_id=$3 AND b.blocked_id=coalesce(c.author_id,a.user_id)) OR (b.blocked_id=$3 AND b.blocker_id=coalesce(c.author_id,a.user_id)))`,[parentId,id,user.id]);
      if(!parent.rowCount)return error(reply,400,'INVALID_PARENT');
    }
    const client=await pool.connect();try{await client.query('BEGIN');const inserted=await client.query('INSERT INTO post_comments(post_id,parent_id,author_id,anonymous,body) VALUES($1,$2,$3,$4,$5) RETURNING id',[id,parentId??null,anonymous?null:user.id,anonymous,body]);
      const commentId=inserted.rows[0].id;if(anonymous)await client.query('INSERT INTO anonymous_comment_authors(comment_id,user_id) VALUES($1,$2)',[commentId,user.id]);await client.query('COMMIT');
      try{const recipient=parentId?await pool.query('SELECT coalesce(pc.author_id,a.user_id) AS id FROM post_comments pc LEFT JOIN anonymous_comment_authors a ON a.comment_id=pc.id WHERE pc.id=$1',[parentId]):await pool.query('SELECT coalesce(p.author_id,a.user_id) AS id FROM posts p LEFT JOIN anonymous_post_authors a ON a.post_id=p.id WHERE p.id=$1',[id]);
        const target=recipient.rows[0]?.id as string|undefined,link=await postLink(id);if(target)await notify(target,user.id,'reply',commentId,'Someone replied to a discussion you follow.',link);
        await notifyMentions(body,id,user.id,commentId,link,target?[target]:[]);
      }catch{app.log.error('Comment notification failed');}
      return reply.code(201).send({id:commentId});
    }catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });

  app.put('/api/comments/:id/vote',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const found=await pool.query(`SELECT c.post_id,coalesce(c.author_id,a.user_id) AS owner_id,
      EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$2 AND b.blocked_id=coalesce(c.author_id,a.user_id))
        OR (b.blocked_id=$2 AND b.blocker_id=coalesce(c.author_id,a.user_id))) AS blocked
      FROM post_comments c LEFT JOIN anonymous_comment_authors a ON a.comment_id=c.id WHERE c.id=$1 AND c.deleted_at IS NULL`,[id,user.id]);if(!found.rowCount)return error(reply,404,'COMMENT_NOT_FOUND');
    const post=await access(found.rows[0].post_id,user.id);if(!post||!canRead(post)||found.rows[0].blocked)return error(reply,403,'COMMUNITY_PRIVATE');if(!canInteract(post))return error(reply,403,'MEMBERSHIP_REQUIRED');
    const parsed=voteBody.safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_VOTE');
    if(parsed.data.value!==0&&found.rows[0].owner_id===user.id)return error(reply,403,'SELF_VOTE');
    if(parsed.data.value===0)await pool.query('DELETE FROM comment_votes WHERE comment_id=$1 AND user_id=$2',[id,user.id]);
    else await pool.query(`INSERT INTO comment_votes(comment_id,user_id,value) VALUES($1,$2,$3) ON CONFLICT(comment_id,user_id)
      DO UPDATE SET value=EXCLUDED.value,credited_at=CASE WHEN comment_votes.value<>EXCLUDED.value THEN now() ELSE comment_votes.credited_at END`,[id,user.id,parsed.data.value]);return {ok:true};
  });

  app.put('/api/posts/:id/accepted-answer',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=uuid.safeParse((request.params as {id:string}).id);
    const input=z.object({commentId:uuid.nullable()}).strict().safeParse(request.body);
    if(!id.success||!input.success)return error(reply,400,'INVALID_ANSWER');
    const post=await access(id.data,user.id);
    if(!post||!canRead(post))return error(reply,404,'POST_NOT_FOUND');
    if(post.author_id!==user.id||post.anonymous||post.kind!=='question')return error(reply,403,'QUESTION_OWNER_REQUIRED');
    if(input.data.commentId===null){
      await pool.query('DELETE FROM accepted_answers WHERE post_id=$1 AND accepted_by=$2',[id.data,user.id]);
      return {ok:true};
    }
    const answer=await pool.query(`INSERT INTO accepted_answers(post_id,comment_id,accepted_by)
      SELECT p.id,c.id,p.author_id FROM posts p JOIN post_comments c ON c.post_id=p.id
      WHERE p.id=$1 AND c.id=$2 AND p.author_id=$3 AND p.deleted_at IS NULL AND c.deleted_at IS NULL
        AND NOT c.anonymous AND c.author_id<>p.author_id
        AND NOT EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=p.author_id AND b.blocked_id=c.author_id)
          OR (b.blocked_id=p.author_id AND b.blocker_id=c.author_id))
      ON CONFLICT(post_id) DO UPDATE SET comment_id=excluded.comment_id,
        accepted_at=CASE WHEN accepted_answers.comment_id<>excluded.comment_id THEN now() ELSE accepted_answers.accepted_at END
      RETURNING post_id`,[id.data,input.data.commentId,user.id]);
    return answer.rowCount?{ok:true}:error(reply,409,'ANSWER_UNAVAILABLE');
  });

  app.post('/api/comments/:id/report',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const parsed=z.object({reason:z.string().trim().min(3).max(500)}).strict().safeParse(request.body);
    if(!parsed.success)return error(reply,400,'INVALID_REASON');
    const found=await pool.query(`SELECT c.post_id FROM post_comments c LEFT JOIN anonymous_comment_authors a ON a.comment_id=c.id
      WHERE c.id=$1 AND c.deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM user_blocks b
        WHERE (b.blocker_id=$2 AND b.blocked_id=coalesce(c.author_id,a.user_id)) OR (b.blocked_id=$2 AND b.blocker_id=coalesce(c.author_id,a.user_id)))`,[id,user.id]);
    const post=found.rowCount?await access(found.rows[0].post_id,user.id):null;
    if(!post||!canRead(post))return error(reply,404,'COMMENT_NOT_FOUND');
    await pool.query(`INSERT INTO comment_reports(comment_id,reporter_id,reason) VALUES($1,$2,$3)
      ON CONFLICT(comment_id,reporter_id) DO UPDATE SET reason=excluded.reason`,[id,user.id,parsed.data.reason]);
    return reply.code(202).send({ok:true});
  });

  app.patch('/api/comments/:id',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const found=await pool.query('SELECT post_id,author_id,anonymous FROM post_comments WHERE id=$1 AND deleted_at IS NULL',[id]);if(!found.rowCount)return error(reply,404,'COMMENT_NOT_FOUND');
    const comment=found.rows[0];const owned=comment.author_id===user.id||(comment.anonymous&&Boolean((await pool.query('SELECT 1 FROM anonymous_comment_authors WHERE comment_id=$1 AND user_id=$2',[id,user.id])).rowCount));
    if(!owned)return error(reply,403,'OWNER_REQUIRED');
    const parsed=z.object({body:z.string().trim().min(1).max(4000)}).strict().safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_COMMENT');
    await pool.query('UPDATE post_comments SET body=$2,updated_at=now() WHERE id=$1',[id,parsed.data.body]);return {ok:true};
  });

  app.delete('/api/comments/:id',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const found=await pool.query('SELECT post_id,author_id,anonymous FROM post_comments WHERE id=$1 AND deleted_at IS NULL',[id]);if(!found.rowCount)return error(reply,404,'COMMENT_NOT_FOUND');
    const comment=found.rows[0],post=await access(comment.post_id,user.id);if(!post)return error(reply,404,'POST_NOT_FOUND');
    const owned=comment.author_id===user.id||(comment.anonymous&&Boolean((await pool.query('SELECT 1 FROM anonymous_comment_authors WHERE comment_id=$1 AND user_id=$2',[id,user.id])).rowCount));
    if(!owned&&!isModerator(user))return error(reply,403,'OWNER_REQUIRED');
    await pool.query('UPDATE post_comments SET deleted_at=now() WHERE id=$1',[id]);return {ok:true};
  });

  app.put('/api/posts/:id/pin',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post||post.deleted_at)return error(reply,404,'POST_NOT_FOUND');if(!isModerator(user))return error(reply,403,'ROLE_REQUIRED');
    const parsed=z.object({pinned:z.boolean()}).strict().safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_INPUT');
    await pool.query('UPDATE posts SET pinned_at=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1',[id,parsed.data.pinned]);return {ok:true};
  });

  app.post('/api/posts/:id/moderation/identity',async(request,reply)=>{
    const user=await viewer(app,request,reply);if(!user)return reply;
    const id=(request.params as {id:string}).id;if(!uuid.safeParse(id).success)return error(reply,400,'INVALID_ID');
    const post=await access(id,user.id);if(!post)return error(reply,404,'POST_NOT_FOUND');if(!isModerator(user))return error(reply,403,'ROLE_REQUIRED');if(!post.anonymous)return error(reply,400,'NOT_ANONYMOUS');
    const parsed=z.object({reason:z.string().trim().min(10).max(500)}).strict().safeParse(request.body);if(!parsed.success)return error(reply,400,'INVALID_REASON');
    const client=await pool.connect();try{await client.query('BEGIN');await client.query('INSERT INTO anonymous_identity_audit(actor_id,post_id,reason) VALUES($1,$2,$3)',[user.id,id,parsed.data.reason]);const found=await client.query('SELECT user_id FROM anonymous_post_authors WHERE post_id=$1',[id]);await client.query('COMMIT');return {userId:found.rows[0]?.user_id??null};}catch(cause){await client.query('ROLLBACK');throw cause;}finally{client.release();}
  });
}

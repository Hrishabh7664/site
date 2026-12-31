import type {FastifyInstance} from 'fastify';
import {session} from './auth.js';
import {pool} from './db/clients.js';
import {setting} from './platformPolicy.js';

export function campusHighlightRoutes(app:FastifyInstance){
  app.get('/api/campus/highlights',async(request,reply)=>{
    const viewer=await session(app,request);
    if(!viewer)return reply.code(401).send({error:{code:'UNAUTHORIZED'}});
    const [announcement,communities]=await Promise.all([
      setting('announcement'),
      pool.query(`SELECT c.slug,c.name,count(p.id)::int AS "recentPosts"
        FROM communities c JOIN posts p ON p.community_id=c.id LEFT JOIN anonymous_post_authors a ON a.post_id=p.id
        WHERE c.archived_at IS NULL AND p.deleted_at IS NULL AND p.created_at>=now()-interval '7 days'
        AND (c.visibility='public' OR EXISTS(SELECT 1 FROM community_memberships m WHERE m.community_id=c.id AND m.user_id=$1))
        AND NOT EXISTS(SELECT 1 FROM user_blocks b
          WHERE (b.blocker_id=$1 AND b.blocked_id=coalesce(p.author_id,a.user_id)) OR (b.blocked_id=$1 AND b.blocker_id=coalesce(p.author_id,a.user_id)))
        GROUP BY c.id ORDER BY count(p.id) DESC,c.name,c.id LIMIT 3`,[viewer.id])
    ]);
    return reply.header('Cache-Control','private, no-store').send({announcement,communities:communities.rows});
  });
}

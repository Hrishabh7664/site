import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { audit, transaction } from './adminRoutes.js';
import { session } from './auth.js';
import { pool } from './db/clients.js';

const uuid=z.string().uuid();
const semester=z.coerce.number().int().min(1).max(16);
const sgpa=z.number().min(0).max(10).refine(value=>Math.abs(value*100-Math.round(value*100))<1e-8);
const reference=z.string().trim().min(3).max(160);
const reason=z.string().trim().min(10).max(1000);
const unavailable=(reply:FastifyReply,status:number,code:string)=>reply.code(status).send({error:{code}});
const adminId=(request:FastifyRequest)=>String((request as FastifyRequest&{adminId:string}).adminId);

export function academicRoutes(app:FastifyInstance){
  app.get('/api/academic/me',async(request,reply)=>{
    const user=await session(app,request);
    if(!user)return unavailable(reply,401,'UNAUTHORIZED');
    const result=await pool.query(`SELECT semester,sgpa::float8 AS sgpa,status,ranking_consent AS "rankingConsent"
      FROM academic_records WHERE user_id=$1 ORDER BY semester DESC`,[user.id]);
    return {items:result.rows};
  });
  app.patch('/api/academic/me/:semester/consent',async(request,reply)=>{
    const user=await session(app,request);
    if(!user)return unavailable(reply,401,'UNAUTHORIZED');
    const term=semester.safeParse((request.params as {semester:string}).semester);
    const input=z.object({consent:z.boolean()}).strict().safeParse(request.body);
    if(!term.success||!input.success)return unavailable(reply,400,'INVALID_ACADEMIC_CONSENT');
    const changed=await pool.query(`UPDATE academic_records a SET ranking_consent=$3,updated_at=now()
      FROM users u WHERE u.id=a.user_id AND a.user_id=$1 AND a.semester=$2
        AND u.email_verified_at IS NOT NULL AND u.branch IS NOT NULL AND u.admission_year IS NOT NULL`,
    [user.id,term.data,input.data.consent]);
    return changed.rowCount?{ok:true}:unavailable(reply,404,'ACADEMIC_RECORD_NOT_FOUND');
  });

  app.get('/api/leaderboards/academic',async(request,reply)=>{
    const user=await session(app,request);
    if(!user)return unavailable(reply,401,'UNAUTHORIZED');
    const filter=z.object({branch:z.string().trim().min(1).max(40).optional(),
      year:z.coerce.number().int().min(1).max(8).optional(),semester:semester.optional(),
      limit:z.coerce.number().int().min(1).max(50).default(50)}).strict().safeParse(request.query);
    if(!filter.success)return unavailable(reply,400,'INVALID_ACADEMIC_FILTER');
    const {branch,year,semester:term,limit}=filter.data;
    const result=await pool.query(`WITH records AS (
      SELECT DISTINCT ON(r.user_id) r.* FROM academic_official_records r
      WHERE ($2::text IS NULL OR lower(r.branch)=lower($2)) AND ($3::int IS NULL OR r.academic_year=$3)
        AND ($4::int IS NULL OR r.semester=$4)
        AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=r.user_id)
          OR (b.blocked_id=$1 AND b.blocker_id=r.user_id))
      ORDER BY r.user_id,r.semester DESC
    )
    SELECT r.user_id AS id,r.visible_name AS "visibleName",guild_primary_flair(r.user_id,r.flair) AS flair,r.branch,r.academic_year AS "academicYear",
      r.semester,r.sgpa::float8 AS sgpa,e.user_id IS NOT NULL AS elite,
      row_number() OVER(ORDER BY r.sgpa DESC,r.semester DESC,r.user_id)::int AS position
    FROM records r LEFT JOIN academic_campus_elite e ON e.user_id=r.user_id
    ORDER BY position LIMIT $5`,[user.id,branch??null,year??null,term??null,limit]);
    return reply.header('Cache-Control','private, no-store').send({items:result.rows});
  });
}

const csvRow=z.object({email:z.email().max(254).toLowerCase(),semester,sgpa,reference});
const csvCell='("(?:[^"]|"")*"|[^",]*)';
const csvLine=new RegExp('^'+Array.from({length:4},()=>csvCell).join(',')+'$');
function parseAcademicCsv(csv:string){
  const [header,...lines]=csv.replace(/^\uFEFF/,'').trim().split(/\r?\n/);
  if(header!=='student_email,semester,sgpa,record_reference'||lines.length===0||lines.length>500)return null;
  const rows:Array<z.infer<typeof csvRow>>=[];
  const seen=new Set<string>();
  for(const line of lines){
    const values=csvLine.exec(line)?.slice(1).map(value=>value.startsWith('"')?value.slice(1,-1).replaceAll('""','"'):value.trim());
    if(!values||!/^\d{1,2}$/.test(values[1]??'')||!/^\d{1,2}(?:\.\d{1,2})?$/.test(values[2]??''))return null;
    const result=csvRow.safeParse({email:values[0],semester:values[1],sgpa:Number(values[2]),reference:values[3]});
    if(!result.success)return null;
    const key=result.data.email+':'+result.data.semester;
    if(seen.has(key))return null;
    seen.add(key);
    rows.push(result.data);
  }
  return rows;
}

// Registered inside the existing Guild Master plugin, after its authentication hook.
export function academicAdminRoutes(app:FastifyInstance){
  app.get('/academic',async(request,reply)=>{
    const filter=z.object({status:z.enum(['pending','verified','rejected','all']).default('pending'),
      limit:z.coerce.number().int().min(1).max(100).default(50),offset:z.coerce.number().int().min(0).max(10000).default(0)})
      .strict().safeParse(request.query);
    if(!filter.success)return unavailable(reply,400,'INVALID_ACADEMIC_FILTER');
    const {status,limit,offset}=filter.data;
    const result=await pool.query(`SELECT u.id AS "userId",u.id::text||':'||a.semester AS id,u.visible_name AS "visibleName",u.name,u.email,a.semester,
      a.sgpa::float8 AS sgpa,a.status,a.ranking_consent AS "rankingConsent",a.evidence_reference AS "recordReference"
      FROM academic_records a JOIN users u ON u.id=a.user_id
      WHERE ($1='all' OR a.status=$1) ORDER BY a.updated_at DESC,u.id,a.semester LIMIT $2 OFFSET $3`,[status,limit+1,offset]);
    return {items:result.rows.slice(0,limit),hasMore:result.rows.length>limit};
  });

  app.patch('/academic/:userId/:semester',async(request,reply)=>{
    const params=z.object({userId:uuid,semester}).safeParse(request.params);
    const body=z.object({decision:z.enum(['verified','rejected']),expectedSgpa:sgpa,recordReference:reference.optional(),reason})
      .strict().safeParse(request.body);
    if(!params.success||!body.success||body.data.decision==='verified'&&!body.data.recordReference)return unavailable(reply,400,'INVALID_ACADEMIC_REVIEW');
    const {userId,semester:term}=params.data,review=body.data;
    const changed=await transaction(async client=>{
      const record=await client.query(`UPDATE academic_records a SET status=$4,evidence_reference=$5,reviewed_by=$6,
        reviewed_at=now(),updated_at=now(),ranking_consent=CASE WHEN $4='rejected' THEN false ELSE a.ranking_consent END
        FROM users u WHERE a.user_id=u.id AND u.id=$1 AND a.semester=$2 AND a.sgpa=$3
          AND u.email_verified_at IS NOT NULL AND u.branch IS NOT NULL AND u.admission_year IS NOT NULL RETURNING a.user_id`,
      [userId,term,review.expectedSgpa,review.decision,review.recordReference??null,adminId(request)]);
      if(!record.rowCount)return false;
      await audit(client,adminId(request),'academic_review','user',userId,review.reason,{semester:term,decision:review.decision});
      return true;
    });
    return changed?{ok:true}:unavailable(reply,409,'ACADEMIC_RECORD_CHANGED');
  });

  app.post('/academic/import',async(request,reply)=>{
    const input=z.object({csv:z.string().min(1).max(180000),reason}).strict().safeParse(request.body);
    if(!input.success)return unavailable(reply,400,'INVALID_ACADEMIC_IMPORT');
    const rows=parseAcademicCsv(input.data.csv);
    if(!rows)return unavailable(reply,400,'INVALID_ACADEMIC_CSV');
    const count=await transaction(async client=>{
      const emails=[...new Set(rows.map(row=>row.email))];
      const students=await client.query(`SELECT id,lower(email) AS email FROM users WHERE lower(email)=ANY($1::text[])
        AND email_verified_at IS NOT NULL AND branch IS NOT NULL AND admission_year IS NOT NULL
        AND role<>'super_admin' ORDER BY id FOR UPDATE`,[emails]);
      if(students.rows.length!==emails.length)return null;
      const byEmail=new Map<string,string>(students.rows.map(row=>[row.email,row.id]));
      const payload=rows.map(row=>({id:byEmail.get(row.email),semester:row.semester,sgpa:row.sgpa,reference:row.reference}));
      const result=await client.query(`INSERT INTO academic_records(user_id,semester,sgpa,status,evidence_reference,reviewed_by,reviewed_at)
        SELECT x.id,x.semester,x.sgpa,'verified',x.reference,$2,now()
        FROM jsonb_to_recordset($1::jsonb) AS x(id uuid,semester int,sgpa numeric,reference text)
        ON CONFLICT(user_id,semester) DO UPDATE SET sgpa=excluded.sgpa,status='verified',
          evidence_reference=excluded.evidence_reference,reviewed_by=excluded.reviewed_by,reviewed_at=excluded.reviewed_at,updated_at=now(),
          ranking_consent=academic_records.ranking_consent AND academic_records.sgpa=excluded.sgpa
        RETURNING user_id,semester`,[JSON.stringify(payload),adminId(request)]);
      for(const row of result.rows)await audit(client,adminId(request),'academic_csv_import','user',row.user_id,input.data.reason,
        {semester:row.semester,decision:'verified'});
      return result.rowCount;
    });
    return count===null?unavailable(reply,400,'UNVERIFIED_OR_UNKNOWN_ACADEMIC_STUDENT'):{imported:count};
  });
}

import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { session } from './auth.js';
import { transaction } from './adminRoutes.js';
import { pool } from './db/clients.js';
import { notify } from './notifications.js';

const uuid = z.string().uuid();
export const tournamentDefinition = z.object({
  title: z.string().trim().min(3).max(120),
  gameId: z.enum(['slither', 'paperio', 'chess', 'tankwars']),
  startsAt: z.iso.datetime(),
  registrationDeadline: z.iso.datetime().optional(),
  teamSize: z.number().int().min(1).max(4).default(1),
  rules: z.object({
    maxEntrants: z.number().int().min(2).max(128),
    format: z.enum(['single_elimination', 'round_robin']),
    notes: z.string().max(2000).default(''),
  }).strict(),
});

type Definition = z.infer<typeof tournamentDefinition> & {
  scope: 'college' | 'branch' | 'group' | 'private'; branch?: string; conversationId?: string;
};

export function validTournamentSchedule(input: z.infer<typeof tournamentDefinition>) {
  return Date.parse(input.startsAt) > Date.now() &&
    (input.registrationDeadline === undefined ||
      Date.parse(input.registrationDeadline) > Date.now() &&
      Date.parse(input.registrationDeadline) <= Date.parse(input.startsAt)) &&
    (input.gameId !== 'chess' || input.teamSize === 1);
}

export async function insertTournament(client: PoolClient, hostId: string, input: Definition, status = 'scheduled') {
  const { rows } = await client.query(`INSERT INTO tournaments
    (title,game_id,starts_at,rules,created_by,scope,branch,conversation_id,registration_deadline,team_size,status)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
  [input.title,input.gameId,input.startsAt,input.rules,hostId,input.scope,input.branch??null,
    input.conversationId??null,input.registrationDeadline??input.startsAt,input.teamSize,status]);
  return rows[0].id as string;
}

type Viewer = { id: string; branch: string | null; role: string };
type Tournament = {
  id: string; title: string; gameId: string; status: string; startsAt: Date;
  registrationDeadline: Date; scope: Definition['scope']; teamSize: number;
  rules: Definition['rules']; canManage: boolean; registered: boolean; isGroupMember: boolean;
};
class TournamentError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

async function viewer(app: FastifyInstance, request: FastifyRequest) {
  const account = await session(app, request);
  if (!account) throw new TournamentError(401, 'UNAUTHORIZED');
  const { rows } = await pool.query<Viewer>('SELECT id,branch,role FROM users WHERE id=$1 AND email_verified_at IS NOT NULL',[account.id]);
  if (!rows[0]) throw new TournamentError(403,'VERIFIED_EMAIL_REQUIRED');
  return rows[0];
}

function failure(reply: FastifyReply, error: unknown) {
  if (error instanceof TournamentError) return reply.code(error.status).send({ error: { code: error.code } });
  throw error;
}

const tournamentColumns = `t.id,t.title,t.game_id AS "gameId",t.status,t.starts_at AS "startsAt",t.scope,t.team_size AS "teamSize",t.rules,
  coalesce(t.registration_deadline,t.starts_at) AS "registrationDeadline",
  ($3='super_admin' OR (t.scope='group' AND m.role='admin') OR (t.scope='private' AND t.created_by=$1)) AS "canManage",
  e.user_id IS NOT NULL AS registered, m.user_id IS NOT NULL AS "isGroupMember"`;
const tournamentAccess = `FROM tournaments t
  LEFT JOIN conversation_members m ON m.conversation_id=t.conversation_id AND m.user_id=$1
  LEFT JOIN tournament_entries e ON e.tournament_id=t.id AND e.user_id=$1
  WHERE ($3='super_admin' OR t.scope='college' OR (t.scope='branch' AND lower(t.branch)=lower($2::text))
    OR (t.scope='group' AND m.user_id IS NOT NULL)
    OR (t.scope='private' AND (t.created_by=$1 OR EXISTS(
      SELECT 1 FROM tournament_invitations i WHERE i.tournament_id=t.id AND i.user_id=$1))
      AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=t.created_by)
        OR (b.blocked_id=$1 AND b.blocker_id=t.created_by))))`;

async function tournament(conn: Pool | PoolClient, user: Viewer, id: string, lock = false) {
  const { rows } = await conn.query<Tournament>(`SELECT ${tournamentColumns} ${tournamentAccess} AND t.id=$4
    ${lock ? 'FOR UPDATE OF t' : ''}`, [user.id,user.branch,user.role,id]);
  if (!rows[0]) throw new TournamentError(404,'TOURNAMENT_NOT_FOUND');
  return rows[0];
}

function tournamentId(request: FastifyRequest) {
  const parsed = uuid.safeParse((request.params as {id:string}).id);
  if (!parsed.success) throw new TournamentError(400,'INVALID_TOURNAMENT');
  return parsed.data;
}

function assertRegistration(t: Tournament, user: Viewer) {
  if (user.role==='super_admin') throw new TournamentError(403,'STUDENT_ENTRY_REQUIRED');
  if (t.status!=='open' || t.registrationDeadline.getTime()<=Date.now()) throw new TournamentError(409,'TOURNAMENT_CLOSED');
}

async function assertInvitees(client: PoolClient, organizer: Viewer, ids: string[], t?: string) {
  const { rows } = await client.query(`SELECT u.id FROM users u WHERE u.id=ANY($1::uuid[]) AND u.id<>$2
    AND u.email_verified_at IS NOT NULL AND u.role<>'super_admin' AND u.banned_at IS NULL
    AND (u.suspended_until IS NULL OR u.suspended_until<=now())
    AND NOT EXISTS (SELECT 1 FROM user_blocks b WHERE
      (b.blocker_id=$2 AND b.blocked_id=u.id) OR (b.blocked_id=$2 AND b.blocker_id=u.id))
    AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM tournaments t WHERE t.id=$3 AND
      (t.scope='college' OR (t.scope='branch' AND lower(t.branch)=lower(u.branch))
        OR (t.scope='group' AND EXISTS (SELECT 1 FROM conversation_members m
          WHERE m.conversation_id=t.conversation_id AND m.user_id=u.id))
        OR (t.scope='private' AND (t.created_by=u.id OR EXISTS (SELECT 1 FROM tournament_invitations i
          WHERE i.tournament_id=t.id AND i.user_id=u.id))))
      AND NOT EXISTS (SELECT 1 FROM tournament_entries e WHERE e.tournament_id=t.id AND e.user_id=u.id)))`,
  [ids,organizer.id,t??null]);
  if (rows.length!==ids.length) throw new TournamentError(403,'INELIGIBLE_INVITEE');
}

export function tournamentRoutes(app: FastifyInstance) {
  app.get('/api/tournaments',async(request,reply)=>{
    try {
      const user=await viewer(app,request);
      const { rows } = await pool.query(`SELECT ${tournamentColumns} ${tournamentAccess}
        ORDER BY (t.status IN ('open','scheduled','running')) DESC, t.starts_at DESC, t.id LIMIT 100`,
      [user.id,user.branch,user.role]);
      return {items:rows};
    } catch(error) { return failure(reply,error); }
  });

  app.get('/api/tournaments/:id',async(request,reply)=>{
    try {
      const user=await viewer(app,request), id=tournamentId(request);
      const details=await tournament(pool,user,id);
      const counts=await pool.query(`SELECT
        (SELECT count(*)::int FROM tournament_entries WHERE tournament_id=$1) AS participants,
        (SELECT count(*)::int FROM tournament_teams WHERE tournament_id=$1) AS teams`,[id]);
      const invitations=await pool.query(`SELECT team.id,team.name FROM tournament_team_invitations i
        JOIN tournament_teams team ON team.id=i.team_id WHERE team.tournament_id=$1 AND i.user_id=$2`,[id,user.id]);
      return {...details,...counts.rows[0],teamInvitations:invitations.rows};
    } catch(error) { return failure(reply,error); }
  });

  app.post('/api/tournaments',async(request,reply)=>{
    try {
      const user=await viewer(app,request);
      const parsed=tournamentDefinition.extend({
        scope:z.enum(['group','private']),conversationId:uuid.optional(),inviteeIds:z.array(uuid).max(128).default([]),
      }).strict().safeParse(request.body);
      if(!parsed.success||!validTournamentSchedule(parsed.data)) throw new TournamentError(400,'INVALID_TOURNAMENT');
      const input=parsed.data;
      if((input.scope==='group')!==Boolean(input.conversationId)||input.scope==='group'&&input.inviteeIds.length) {
        throw new TournamentError(400,'INVALID_TOURNAMENT_SCOPE');
      }
      const invitees=[...new Set(input.inviteeIds)];
      const id=await transaction(async client=>{
        await client.query('SELECT id FROM users WHERE id=$1 FOR UPDATE',[user.id]);
        const created=await client.query(`SELECT count(*)::int AS count FROM tournaments
          WHERE created_by=$1 AND created_at>now()-interval '1 day'`, [user.id]);
        if(created.rows[0].count>=10) throw new TournamentError(429,'TOURNAMENT_CREATION_LIMIT');
        if(input.scope==='group'){
          const member=await client.query(`SELECT 1 FROM conversations c JOIN conversation_members m ON m.conversation_id=c.id
            WHERE c.id=$1 AND c.kind='group' AND m.user_id=$2 AND m.role='admin' FOR SHARE OF m`,
          [input.conversationId,user.id]);
          if(!member.rowCount) throw new TournamentError(403,'GROUP_ADMIN_REQUIRED');
        }
        await assertInvitees(client,user,invitees);
        const id=await insertTournament(client,user.id,input,'open');
        if(invitees.length) await client.query(`INSERT INTO tournament_invitations(tournament_id,user_id)
          SELECT $1,unnest($2::uuid[])`,[id,invitees]);
        return id;
      });
      await Promise.all(invitees.map(invitee=>notify(invitee,user.id,'game_invite',id,'You were invited to a Guild tournament.','/gaming?tournament='+id)));
      return reply.code(201).send({id});
    } catch(error) { return failure(reply,error); }
  });

  app.post('/api/tournaments/:id/teams',async(request,reply)=>{
    try {
      const user=await viewer(app,request), id=tournamentId(request);
      const parsed=z.object({name:z.string().trim().min(2).max(40),memberIds:z.array(uuid).min(1).max(3)}).strict().safeParse(request.body);
      if(!parsed.success) throw new TournamentError(400,'INVALID_TEAM');
      const {name,memberIds}=parsed.data, invitees=[...new Set(memberIds)];
      const teamId=await transaction(async client=>{
        const t=await tournament(client,user,id,true);
        assertRegistration(t,user);
        if(t.registered) throw new TournamentError(409,'ALREADY_REGISTERED');
        if(t.teamSize!==invitees.length+1) throw new TournamentError(400,'INVALID_TEAM_SIZE');
        await assertInvitees(client,user,invitees,id);
        const count=await client.query('SELECT count(*)::int AS count FROM tournament_teams WHERE tournament_id=$1',[id]);
        if(count.rows[0].count>=t.rules.maxEntrants) throw new TournamentError(409,'TOURNAMENT_FULL');
        const team=await client.query(`INSERT INTO tournament_teams(tournament_id,captain_id,name)
          VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id`,[id,user.id,name]);
        if(!team.rowCount) throw new TournamentError(409,'TEAM_NAME_TAKEN');
        const teamId=team.rows[0].id as string;
        await client.query('INSERT INTO tournament_entries(tournament_id,user_id,team_id) VALUES($1,$2,$3)',[id,user.id,teamId]);
        await client.query('INSERT INTO tournament_team_invitations(team_id,user_id) SELECT $1,unnest($2::uuid[])',[teamId,invitees]);
        return teamId;
      });
      await Promise.all(invitees.map(invitee=>notify(invitee,user.id,'game_invite',teamId,'You were invited to a tournament team.','/gaming?tournament='+id)));
      return reply.code(201).send({id:teamId});
    } catch(error) { return failure(reply,error); }
  });

  app.post('/api/tournaments/:id/join',async(request,reply)=>{
    try {
      const user=await viewer(app,request), id=tournamentId(request);
      const parsed=z.object({teamId:uuid.optional()}).strict().safeParse(request.body??{});
      if(!parsed.success) throw new TournamentError(400,'INVALID_TOURNAMENT_ENTRY');
      const teamId=parsed.data.teamId;
      await transaction(async client=>{
        const t=await tournament(client,user,id,true);
        if(t.registered) {
          const old=await client.query('SELECT team_id FROM tournament_entries WHERE tournament_id=$1 AND user_id=$2',[id,user.id]);
          if((old.rows[0]?.team_id??null)===(teamId??null)) return;
          throw new TournamentError(409,'ALREADY_REGISTERED');
        }
        assertRegistration(t,user);
        if(t.teamSize===1&&teamId || t.teamSize>1&&!teamId) throw new TournamentError(400,'INVALID_TOURNAMENT_ENTRY');
        let count;
        if(teamId){
          const invitation=await client.query(`SELECT 1 FROM tournament_team_invitations i
            JOIN tournament_teams tm ON tm.id=i.team_id AND tm.tournament_id=$1
            WHERE i.team_id=$2 AND i.user_id=$3 AND NOT EXISTS (SELECT 1 FROM user_blocks b
              WHERE (b.blocker_id=$3 AND b.blocked_id=tm.captain_id) OR (b.blocked_id=$3 AND b.blocker_id=tm.captain_id))`,
          [id,teamId,user.id]);
          if(!invitation.rowCount) throw new TournamentError(403,'TEAM_INVITATION_REQUIRED');
          count=await client.query('SELECT count(*)::int FROM tournament_entries WHERE tournament_id=$1 AND team_id=$2',[id,teamId]);
        }else{
          count=await client.query('SELECT count(*)::int FROM tournament_entries WHERE tournament_id=$1',[id]);
        }
        if(count.rows[0].count>=(teamId?t.teamSize:t.rules.maxEntrants)) throw new TournamentError(409,'TOURNAMENT_FULL');
        await client.query('INSERT INTO tournament_entries(tournament_id,user_id,team_id) VALUES($1,$2,$3)',[id,user.id,teamId??null]);
      });
      return {ok:true};
    } catch(error) { return failure(reply,error); }
  });

  app.patch('/api/tournaments/:id',async(request,reply)=>{
    try {
      const user=await viewer(app,request), id=tournamentId(request);
      const parsed=z.object({status:z.literal('cancelled')}).strict().safeParse(request.body);
      if(!parsed.success) throw new TournamentError(400,'INVALID_TOURNAMENT');
      await transaction(async client=>{
        const t=await tournament(client,user,id,true);
        if(!t.canManage||t.scope==='college'||t.scope==='branch') throw new TournamentError(403,'TOURNAMENT_ORGANIZER_REQUIRED');
        const changed=await client.query("UPDATE tournaments SET status='cancelled' WHERE id=$1 AND status IN ('scheduled','open')",[id]);
        if(!changed.rowCount) throw new TournamentError(409,'TOURNAMENT_NOT_EDITABLE');
      });
      return {ok:true};
    } catch(error) { return failure(reply,error); }
  });
}

import type { PoolClient } from 'pg';
import type { Server } from 'socket.io';
import { pool } from './db/clients.js';
import type { ResultInput } from './gameResults.js';
import { notify } from './notifications.js';

type Fixture = {
  id: string; tournament_id: string; round: number; slot: number;
  status: 'pending' | 'ready' | 'playing' | 'decided'; scheduled_at: Date | null;
  entry_a: string | null; entry_b: string | null; winner_id: string | null; loser_id: string | null;
  game_match_id: string | null; room_code: string | null; decision: string | null;
};
type Decision = 'match' | 'seed_tiebreak' | 'bye' | 'no_show' | 'double_no_show';
type TournamentMeta = {
  status: string; scope: string; branch: string | null; conversation_id: string | null;
  starts_at: Date; registration_deadline: Date | null; game_id: string;
  rules: { format: string }; team_size: number;
};
type RosterPlayer = { entry_id: string; user_id: string; seed: number };
const deadlineMinutes = 15;

export class BracketError extends Error {
  constructor(readonly status: number, readonly code: string) { super(code); }
}

let bracketIO: Server | null = null;
export function setBracketIO(io: Server) { bracketIO = io; }
export function tournamentUpdated(id: string) { bracketIO?.to(`tournament:${id}`).emit('tournament:updated', { id }); }

export function seedPositions(entrants: number) {
  if (entrants < 2 || entrants > 128) throw new RangeError('Tournament brackets require 2–128 entrants');
  let order = [1, 2];
  while (order.length < entrants) {
    const nextSize = order.length * 2;
    order = order.flatMap(seed => [seed, nextSize + 1 - seed]);
  }
  return order;
}

async function meta(client: PoolClient, id: string) {
  const { rows } = await client.query<TournamentMeta>('SELECT * FROM tournaments WHERE id=$1 FOR UPDATE', [id]);
  if (!rows[0]) throw new BracketError(404,'TOURNAMENT_NOT_FOUND');
  return rows[0];
}

async function rowsForBracket(client: PoolClient,id: string) {
  const { rows } = await client.query<Fixture>('SELECT * FROM tournament_fixtures WHERE tournament_id=$1 ORDER BY round,slot', [id]);
  return rows;
}

async function decide(client: PoolClient, fixture: Fixture, winner: string|null, loser: string|null, decision: Decision) {
  await client.query(`UPDATE tournament_fixtures SET status='decided',winner_id=$2,loser_id=$3,decision=$4
    WHERE id=$1`,[fixture.id,winner,loser,decision]);
  Object.assign(fixture,{status:'decided',winner_id:winner,loser_id:loser,decision});
}

async function resolveBracket(client: PoolClient,id: string, start: Date) {
  const matches = await rowsForBracket(client,id);
  const bronze = matches.find(fixture=>fixture.round===0);
  const main = matches.filter(fixture=>fixture.round>0);
  const final = main.at(-1);
  if(!final)return;
  const lookup = new Map(main.map(fixture=>[`${fixture.round}:${fixture.slot}`,fixture]));
  for (const fixture of bronze?[...main,bronze]:main) {
    if(fixture.status!=='pending') continue;
    let first=fixture.entry_a, second=fixture.entry_b;
    if(fixture.round!==1){
      const priorRound=fixture.round===0?final.round-1:fixture.round-1;
      const left=lookup.get(`${priorRound}:${fixture.slot*2}`);
      const right=lookup.get(`${priorRound}:${fixture.slot*2+1}`);
      if(left?.status!=='decided'||right?.status!=='decided') continue;
      first=fixture.round===0?left.loser_id:left.winner_id;
      second=fixture.round===0?right.loser_id:right.winner_id;
    }
    await client.query('UPDATE tournament_fixtures SET entry_a=$2,entry_b=$3 WHERE id=$1',[fixture.id,first,second]);
    Object.assign(fixture,{entry_a:first,entry_b:second});
    if(!first||!second){
      await decide(client,fixture,first??second,null,'bye');
      continue;
    }
    await client.query(`UPDATE tournament_fixtures SET status='ready',scheduled_at=greatest($2,now())
      WHERE id=$1`,[fixture.id,start]);
    fixture.status='ready';
  }
  if(final.status==='decided'&&(!bronze||bronze.status==='decided')){
    for(const [index,entry] of [final.winner_id,final.loser_id,bronze?.winner_id].entries()) {
      if(entry) await client.query('UPDATE tournament_bracket_entries SET place=$2 WHERE id=$1 AND tournament_id=$3',[entry,index+1,id]);
    }
    await client.query("UPDATE tournaments SET status='completed' WHERE id=$1 AND status='running'",[id]);
  }
}

export async function generateTournamentBracket(client: PoolClient,id: string) {
  const t=await meta(client,id);
  if(t.status==='running'||t.status==='completed')return;
  if(t.status!=='open'||(t.registration_deadline??t.starts_at).getTime()>Date.now()) throw new BracketError(409,'REGISTRATION_STILL_OPEN');
  if(t.rules.format!=='single_elimination')throw new BracketError(409,'UNSUPPORTED_TOURNAMENT_FORMAT');
  const entrants=await client.query<{team_id:string|null;roster:string[]}>(`WITH points AS (
    SELECT user_id,sum(CASE outcome WHEN 'win' THEN 3 WHEN 'draw' THEN 1 ELSE 0 END)::float8 AS points
    FROM gaming_ranked_results WHERE game_id=$2 GROUP BY user_id
  )
  SELECT max(e.team_id::text)::uuid AS team_id,array_agg(u.id ORDER BY u.id) AS roster
  FROM tournament_entries e JOIN users u ON u.id=e.user_id
  LEFT JOIN points ON points.user_id=u.id LEFT JOIN gaming_chess_ratings c ON c.user_id=u.id
  WHERE e.tournament_id=$1 AND u.email_verified_at IS NOT NULL AND u.banned_at IS NULL
    AND (u.suspended_until IS NULL OR u.suspended_until<=now())
    AND ($4::text<>'branch' OR lower(u.branch)=lower($5::text))
    AND ($4<>'group' OR EXISTS(SELECT 1 FROM conversation_members m WHERE m.conversation_id=$6 AND m.user_id=u.id))
  GROUP BY coalesce(e.team_id,u.id) HAVING count(*)=$3
  ORDER BY avg(CASE WHEN $2='chess' THEN coalesce(c.rating,1200) ELSE coalesce(points.points,0) END) DESC,
    min(e.joined_at),coalesce(e.team_id,u.id)`,
  [id,t.game_id,t.team_size,t.scope,t.branch,t.conversation_id]);
  if(entrants.rows.length<2)throw new BracketError(409,'NOT_ENOUGH_COMPLETE_ENTRIES');
  const seeds=seedPositions(entrants.rows.length);
  const entries: string[] = [];
  for(const [offset,entrant] of entrants.rows.entries()) {
    const {rows}=await client.query('INSERT INTO tournament_bracket_entries(tournament_id,team_id,seed) VALUES($1,$2,$3) RETURNING id',
      [id,entrant.team_id,offset+1]);
    entries.push(rows[0].id);
    await client.query('INSERT INTO tournament_bracket_players(tournament_id,entry_id,user_id) SELECT $1,$2,unnest($3::uuid[])',
      [id,rows[0].id,entrant.roster]);
  }
  const fixtures: Array<{round:number;slot:number;entry_a:string|null;entry_b:string|null}>=[];
  for(let round=1,count=seeds.length/2;count>=1;round++,count/=2) {
    for(let slot=0;slot<count;slot++)fixtures.push({round,slot,
      entry_a:round===1?entries[seeds[slot*2]!-1]??null:null,
      entry_b:round===1?entries[seeds[slot*2+1]!-1]??null:null});
  }
  if(entrants.rows.length>=3)fixtures.push({round:0,slot:0,entry_a:null,entry_b:null});
  await client.query(`INSERT INTO tournament_fixtures(tournament_id,round,slot,entry_a,entry_b)
    SELECT $1,f.round,f.slot,f.entry_a,f.entry_b FROM jsonb_to_recordset($2::jsonb)
      AS f(round int,slot int,entry_a uuid,entry_b uuid)`,[id,JSON.stringify(fixtures)]);
  await client.query("UPDATE tournaments SET status='running' WHERE id=$1",[id]);
  await resolveBracket(client,id,t.starts_at);
}

async function fixtureById(client: PoolClient,id: string,fixtureId: string) {
  const {rows}=await client.query<Fixture>('SELECT * FROM tournament_fixtures WHERE tournament_id=$1 AND id=$2',[id,fixtureId]);
  if(!rows[0])throw new BracketError(404,'TOURNAMENT_MATCH_NOT_FOUND');
  return rows[0];
}

async function fixtureRoster(client: PoolClient,fixture: Fixture) {
  const {rows}=await client.query<RosterPlayer>(`SELECT p.user_id,p.entry_id,e.seed FROM tournament_bracket_players p
    JOIN tournament_bracket_entries e ON e.id=p.entry_id WHERE p.tournament_id=$1 AND p.entry_id IN ($2,$3)`,
  [fixture.tournament_id,fixture.entry_a,fixture.entry_b]);
  return rows;
}

export async function checkInForFixture(client: PoolClient,id: string,fixtureId: string,userId: string) {
  const t=await meta(client,id), fixture=await fixtureById(client,id,fixtureId);
  if(t.status!=='running'||fixture.status!=='ready'||!fixture.scheduled_at||
    Math.abs(Date.now()-fixture.scheduled_at.getTime())>=deadlineMinutes*60000) throw new BracketError(409,'CHECK_IN_CLOSED');
  const roster=await fixtureRoster(client,fixture);
  if(!roster.some(player=>player.user_id===userId))throw new BracketError(403,'TOURNAMENT_PARTICIPANT_REQUIRED');
  await client.query('INSERT INTO tournament_check_ins(fixture_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING',[fixtureId,userId]);
}

export async function scheduledFixture(client: PoolClient,id: string,fixtureId: string,startsAt: string) {
  const t=await meta(client,id), fixture=await fixtureById(client,id,fixtureId);
  if(t.status!=='running'||fixture.status!=='ready'||Date.parse(startsAt)<Math.max(Date.now(),t.starts_at.getTime())) {
    throw new BracketError(409,'TOURNAMENT_MATCH_NOT_EDITABLE');
  }
  await client.query('UPDATE tournament_fixtures SET scheduled_at=$2 WHERE id=$1',[fixtureId,startsAt]);
  await client.query('DELETE FROM tournament_check_ins WHERE fixture_id=$1',[fixtureId]);
}

export async function tournamentRoomRoster(client: PoolClient,id: string,fixtureId: string,userId: string) {
  const t=await meta(client,id), fixture=await fixtureById(client,id,fixtureId);
  if(t.status!=='running'||fixture.status!=='ready'||!fixture.scheduled_at||
    Math.abs(Date.now()-fixture.scheduled_at.getTime())>=deadlineMinutes*60000) throw new BracketError(409,'TOURNAMENT_MATCH_NOT_READY');
  const roster=await fixtureRoster(client,fixture);
  if(!roster.some(player=>player.user_id===userId))throw new BracketError(403,'TOURNAMENT_PARTICIPANT_REQUIRED');
  if(roster.length!==t.team_size*2)throw new BracketError(409,'INCOMPLETE_TOURNAMENT_ROSTER');
  return {gameId:t.game_id,playerIds:roster.map(player=>player.user_id),roomCode:fixture.room_code};
}

export async function bindTournamentMatch(client: PoolClient, binding:{id:string;fixtureId:string;hostId:string},game:{sessionId:string;gameId:string;roomCode:string;players:{id:string}[]}) {
  const roster=await tournamentRoomRoster(client,binding.id,binding.fixtureId,binding.hostId);
  if(game.roomCode!==roster.roomCode||game.gameId!==roster.gameId||game.players.length!==roster.playerIds.length||
    game.players.some(player=>!roster.playerIds.includes(player.id))) throw new BracketError(409,'TOURNAMENT_ROSTER_MISMATCH');
  await client.query("UPDATE tournament_fixtures SET status='playing',game_match_id=$2 WHERE id=$1",[binding.fixtureId,game.sessionId]);
}

export async function applyTournamentOutcome(client: PoolClient,input:ResultInput) {
  const {rows}=await client.query<Fixture>('SELECT * FROM tournament_fixtures WHERE game_match_id=$1',[input.sessionId]);
  const found=rows[0];
  if(!found)return null;
  const t=await meta(client,found.tournament_id);
  const fixture=await fixtureById(client,found.tournament_id,found.id);
  if(t.status!=='running'||fixture.status!=='playing'||fixture.game_match_id!==input.sessionId)return null;
  const roster=await fixtureRoster(client,fixture);
  const entryScores=[fixture.entry_a!,fixture.entry_b!].map(entry=>{
    const side=roster.filter(player=>player.entry_id===entry);
    const players=input.players.filter(player=>side.some(member=>member.user_id===player.userId));
    return {entry,seed:side[0]?.seed??129,value:t.team_size===1?Number(players[0]?.winner??false):players.reduce((total,p)=>total+p.score,0)};
  }).sort((a,b)=>b.value-a.value||a.seed-b.seed);
  const [winner,loser]=entryScores as [typeof entryScores[number],typeof entryScores[number]];
  await decide(client,fixture,winner.entry,loser.entry,winner.value===loser.value?'seed_tiebreak':'match');
  await resolveBracket(client,found.tournament_id,t.starts_at);
  return found.tournament_id;
}

export async function reviewTournamentDeadlines() {
  const due=await pool.query<{id:string}>(`SELECT id FROM tournaments WHERE status='open'
    AND rules->>'format'='single_elimination' AND registration_deadline<=now()
    ORDER BY starts_at LIMIT 50`);
  for(const {id} of due.rows){
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const t=await meta(client,id);
      if(t.status==='open'){
        try { await generateTournamentBracket(client,id); }
        catch(error) {
          if(!(error instanceof BracketError)||error.code!=='NOT_ENOUGH_COMPLETE_ENTRIES')throw error;
          await client.query(`UPDATE tournaments SET status='cancelled',rules=rules ||
            '{"cancellationReason":"Not enough complete entries"}'::jsonb WHERE id=$1`,[id]);
        }
      }
      await client.query('COMMIT');
      tournamentUpdated(id);
    }catch(error){await client.query('ROLLBACK');throw error;}
    finally{client.release();}
  }
  const {rows}=await pool.query<{tournament_id:string;id:string}>(`SELECT f.tournament_id,f.id FROM tournament_fixtures f
    JOIN tournaments t ON t.id=f.tournament_id LEFT JOIN game_matches m ON m.id=f.game_match_id
    WHERE t.status='running' AND (
      f.status='ready' AND f.scheduled_at < now()-($1::int * interval '1 minute')
      OR f.status='playing' AND m.status IN ('abandoned','interrupted'))
    ORDER BY f.scheduled_at LIMIT 50`,[deadlineMinutes]);
  for(const candidate of rows){
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const t=await meta(client,candidate.tournament_id);
      const fixture=await fixtureById(client,candidate.tournament_id,candidate.id);
      if(t.status==='running'&&fixture.status==='playing'){
        const match=await client.query("SELECT 1 FROM game_matches WHERE id=$1 AND status IN ('abandoned','interrupted')",[fixture.game_match_id]);
        if(match.rowCount){
          await client.query("UPDATE tournament_fixtures SET status='ready',game_match_id=NULL,room_code=NULL,scheduled_at=now() WHERE id=$1",[fixture.id]);
          await client.query('DELETE FROM tournament_check_ins WHERE fixture_id=$1',[fixture.id]);
        }
      }else if(t.status==='running'&&fixture.status==='ready'&&fixture.scheduled_at&&Date.now()-fixture.scheduled_at.getTime()>deadlineMinutes*60000){
        const roster=await fixtureRoster(client,fixture);
        const checkIns=await client.query('SELECT user_id FROM tournament_check_ins WHERE fixture_id=$1',[fixture.id]);
        const checked=new Set(checkIns.rows.map(row=>row.user_id));
        const ready=[fixture.entry_a!,fixture.entry_b!].filter(entry=>
          roster.filter(player=>player.entry_id===entry&&checked.has(player.user_id)).length===t.team_size);
        if(ready.length===2){
          await client.query('UPDATE tournament_fixtures SET scheduled_at=now() WHERE id=$1',[fixture.id]);
          await client.query('DELETE FROM tournament_check_ins WHERE fixture_id=$1',[fixture.id]);
        }else{
          const winner=ready[0]??null;
          await decide(client,fixture,winner,winner?(winner===fixture.entry_a?fixture.entry_b:fixture.entry_a):null,winner?'no_show':'double_no_show');
          await resolveBracket(client,candidate.tournament_id,t.starts_at);
        }
      }
      await client.query('COMMIT');
      tournamentUpdated(candidate.tournament_id);
    }catch(error){await client.query('ROLLBACK');throw error;}
    finally{client.release();}
  }
  const scheduled=await pool.query<{id:string;tournament_id:string;created_by:string;user_id:string;scheduled_at:Date}>(`
    SELECT f.id,f.tournament_id,t.created_by,p.user_id,f.scheduled_at FROM tournament_fixtures f
    JOIN tournaments t ON t.id=f.tournament_id JOIN tournament_bracket_players p ON p.tournament_id=f.tournament_id
      AND p.entry_id IN (f.entry_a,f.entry_b)
    WHERE f.status='ready' AND t.status='running' AND t.created_by IS NOT NULL
      AND f.scheduled_at BETWEEN now()-interval '15 minutes' AND now()+interval '1 day'
      AND NOT EXISTS (SELECT 1 FROM notifications n WHERE n.dedup_key =
        p.user_id::text||':game_invite:'||f.id::text||':'||extract(epoch FROM f.scheduled_at)::bigint::text)
    ORDER BY f.scheduled_at LIMIT 100`);
  await Promise.all(scheduled.rows.map(fixture=>notify(fixture.user_id,fixture.created_by,'game_invite',
    fixture.id+':'+Math.round(fixture.scheduled_at.getTime()/1000),'You have a scheduled Guild tournament match.',
    '/gaming?tournament='+fixture.tournament_id)));
}

import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { pool, redis } from "./db/clients.js";
import type { Handoff } from "./services/roomService.js";
import { lockGamingRankings, updateGamingRankings } from './gamingRankings.js';
import { applyTournamentOutcome, bindTournamentMatch, tournamentUpdated } from './tournamentBrackets.js';

export type ResultInput={sessionId:string;gameId:string;roomCode:string;startedAt:string;endedAt:string;status:"completed";players:Array<{userId:string;score:number;rank:number;winner:boolean}>};
export class ResultError extends Error {constructor(readonly code:string){super(code);}}

export async function recordAbandonedMatch(input:{sessionId:string;gameId:string;roomCode:string;endedAt:string},serverId:string) {
  const updated=await pool.query(`UPDATE game_matches SET status='abandoned',ended_at=greatest(started_at,$5::timestamptz)
    WHERE id=$1 AND game_id=$2 AND room_code=$3 AND server_id=$4 AND status='started' RETURNING id`,
    [input.sessionId,input.gameId,input.roomCode,serverId,input.endedAt]);
  if(updated.rowCount)return {idempotent:false};
  const match=await pool.query('SELECT status FROM game_matches WHERE id=$1 AND game_id=$2 AND room_code=$3 AND server_id=$4',
    [input.sessionId,input.gameId,input.roomCode,serverId]);
  if(match.rows[0]?.status==='abandoned')return {idempotent:true};
  throw new ResultError(match.rowCount?'RESULT_CONFLICT':'MATCH_NOT_FOUND');
}

export async function recordMatchStart(handoff:Handoff,existingClient?:PoolClient,binding?:{id:string;fixtureId:string;hostId:string}){const client=existingClient??await pool.connect();try{if(!existingClient)await client.query("BEGIN");
  await client.query("INSERT INTO game_matches(id,game_id,room_code,server_id,map,mode,clock_seconds,status) VALUES($1,$2,$3,$4,$5,$6,$7,'started')",[handoff.sessionId,handoff.gameId,handoff.roomCode,handoff.connection.serverId,handoff.config.map,handoff.config.mode,handoff.config.clockSeconds??null]);
  for(const player of handoff.players)await client.query("INSERT INTO game_match_participants(match_id,user_id) VALUES($1,$2)",[handoff.sessionId,player.id]);
  if(binding)await bindTournamentMatch(client,binding,handoff);
  if(!existingClient){await client.query("COMMIT");if(binding)tournamentUpdated(binding.id);}}catch(error){if(!existingClient)await client.query("ROLLBACK");throw error;}finally{if(!existingClient)client.release();}}

export async function recordMatchResult(input:ResultInput,serverId:string,existingClient?:PoolClient){const canonical={...input,players:[...input.players].sort((a,b)=>a.userId.localeCompare(b.userId))};const digest=createHash("sha256").update(JSON.stringify(canonical)).digest("hex");
 const client=existingClient??await pool.connect();try{if(!existingClient)await client.query("BEGIN");
  await lockGamingRankings(client);
  const found=await client.query("SELECT game_id,room_code,server_id,mode,status,result_digest,started_at FROM game_matches WHERE id=$1 FOR UPDATE",[input.sessionId]);const match=found.rows[0];
  if(!match)throw new ResultError("MATCH_NOT_FOUND");
  if(match.game_id!==input.gameId||match.room_code!==input.roomCode||match.server_id!==serverId)throw new ResultError("MATCH_MISMATCH");
  if(match.status==="completed"){if(match.result_digest===digest){if(!existingClient)await client.query("COMMIT");return {idempotent:true};}throw new ResultError("RESULT_CONFLICT");}
  if(match.status!=="started")throw new ResultError("MATCH_INTERRUPTED");
  const participants=await client.query("SELECT user_id FROM game_match_participants WHERE match_id=$1 ORDER BY user_id FOR UPDATE",[input.sessionId]);
  const expected=new Set<string>(participants.rows.map(row=>row.user_id));
  const submitted=new Set(canonical.players.map(player=>player.userId));
  const erased=[...submitted].filter(id=>!expected.has(id));
  const deleted=erased.length?await client.query(`SELECT DISTINCT target_id FROM admin_audit
    WHERE action='account_deletion' AND target_type='user' AND target_id=ANY($1::text[])`,[erased]):null;
  if([...expected].some(id=>!submitted.has(id))||submitted.size!==canonical.players.length||(deleted?.rowCount??0)!==erased.length)throw new ResultError("PARTICIPANT_MISMATCH");
  const started=Date.parse(input.startedAt),ended=Date.parse(input.endedAt),created=Date.parse(match.started_at);
  if(!Number.isFinite(started)||!Number.isFinite(ended)||ended<started||started<created-30000||ended>Date.now()+30000)throw new ResultError("INVALID_MATCH_TIME");
  const winners=canonical.players.filter(player=>player.winner);
  if(canonical.players.some(player=>player.rank>submitted.size||player.winner&&player.rank!==1)||winners.length>1&&(match.game_id!=="tankwars"||match.mode!=="team"))throw new ResultError("INVALID_RANKING");
  for(const player of canonical.players)await client.query("UPDATE game_match_participants SET score=$3,rank=$4,winner=$5 WHERE match_id=$1 AND user_id=$2",[input.sessionId,player.userId,player.score,player.rank,player.winner]);
  await client.query(`UPDATE game_matches SET status='completed',ended_at=$2,result_digest=$3,
    ranking_order=nextval('gaming_result_order'),result_player_count=$4,result_has_winner=$5 WHERE id=$1`,
  [input.sessionId,input.endedAt,digest,submitted.size,winners.length>0]);
  await updateGamingRankings(client, { chessMatch: input.gameId === 'chess' ? input.sessionId : undefined });
  const tournamentId=await applyTournamentOutcome(client,canonical);
  if(!existingClient){await client.query("COMMIT");if(tournamentId)tournamentUpdated(tournamentId);}return {idempotent:false};
 }catch(error){if(!existingClient)await client.query("ROLLBACK");throw error;}finally{if(!existingClient)client.release();}}

export async function interruptFailedMatches(){const matches=await pool.query("SELECT id,server_id,room_code FROM game_matches WHERE status='started' AND started_at<now()-interval '30 seconds' ORDER BY started_at LIMIT 50");let count=0;
 for(const match of matches.rows){const [raw,owner,pending]=await redis.mget(`gameserver:instance:${match.server_id}`,`game:session:${match.id}:owner`,`game:pending-result:${match.id}`);if(pending)continue;let bootId="";try{bootId=raw?String(JSON.parse(raw).bootId):"";}catch{}if(bootId&&owner===`${match.server_id}:${bootId}`)continue;
  const updated=await pool.query("UPDATE game_matches SET status='interrupted',ended_at=now() WHERE id=$1 AND status='started' RETURNING id",[match.id]);if(!updated.rowCount)continue;count++;
  await redis.eval(`local raw=redis.call('GET',KEYS[3])
    if raw then
      local room=cjson.decode(raw)
      if room.sessionId==ARGV[1] then
        redis.call('DEL',KEYS[3],KEYS[4])
        redis.call('SREM','game:'..room.gameId..':rooms',room.code)
        redis.call('SREM','quickmatch:'..room.gameId,room.code)
        redis.call('ZREM','lobby:empty-deadlines',room.code)
        for _,p in ipairs(room.players) do
          local key='userRoom:'..p.id
          if redis.call('GET',key)==room.code then redis.call('DEL',key) end
        end
        redis.call('PUBLISH','guild:room-closed',cjson.encode({code=room.code,gameId=room.gameId,reason='interrupted'}))
      end
    end
    redis.call('DEL',KEYS[1],KEYS[2])
    return redis.call('ZREM',KEYS[5],ARGV[1])`,5,
    `game:session:${match.id}:owner`,`game:handoff:${match.id}`,`room:${match.room_code}`,`room:${match.room_code}:members`,
    `gameserver:instance:${match.server_id}:rooms`,match.id);
 }return count;}

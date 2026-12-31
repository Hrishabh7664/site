import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { pool, redis } from '../dist/db/clients.js';
import { recordMatchStart } from '../dist/gameResults.js';
import { reviewTournamentDeadlines, seedPositions } from '../dist/tournamentBrackets.js';

const base=process.env.TEST_API_BASE;
after(async()=>{redis.disconnect();await pool.end();});
async function api(path,token,body){
  const response=await fetch(base+'/api'+path,{method:body===undefined?'GET':'POST',headers:{
    ...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'}),
  },body:body===undefined?undefined:JSON.stringify(body)});
  return {status:response.status,data:await response.json()};
}
async function player(key,passwordKey=key){
  const [kind,suffix]=key.split('_');
  const email=process.env[`TEST_${key}_EMAIL`]??process.env[`TEST_${kind}_EMAIL_${suffix}`];
  const result=await api('/auth/login',null,{email,password:process.env[`TEST_${passwordKey}_PASSWORD`]});
  assert.equal(result.status,200);
  return result.data;
}
async function sendResult(body,serverId){
  const response=await fetch('http://server:3000/api/internal/game/result',{method:'POST',headers:{
    'Content-Type':'application/json','x-game-server-id':serverId,'x-game-internal-secret':process.env.GAME_INTERNAL_SECRET,
  },body:JSON.stringify(body)});
  return {status:response.status,data:await response.json()};
}

test('single-elimination seed placement assigns power-of-two byes',()=>{
  assert.deepEqual(seedPositions(3),[1,4,2,3]);
  assert.deepEqual(seedPositions(5),[1,8,4,5,2,7,3,6]);
  assert.equal(new Set(seedPositions(128)).size,128);
});

test('individual byes, private fixtures and team playoffs use authoritative results', {skip:!base||!process.env.TEST_PROFILE_EMAIL},async()=>{
  const people=await Promise.all([player('PROFILE'),player('SECOND'),player('COLLEGE_REP'),player('DISCOVERY_A','DISCOVERY'),
    player('DISCOVERY_B','DISCOVERY'),player('TECH_A','TECH'),player('TECH_B','TECH'),player('TECH_ADMIN','TECH')]);
  const [host,guest]=people;
  const tokens=new Map(people.map(person=>[person.user.id,person.token]));
  const template={title:'Guild bracket cup',gameId:'chess',scope:'private',startsAt:new Date(Date.now()+60000).toISOString(),
    rules:{format:'single_elimination',maxEntrants:16}};

  async function create(players,size){
    const result=await api('/tournaments',host.token,{...template,teamSize:size,gameId:size===1?'chess':'tankwars',
      inviteeIds:players.filter(person=>person!==host).map(person=>person.user.id)});
    assert.equal(result.status,201);
    return result.data.id;
  }
  async function openBracket(id){
    await pool.query("UPDATE tournaments SET registration_deadline=now()-interval '1 second' WHERE id=$1",[id]);
    const generated=await api(`/tournaments/${id}/bracket`,host.token,{});
    assert.equal(generated.status,200);
    return detail(id);
  }
  const detail=async(id,token=host.token)=>{
    const response=await api('/tournaments/'+id,token);
    assert.equal(response.status,200);
    return response.data;
  };
  const roster=async(id,match)=> (await pool.query(`SELECT p.user_id,p.entry_id FROM tournament_bracket_players p
    JOIN tournament_fixtures f ON f.tournament_id=p.tournament_id WHERE f.tournament_id=$1 AND f.id=$2
      AND p.entry_id IN (f.entry_a,f.entry_b) ORDER BY p.entry_id,p.user_id`,[id,match.id])).rows;
  function resultFor(handoff,matched,winningEntry){
    const clock=new Date().toISOString();
    return {sessionId:handoff.sessionId,gameId:handoff.gameId,roomCode:handoff.roomCode,startedAt:clock,endedAt:clock,status:'completed',
      players:matched.map((user,index)=>({userId:user.user_id,score:user.entry_id===winningEntry?10:0,
        rank:user.entry_id===winningEntry?1:2,winner:user.entry_id===winningEntry&&matched.findIndex(item=>item.entry_id===winningEntry)===index}))};
  }

  const solo=await create(people.slice(0,3),1);
  for(const person of people.slice(0,3))assert.equal((await api(`/tournaments/${solo}/join`,person.token,{})).status,200);
  assert.equal((await api(`/tournaments/${solo}/bracket`,guest.token,{})).status,403);
  let event=await openBracket(solo);
  assert.equal(event.fixtures.filter(match=>match.decision==='bye').length,1);
  const contested=event.fixtures.find(match=>match.status==='ready');
  const matched=await roster(solo,contested);
  const lead=tokens.get(matched[0].user_id),other=tokens.get(matched[1].user_id);
  const nonPlayer=people.slice(0,3).find(person=>!matched.some(row=>row.user_id===person.user.id));
  const room=await api(`/tournaments/${solo}/fixtures/${contested.id}/room`,lead,{});
  assert.equal(room.status,200);
  const roomPath='/rooms/'+room.data.code;
  assert.equal((await api('/rooms/code/'+room.data.code,nonPlayer.token)).status,404);
  assert.equal((await api(roomPath+'/join',nonPlayer.token,{})).status,403);
  assert.equal((await api(roomPath+'/join',other,{})).status,200);
  assert.equal((await api(roomPath+'/ready',other,{})).status,200);
  const started=await api(roomPath+'/start',lead,{});
  assert.equal(started.status,200);
  const game=started.data;
  const won=resultFor(game,matched,matched[0].entry_id);
  const submissions=await Promise.all([sendResult(won,game.connection.serverId),sendResult(won,game.connection.serverId)]);
  assert.deepEqual(submissions.map(result=>result.data.idempotent).sort(),[false,true]);
  event=await detail(solo);
  assert.equal(event.fixtures.find(match=>match.id===contested.id).winnerId,matched[0].entry_id);
  assert.equal(event.fixtures.find(match=>match.round===0).decision,'bye');
  const soloFinal=event.fixtures.find(match=>match.round===2);
  assert.equal(soloFinal.status,'ready');
  const finalist=(await roster(solo,soloFinal))[0];
  const checkIn=await api(`/tournaments/${solo}/fixtures/${soloFinal.id}/check-in`,tokens.get(finalist.user_id),{});
  assert.equal(checkIn.status,200);
  await pool.query("UPDATE tournament_fixtures SET scheduled_at=now()-interval '16 minutes' WHERE id=$1",[soloFinal.id]);
  await reviewTournamentDeadlines();
  const settled=await detail(solo);
  assert.equal(settled.status,'completed');
  assert.equal(settled.fixtures.find(match=>match.id===soloFinal.id).decision,'no_show');
  assert.equal(settled.bracketEntries.find(entry=>entry.place===1).id,finalist.entry_id);

  const teams=await create(people,2);
  for(let index=0;index<people.length;index+=2){
    const [captain,member]=people.slice(index,index+2);
    const team=await api(`/tournaments/${teams}/teams`,captain.token,{name:'Team '+index,memberIds:[member.user.id]});
    assert.equal(team.status,201);
    assert.equal((await api(`/tournaments/${teams}/join`,member.token,{teamId:team.data.id})).status,200);
  }
  let bracket=await openBracket(teams);
  async function finish(match,draw=false){
    const players=await roster(teams,match);
    const sessionId=randomUUID(),roomCode=randomUUID().replaceAll('-','').slice(0,6).toUpperCase();
    const handoff={sessionId,roomCode,gameId:'tankwars',connection:{serverId:'test-bracket-owner'},
      config:{map:'Dust',mode:'ffa'},players:players.map(player=>({id:player.user_id}))};
    await pool.query('UPDATE tournament_fixtures SET room_code=$2 WHERE id=$1',[match.id,roomCode]);
    await recordMatchStart(handoff,undefined,{id:teams,fixtureId:match.id,hostId:players[0].user_id});
    const body=resultFor(handoff,players,players[0].entry_id);
    if(draw)body.players=body.players.map(player=>({...player,winner:false,rank:1,score:4}));
    assert.equal((await sendResult(body,handoff.connection.serverId)).status,200);
  }
  for(const match of bracket.fixtures.filter(match=>match.round===1))await finish(match);
  bracket=await detail(teams);
  const third=bracket.fixtures.find(match=>match.round===0);
  assert.equal(third.status,'ready');
  await finish(third,true);
  await finish(bracket.fixtures.find(match=>match.round===2));
  bracket=await detail(teams);
  assert.equal(bracket.status,'completed');
  assert.equal(bracket.fixtures.find(match=>match.round===0).decision,'seed_tiebreak');
  assert.deepEqual(bracket.bracketEntries.map(entry=>entry.place).filter(Boolean).sort(),[1,2,3]);
});

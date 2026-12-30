import assert from 'node:assert/strict';
import { test } from 'node:test';

const base=process.env.TEST_API_BASE;
const maps=['Dust','Scrapyard','Labyrinth','Iron Titan'];

async function call(path,token,body) {
  return fetch(base+'/api'+path,{
    method:body===undefined?'GET':'POST',
    headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
    body:body===undefined?undefined:JSON.stringify(body),
  });
}

async function login(key) {
  const response=await call('/auth/login',null,{email:process.env[`TEST_${key}_EMAIL`],password:process.env[`TEST_${key}_PASSWORD`]});
  assert.equal(response.status,200);
  return (await response.json()).token;
}

test('Tanks persists the selected arena and shares one nonrepeating random rotation',{
  skip:!base||!process.env.TEST_PROFILE_EMAIL,
},async()=>{
  const [host,guest]=await Promise.all([login('PROFILE'),login('SECOND')]);
  const registered=await (await call('/games')).json();
  assert.deepEqual(registered.find(game=>game.id==='tankwars').maps,maps);
  const input={gameId:'tankwars',mode:'ffa',visibility:'private',maxPlayers:8};
  const create=async map=>{
    const response=await call('/rooms',host,{...input,map});
    assert.equal(response.status,200);
    return response.json();
  };
  for(const map of maps) {
    const room=await create(map);
    assert.equal(room.map,map);
    assert.equal((await (await call('/rooms/code/'+room.code,host)).json()).map,map);
  }
  assert.equal((await call('/rooms',host,{...input,map:'Bunker'})).status,400);
  const rotation=[];
  for(let i=0;i<8;i++) rotation.push((await create('Random')).map);
  assert.deepEqual(rotation.slice(0,4).sort(),[...maps].sort());
  assert.deepEqual(rotation.slice(4).sort(),[...maps].sort());
  assert.ok(rotation.every((map,index)=>map!==rotation[index-1]));
  const quick=async token=>{
    const response=await call('/matchmaking/quick',token,{gameId:'tankwars'});
    assert.equal(response.status,200);
    return response.json();
  };
  const matched=await quick(host);
  assert.ok(maps.includes(matched.room.map));
  assert.notEqual(matched.room.map,rotation.at(-1));
  assert.equal(matched.joined.map,matched.room.map);
  const joined=await quick(guest);
  assert.equal(joined.joined.code,matched.joined.code);
  assert.equal(joined.joined.map,matched.joined.map);
  const listing=await (await call('/rooms?gameId=tankwars',guest)).json();
  assert.equal(listing.rooms.find(room=>room.code===matched.joined.code).map,matched.room.map);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { io } from 'socket.io-client';

const base=process.env.TEST_API_BASE??'http://localhost:8080';
const email=process.env.TEST_SECOND_EMAIL,password=process.env.TEST_SECOND_PASSWORD;
if(!email||!password)throw new Error('TEST_SECOND_EMAIL and TEST_SECOND_PASSWORD are required');
async function call(path,method='GET',body,token){const response=await fetch(`${base}/api${path}`,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:body===undefined?undefined:JSON.stringify(body)});return {status:response.status,data:await response.json()};}
async function socketAccepts(token){return new Promise(resolve=>{const socket=io(base,{auth:token?{token}:{},transports:['websocket'],reconnection:false,timeout:3000});socket.on('connect',()=>{socket.disconnect();resolve(true);});socket.on('connect_error',()=>{socket.disconnect();resolve(false);});});}

test('unified gaming token authorizes Socket.IO and ignores spoofed room identity', {timeout:15000},async()=>{
  const login=await call('/auth/login','POST',{email,password});assert.equal(login.status,200);
  const token=login.data.token,userId=login.data.user.id;
  assert.equal(await socketAccepts(token),true);
  assert.equal(await socketAccepts(),false);
  const games=await call('/games');const game=games.data.find(item=>item.id==='slither'&&item.status==='active');assert.ok(game);
  const room=await call('/rooms','POST',{gameId:game.id,map:game.maps[0],mode:game.modes[0],visibility:'private',maxPlayers:2,playerId:'spoofed',player:{id:'spoofed'}},token);
  assert.equal(room.status,200);assert.equal(room.data.players[0].id,userId);
  assert.equal((await call(`/rooms/${room.data.code}/leave`,'POST',{},token)).status,200);
});

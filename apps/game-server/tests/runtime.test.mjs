import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RoomRuntime } from '../dist/runtime.js';

const handoff={sessionId:'00000000-0000-4000-8000-000000000001',gameId:'test',roomCode:'ABC123',hostId:'one',connection:{mode:'server_authoritative',serverId:'local-1',socketPath:'/game/socket.io'},players:[],config:{map:'Test',mode:'ffa',maxPlayers:2,durationSeconds:2}};
test('inputs require increasing sequence numbers and bounded values',()=>{
  const accepted=[];
  const runtime=new RoomRuntime(handoff,()=>({gameId:'test',tickRate:30,snapshotRate:15,addPlayer(){},removePlayer(){},input(id,input){accepted.push([id,input]);},tick(){},snapshot(){return {};},result(){return [];},finished(){return false;}}),()=>{},async()=>{});
  assert.equal(runtime.input('one',{seq:1,angle:0,boost:true}),true);
  assert.equal(runtime.input('one',{seq:1,angle:0}),false);
  assert.equal(runtime.input('one',{seq:2,angle:Infinity}),false);
  assert.equal(runtime.input('one',{seq:3,moveX:2}),false);
  for(let seq=2;seq<46;seq++)assert.equal(runtime.input('one',{seq,angle:0}),true);
  assert.equal(runtime.input('one',{seq:46,angle:0}),false);
  assert.equal(accepted.length,45);
  assert.equal(runtime.metrics.inputRejected,4);
});

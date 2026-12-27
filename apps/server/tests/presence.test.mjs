import assert from 'node:assert/strict';
import {test} from 'node:test';
import {aggregatePresence} from '../dist/services/presence.js';

test('unique presence counts ignore extra tabs and disconnected room members',()=>{
  const value=aggregatePresence(['alice','alice','bob'],['alice','alice'],[{gameId:'slither',userIds:['alice','offline']}],
    [{gameId:'paperio',userIds:['bob','bob','carol']},{gameId:'slither',userIds:['alice']}]);
  assert.deepEqual(value,{totalOnline:3,arcadeOnline:3,activePlayers:3,activeRooms:3,activeMatches:2,onlineByGame:{slither:1,paperio:2}});
});

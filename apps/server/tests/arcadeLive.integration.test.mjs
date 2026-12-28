import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { describe, test } from 'node:test';
import { io } from 'socket.io-client';

const base = process.env.TEST_API_BASE;
const mailbox = process.env.TEST_MAILPIT_BASE;
const domain = process.env.TEST_COLLEGE_DOMAIN;
const delay = ms => new Promise(resolve => setTimeout(resolve,ms));
const selectedGames = process.env.TEST_ARCADE_GAMES?.split(',') ?? ['slither','paperio','chess','tankwars'];

async function api(path, {token, body} = {}) {
  const response = await fetch(`${base}/api${path}`, {
    method:body === undefined?'GET':'POST', signal:AbortSignal.timeout(8000),
    headers:{...(token && {Authorization:`Bearer ${token}`}), ...(body && {'Content-Type':'application/json'})},
    body:body === undefined?undefined:JSON.stringify(body)
  });
  assert.ok(response.ok,`${path}: HTTP ${response.status}`);
  return response.json();
}

async function account() {
  const email = `arcade.test${randomBytes(5).toString('hex')}_it_2025@${domain}`;
  await api('/auth/register',{body:{email,password:randomBytes(24).toString('hex')}});
  const message = await fetch(`${mailbox}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  assert.ok(message.ok,'Mailpit should receive verification');
  const code = (await message.text()).match(/\b\d{6}\b/)?.[0];
  assert.ok(code,'Verification message should contain a code');
  return api('/auth/verification/confirm',{body:{email,code}});
}

function next(socket, event, timeout = 8000) {
  return new Promise((resolve,reject) => {
    const stop = () => { clearTimeout(timer); socket.off(event,receive); socket.off('connect_error',fail); };
    function receive(value) { stop(); resolve(value); }
    function fail(error) { stop(); reject(error); }
    const timer = setTimeout(() => fail(new Error(`Timed out waiting for ${event}`)),timeout);
    timer.unref();
    socket.once(event,receive);
    socket.once('connect_error',fail);
  });
}

describe('authenticated arcade', {concurrency:4}, () => {
for (const gameId of ['slither','paperio','chess','tankwars']) {
  test(`${gameId} admits verified players, reconnects and persists a match`, {skip:!process.env.TEST_ARCADE_LIVE||!selectedGames.includes(gameId),timeout:340000}, async () => {
    assert.ok(base && mailbox && domain,'Configure the isolated Compose stack and Mailpit');
    const [a,b] = await Promise.all([account(),account()]);
    const game = (await api('/games')).find(item => item.id === gameId);
    const room = await api('/rooms',{token:a.token,body:{gameId,visibility:'private',map:game.maps[0],mode:game.modes[0],maxPlayers:2}});
    await api(`/rooms/${room.code}/join`,{token:b.token,body:{}});
    await api(`/rooms/${room.code}/ready`,{token:b.token,body:{}});
    const handoff = await api(`/rooms/${room.code}/start`,{token:a.token,body:{}});
    const sockets = [];
    const open = (token,path,sessionId) => {
      const socket = io(base,{path,auth:{token,sessionId},transports:['websocket'],autoConnect:false,reconnection:false,forceNew:true});
      sockets.push(socket);
      return socket;
    };
    try {
      for (const account of [a,b]) {
        const lobby = open(account.token);
        const connected = next(lobby,'connect');
        lobby.connect();
        await connected;
        lobby.emit('arcade:enter');
      }
      const play = async account => {
        const socket = open(account.token,handoff.connection.socketPath,handoff.sessionId);
        const snapshot = next(socket,'game:snapshot');
        socket.connect();
        await snapshot;
        return socket;
      };
      const [first,second] = await Promise.all([play(a),play(b)]);
      const ended = next(first,'game:ended',(handoff.config.durationSeconds+20)*1000);
      void ended.catch(()=>{});
      second.disconnect();
      const reconnected = await play(b);
      let present = false;
      for (let attempt=0;attempt<15 && !present;attempt++) {
        const presence = await api('/presence',{token:a.token});
        present = presence.arcadeOnline >= 2 && presence.activePlayers >= 2;
        if (!present) await delay(250);
      }
      assert.ok(present,'Both authenticated players should count toward active presence');
      if (gameId === 'chess') reconnected.emit('game:input',{seq:1,resign:true});
      const result = await ended;
      assert.equal(result.persisted,true);
      assert.deepEqual(new Set(result.players.map(player=>player.userId)),new Set([a.user.id,b.user.id]));
      const history = await api('/matches',{token:a.token});
      assert.ok(history.matches.some(match=>match.id===handoff.sessionId && match.status==='completed'));
    } finally {
      sockets.forEach(socket=>socket.disconnect());
    }
  });
}
});

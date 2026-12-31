import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {after,test} from 'node:test';
import Fastify from 'fastify';
import jwt from '@fastify/jwt';
import {pool,redis} from '../dist/db/clients.js';

const base=process.env.TEST_API_BASE??'http://server:3000';
async function snapshot(token){const response=await fetch(`${base}/api/presence`,{headers:{Authorization:`Bearer ${token}`}});assert.equal(response.status,200);return response.json();}
async function until(read,valid){for(let i=0;i<30;i++){const value=await read();if(valid(value))return value;await new Promise(resolve=>setTimeout(resolve,200));}throw Error('Presence did not converge');}
function connect(token){return new Promise((resolve,reject)=>{const ws=new WebSocket(`${base.replace(/^http/,'ws')}/socket.io/?EIO=4&transport=websocket`);const timer=setTimeout(()=>reject(Error('Socket timeout')),5000);
  ws.onmessage=event=>{const packet=String(event.data);if(packet.startsWith('0'))ws.send(`40${JSON.stringify({token})}`);else if(packet==='2')ws.send('3');else if(packet.startsWith('40')){clearTimeout(timer);resolve(ws);}else if(packet.startsWith('44')){clearTimeout(timer);reject(Error('Socket rejected'));}};
  ws.onerror=()=>{clearTimeout(timer);reject(Error('Socket failed'));};
});}

after(async()=>{redis.disconnect();await pool.end();});

test('multiple sockets count one student and arcade presence clears on disconnect', {skip:!process.env.TEST_PRESENCE_SOCKETS},async()=>{
  const app=Fastify();await app.register(jwt,{secret:process.env.JWT_SECRET??'development-only-change-me'});
  const id=randomUUID(),sessionId=randomUUID(),suffix=id.slice(0,8),sockets=[];
  try{
    await pool.query(`INSERT INTO users(id,username,name,visible_name,avatar_url,email,branch,admission_year,email_verified_at)
      VALUES($1,$2,'Presence Test',$3,'',$4,'it',2025,now())`,[id,`presence_test_${suffix}`,`PresenceTest${suffix}`,`presence${suffix}@example.invalid`]);
    await pool.query("INSERT INTO user_sessions(id,user_id,family_id,refresh_token_hash,expires_at) VALUES($1,$2,$3,'test',now()+interval '1 hour')",[sessionId,id,randomUUID()]);
    const token=app.jwt.sign({id,jti:sessionId}),baseline=await snapshot(token);
    sockets.push(await connect(token));sockets.push(await connect(token));
    const invalidEvent = new Promise((resolve, reject) => {
      const listener = event => {
        const packet = String(event.data);
        if (!packet.startsWith('431')) return;
        clearTimeout(timeout);
        sockets[0].removeEventListener('message', listener);
        resolve(JSON.parse(packet.slice(3)));
      };
      const timeout = setTimeout(() => reject(Error('Socket acknowledgement timed out')), 3000);
      sockets[0].addEventListener('message', listener);
    });
    sockets[0].send('421["conversation:subscribe",null]');
    assert.deepEqual(await invalidEvent, [{ ok: false, error: 'INVALID_REQUEST' }]);
    await until(()=>snapshot(token),value=>value.totalOnline===baseline.totalOnline+1);
    for(const ws of sockets)ws.send('42["arcade:enter"]');
    await until(()=>snapshot(token),value=>value.arcadeOnline===baseline.arcadeOnline+1);
    sockets[0].close();await new Promise(resolve=>setTimeout(resolve,300));
    const oneTab=await snapshot(token);assert.equal(oneTab.totalOnline,baseline.totalOnline+1);assert.equal(oneTab.arcadeOnline,baseline.arcadeOnline+1);
    sockets[1].close();await until(()=>snapshot(token),value=>value.arcadeOnline===baseline.arcadeOnline&&value.totalOnline===baseline.totalOnline);
  }finally{for(const ws of sockets)ws.close();await pool.query('DELETE FROM users WHERE id=$1',[id]);await app.close();}
});

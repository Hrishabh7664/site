import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { pool, redis } from '../dist/db/clients.js';

const base=process.env.TEST_API_BASE;
after(async()=>{redis.disconnect();await pool.end();});
async function api(path,token,method='GET',data){
  const response=await fetch(base+'/api'+path,{method,headers:{
    ...(token?{Authorization:'Bearer '+token}:{}),...(data===undefined?{}:{'Content-Type':'application/json'}),
  },body:data===undefined?undefined:JSON.stringify(data)});
  return {status:response.status,data:await response.json()};
}
async function login(key) {
  const response=await api('/auth/login',null,'POST',{email:process.env[`TEST_${key}_EMAIL`],password:process.env[`TEST_${key}_PASSWORD`]});
  assert.equal(response.status,200);
  return response.data;
}

test('reputation caps repeated votes, protects anonymity and accepts only legitimate answers', {skip:!base||!process.env.TEST_PROFILE_EMAIL},async()=>{
  const [author,helper,other]=await Promise.all([login('PROFILE'),login('SECOND'),login('COLLEGE_REP')]);
  const create=async(user,body,kind='text',anonymous=false)=>{
    const result=await api('/posts',user.token,'POST',{body,kind,anonymous});
    assert.equal(result.status,201);
    return result.data;
  };
  const vote=(post,user,value=1)=>api(`/posts/${post.id}/vote`,user.token,'PUT',{value});
  const answer=async(post,user,commentId)=>api(`/posts/${post.id}/accepted-answer`,user.token,'PUT',{commentId});
  const ranking=async(token=author.token)=>{
    const result=await api('/leaderboards/community?branch=it',token);
    assert.equal(result.status,200);
    return result.data.items;
  };

  const question=await create(author,'How can I build a more accessible student event?', 'question');
  assert.equal((await vote(question,author)).status,403);
  assert.equal((await vote(question,helper)).status,200);
  assert.equal((await vote(question,helper)).status,200);
  assert.equal((await ranking()).find(row=>row.id===author.user.id).points,1);
  for(let i=0;i<4;i++) assert.equal((await vote(await create(author,'A distinct discussion '+i),helper)).status,200);
  assert.equal((await ranking()).find(row=>row.id===author.user.id).upvotes,3);
  const anonymous=await create(author,'Anonymous note', 'text',true);
  assert.equal((await vote(anonymous,helper)).status,200);
  assert.equal((await vote(anonymous,author)).status,403);
  assert.equal((await ranking()).find(row=>row.id===author.user.id).upvotes,3);

  const comment=await api(`/posts/${question.id}/comments`,helper.token,'POST',{body:'Publish accessibility details before the event.'});
  assert.equal(comment.status,201);
  assert.equal((await api(`/comments/${comment.data.id}/vote`,helper.token,'PUT',{value:1})).status,403);
  assert.equal((await answer(question,other,comment.data.id)).status,403);
  assert.equal((await answer(question,author,comment.data.id)).status,200);
  assert.equal((await answer(question,author,comment.data.id)).status,200);
  let helperRank=(await ranking()).find(row=>row.id===helper.user.id);
  assert.equal(helperRank.helpfulAnswers,1);
  assert.equal(helperRank.points,5);
  const comments=await api(`/posts/${question.id}/comments`,author.token);
  assert.ok(comments.data.items.find(item=>item.id===comment.data.id).acceptedAnswer);
  assert.equal((await answer(question,author,null)).status,200);
  assert.ok(!(await ranking()).some(row=>row.id===helper.user.id));

  assert.equal((await api('/admin/achievements',helper.token)).status,403);
  assert.equal((await api(`/admin/users/${author.user.id}/achievements/event_participation`,helper.token,'PUT',
    {action:'grant',reason:'Unauthorized award attempt'})).status,403);
  await pool.query("INSERT INTO achievement_grants(user_id,code) VALUES($1,'event_participation')",[helper.user.id]);
  helperRank=(await ranking()).find(row=>row.id===helper.user.id);
  assert.equal(helperRank.achievementPoints,2);
  const publicProfile=await api('/profile/'+helper.user.id,author.token);
  assert.ok(publicProfile.data.achievements.includes('Event Participation'));
  assert.equal(publicProfile.data.flair,'Event Participation');
  await pool.query(`UPDATE achievement_grants SET awarded_at=now()-interval '2 hours',expires_at=now()-interval '1 hour'
    WHERE user_id=$1 AND code='event_participation'`,[helper.user.id]);
  assert.ok(!(await ranking()).some(row=>row.id===helper.user.id));
  assert.ok(!(await api('/profile/'+helper.user.id,author.token)).data.achievements.includes('Event Participation'));
  await pool.query('INSERT INTO user_blocks(blocker_id,blocked_id) VALUES($1,$2)',[other.user.id,author.user.id]);
  assert.ok(!(await ranking(other.token)).some(row=>row.id===author.user.id));
});

import { expect, test } from '@playwright/test';

const password = process.env.TEST_GUILD_MASTER_PASSWORD;
const mailbox = process.env.TEST_MAILPIT_BASE;
test.skip(!password || !mailbox, 'Requires the isolated Mailpit stack and its Guild Master password');
test.use({trace:'off',screenshot:'off',video:'off'});

test('Guild Master signs in and loads each dashboard section against PostgreSQL', async ({ page, request, browser, baseURL }) => {
  const email = 'guild3935@gmail.com';
  const latest = async () => {
    const response = await request.get(`${mailbox}/view/latest.txt?query=to:${email}`);
    return response.ok() ? (await response.text()).match(/\b\d{6}\b/)?.[0] : undefined;
  };
  await page.goto('/admin/login');
  const previous = await latest();
  if (previous) await request.post('/api/admin/auth/verify-email', {data:{email,code:previous}});
  await page.getByLabel('Password', {exact:true}).fill(password!);
  await page.getByRole('button',{name:'Send sign-in code'}).click();
  await expect(page.getByRole('heading',{name:'Confirm sign-in'})).toBeVisible();
  let code: string | undefined;
  await expect.poll(async () => {
    code = await latest();
    return Boolean(code && code !== previous);
  }).toBe(true);
  await page.getByLabel('Six-digit email code').fill(code!);
  const signIn = page.waitForResponse(r => new URL(r.url()).pathname === '/api/admin/auth/confirm');
  await page.getByRole('button',{name:'Open dashboard'}).click();
  const authenticated = await signIn;
  expect(authenticated.status()).toBe(200);
  const headers = {Authorization:`Bearer ${(await authenticated.json()).token}`};
  await expect(page.getByRole('heading',{name:'Overview'})).toBeVisible();
  for (const [label,endpoint] of [
    ['Students','users'],['Reports','reports'],['Appeals','appeals'],['Communities','communities'],['Games','games'],
    ['Rooms','rooms'],['Matches & rankings','matches'],['Tournaments','tournaments'],['Academic records','academic'],
    ['Platform settings','settings'],['Audit log','audit'],['Overview','overview']
  ]) {
    if ((page.viewportSize()?.width ?? 1280) < 800) await page.getByRole('button',{name:'Open menu'}).click();
    const response = page.waitForResponse(r => new URL(r.url()).pathname === `/api/admin/${endpoint}`);
    await page.getByRole('button',{name:label,exact:true}).click();
    expect((await response).status(), endpoint).toBe(200);
    await expect(page.getByRole('heading',{name:label,exact:true})).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
  }

  const suffix = Date.now().toString();
  const faculty = `stabilize${suffix}.guide@tsdcem.ac.in`;
  const student = `stabilize${suffix}.student_it_2025@tsdcem.ac.in`;
  const register = async (address:string) => {
    const response = await request.post('/api/auth/register',{data:{email:address,password:`Fixture-${suffix}-Password`}});
    expect(response.status()).toBe(202);
    const message = await request.get(`${mailbox}/view/latest.txt?query=${encodeURIComponent(`to:${address}`)}`);
    expect(message.ok()).toBeTruthy();
    const otp = (await message.text()).match(/\b\d{6}\b/)?.[0];
    expect(Boolean(otp)).toBe(true);
    const verified = await request.post('/api/auth/verification/confirm',{data:{email:address,code:otp}});
    expect(verified.status()).toBe(200);
    return verified.json();
  };
  const head = await register(faculty), member = await register(student);
  const headHeaders = {Authorization:`Bearer ${head.token}`}, memberHeaders = {Authorization:`Bearer ${member.token}`};
  expect((await request.get('/api/admin/users',{headers:headHeaders})).status()).toBe(403);
  for (const value of [faculty,head.user.name,head.user.visibleName]) {
    const search = await request.get('/api/admin/users',{headers,params:{q:value,status:'verified',role:'student'}});
    expect(search.status()).toBe(200);
    expect((await search.json()).items).toContainEqual(expect.objectContaining({id:head.user.id,flair:'Campus Head'}));
  }
  const first = await request.get('/api/admin/users?limit=1',{headers});
  const second = await request.get('/api/admin/users?limit=1&offset=1',{headers});
  const firstPage = await first.json(), secondPage = await second.json();
  expect(firstPage.hasMore).toBe(true);
  expect(firstPage.items[0].id).not.toBe(secondPage.items[0].id);
  const reason = 'Isolated Guild stabilization test';
  expect((await request.patch('/api/profile/me',{headers:memberHeaders,data:{latestSgpa:9.14,latestSgpaSemester:4}})).status()).toBe(200);
  expect((await request.patch('/api/academic/me/4/consent',{headers:memberHeaders,data:{consent:true}})).status()).toBe(200);
  expect((await request.get('/api/admin/academic',{headers:headHeaders})).status()).toBe(403);
  expect((await request.get('/api/leaderboards/academic',{headers:memberHeaders})).ok()).toBeTruthy();
  if ((page.viewportSize()?.width ?? 1280)<800) await page.getByRole('button',{name:'Open menu'}).click();
  await page.getByRole('button',{name:'Academic records',exact:true}).click();
  const academicEntry=page.getByRole('row').filter({hasText:student});
  await academicEntry.getByRole('button',{name:'Review',exact:true}).click();
  const review=page.getByRole('dialog',{name:'Review academic record'});
  await review.getByLabel('Supporting record reference').fill('Isolated registrar reference');
  await review.getByLabel('Documented reason').fill(reason);
  const submitted=page.waitForResponse(response=>response.request().method()==='PATCH'&&response.url().endsWith(`/academic/${member.user.id}/4`));
  await review.getByRole('button',{name:'Confirm action'}).click();
  expect((await submitted).status()).toBe(200);
  expect((await request.post('/api/admin/academic/import',{headers,data:{reason,
    csv:'student_email,semester,sgpa,record_reference\n'+student+',5,9.40,"Verified record, semester five"'}})).status()).toBe(200);
  expect((await request.post('/api/admin/academic/import',{headers,data:{reason,
    csv:'student_email,semester,sgpa,record_reference\n'+faculty+',5,9.99,Invalid staff record'}})).status()).toBe(400);
  const phone=await browser.newContext({baseURL,viewport:{width:390,height:720},isMobile:true,hasTouch:true});
  try{
    const mobile=await phone.newPage();
    await mobile.addInitScript(token=>localStorage.setItem('campus_session_token',token),member.token);
    await mobile.goto('/leaderboards');
    await expect(mobile.getByRole('heading',{name:'Academic Top 50'})).toBeVisible();
    await expect(mobile.getByRole('cell',{name:'9.14',exact:true})).toBeVisible();
    await expect(mobile.getByRole('cell',{name:'9.40',exact:true})).toHaveCount(0);
    await mobile.goto('/profile/me');
    const consent=mobile.getByRole('checkbox',{name:/share semester 4 sgpa/i});
    await expect(consent).toBeChecked();
    const [withdraw]=await Promise.all([
      mobile.waitForResponse(response=>response.request().method()==='PATCH'&&response.url().endsWith('/academic/me/4/consent')),
      consent.tap(),
    ]);
    expect(withdraw.status()).toBe(200);
    await expect(consent).not.toBeChecked();
    await mobile.goto('/leaderboards');
    await expect(mobile.getByText('No verified academic records with consent match these filters.')).toBeVisible();
  }finally{await phone.close();}
  const studentAward=`/api/admin/users/${member.user.id}/achievements/event_participation`;
  expect((await request.put(studentAward,{headers:headHeaders,data:{action:'grant',reason}})).status()).toBe(403);
  expect((await request.put(studentAward,{headers,data:{action:'grant',reason}})).status()).toBe(200);
  const awardedProfile=await request.get('/api/profile/'+member.user.id,{headers:headHeaders});
  expect((await awardedProfile.json()).achievements).toContain('Event Participation');
  expect((await request.put(studentAward,{headers,data:{action:'revoke',reason}})).status()).toBe(200);
  const updatedProfile=await request.get('/api/profile/'+member.user.id,{headers:headHeaders});
  expect((await updatedProfile.json()).achievements).not.toContain('Event Participation');
  const warning = await request.post(`/api/admin/users/${head.user.id}/action`,{headers,data:{action:'warn',reason}});
  expect(warning.status()).toBe(200);
  const history = await request.get(`/api/admin/users/${head.user.id}/history`,{headers});
  expect((await history.json()).warnings).toContainEqual(expect.objectContaining({reason}));
  const unverified = await request.get('/api/admin/users',{headers,params:{q:faculty,status:'unverified'}});
  expect((await unverified.json()).items).toEqual([]);
  const wrongRole = await request.get('/api/admin/users',{headers,params:{q:faculty,role:'moderator'}});
  expect((await wrongRole.json()).items).toEqual([]);
  const communityList = await request.get('/api/admin/communities',{headers});
  const club = (await communityList.json()).items.find((item:{slug:string})=>item.slug==='tech-hub');
  const membership = `/api/admin/communities/${club.id}/tech-membership`;
  expect((await request.post('/api/communities/tech-hub/join',{headers:headHeaders,data:{}})).status()).toBe(403);
  expect((await request.post(membership,{headers:headHeaders,data:{userId:head.user.id,decision:'grant',reason}})).status()).toBe(403);
  expect((await request.post(membership,{headers,data:{userId:member.user.id,decision:'grant',reason}})).status()).toBe(200);
  expect((await request.get('/api/communities/tech-hub',{headers:memberHeaders})).status()).toBe(200);
  const topic = `Tech Club fixture ${suffix}`;
  const post = await request.post('/api/tech-hub',{headers:memberHeaders,data:{body:topic,category:'software',format:'discussion'}});
  expect(post.status()).toBe(201);
  const postId = (await post.json()).id;
  expect((await request.get(`/api/tech-hub/${postId}`,{headers:headHeaders})).status()).toBe(200);
  expect((await request.post('/api/tech-hub',{headers:headHeaders,data:{body:topic,category:'software',format:'discussion'}})).status()).toBe(403);
  expect((await request.post(`/api/posts/${postId}/comments`,{headers:headHeaders,data:{body:'Thanks for sharing the project'}})).status()).toBe(201);
  expect((await request.put(`/api/posts/${postId}/vote`,{headers:headHeaders,data:{value:-1}})).status()).toBe(200);
  expect((await request.get('/api/tech-hub/member-chat',{headers:headHeaders})).status()).toBe(403);
  const clubChatResponse = await request.get('/api/tech-hub/member-chat',{headers:memberHeaders});
  expect(clubChatResponse.status()).toBe(200);
  const clubChat = (await clubChatResponse.json()).id;
  expect((await request.get(`/api/conversations/${clubChat}/messages`,{headers:headHeaders})).status()).toBe(403);
  expect((await request.post(`/api/conversations/${clubChat}/messages`,{headers:memberHeaders,data:{kind:'text',body:'Member-only discussion'}})).status()).toBe(201);
  const publication={item:{body:'Club event fixture',category:'software',format:'event',eventAt:new Date(Date.now()+86400000).toISOString()},reason};
  expect((await request.post('/api/admin/tech-club/publications',{headers:headHeaders,data:publication})).status()).toBe(403);
  expect((await request.post('/api/admin/tech-club/publications',{headers,data:publication})).status()).toBe(201);
  const nextEvent=await request.get('/api/tech-hub?sort=upcoming&limit=1',{headers:headHeaders});
  expect((await nextEvent.json()).items[0].body).toBe(publication.item.body);
  expect((await request.post(`/api/admin/users/${member.user.id}/action`,{headers,data:{action:'role',role:'tech_club_admin',reason}})).status()).toBe(400);
  const search = await request.get('/api/posts',{headers:headHeaders,params:{q:topic}});
  expect(JSON.stringify(await search.json())).not.toContain(topic);
  expect((await request.post('/api/communities/tech-hub/invite',{headers:memberHeaders,data:{userId:head.user.id}})).status()).toBe(403);
  const upload = await request.post('/api/media',{headers:{...memberHeaders,'Content-Type':'application/octet-stream'},data:Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF')});
  expect(upload.status()).toBe(201);
  const asset = (await upload.json()).id;
  const attached = await request.post('/api/posts',{headers:memberHeaders,data:{body:'Public Club post attachment',communitySlug:'tech-hub',attachmentIds:[asset]}});
  expect(attached.status()).toBe(201);
  expect((await request.get(`/api/media/${asset}`,{headers:headHeaders})).status()).toBe(200);
  const download = await request.get(`/api/media/${asset}`,{headers:memberHeaders});
  expect(download.status()).toBe(200);
  expect(download.headers()['cache-control']).toContain('no-store');
  const uploadChat = await request.post('/api/media',{headers:{...memberHeaders,'Content-Type':'application/octet-stream'},data:Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF')});
  expect(uploadChat.status()).toBe(201);
  const chatAsset = (await uploadChat.json()).id;
  expect((await request.post(`/api/conversations/${clubChat}/messages`,{headers:memberHeaders,data:{kind:'attachment',assetId:chatAsset}})).status()).toBe(201);
  expect((await request.get(`/api/media/${chatAsset}`,{headers:headHeaders})).status()).toBe(403);
  expect((await request.post(membership,{headers,data:{userId:member.user.id,decision:'revoke',reason}})).status()).toBe(200);
  expect((await request.get(`/api/conversations/${clubChat}/messages`,{headers:memberHeaders})).status()).toBe(403);
  expect((await request.get(`/api/media/${chatAsset}`,{headers:memberHeaders})).status()).toBe(403);
  expect((await request.put(`/api/posts/${postId}/vote`,{headers:memberHeaders,data:{value:1}})).status()).toBe(403);
  expect((await request.post(`/api/posts/${postId}/comments`,{headers:memberHeaders,data:{body:'Former members can still comment'}})).status()).toBe(201);
  expect((await request.get(`/api/tech-hub/${postId}`,{headers:memberHeaders})).status()).toBe(200);
  expect((await request.get(`/api/media/${asset}`,{headers:memberHeaders})).status()).toBe(200);
  const createdCommunity = await request.post('/api/admin/communities',{headers,data:{slug:`stabilize-${suffix}`,name:'Stabilization fixture',type:'custom',reason}});
  expect(createdCommunity.status()).toBe(201);
  const communityId = (await createdCommunity.json()).id;
  expect((await request.patch(`/api/admin/communities/${communityId}`,{headers,data:{description:'Edited fixture',reason}})).status()).toBe(200);
  const report = await request.post('/api/communities/tech-hub/report',{headers:headHeaders,data:{reason}});
  expect(report.status()).toBe(202);
  const reportable = await request.post('/api/posts',{headers:headHeaders,data:{body:`Report fixture ${suffix}`}});
  expect(reportable.status()).toBe(201);
  const target = (await reportable.json()).id;
  expect((await request.post(`/api/posts/${target}/report`,{headers:memberHeaders,data:{reason}})).status()).toBe(202);
  const reports = await request.get('/api/admin/reports?source=post',{headers});
  const entry = (await reports.json()).items.find((row:{targetId:string})=>row.targetId===target);
  expect(Boolean(entry)).toBe(true);
  expect((await request.post(`/api/admin/reports/post/${entry.id}/decision`,{headers,data:{decision:'dismiss',reason}})).status()).toBe(200);
  const room = await request.post('/api/rooms',{headers:headHeaders,data:{gameId:'slither',visibility:'private',map:'Arena 1',mode:'ffa',maxPlayers:2}});
  expect(room.status()).toBe(200);
  const roomCode = (await room.json()).code;
  expect((await request.post(`/api/rooms/${roomCode}/join`,{headers:memberHeaders,data:{}})).status()).toBe(200);
  expect((await request.post(`/api/admin/rooms/${roomCode}/close`,{headers,data:{confirm:'CLOSE',reason}})).status()).toBe(200);
  expect((await request.get(`/api/rooms/code/${roomCode}`,{headers:memberHeaders})).status()).toBe(404);
  expect((await request.get('/api/admin/leaderboards',{headers})).status()).toBe(200);
  const tournament = await request.post('/api/admin/tournaments',{headers,data:{title:`Stabilization fixture ${suffix}`,gameId:'chess',
    startsAt:new Date(Date.now()+86400000).toISOString(),rules:{maxEntrants:8,format:'single_elimination'},reason}});
  expect(tournament.status()).toBe(201);
  const tournamentId = (await tournament.json()).id;
  const upcoming=await request.get('/api/tournaments?upcoming=true',{headers:headHeaders});
  expect((await upcoming.json()).items).toContainEqual(expect.objectContaining({id:tournamentId}));
  expect((await request.patch(`/api/admin/tournaments/${tournamentId}`,{headers,data:{status:'cancelled',confirm:'UPDATE',reason}})).status()).toBe(200);
  expect((await request.patch('/api/admin/settings/announcement',{headers,data:{value:'Campus hours have changed.',reason}})).status()).toBe(200);
  const campus=await request.get('/api/campus/highlights',{headers:headHeaders});
  expect((await campus.json()).announcement).toBe('Campus hours have changed.');
  expect((await request.patch('/api/admin/settings/announcement',{headers,data:{value:'',reason}})).status()).toBe(200);
  const audit = await request.get('/api/admin/audit',{headers});
  expect((await audit.json()).items).toContainEqual(expect.objectContaining({action:'tournament_update',targetId:tournamentId}));
  const restriction=`/api/admin/users/${member.user.id}/action`;
  const suspend={action:'suspend',hours:1,confirm:'SUSPEND',reason};
  expect((await request.post(restriction,{headers,data:suspend})).status()).toBe(200);
  expect((await request.get('/api/tech-hub',{headers:memberHeaders})).status()).toBe(401);
  expect((await request.get('/api/admin/appeals',{headers:headHeaders})).status()).toBe(403);
  const phoneAppeal=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const statement='I would like Guild Master to review the account restriction.';
  let appealId:string;
  try{
    const mobile=await phoneAppeal.newPage();
    await mobile.goto('/');
    await mobile.getByLabel('College email').fill(student);
    await mobile.getByLabel('Password',{exact:true}).fill(`Fixture-${suffix}-Password`);
    await mobile.getByRole('button',{name:'Log in',exact:true}).last().tap();
    const send=mobile.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/appeals/request');
    await mobile.getByRole('button',{name:'Send appeal code'}).tap();
    expect((await send).status()).toBe(200);
    const email=await request.get(`${mailbox}/view/latest.txt?query=${encodeURIComponent(`to:${student}`)}`);
    const content=await email.text();
    expect(content.includes('moderation appeal')).toBe(true);
    const appealCode=content.match(/\b\d{6}\b/)?.[0];
    expect(Boolean(appealCode)).toBe(true);
    await mobile.getByLabel('Six-digit code').fill(appealCode!);
    await mobile.getByLabel('Why should Guild Master reconsider the restriction?').fill(statement);
    const submission=mobile.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/appeals');
    await mobile.getByRole('button',{name:'Submit appeal'}).tap();
    const submitted=await submission;
    expect(submitted.status()).toBe(201);
    appealId=(await submitted.json()).id;
    await expect(mobile.getByText('Appeal submitted.',{exact:false})).toBeVisible();
    const replay=await request.post('/api/auth/appeals',{data:{email:student,code:appealCode,statement}});
    expect(replay.status()).toBe(400);
  }finally{await phoneAppeal.close();}
  const decisionPath=`/api/admin/appeals/${appealId!}/decision`;
  const decision={decision:'lifted',confirm:'DECIDE',reason};
  expect((await request.post(decisionPath,{headers:headHeaders,data:decision})).status()).toBe(403);
  if((page.viewportSize()?.width??1280)<800)await page.getByRole('button',{name:'Open menu'}).click();
  await page.getByRole('button',{name:'Appeals',exact:true}).click();
  await expect(page.getByText(statement)).toBeVisible();
  const restored=await request.post(decisionPath,{headers,data:decision});
  expect(restored.status()).toBe(200);
  expect((await restored.json()).restrictionLifted).toBe(true);
  expect((await request.post(decisionPath,{headers,data:decision})).status()).toBe(409);
  expect((await request.post('/api/auth/login',{data:{email:student,password:`Fixture-${suffix}-Password`}})).status()).toBe(200);
  expect((await request.get('/api/tech-hub',{headers:memberHeaders})).status()).toBe(401);
});

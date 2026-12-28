import { expect, test } from '@playwright/test';

const password = process.env.TEST_GUILD_MASTER_PASSWORD;
test.skip(!password, 'Requires the isolated Mailpit stack and its Guild Master password');
test.use({trace:'off',screenshot:'off',video:'off'});

test('Guild Master signs in and loads each dashboard section against PostgreSQL', async ({ page, request }) => {
  const mailbox = process.env.TEST_MAILPIT_BASE ?? 'http://localhost:18025';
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
    ['Students','users'],['Reports','reports'],['Communities','communities'],['Games','games'],
    ['Rooms','rooms'],['Matches & rankings','matches'],['Tournaments','tournaments'],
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
  const topic = `Private Tech Club fixture ${suffix}`;
  const post = await request.post('/api/tech-hub',{headers:memberHeaders,data:{body:topic,category:'software',format:'discussion'}});
  expect(post.status()).toBe(201);
  const postId = (await post.json()).id;
  expect((await request.get(`/api/tech-hub/${postId}`,{headers:headHeaders})).status()).toBe(404);
  const search = await request.get('/api/posts',{headers:headHeaders,params:{q:topic}});
  expect(JSON.stringify(await search.json())).not.toContain(topic);
  expect((await request.post('/api/communities/tech-hub/invite',{headers:memberHeaders,data:{userId:head.user.id}})).status()).toBe(403);
  const upload = await request.post('/api/media',{headers:{...memberHeaders,'Content-Type':'application/octet-stream'},data:Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF')});
  expect(upload.status()).toBe(201);
  const asset = (await upload.json()).id;
  const attached = await request.post('/api/posts',{headers:memberHeaders,data:{body:'Private Club attachment',communitySlug:'tech-hub',attachmentIds:[asset]}});
  expect(attached.status()).toBe(201);
  expect((await request.get(`/api/media/${asset}`,{headers:headHeaders})).status()).toBe(403);
  const download = await request.get(`/api/media/${asset}`,{headers:memberHeaders});
  expect(download.status()).toBe(200);
  expect(download.headers()['cache-control']).toContain('no-store');
  expect((await request.post(membership,{headers,data:{userId:member.user.id,decision:'revoke',reason}})).status()).toBe(200);
  expect((await request.get(`/api/tech-hub/${postId}`,{headers:memberHeaders})).status()).toBe(404);
  expect((await request.get(`/api/media/${asset}`,{headers:memberHeaders})).status()).toBe(403);
  const createdCommunity = await request.post('/api/admin/communities',{headers,data:{slug:`stabilize-${suffix}`,name:'Stabilization fixture',type:'custom',reason}});
  expect(createdCommunity.status()).toBe(201);
  const communityId = (await createdCommunity.json()).id;
  expect((await request.patch(`/api/admin/communities/${communityId}`,{headers,data:{description:'Edited fixture',reason}})).status()).toBe(200);
  const report = await request.post('/api/communities/tech-hub/report',{headers:headHeaders,data:{reason}});
  expect(report.status()).toBe(404);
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
  expect((await request.patch(`/api/admin/tournaments/${tournamentId}`,{headers,data:{status:'cancelled',confirm:'UPDATE',reason}})).status()).toBe(200);
  expect((await request.patch('/api/admin/settings/announcement',{headers,data:{value:'',reason}})).status()).toBe(200);
  const audit = await request.get('/api/admin/audit',{headers});
  expect((await audit.json()).items).toContainEqual(expect.objectContaining({action:'tournament_update',targetId:tournamentId}));
});

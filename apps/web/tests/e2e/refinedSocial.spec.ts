import {expect,test} from '@playwright/test';
test.use({trace:'off',screenshot:'off',video:'off'});

test('groups show pictures, notify new members and persist quoted replies',async({page,browser,request,baseURL})=>{
  const login=async(key:string)=>{
    const response=await request.post('/api/auth/login',{data:{email:process.env[`TEST_DISCOVERY_EMAIL_${key}`],password:process.env.TEST_DISCOVERY_PASSWORD}});
    expect(response.status()).toBe(200);return response.json();
  };
  const [host,guest]=await Promise.all([login('A'),login('B')]);
  const phone=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
    const mobile=await phone.newPage();
    await mobile.addInitScript(token=>localStorage.setItem('campus_session_token',token),guest.token);
    await mobile.goto('/personal');
    await expect(mobile.getByRole('heading',{name:'Messages'})).toBeVisible();
    await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),host.token);
    await page.goto('/personal');
    const heading=page.getByRole('heading',{name:'Messages'});
    await expect(heading).toBeVisible();
    expect(await heading.evaluate(element=>element.getBoundingClientRect().top>=document.querySelector('.topbar')!.getBoundingClientRect().bottom)).toBe(true);
    await page.getByRole('button',{name:'Create group'}).click();
    const form=page.getByRole('dialog',{name:'New group'});
    await form.getByLabel('Group name').fill('Guild volunteers');
    await form.getByLabel('Group picture').setInputFiles({name:'group.png',mimeType:'image/png',buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+r5b8AAAAASUVORK5CYII=','base64')});
    await form.getByLabel('Find group members').fill(guest.user.visibleName);
    await form.getByRole('button',{name:guest.user.visibleName,exact:true}).click();
    await form.getByRole('button',{name:'Create group',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Guild volunteers'})).toBeVisible();
    await expect(page.locator('.messages-head .messages-avatar img')).toBeVisible();
    await mobile.getByRole('button',{name:/Notifications.*unread/}).tap();
    await mobile.getByRole('button',{name:/You were added to a group conversation/}).first().tap();
    await expect(mobile.getByRole('heading',{name:'Guild volunteers'})).toBeVisible();
    await expect(mobile.getByRole('heading',{name:'Conversations'})).toBeHidden();
    await page.getByLabel('Write a message').fill('Bring the volunteer list.');
    await page.getByRole('button',{name:'Send',exact:true}).click();
    await mobile.locator('.message-bubble').filter({hasText:'Bring the volunteer list.'}).getByRole('button',{name:'Reply',exact:true}).tap();
    await mobile.getByLabel('Write a message').fill('I have a printed copy.');
    await mobile.getByRole('button',{name:'Send',exact:true}).tap();
    await expect(page.locator('.message-bubble').filter({hasText:'I have a printed copy.'}).locator('blockquote')).toHaveText('Bring the volunteer list.');
    await mobile.reload();
    await expect(mobile.locator('.messages-history').getByText('I have a printed copy.',{exact:true})).toBeVisible();
    await mobile.getByRole('button',{name:'Back to conversations'}).tap();
    await expect(mobile.getByRole('heading',{name:'Conversations'})).toBeVisible();
  }finally{await phone.close();}
});

test('tablet leaderboard tabs send only the filters for the selected ranking',async({page,request})=>{
  await page.setViewportSize({width:820,height:1024});
  const response=await request.post('/api/auth/login',{data:{email:process.env.TEST_PROFILE_EMAIL,password:process.env.TEST_PROFILE_PASSWORD}});
  expect(response.status()).toBe(200);
  await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),(await response.json()).token);
  await page.goto('/leaderboards');
  const monthly=page.waitForResponse(r=>new URL(r.url()).searchParams.get('period')==='monthly');
  await page.getByRole('button',{name:'Monthly',exact:true}).click();
  expect((await monthly).status()).toBe(200);
  const chess=page.waitForResponse(r=>new URL(r.url()).searchParams.get('game')==='chess');
  await page.getByRole('button',{name:'Chess',exact:true}).click();
  const game=await chess;
  expect(game.status()).toBe(200);expect(new URL(game.url()).searchParams.has('scope')).toBe(false);
  await page.getByRole('button',{name:'Academic',exact:true}).click();
  await expect(page.getByRole('button',{name:'Monthly',exact:true})).toHaveCount(0);
  const scope=page.getByRole('group',{name:'Academic scope'});
  await expect(scope.getByRole('button')).toHaveText(['Campus-wide','Branch']);
  await expect(page.getByRole('group',{name:'Semester',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Branch',exact:true}).click();
  const branch=page.waitForResponse(r=>new URL(r.url()).searchParams.get('branch')==='CE');
  await page.getByRole('button',{name:'CE',exact:true}).click();
  const filtered=await branch;
  expect(filtered.status()).toBe(200);
  expect(new URL(filtered.url()).search).toBe('?branch=CE');
  const campus=page.waitForResponse(r=>{
    const url=new URL(r.url());
    return url.pathname==='/api/leaderboards/academic'&&!url.search;
  });
  await scope.getByRole('button',{name:'Campus-wide',exact:true}).click();
  expect((await campus).status()).toBe(200);
  await expect(page.getByRole('group',{name:'Branch',exact:true})).toHaveCount(0);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
});

import { expect, test } from '@playwright/test';

test.skip(!process.env.TEST_PROFILE_EMAIL || !process.env.TEST_SECOND_EMAIL,'Requires isolated verified student fixtures');
test.use({trace:'off',screenshot:'off',video:'off'});

test('verified desktop host and mobile invitee register for a private Guild tournament',async({page,browser,baseURL,request},info)=>{
  test.skip(info.project.name!=='desktop','This scenario opens both viewport sizes');
  page.setDefaultTimeout(12000);
  const login=async(key:string)=>{
    const result=await request.post('/api/auth/login',{data:{email:process.env[`TEST_${key}_EMAIL`],password:process.env[`TEST_${key}_PASSWORD`]}});
    expect(result.status()).toBe(200);
    return result.json();
  };
  const [host,guest]=await Promise.all([login('PROFILE'),login('SECOND')]);
  const friend=await request.post('/api/friends/requests',{headers:{Authorization:'Bearer '+host.token},data:{userId:guest.user.id}});
  expect(friend.status()).toBe(201);
  const acceptance=await request.post(`/api/friends/requests/${(await friend.json()).id}/accept`,{headers:{Authorization:'Bearer '+guest.token}});
  expect(acceptance.ok()).toBe(true);
  const mobile=await browser.newContext({baseURL,viewport:{width:390,height:720},hasTouch:true,isMobile:true});
  try {
    const phone=await mobile.newPage();
    await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),host.token);
    await phone.addInitScript(token=>localStorage.setItem('campus_session_token',token),guest.token);
    await page.goto('/gaming');
    await page.getByRole('button',{name:'Tournaments',exact:true}).click();
    const panel=page.getByRole('dialog',{name:'Tournaments'});
    await panel.getByRole('button',{name:'Organize tournament'}).click();
    await panel.getByLabel('Title').fill('Guild private test');
    await panel.getByRole('combobox',{name:'Game',exact:true}).selectOption('chess');
    const start=new Date(Date.now()+3600000);
    await panel.getByLabel('Starts at').fill(new Date(start.getTime()-start.getTimezoneOffset()*60000).toISOString().slice(0,16));
    await panel.getByRole('listbox',{name:'Invite friends',exact:true}).selectOption(guest.user.id);
    const create=page.waitForResponse(r=>r.request().method()==='POST'&&new URL(r.url()).pathname==='/api/tournaments');
    await panel.getByRole('button',{name:'Open registration'}).click();
    const created=await create;
    expect(created.status()).toBe(201);
    const id=(await created.json()).id;
    await expect(panel.getByRole('heading',{name:'Guild private test'})).toBeVisible();
    await phone.goto('/gaming?tournament='+id);
    const invite=phone.getByRole('dialog',{name:'Tournaments'});
    await expect(invite.getByRole('heading',{name:'Guild private test'})).toBeVisible();
    await invite.getByRole('button',{name:'Register',exact:true}).tap();
    await expect(invite.getByText('You are registered.')).toBeVisible();
    await expect(invite.getByText('1 registered player')).toBeVisible();
  }finally{await mobile.close();}
});

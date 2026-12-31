import { expect, test } from '@playwright/test';

test.skip(!process.env.TEST_PROFILE_EMAIL || !process.env.TEST_SECOND_EMAIL,'Requires isolated verified student fixtures');
test.use({trace:'off',screenshot:'off',video:'off'});

test('an authenticated desktop and mobile Chess match decides a tournament final', async({page,browser,baseURL,request},info)=>{
  test.skip(info.project.name!=='desktop','This scenario uses both viewport sizes');
  test.setTimeout(75000);
  const login=async(key:string)=>{
    const result=await request.post('/api/auth/login',{data:{email:process.env[`TEST_${key}_EMAIL`],password:process.env[`TEST_${key}_PASSWORD`]}});
    expect(result.status()).toBe(200);
    return result.json();
  };
  const [host,guest]=await Promise.all([login('PROFILE'),login('SECOND')]);
  const header=(token:string)=>({Authorization:'Bearer '+token});
  const send=(path:string,token:string,data:unknown={})=>request.post(`/api${path}`,{headers:header(token),data});
  const cutoff=Date.now()+8000;
  const created=await send('/tournaments',host.token,{
    title:'Guild tournament final',gameId:'chess',scope:'private',
    startsAt:new Date(Date.now()+65000).toISOString(),registrationDeadline:new Date(cutoff).toISOString(),
    inviteeIds:[guest.user.id],rules:{format:'single_elimination',maxEntrants:2},
  });
  expect(created.status()).toBe(201);
  const id=(await created.json()).id, event=`/tournaments/${id}`;
  await Promise.all([host,guest].map(async participant=>expect((await send(event+'/join',participant.token)).status()).toBe(200)));
  const mobile=await browser.newContext({baseURL,viewport:{width:390,height:720},isMobile:true,hasTouch:true});
  try {
    const phone=await mobile.newPage();
    await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),host.token);
    await phone.addInitScript(token=>localStorage.setItem('campus_session_token',token),guest.token);
    await expect.poll(async()=>{
      if(Date.now()<cutoff)return 409;
      return (await send(event+'/bracket',host.token)).status();
    },{timeout:13000}).toBe(200);
    await Promise.all([page.goto('/gaming?tournament='+id),phone.goto('/gaming?tournament='+id)]);
    const dialog=page.getByRole('dialog',{name:'Tournaments'});
    const mobileDialog=phone.getByRole('dialog',{name:'Tournaments'});
    await expect(dialog.getByRole('heading',{name:'Single-elimination bracket'})).toBeVisible();
    await dialog.getByRole('button',{name:'Open match room'}).click();
    const ready=(target:typeof page)=>target.getByRole('dialog',{name:'Ready Room'});
    await expect(ready(page)).toBeVisible();
    await mobileDialog.getByRole('button',{name:'Join match room'}).tap();
    await ready(phone).getByRole('button',{name:"I'm ready"}).tap();
    await ready(page).getByRole('button',{name:'Start match',exact:true}).click();
    await expect(page.getByRole('grid',{name:'Chess board'})).toBeVisible();
    await expect(phone.getByRole('grid',{name:'Chess board'})).toBeVisible();
    await page.getByRole('button',{name:'Resign',exact:true}).click();
    await page.getByRole('dialog',{name:'Confirm resignation'}).getByRole('button',{name:'Confirm resignation'}).click();
    await expect(phone.getByRole('dialog',{name:'Match result'})).toContainText('Resignation');
    await expect.poll(async()=>{
      const details=await request.get('/api'+event,{headers:header(guest.token)});
      return (await details.json()).status;
    }).toBe('completed');
    await phone.goto('/gaming?tournament='+id);
    await expect(mobileDialog.getByRole('heading',{name:'Final standings'})).toBeVisible();
    await expect(mobileDialog.locator('li[value="1"]')).toContainText(guest.user.visibleName);
  } finally { await mobile.close(); }
});

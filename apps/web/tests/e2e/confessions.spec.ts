import {test,expect} from '@playwright/test';
test.use({trace:'off',screenshot:'off',video:'off'});

test('a different verified student can change and remove an anonymous confession vote',async({page,request,browser,baseURL})=>{
  const login=async(key:string)=>{
    const response=await request.post('/api/auth/login',{data:{email:process.env[`TEST_${key}_EMAIL`],password:process.env[`TEST_${key}_PASSWORD`]}});
    expect(response.status()).toBe(200);return response.json();
  };
  const [author,voter]=await Promise.all([login('PROFILE'),login('SECOND')]);
  await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),author.token);
  await page.goto('/confessions');
  const body=`A new campus confession ${Date.now()}`;
  await page.getByLabel('Share a confession').fill(body);
  const created=page.waitForResponse(response=>response.request().method()==='POST'&&new URL(response.url()).pathname==='/api/confessions');
  await page.getByRole('button',{name:'Share a confession'}).click();
  const post=await (await created).json();
  const card=page.getByRole('article').filter({hasText:body});
  await expect(card.getByRole('button',{name:/Upvote confession/})).toBeDisabled();
  const own=await request.put(`/api/posts/${post.id}/vote`,{headers:{Authorization:`Bearer ${author.token}`},data:{value:1}});
  expect(own.status()).toBe(403);
  expect((await own.json()).error.code).toBe('SELF_VOTE');
  const phone=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
    const viewer=await phone.newPage();
    await viewer.addInitScript(token=>localStorage.setItem('campus_session_token',token),voter.token);
    await viewer.goto('/confessions');
    const other=viewer.getByRole('article').filter({hasText:body});
    const up=other.getByRole('button',{name:/Upvote confession/});
    const down=other.getByRole('button',{name:/Downvote confession/});
    const cast=async(button:typeof up)=>{
      const changed=viewer.waitForResponse(response=>response.request().method()==='PUT'&&new URL(response.url()).pathname===`/api/posts/${post.id}/vote`);
      await button.tap();
      const response=await changed;expect(response.status()).toBe(200);
      const result=await response.json();expect(result.authorId).toBeNull();return result;
    };
    expect((await cast(up)).score).toBe(1);
    await viewer.reload();
    await expect(up).toHaveAttribute('aria-pressed','true');
    expect((await cast(down)).score).toBe(-1);
    expect((await cast(down)).score).toBe(0);
    expect((await cast(up)).score).toBe(1);
    await other.getByRole('button',{name:/thoughts/}).tap();
    await other.getByLabel('Anonymous thought').fill('An anonymous response');
    await other.getByRole('button',{name:'Comment',exact:true}).tap();
    await expect(other.getByText('An anonymous response')).toBeVisible();
    await other.getByRole('button',{name:'Report',exact:true}).tap();
    const report=viewer.getByRole('dialog',{name:'Report confession'});
    await expect(report).toBeVisible();
    await report.getByLabel('Reason').fill('Please review this fixture.');
    await report.getByRole('button',{name:'Submit report',exact:true}).tap();
    await expect(viewer.getByText('Report submitted for review.')).toBeVisible();
    await viewer.goto('/feed');
    await expect(viewer.locator('.confession-feature').filter({hasText:body})).toBeVisible();
  }finally{await phone.close();}
});

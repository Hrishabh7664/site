import { expect, test } from '@playwright/test';

test.skip(!process.env.TEST_PROFILE_EMAIL || !process.env.TEST_SECOND_EMAIL,'Requires isolated verified student fixtures');
test.use({trace:'off',screenshot:'off',video:'off'});

test('a verified student accepts a helpful answer and sees the resulting community points',async({page,browser,baseURL,request},info)=>{
  test.skip(info.project.name!=='desktop','This scenario uses separate desktop and phone layouts');
  const login=async(key:string)=>{
    const response=await request.post('/api/auth/login',{data:{email:process.env[`TEST_${key}_EMAIL`],password:process.env[`TEST_${key}_PASSWORD`]}});
    expect(response.status()).toBe(200);
    return response.json();
  };
  const [author,helper]=await Promise.all([login('PROFILE'),login('SECOND')]);
  const token=(account:typeof author)=>({Authorization:'Bearer '+account.token});
  const title='What should students bring to the accessibility meetup?';
  const post=await request.post('/api/posts',{headers:token(author),data:{body:title,kind:'question',anonymous:false}});
  expect(post.status()).toBe(201);
  const id=(await post.json()).id;
  const reply=await request.post(`/api/posts/${id}/comments`,{headers:token(helper),data:{body:'Bring headphones for the screen reader practice.'}});
  expect(reply.status()).toBe(201);
  const phone=await browser.newContext({baseURL,viewport:{width:390,height:720},isMobile:true,hasTouch:true});
  try{
    await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),author.token);
    await page.goto('/feed');
    const article=page.getByRole('article').filter({hasText:title});
    await expect(article.getByRole('button',{name:'Upvote',exact:true})).toBeDisabled();
    await article.getByRole('button',{name:'1 comments'}).click();
    await article.getByRole('button',{name:'Accept answer',exact:true}).click();
    await expect(article.getByText('Accepted answer',{exact:true})).toBeVisible();
    const mobile=await phone.newPage();
    await mobile.addInitScript(token=>localStorage.setItem('campus_session_token',token),helper.token);
    await mobile.goto('/leaderboards');
    await expect(mobile.getByRole('button',{name:'Community rankings'})).toHaveCount(0);
    const score=await mobile.request.get('/api/leaderboards/community',{headers:token(helper)});
    expect(score.status()).toBe(200);
    expect((await score.json()).items).toContainEqual(expect.objectContaining({visibleName:helper.user.visibleName,points:5}));
  }finally{await phone.close();}
});

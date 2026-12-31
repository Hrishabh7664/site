import {expect,test} from '@playwright/test';

test.skip(!process.env.TEST_PROFILE_EMAIL||!process.env.TEST_SECOND_EMAIL,'Requires isolated verified student fixtures');
test.use({trace:'off',screenshot:'off',video:'off'});

test('campus highlights list real discussions and respect community privacy on desktop and mobile',async({page,browser,baseURL,request})=>{
  const login=async(key:string)=>{
    const response=await request.post('/api/auth/login',{data:{email:process.env[`TEST_${key}_EMAIL`],password:process.env[`TEST_${key}_PASSWORD`]}});
    expect(response.status()).toBe(200);
    return response.json();
  };
  const [host,viewer]=await Promise.all([login('PROFILE'),login('SECOND')]);
  const headers={Authorization:`Bearer ${host.token}`};
  const title=`Campus calendar discussion ${Date.now()}`;
  const publicPost=await request.post('/api/posts',{headers,data:{body:title,communitySlug:'campus'}});
  expect(publicPost.status()).toBe(201);
  const publicId=(await publicPost.json()).id;
  const comment=await request.post(`/api/posts/${publicId}/comments`,{headers:{Authorization:`Bearer ${viewer.token}`},data:{body:'I can help with the campus calendar.'}});
  expect(comment.status()).toBe(201);
  const privateName=`Private highlights fixture ${Date.now()}`;
  const privateGroup=await request.post('/api/communities',{headers,data:{name:privateName,type:'custom',visibility:'private'}});
  expect(privateGroup.status()).toBe(201);
  const privateSlug=(await privateGroup.json()).slug;
  expect((await request.post('/api/posts',{headers,data:{body:'Private group planning',communitySlug:privateSlug}})).status()).toBe(201);
  const confession='Our classmates made campus feel like home today.';
  expect((await request.post('/api/confessions',{headers,data:{body:confession,category:'gratitude'}})).status()).toBe(201);
  expect((await request.get('/api/campus/highlights')).status()).toBe(401);
  const phone=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
    await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),viewer.token);
    await page.goto('/feed');
    const campus=page.getByRole('complementary',{name:'Campus today'});
    await expect(page.locator('.confession-feature')).toContainText(confession);
    if (await campus.locator('details').evaluate(details => !(details as HTMLDetailsElement).open)) {
      await campus.locator('summary').click();
    }
    await expect(campus.getByText(title,{exact:true})).toBeVisible();
    await expect(campus.getByText(privateName,{exact:true})).toHaveCount(0);
    await expect(campus.getByText('Private group planning',{exact:true})).toHaveCount(0);
    await campus.getByRole('button',{name:'View trending discussions'}).click();
    await expect(page.getByRole('article').filter({hasText:title})).toBeVisible();

    const mobile=await phone.newPage();
    await mobile.addInitScript(token=>localStorage.setItem('campus_session_token',token),host.token);
    await mobile.goto('/feed');
    await expect(mobile.locator('.confession-feature')).toContainText(confession);
    const personalCampus=mobile.getByRole('complementary',{name:'Campus today'});
    await personalCampus.locator('summary').tap();
    await expect(personalCampus.getByRole('link',{name:privateName})).toBeVisible();
    await expect(personalCampus.getByText(title,{exact:true})).toBeVisible();
  }finally{await phone.close();}
});

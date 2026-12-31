import { expect, test } from '@playwright/test';

test('verified visitors can discuss projects while members can publish and open the club chat', async ({page,request,browser,baseURL})=>{
  const memberEmail=process.env.TEST_TECH_EMAIL_A;
  const visitorEmail=process.env.TEST_TECH_EMAIL_MOBILE;
  const password=process.env.TEST_TECH_PASSWORD;
  test.skip(!memberEmail||!visitorEmail||!password,'Requires verified member and visitor accounts');
  const memberLogin=await request.post('/api/auth/login',{data:{email:memberEmail,password}});
  const visitorLogin=await request.post('/api/auth/login',{data:{email:visitorEmail,password}});
  expect(memberLogin.status()).toBe(200);
  expect(visitorLogin.status()).toBe(200);
  await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),(await memberLogin.json()).token);
  await page.goto('/tech-club');
  await expect(page.getByRole('link',{name:'Open club chat'})).toBeVisible();
  const projectTitle=`Browser project ${Date.now()}`;
  await page.getByLabel('Tech Hub post').fill(projectTitle);
  await page.getByLabel('Tech Hub format',{exact:true}).selectOption('project');
  await page.getByLabel('GitHub repository URL').fill('https://github.com/example/campus-project');
  await page.getByRole('button',{name:'Publish'}).click();
  const project=page.locator('.tech-item').filter({hasText:projectTitle});
  await expect(project.getByRole('link',{name:'View GitHub repository'})).toBeVisible();
  const context=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
    const visitor=await context.newPage();
    await visitor.addInitScript(token=>localStorage.setItem('campus_session_token',token),(await visitorLogin.json()).token);
    await visitor.goto('/tech-club');
    const shown=visitor.locator('.tech-item').filter({hasText:projectTitle});
    await expect(shown).toBeVisible();
    await expect(visitor.getByLabel('Tech Hub post')).toHaveCount(0);
    await expect(visitor.getByRole('link',{name:'Open club chat'})).toHaveCount(0);
    await shown.getByRole('button',{name:'Downvote'}).tap();
    await expect(shown.getByRole('button',{name:'Upvote'})).toHaveText(/-1/);
    await shown.getByRole('button',{name:/comments/}).tap();
    await shown.getByLabel('Tech Hub comment').fill('Building together');
    await shown.getByRole('button',{name:'Comment',exact:true}).tap();
    await expect(shown).toContainText('Building together');
  }finally{await context.close();}
  page.once('dialog',dialog=>void dialog.accept());
  await project.getByRole('button',{name:'Remove'}).click();
  await expect(project).toHaveCount(0);
});

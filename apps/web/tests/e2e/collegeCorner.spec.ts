import {test,expect} from '@playwright/test';

test('verified students publish and discuss a College Corner post',async({page,request})=>{
  const mobile=test.info().project.name.includes('mobile');
  const email=mobile?process.env.TEST_SECOND_EMAIL:process.env.TEST_PROFILE_EMAIL;
  const password=mobile?process.env.TEST_SECOND_PASSWORD:process.env.TEST_PROFILE_PASSWORD;
  if(!email||!password)throw Error('College Corner browser fixtures missing');
  const login=await request.post('http://localhost:8080/api/auth/login',{data:{email,password}});expect(login.status()).toBe(200);
  const session=await login.json();
  await page.addInitScript(value=>localStorage.setItem('campus_session_token',value),session.token);
  await page.goto('http://localhost:8080/college-corner');
  const body=`Campus event ${Date.now()}`;
  await page.getByLabel('Write a discussion').fill(body);
  await page.getByLabel('Discussion category').selectOption('event');
  await page.getByLabel('Post anonymously').check();
  await page.getByRole('button',{name:'Publish discussion'}).click();
  let card=page.locator('.notice-card').filter({hasText:body});await expect(card).toBeVisible();
  await expect(card).toContainText('Anonymous');await expect(card).toContainText('Events');
  await card.getByRole('button',{name:/Upvote discussion/}).click();
  await card.getByRole('button',{name:/replies/}).click();
  await card.getByLabel('Add a comment').fill('I will be there.');
  await card.getByRole('button',{name:'Comment'}).click();await expect(card).toContainText('I will be there.');
  await page.reload();card=page.locator('.notice-card').filter({hasText:body});await card.getByRole('button',{name:/replies/}).click();await expect(card).toContainText('I will be there.');
});

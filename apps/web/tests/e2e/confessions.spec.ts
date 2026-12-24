import { test, expect } from '@playwright/test';

test('anonymous confession can be published, discussed, voted and shown on the feed',async({page,request})=>{
  const mobile=test.info().project.name.includes('mobile');
  const email=mobile?process.env.TEST_SECOND_EMAIL:process.env.TEST_PROFILE_EMAIL;
  const password=mobile?process.env.TEST_SECOND_PASSWORD:process.env.TEST_PROFILE_PASSWORD;
  if(!email||!password)throw Error('Confession browser test account missing');
  const response=await request.post('http://localhost:8080/api/auth/login',{data:{email,password}});expect(response.status()).toBe(200);
  const {token}=await response.json();
  await page.addInitScript(value=>localStorage.setItem('campus_session_token',value),token);
  await page.goto('http://localhost:8080/confessions');
  const body=`Browser confession ${Date.now()}`;
  await page.getByLabel('Share a confession').fill(body);
  await page.getByRole('button',{name:'Share a confession'}).click();
  const card=page.locator('.confession-card').filter({hasText:body});await expect(card).toBeVisible();
  await expect(card).toContainText('anonymous');await expect(card).not.toContainText(email);
  await card.getByRole('button',{name:/Upvote confession/}).click();
  await card.getByRole('button',{name:/thoughts/}).click();
  await card.getByLabel('Anonymous thought').fill('An anonymous response');
  await card.getByRole('button',{name:'Comment'}).click();
  await expect(card).toContainText('An anonymous response');
  await page.goto('http://localhost:8080/feed');
  await expect(page.locator('.confession-feature').filter({hasText:body})).toBeVisible();
});

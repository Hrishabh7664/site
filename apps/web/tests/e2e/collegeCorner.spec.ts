import { test, expect } from '@playwright/test';

test('students raise concerns and representatives post marked official answers',async({page,request,browser})=>{
  const mobile=test.info().project.name.includes('mobile');
  const studentEmail=mobile?process.env.TEST_SECOND_EMAIL:process.env.TEST_PROFILE_EMAIL;
  const studentPassword=mobile?process.env.TEST_SECOND_PASSWORD:process.env.TEST_PROFILE_PASSWORD;
  const repEmail=process.env.TEST_COLLEGE_REP_EMAIL,repPassword=process.env.TEST_COLLEGE_REP_PASSWORD;
  if(!studentEmail||!studentPassword||!repEmail||!repPassword)throw Error('College Corner browser fixtures missing');
  const studentLogin=await request.post('http://localhost:8080/api/auth/login',{data:{email:studentEmail,password:studentPassword}});expect(studentLogin.status()).toBe(200);
  const student=await studentLogin.json();
  await page.addInitScript(value=>localStorage.setItem('campus_session_token',value),student.token);
  await page.goto('http://localhost:8080/college-corner');
  const body=`Browser concern ${Date.now()}`;
  await page.getByLabel('Raise a concern').fill(body);
  await page.getByLabel('Concern type',{exact:true}).selectOption('suggestion');
  await page.getByLabel('Submit anonymously').check();
  await page.getByRole('button',{name:'Raise a concern'}).click();
  let card=page.locator('.notice-card').filter({hasText:body});await expect(card).toBeVisible();await expect(card).toContainText('Anonymous');
  await card.getByRole('button',{name:/Support concern/}).click();
  await card.getByRole('button',{name:/replies/}).click();
  await card.getByLabel('Add a comment').fill('Please consider this idea.');
  await card.getByRole('button',{name:'Comment'}).click();await expect(card).toContainText('Please consider this idea.');
  const repLogin=await request.post('http://localhost:8080/api/auth/login',{data:{email:repEmail,password:repPassword}});expect(repLogin.status()).toBe(200);const rep=await repLogin.json();
  const context=await browser.newContext({viewport:page.viewportSize()??{width:1280,height:800}});const repPage=await context.newPage();
  try{await repPage.addInitScript(value=>localStorage.setItem('campus_session_token',value),rep.token);await repPage.goto('http://localhost:8080/college-corner');
    const repCard=repPage.locator('.notice-card').filter({hasText:body});await expect(repCard).toBeVisible();
    await repCard.locator('.corner-management select').selectOption('under_review');await expect(repCard).toContainText('UNDER REVIEW');
    repPage.once('dialog',dialog=>void dialog.accept('The college will review this suggestion.'));
    await repCard.getByRole('button',{name:'Official response'}).click();await expect(repCard).toContainText('Official college response');
    await expect(repCard).toContainText('The college will review this suggestion.');
  }finally{await context.close();}
  await page.reload();card=page.locator('.notice-card').filter({hasText:body});await expect(card).toContainText('Official college response');
});

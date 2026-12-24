import { test, expect } from '@playwright/test';

test('members share projects and club administrators publish announcements',async({page,request,browser})=>{
  const mobile=test.info().project.name.includes('mobile');
  const studentEmail=mobile?process.env.TEST_TECH_EMAIL_MOBILE:process.env.TEST_TECH_EMAIL_A;
  const adminEmail=process.env.TEST_TECH_ADMIN_EMAIL,password=process.env.TEST_TECH_PASSWORD;
  if(!studentEmail||!adminEmail||!password)throw Error('Tech Hub browser fixtures missing');
  const studentLogin=await request.post('http://localhost:8080/api/auth/login',{data:{email:studentEmail,password}});expect(studentLogin.status()).toBe(200);const student=await studentLogin.json();
  const joined=await request.post('http://localhost:8080/api/communities/tech-hub/join',{headers:{Authorization:`Bearer ${student.token}`},data:{}});expect([201,409]).toContain(joined.status());
  await page.addInitScript(value=>localStorage.setItem('campus_session_token',value),student.token);await page.goto('http://localhost:8080/tech-club');
  await expect(page.getByLabel('Tech Hub post')).toBeVisible();
  const body=`Browser project ${Date.now()}`;
  await page.getByLabel('Tech Hub post').fill(body);
  await page.getByLabel('Tech Hub format',{exact:true}).selectOption('project');
  await page.getByLabel('GitHub repository URL').fill('https://github.com/example/campus-project');
  await page.getByRole('button',{name:'Publish'}).click();
  const project=page.locator('.tech-item').filter({hasText:body});await expect(project).toBeVisible();await expect(project.getByRole('link',{name:'View GitHub repository'})).toBeVisible();
  await project.getByRole('button',{name:/comments/}).click();await project.getByLabel('Tech Hub comment').fill('Building together');await project.getByRole('button',{name:'Comment',exact:true}).click();await expect(project).toContainText('Building together');
  const adminLogin=await request.post('http://localhost:8080/api/auth/login',{data:{email:adminEmail,password}});expect(adminLogin.status()).toBe(200);const admin=await adminLogin.json();
  const context=await browser.newContext({viewport:page.viewportSize()??{width:1280,height:800}});const adminPage=await context.newPage();
  try{await adminPage.addInitScript(value=>localStorage.setItem('campus_session_token',value),admin.token);await adminPage.goto('http://localhost:8080/tech-club');
    await expect(adminPage.getByRole('heading',{name:'Club administration'})).toBeVisible();
    const announcement=`Club announcement ${Date.now()}`;await adminPage.getByLabel('Tech Hub post').fill(announcement);await adminPage.getByLabel('Tech Hub format',{exact:true}).selectOption('announcement');await adminPage.getByRole('button',{name:'Publish'}).click();
    const announced=adminPage.locator('.tech-item').filter({hasText:announcement});await expect(announced).toBeVisible();
    await page.reload();await expect(page.locator('.tech-item').filter({hasText:announcement})).toBeVisible();
    adminPage.once('dialog',dialog=>void dialog.accept());await announced.getByRole('button',{name:'Remove'}).click();
  }finally{await context.close();}
  page.once('dialog',dialog=>void dialog.accept());await project.getByRole('button',{name:'Remove'}).click();
});

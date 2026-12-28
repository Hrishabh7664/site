import {expect,test} from '@playwright/test';

test('administrator login stays separate from student pages',async({page})=>{
  await page.goto('/admin/login');
  await expect(page.getByRole('heading',{name:'Administrator sign-in'})).toBeVisible();
  await expect(page.getByLabel('Email')).toHaveValue('guild3935@gmail.com');
  await expect(page.getByLabel('Password')).toBeVisible();
  await expect(page.getByText('PLATFORM CONTROL')).toHaveCount(0);
  await page.getByRole('button',{name:'First-time email verification'}).click();
  await expect(page.getByLabel('Six-digit email code')).toBeVisible();
  await expect(page.getByLabel('Bootstrap password for a new code')).toBeVisible();
  await expect(page.getByRole('button',{name:'Resend setup code'})).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByRole('heading',{name:'Administrator sign-in'})).toBeVisible();
});

test('dashboard navigation and controls use administrator APIs',async({page})=>{
  await page.addInitScript(()=>localStorage.setItem('campus_session_token','fixture-token'));
  await page.route('**/api/admin/me',route=>route.fulfill({json:{id:'fixture',name:'Guild Master',flair:'Guild Master'}}));
  await page.route('**/api/admin/overview',route=>route.fulfill({json:{students:125,verified:120,totalOnline:8,activeRooms:2,activeMatches:1,posts:174,confessions:10,pendingReports:1,suspended:0,banned:0,communityActivity:[],health:{database:true,redis:true,api:true}}}));
  await page.route('**/api/admin/settings',route=>route.fulfill({json:{items:[{key:'registration_open',value:true}]}}));
  let changed=false;
  await page.route('**/api/admin/settings/registration_open',async route=>{changed=true;expect(route.request().method()).toBe('PATCH');expect(route.request().postDataJSON()).toMatchObject({value:false,reason:'Scheduled enrollment pause'});await route.fulfill({json:{ok:true}});});
  await page.goto('/admin');
  await expect(page.getByText('Registered students')).toBeVisible();
  await expect(page.getByText('125')).toBeVisible();
  if((page.viewportSize()?.width??1000)<800)await page.getByRole('button',{name:'Open menu'}).click();
  await page.getByRole('button',{name:'Platform settings'}).click();
  await expect(page.getByText('registration open')).toBeVisible();
  await page.getByRole('button',{name:'Configure'}).click();
  await page.getByRole('dialog').getByLabel('Value').selectOption('false');
  await page.getByRole('dialog').getByLabel('Documented reason').fill('Scheduled enrollment pause');
  await page.getByRole('button',{name:'Confirm action'}).click();
  await expect.poll(()=>changed).toBe(true);
});

test('verified owner can set a lasting password with an emailed code',async({page})=>{
  await page.route('**/api/admin/auth/password-reset/request',route=>route.fulfill({status:202,json:{ok:true}}));
  let completed=false;
  await page.route('**/api/admin/auth/password-reset/complete',async route=>{
    expect(route.request().postDataJSON()).toMatchObject({email:'guild3935@gmail.com',code:'123456',password:'new-long-test-password'});
    completed=true;await route.fulfill({json:{ok:true}});
  });
  await page.goto('/admin/login');
  await page.getByRole('button',{name:'Set or reset password'}).click();
  await expect(page.getByRole('heading',{name:'Set your password'})).toBeVisible();
  await page.getByLabel('New password (16 characters minimum)').fill('new-long-test-password');
  await page.getByLabel('Six-digit email code').fill('123456');
  await page.getByRole('button',{name:'Save password'}).click();
  await expect.poll(()=>completed).toBe(true);
  await expect(page.getByRole('heading',{name:'Administrator sign-in'})).toBeVisible();
});

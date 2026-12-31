import { test, expect, type APIRequestContext } from '@playwright/test';

const domain=process.env.TEST_COLLEGE_DOMAIN;
if(!domain || !process.env.TEST_MAILPIT_BASE)throw Error('TEST_COLLEGE_DOMAIN is required');
async function account(request:APIRequestContext,label:string){
  const email=`test.browsernotice${Date.now()}${label}_it_2025@${domain}`;
  const created=await request.post('/api/auth/register',{data:{email,password:'Browser-Notice-2026!'}});expect(created.status()).toBe(202);
  const mail=await request.get(`${process.env.TEST_MAILPIT_BASE}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);const code=/\b\d{6}\b/.exec(await mail.text())?.[0];expect(code).toBeTruthy();
  const verified=await request.post('/api/auth/verification/confirm',{data:{email,code}});expect(verified.status()).toBe(200);return await verified.json() as {token:string;user:{id:string}};
}
test('notifications appear, persist, and can be read with preferences',async({page,request})=>{
  const a=await account(request,'a'),b=await account(request,'b');
  await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),b.token);await page.goto('/feed');
  const bell=page.getByRole('button',{name:/Notifications/});await expect(bell).toBeVisible();
  const sent=await request.post('/api/friends/requests',{headers:{Authorization:`Bearer ${a.token}`},data:{userId:b.user.id}});expect(sent.status()).toBe(201);
  await expect(bell).toHaveAttribute('aria-label','Notifications (1 unread)');await bell.click();
  await expect(page.getByText('You have a new friend request.')).toBeVisible();await page.getByRole('button',{name:'Preferences'}).click();
  await expect(page.getByLabel('friend request')).toBeChecked();await page.getByRole('button',{name:'Preferences'}).click();
  await page.getByRole('button',{name:/^You have a new friend request/}).click();
  await expect(page).toHaveURL(new RegExp(`/profile/${a.user.id}$`));
  await expect(page.getByRole('button',{name:'Accept request'})).toBeVisible();
  await expect(bell).toHaveAttribute('aria-label','Notifications');await page.reload();await bell.click();
  await expect(page.getByText('You have a new friend request.')).toBeVisible();await expect(page.locator('.notifications-list .read')).toHaveCount(1);
});

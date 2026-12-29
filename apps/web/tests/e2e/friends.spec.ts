import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

const domain=process.env.TEST_COLLEGE_DOMAIN;
if(!domain || !process.env.TEST_MAILPIT_BASE)throw Error('TEST_COLLEGE_DOMAIN is required');
const reusable=Boolean(process.env.TEST_FRIEND_EMAIL_A&&process.env.TEST_FRIEND_EMAIL_B);
const password=reusable?(process.env.TEST_FRIEND_PASSWORD??'Browser-Friends-2026!'):'Browser-Friends-2026!';

async function register(request:APIRequestContext,label:string){
  if(reusable){const mobile=test.info().project.name.includes('mobile');const email=(mobile?process.env[`TEST_FRIEND_EMAIL_${label}_MOBILE`]:undefined)??process.env[`TEST_FRIEND_EMAIL_${label}`]!;const response=await request.post('/api/auth/login',{data:{email,password}});expect(response.status()).toBe(200);const result=await response.json();return {email,visibleName:result.user.visibleName as string,id:result.user.id as string};}
  const email=`test.friend${Date.now()}${label.toLowerCase()}_it_2025@${domain}`;
  const created=await request.post('/api/auth/register',{data:{email,password}});
  expect(created.status()).toBe(202);
  const message=await request.get(`${process.env.TEST_MAILPIT_BASE}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  expect(message.ok()).toBeTruthy();const code=/\b\d{6}\b/.exec(await message.text())?.[0];expect(code).toBeTruthy();
  const verified=await request.post('/api/auth/verification/confirm',{data:{email,code}});expect(verified.ok()).toBeTruthy();
  const user=(await verified.json()).user as {id:string;visibleName:string};
  return {email,visibleName:user.visibleName,id:user.id};
}
async function login(page:Page,email:string){await page.goto('/');await page.getByLabel('College email').fill(email);await page.getByLabel('Password',{exact:true}).fill(password);await page.getByRole('button',{name:'Log in',exact:true}).last().click();await expect(page).toHaveURL(/\/feed$/);}
async function logout(page:Page){if(page.viewportSize()!.width<=650)await page.getByRole('button',{name:'More',exact:true}).click();await page.getByRole('button',{name:'Sign out'}).last().click();await expect(page).toHaveURL(new URL('/',page.url()).href);}

test('friend request and friends-only profile visibility',async({page,request})=>{
  const a=await register(request,'A'),b=await register(request,'B');
  await login(page,a.email);await page.goto(`/profile/${b.id}`);
  await page.getByRole('button',{name:'Add friend'}).click();await expect(page.getByRole('button',{name:'Cancel request'})).toBeVisible();
  await logout(page);await login(page,b.email);await page.goto('/friends');
  const friends=page.getByRole('region',{name:'Friends',exact:true});
  await expect(friends.getByRole('heading',{name:/Friend requests/})).toBeVisible();
  await friends.getByRole('button',{name:'Accept'}).click();await expect(friends.getByRole('link',{name:new RegExp(a.visibleName)})).toBeVisible();
  await page.goto('/profile/me');await page.getByLabel('Profile privacy').selectOption('friends');await page.getByRole('button',{name:'Save profile'}).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  await logout(page);await login(page,a.email);await page.goto(`/profile/${b.id}`);
  await expect(page.getByRole('heading',{name:b.visibleName})).toBeVisible();
  await page.getByRole('button',{name:'Block',exact:true}).click();
  await expect(page.getByText('Student blocked.')).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'Profile unavailable'})).toBeVisible();
  const token=await page.evaluate(()=>localStorage.getItem('campus_session_token'));
  const headers={Authorization:`Bearer ${token}`};
  expect((await request.delete(`/api/blocks/${b.id}`,{headers})).ok()).toBeTruthy();
});

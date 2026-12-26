import { test, expect, type APIRequestContext, type Page } from '@playwright/test';

const domain=process.env.TEST_COLLEGE_DOMAIN;
if(!domain)throw Error('TEST_COLLEGE_DOMAIN is required');
const reusable=Boolean(process.env.TEST_MESSAGE_EMAIL_A&&process.env.TEST_MESSAGE_EMAIL_B);
const password=reusable?(process.env.TEST_MESSAGE_PASSWORD??'Graph-Test-2026!'):'Browser-Messages-2026!';
async function register(request:APIRequestContext,label:string){const email=`test.chat${Date.now()}${label.toLowerCase()}_it_2025@${domain}`,visibleName=`Chat${label}${Date.now().toString().slice(-5)}`;
  const created=await request.post('http://localhost:8080/api/auth/register',{data:{email,password,name:`Chat ${label}`,visibleName}});expect(created.status()).toBe(202);
  const mail=await request.get(`http://localhost:8025/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);expect(mail.ok()).toBeTruthy();const code=/\b\d{6}\b/.exec(await mail.text())?.[0];expect(code).toBeTruthy();
  const verified=await request.post('http://localhost:8080/api/auth/verification/confirm',{data:{email,code}});expect(verified.ok()).toBeTruthy();const data=await verified.json();return {email,id:data.user.id as string,token:data.token as string,visibleName};}
async function openSession(page:Page,token:string){await page.addInitScript(value=>localStorage.setItem('campus_session_token',value),token);await page.goto('http://localhost:8080/feed');}
async function account(request:APIRequestContext,email:string){const login=await request.post('http://localhost:8080/api/auth/login',{data:{email,password}});expect(login.ok()).toBeTruthy();const data=await login.json();return {email,id:data.user.id as string,token:data.token as string,visibleName:data.user.visibleName as string};}
async function ensureFriends(request:APIRequestContext,a:Awaited<ReturnType<typeof account>>,b:Awaited<ReturnType<typeof account>>){
  const statusResponse=await request.get(`http://localhost:8080/api/friends/status/${b.id}`,{headers:{Authorization:`Bearer ${a.token}`}});const status=await statusResponse.json();
  if(status.status==='friends')return;
  if(status.status==='blocked')await request.delete(`http://localhost:8080/api/blocks/${b.id}`,{headers:{Authorization:`Bearer ${a.token}`}});
  if(status.status==='unavailable')await request.delete(`http://localhost:8080/api/blocks/${a.id}`,{headers:{Authorization:`Bearer ${b.token}`}});
  if(status.status==='outgoing'){expect((await request.post(`http://localhost:8080/api/friends/requests/${status.requestId}/accept`,{headers:{Authorization:`Bearer ${b.token}`},data:{}})).ok()).toBeTruthy();return;}
  if(status.status==='incoming'){expect((await request.post(`http://localhost:8080/api/friends/requests/${status.requestId}/accept`,{headers:{Authorization:`Bearer ${a.token}`},data:{}})).ok()).toBeTruthy();return;}
  const sent=await request.post('http://localhost:8080/api/friends/requests',{headers:{Authorization:`Bearer ${a.token}`},data:{userId:b.id}});expect(sent.status()).toBe(201);
  expect((await request.post(`http://localhost:8080/api/friends/requests/${(await sent.json()).id}/accept`,{headers:{Authorization:`Bearer ${b.token}`},data:{}})).ok()).toBeTruthy();
}

test('friends exchange realtime private and group messages',async({page,request,browser})=>{
  const mobile=test.info().project.name.includes('mobile');
  const emailA=mobile?process.env.TEST_MESSAGE_EMAIL_A_MOBILE??process.env.TEST_MESSAGE_EMAIL_A:process.env.TEST_MESSAGE_EMAIL_A;
  const emailB=mobile?process.env.TEST_MESSAGE_EMAIL_B_MOBILE??process.env.TEST_MESSAGE_EMAIL_B:process.env.TEST_MESSAGE_EMAIL_B;
  const a=reusable?await account(request,emailA!):await register(request,'A');
  const b=reusable?await account(request,emailB!):await register(request,'B');
  await ensureFriends(request,a,b);
  await openSession(page,a.token);await page.goto(`http://localhost:8080/profile/${b.id}`);await page.getByRole('button',{name:'Message',exact:true}).click();await expect(page).toHaveURL(/\/personal\//);
  const conversationUrl=page.url();await expect(page.getByRole('heading',{name:b.visibleName})).toBeVisible();
  const contextB=await browser.newContext({viewport:page.viewportSize()??{width:1280,height:800}});const pageB=await contextB.newPage();
  try{await openSession(pageB,b.token);await pageB.goto(conversationUrl);await expect(pageB.getByRole('heading',{name:a.visibleName})).toBeVisible();
    const hello=`Realtime hello ${Date.now()}`,reply=`Realtime reply ${Date.now()}`;
    await page.getByLabel('Write a message').fill(hello);await page.getByRole('button',{name:'Send',exact:true}).click();
    await expect(pageB.locator('.messages-history').getByText(hello)).toBeVisible();
    await pageB.getByLabel('Write a message').fill(reply);await pageB.getByRole('button',{name:'Send',exact:true}).click();
    await expect(page.locator('.messages-history').getByText(reply)).toBeVisible();
    await page.getByLabel('Attach a file').setInputFiles({name:'chat.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\n1 0 obj <<>> endobj\n%%EOF')});
    await page.getByRole('button',{name:'Send',exact:true}).click();await expect(pageB.locator('.messages-history').getByRole('link',{name:'Download attachment'}).last()).toBeVisible();
    await page.goto('http://localhost:8080/personal');await page.getByLabel('Group name').fill(`Study group ${Date.now()}`);await page.getByRole('checkbox',{name:b.visibleName}).check();await page.getByRole('button',{name:'Create group'}).click();await expect(page).toHaveURL(/\/personal\//);
    const groupMessage=`Group hello ${Date.now()}`;await page.getByLabel('Write a message').fill(groupMessage);await page.getByRole('button',{name:'Send',exact:true}).click();await expect(page.locator('.messages-history').getByText(groupMessage)).toBeVisible();
  }finally{await contextB.close();}
});

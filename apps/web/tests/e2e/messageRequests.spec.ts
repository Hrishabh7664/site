import {expect,test} from '@playwright/test';

test.skip(!process.env.TEST_PROFILE_EMAIL||!process.env.TEST_SECOND_EMAIL,'Requires isolated verified student fixtures');
test.use({trace:'off',screenshot:'off',video:'off'});

test('students open a conversation from a profile and accept the request on mobile',async({page,browser,baseURL,request})=>{
  const login=async(key:string)=>{
    const response=await request.post('/api/auth/login',{data:{email:process.env[`TEST_${key}_EMAIL`],password:process.env[`TEST_${key}_PASSWORD`]}});
    expect(response.status()).toBe(200);
    return response.json();
  };
  const [sender,recipient]=await Promise.all([login('PROFILE'),login('SECOND')]);
  const phone=await browser.newContext({baseURL,viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  try{
    const mobile=await phone.newPage();
    await mobile.addInitScript(token=>localStorage.setItem('campus_session_token',token),recipient.token);
    await mobile.goto('/personal');
    await mobile.getByRole('button',{name:'Message requests',exact:true}).tap();
    await expect(mobile.getByText('No message requests.')).toBeVisible();

    await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),sender.token);
    await page.goto(`/profile/${recipient.user.id}`);
    await page.getByRole('button',{name:'Message',exact:true}).click();
    await page.getByLabel('Write a message').fill('Are you joining the campus accessibility meetup?');
    await page.getByRole('button',{name:'Send request',exact:true}).click();
    await expect(page.getByText('Message request sent.',{exact:false})).toBeVisible();
    await expect(page.getByLabel('Attach a file')).toHaveCount(0);

    await expect(mobile.getByRole('button',{name:'Message requests (1)',exact:true})).toBeVisible();
    await mobile.getByRole('link').filter({hasText:'Are you joining the campus accessibility meetup?'}).tap();
    await expect(mobile.getByLabel('Write a message')).toHaveCount(0);
    await mobile.getByRole('button',{name:'Accept request',exact:true}).tap();
    await mobile.getByLabel('Write a message').fill('Yes, I will be there.');
    await mobile.getByRole('button',{name:'Send',exact:true}).tap();
    await expect(page.getByText('Yes, I will be there.',{exact:true})).toBeVisible();
    await expect(page.getByLabel('Attach a file')).toBeVisible();
    await expect(mobile.getByRole('button',{name:'Accept request',exact:true})).toHaveCount(0);
  }finally{await phone.close();}
});

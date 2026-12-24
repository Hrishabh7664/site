import { test, expect } from '@playwright/test';

test('profile privacy selector reflects the stored value',async({page,request})=>{
  const email=process.env.TEST_PROFILE_DEFAULT_EMAIL,password=process.env.TEST_PROFILE_DEFAULT_PASSWORD;
  if(!email||!password)throw Error('Profile browser fixture missing');
  const login=await request.post('/api/auth/login',{data:{email,password}});expect(login.status()).toBe(200);const {token}=await login.json();
  const headers={Authorization:`Bearer ${token}`};const initial=await request.get('/api/profile/me',{headers});expect(initial.status()).toBe(200);const original=(await initial.json()).privacyProfile as string;
  try{
    await page.addInitScript(value=>localStorage.setItem('campus_session_token',value),token);await page.goto('/profile/me');
    const privacy=page.getByLabel('Profile privacy');await expect(privacy).toHaveValue('college');
    for(const value of ['friends','private','college']){await privacy.selectOption(value);await page.getByRole('button',{name:'Save profile'}).click();await expect(page.getByText('Profile saved.')).toBeVisible();await page.reload();await expect(page.getByLabel('Profile privacy')).toHaveValue(value);}
  }finally{await request.patch('/api/profile/me',{headers,data:{privacyProfile:original}});}
});

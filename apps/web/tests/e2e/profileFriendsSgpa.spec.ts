import { test, expect } from '@playwright/test';

const me='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
const student={id:me,username:'guild_test',name:'Guild Test',visibleName:'PixelFox',avatarUrl:'',flair:null};
const own={...student,email:'guild_test@college.example.edu',branch:'it',admissionYear:2025,academicYear:2,division:'C',bio:'Hello',interests:[],skills:[],latestSgpa:null,latestSgpaSemester:null,privacyProfile:'college',role:'student',discoverByName:false,emailVerified:true,legacyApproved:false};
const publicProfile={...own,id:other,username:'guild_other',visibleName:'BinaryTiger',latestSgpa:8.75,latestSgpaSemester:3};

test('profile settings save self-reported SGPA and manage incoming requests',async({page})=>{
  let updated={...own},incoming=[{id:'00000000-0000-4000-8000-000000000003',senderId:other,receiverId:me,otherId:other,otherName:'BinaryTiger',createdAt:new Date().toISOString()}];
  await page.addInitScript(()=>localStorage.setItem('campus_session_token','profile-fixture'));
  await page.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname;
    if(path==='/api/me')return route.fulfill({json:student});
    if(path==='/api/profile/me'&&route.request().method()==='GET')return route.fulfill({json:updated});
    if(path==='/api/profile/me'&&route.request().method()==='PATCH'){updated={...updated,...route.request().postDataJSON()};return route.fulfill({json:updated});}
    if(path===`/api/friends/profile/${me}`)return route.fulfill({json:{count:1,items:[{id:other,visibleName:'BinaryTiger',avatarUrl:null,friendsSince:new Date().toISOString()}]}});
    if(path==='/api/friends/requests')return route.fulfill({json:{incoming,outgoing:[]}});
    if(path.endsWith('/accept')){incoming=[];return route.fulfill({json:{ok:true}});}
    return route.fulfill({json:{items:[]}});
  });
  await page.goto('/profile/me');
  await expect(page.getByRole('region',{name:'Friends'})).toContainText('BinaryTiger');
  await expect(page.getByRole('button',{name:'Accept'})).toBeVisible();
  await page.getByRole('button',{name:'Accept'}).click();
  await expect(page.getByText('No incoming requests.')).toBeVisible();
  await page.getByLabel('Latest semester SGPA (self-reported)').fill('8.75');
  await page.getByLabel('SGPA semester').selectOption('4');
  await page.getByRole('button',{name:'Save profile'}).click();
  await expect(page.getByText('Profile saved.')).toBeVisible();
  expect(updated.latestSgpa).toBe(8.75);
  expect(updated.latestSgpaSemester).toBe(4);
  await expect(page.getByText('Semester 4 SGPA:')).toBeVisible();
  await expect(page.getByText('(self-reported)',{exact:true})).toBeVisible();
});

test('public profile shows mutual friends and pending request state',async({page})=>{
  let status:'none'|'outgoing'|'friends'='none';
  await page.addInitScript(()=>localStorage.setItem('campus_session_token','profile-fixture'));
  await page.route('**/api/**',async route=>{const path=new URL(route.request().url()).pathname;
    if(path==='/api/me')return route.fulfill({json:student});
    if(path===`/api/profile/${other}`)return route.fulfill({json:publicProfile});
    if(path===`/api/friends/profile/${other}`)return route.fulfill({json:{count:1,items:[{id:me,visibleName:'PixelFox',avatarUrl:null,friendsSince:new Date().toISOString()}]}});
    if(path===`/api/friends/mutual/${other}`)return route.fulfill({json:{items:[{id:me,visibleName:'PixelFox'}]}});
    if(path===`/api/friends/status/${other}`)return route.fulfill({json:{status,requestId:status==='outgoing'?'00000000-0000-4000-8000-000000000004':null,mutualCount:1}});
    if(path==='/api/friends/requests'&&route.request().method()==='POST'){status='outgoing';return route.fulfill({json:{id:'00000000-0000-4000-8000-000000000004'}});}
    if(path.endsWith('/cancel')){status='none';return route.fulfill({json:{ok:true}});}
    return route.fulfill({json:{items:[]}});
  });
  await page.goto(`/profile/${other}`);
  await expect(page.getByText('Semester 3 SGPA:')).toBeVisible();
  await expect(page.getByRole('heading',{name:'Mutual friends'})).toBeVisible();
  await page.getByRole('button',{name:'Add friend'}).click();
  await expect(page.getByText('Request pending')).toBeVisible();
  await page.getByRole('button',{name:'Cancel request'}).click();
  await expect(page.getByRole('button',{name:'Add friend'})).toBeVisible();
});

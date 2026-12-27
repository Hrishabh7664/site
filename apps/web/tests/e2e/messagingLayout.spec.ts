import {test,expect} from '@playwright/test';

test('conversation search and responsive chat navigation',async({page})=>{
  const me='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',id='00000000-0000-4000-8000-000000000003';
  await page.addInitScript(()=>localStorage.setItem('campus_session_token','message-fixture'));
  await page.route('**/api/**',route=>{const url=new URL(route.request().url());
    if(url.pathname==='/api/me'||url.pathname==='/api/profile/me')return route.fulfill({json:{id:me,username:'tester',visibleName:'GuildTest',emailVerified:true}});
    if(url.pathname==='/api/conversations')return route.fulfill({json:{items:[{id,kind:'direct',name:null,createdAt:new Date().toISOString(),role:'member',otherId:other,otherName:'PixelFox',unreadCount:2,lastMessage:'See you soon',mutedUntil:null}]}});
    if(url.pathname==='/api/friends')return route.fulfill({json:{items:[]}});
    if(url.pathname===`/api/conversations/${id}`)return route.fulfill({json:{id,kind:'direct',name:null,role:'member',otherId:other,members:[]}});
    if(url.pathname.endsWith('/messages'))return route.fulfill({json:{items:[],nextCursor:null}});
    if(url.pathname.endsWith('/presence'))return route.fulfill({json:{onlineUserIds:[me,other]}});
    return route.fulfill({json:{ok:true}});
  });
  await page.goto('/personal');
  await expect(page.getByLabel('Search conversations')).toBeVisible();
  await page.getByLabel('Search conversations').fill('absent');await expect(page.getByText('No matching conversations.')).toBeVisible();
  await page.getByLabel('Search conversations').fill('pixel');await page.getByRole('link',{name:/PixelFox/}).click();
  await expect(page.getByRole('heading',{name:'PixelFox'})).toBeVisible();
  await expect(page.getByLabel('Write a message')).toBeVisible();
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBeTruthy();
  if(test.info().project.name.includes('mobile')){await expect(page.getByRole('button',{name:'Back to conversations'})).toBeVisible();await expect(page.getByLabel('Search conversations')).toBeHidden();await page.getByRole('button',{name:'Back to conversations'}).click();await expect(page.getByLabel('Search conversations')).toBeVisible();}
});

import {test,expect} from '@playwright/test';

test('student board offers categories, search, voting and archived responses without status controls',async({page})=>{
  const id='00000000-0000-4000-8000-000000000011';
  const item={id,body:'Library hours this week',type:'notice',status:'resolved',anonymous:false,authorId:'00000000-0000-4000-8000-000000000012',authorName:'PixelFox',createdAt:new Date().toISOString(),statusUpdatedAt:new Date().toISOString(),viewerIsAuthor:false,score:2,commentCount:0,viewerVote:null,canManage:true,canModerate:true,attachments:[],officialResponses:[{id:'00000000-0000-4000-8000-000000000013',body:'Archived reply',createdAt:new Date().toISOString(),authorName:'Campus office',designation:'official'}]};
  let requestedCategory='',requestedQuery='',createdType='';
  await page.addInitScript(()=>localStorage.setItem('campus_session_token','corner-fixture'));
  await page.route('**/api/**',async route=>{const url=new URL(route.request().url());
    if(url.pathname==='/api/me')return route.fulfill({json:{id:'00000000-0000-4000-8000-000000000001',username:'test',visibleName:'GuildTest'}});
    if(url.pathname==='/api/college-corner'&&route.request().method()==='GET'){requestedCategory=url.searchParams.get('type')??'';requestedQuery=url.searchParams.get('q')??'';return route.fulfill({json:{items:[item],nextCursor:null}});}
    if(url.pathname==='/api/college-corner'&&route.request().method()==='POST'){createdType=route.request().postDataJSON().type;return route.fulfill({status:201,json:{...item,id:'00000000-0000-4000-8000-000000000014',type:createdType,body:'New discussion',officialResponses:[]}});}
    if(url.pathname.endsWith('/vote'))return route.fulfill({json:{score:1,viewerVote:-1}});
    return route.fulfill({json:{items:[],nextCursor:null}});
  });
  await page.goto('/college-corner');
  await expect(page.getByText('Library hours this week')).toBeVisible();
  await expect(page.getByText('Archived college response')).toBeVisible();
  await expect(page.getByText('RESOLVED')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Official response'})).toHaveCount(0);
  await page.getByLabel('Filter category').selectOption('event');await expect.poll(()=>requestedCategory).toBe('event');
  await page.getByLabel('Search discussions').fill('library');await page.getByRole('button',{name:'Search'}).click();await expect.poll(()=>requestedQuery).toBe('library');
  await page.getByLabel('Discussion category').selectOption('lost_found');await page.getByLabel('Write a discussion').fill('New discussion');await page.getByRole('button',{name:'Publish discussion'}).click();await expect.poll(()=>createdType).toBe('lost_found');
  await page.getByRole('button',{name:`Downvote discussion ${id}`}).click();await expect(page.getByRole('button',{name:`Downvote discussion ${id}`})).toHaveAttribute('aria-pressed','true');
});

import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';

const mailpit = process.env.TEST_MAILPIT_BASE;
test.skip(process.env.TEST_CHESS_LIVE !== '1' || !mailpit, 'Requires a separate Guild stack using Mailpit');
test.use({ trace:'off', screenshot:'off', video:'off' });

async function account(request: APIRequestContext) {
  const email = `chess.probe${randomBytes(5).toString('hex')}_it_2025@tsdcem.ac.in`;
  const password = randomBytes(18).toString('hex');
  expect((await request.post('/api/auth/register',{data:{email,password}})).status()).toBe(202);
  const message = await request.get(`${mailpit}/view/latest.txt?query=${encodeURIComponent(`to:${email}`)}`);
  const code = (await message.text()).match(/\b\d{6}\b/)?.[0];
  expect(Boolean(code)).toBe(true);
  expect((await request.post('/api/auth/verification/confirm',{data:{email,code}})).status()).toBe(200);
  const login = await request.post('/api/auth/login',{data:{email,password}});
  expect(login.status()).toBe(200);
  return (await login.json()).token as string;
}
const board=(page:Page)=>page.getByRole('grid',{name:'Chess board'});
const square=(page:Page,label:string)=>board(page).locator(`[data-square="${label}"]`);
const ready=(page:Page)=>page.getByRole('dialog',{name:'Ready Room'});
const result=(page:Page)=>page.getByRole('dialog',{name:'Match result'});
async function dimensions(page:Page) {
  await expect(board(page)).toBeInViewport({ratio:1});
  expect(await board(page).evaluate(grid=>{
    const cells=Array.from(grid.querySelectorAll('[data-square]')).map(cell=>cell.getBoundingClientRect());
    return cells.length===64 && cells.every(cell=>Math.abs(cell.width-cell.height)<.12 && Math.abs(cell.width-cells[0].width)<.12);
  })).toBe(true);
}

test('verified desktop and mobile players play both controls, reconnect, promote, draw and rematch', async ({page,browser,request,baseURL},info)=>{
  test.skip(info.project.name!=='desktop','This test opens separate desktop and mobile contexts');
  test.setTimeout(85000);
  const mobileContext=await browser.newContext({baseURL,viewport:{width:390,height:720},isMobile:true,hasTouch:true});
  const phone=await mobileContext.newPage();
  let lobbyAvailable = false;
  const isLobbyTransport = (url: URL) => url.pathname === '/socket.io/' || url.pathname === '/socket.io';
  await phone.route(isLobbyTransport, route => lobbyAvailable ? route.continue() : route.abort());
  await phone.routeWebSocket(isLobbyTransport, route => {
    if (lobbyAvailable) route.connectToServer();
    else void route.close();
  });
  try {
    const [a,b]=await Promise.all([account(request),account(request)]);
    await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),a);
    await phone.addInitScript(token=>localStorage.setItem('campus_session_token',token),b);
    await Promise.all([page.goto('/gaming'),phone.goto('/gaming')]);
    const publicRooms=()=>request.get('/api/rooms?gameId=chess',{headers:{Authorization:`Bearer ${b}`}});
    const createBlitz=async()=>{
      const game=page.getByRole('article').filter({has:page.getByRole('heading',{name:'CAMPUS CHESS',exact:true})});
      await game.getByRole('button',{name:'CREATE',exact:true}).click();
      await expect(page.getByLabel(/time control/i)).toHaveValue('blitz');
      await page.getByRole('button',{name:/^create room$/i}).click();
      await expect(ready(page).getByText('3+0 Blitz')).toBeVisible();
      return await ready(page).locator('.code-box strong').innerText();
    };
    const code=await createBlitz();
    expect((await (await publicRooms()).json()).rooms).toContainEqual(expect.objectContaining({code,mode:'blitz'}));
    await phone.getByRole('button',{name:/join by code/i}).click();
    await phone.getByLabel(/6-character room code/i).fill(code);
    await phone.getByRole('button',{name:/^join room$/i}).click();
    await ready(phone).getByRole('button',{name:"I'm ready"}).tap();
    const recoveredHandoff = phone.waitForResponse(async response =>
      new URL(response.url()).pathname === '/api/chess/current' && response.ok() &&
      (await response.json()).handoff?.roomCode === code,
    );
    await ready(page).getByRole('button',{name:'Start match',exact:true}).click();
    await expect(board(page)).toHaveAttribute('data-orientation','w');
    await recoveredHandoff;
    await expect(board(phone)).toHaveAttribute('data-orientation','b');
    lobbyAvailable = true;
    await dimensions(page);
    await dimensions(phone);
    await phone.getByRole('button',{name:'Flip board'}).tap();
    await expect(board(phone)).toHaveAttribute('data-orientation','w');
    await phone.getByRole('button',{name:'Flip board'}).tap();
    await expect(board(phone)).toHaveAttribute('data-orientation','b');

    await expect(page.getByText('White to move')).toBeVisible();
    const blackClock=page.getByLabel('Black clock',{exact:true});
    await expect(blackClock).toHaveText('3:00');
    await expect(page.getByLabel('White clock',{exact:true})).not.toHaveText('3:00');
    await square(page,'a2').click();
    await expect(square(page,'a4')).toHaveAccessibleName(/legal move/);
    await expect(square(page,'a5')).not.toHaveAccessibleName(/legal move/);
    const origin=(await square(page,'a2').boundingBox())!, target=(await square(page,'a4').boundingBox())!;
    await page.mouse.move(origin.x+origin.width/2,origin.y+origin.height/2);
    await page.mouse.down();
    await page.mouse.move(target.x+target.width/2,target.y+target.height/2,{steps:8});
    await page.mouse.up();
    await expect(square(phone,'a4')).toHaveAccessibleName(/white Pawn/);
    await expect(phone.getByText('Black to move')).toBeVisible();
    await expect(phone.getByLabel('Black clock',{exact:true})).not.toHaveText('3:00');
    const whiteClock=await phone.getByLabel('White clock',{exact:true}).innerText();
    await phone.reload();
    await expect(board(phone)).toHaveAttribute('data-orientation','b');
    await expect(square(phone,'a4')).toHaveAccessibleName(/white Pawn/);
    await expect(phone.getByLabel('White clock',{exact:true})).toHaveText(whiteClock);
    const play=async(p:Page,from:string,to:string)=>{
      await expect(p.getByText(p===phone?'Black to move':'White to move',{exact:true})).toBeVisible();
      if(p===phone)await square(p,from).tap();else await square(p,from).click();
      await expect(square(p,to)).toHaveAccessibleName(/legal move/);
      if(p===phone)await square(p,to).tap();else await square(p,to).click();
    };
    await play(phone,'h7','h5');
    await play(page,'a4','a5');
    await play(phone,'h5','h4');
    await play(page,'a5','a6');
    await play(phone,'h4','h3');
    await play(page,'a6','b7');
    await play(phone,'h3','g2');
    await expect(page.getByRole('dialog',{name:'Promote pawn'})).toHaveCount(0);
    await play(page,'b7','a8');
    await page.getByRole('button',{name:'Promote to Queen'}).click();
    await expect(square(phone,'a8')).toHaveAccessibleName(/white Queen/);
    await phone.getByRole('button',{name:'First position'}).tap();
    await expect(square(phone,'a2')).toHaveAccessibleName(/white Pawn/);
    await phone.getByRole('button',{name:'Latest position'}).tap();
    await expect(square(phone,'a8')).toHaveAccessibleName(/white Queen/);
    await page.getByRole('button',{name:'Offer draw',exact:true}).click();
    await phone.getByRole('button',{name:'Accept draw'}).tap();
    await expect(result(page).getByRole('heading',{name:'Draw'})).toBeVisible();
    await expect(result(phone).getByText('Draw by agreement')).toBeVisible();
    await result(page).getByRole('button',{name:'Rematch',exact:true}).click();
    await expect(result(page).getByText('Rematch requested')).toBeVisible();
    await result(phone).getByRole('button',{name:'Rematch',exact:true}).tap();
    await expect(board(page)).toBeVisible();
    await expect(square(page,'a2')).toHaveAccessibleName(/white Pawn/);
    await expect(board(phone)).toBeVisible();
    await page.getByRole('button',{name:'Resign',exact:true}).click();
    await page.getByRole('dialog',{name:'Confirm resignation'}).getByRole('button',{name:'Confirm resignation'}).click();
    await expect(result(phone).getByText('Resignation')).toBeVisible();
    await result(page).getByRole('button',{name:'Return to Arcade'}).click();
    await result(phone).getByRole('button',{name:'Return to Arcade'}).tap();

    for(const client of [page,phone]) {
      await client.getByRole('button',{name:/^rankings$/i}).click();
      const rankings=client.getByRole('dialog',{name:'Arcade rankings'});
      await rankings.getByRole('button',{name:'Chess',exact:true}).click();
      await expect(rankings.getByRole('cell',{name:'1216',exact:true})).toBeVisible();
      await expect(rankings.getByRole('cell',{name:'1184',exact:true})).toBeVisible();
      await rankings.getByRole('button',{name:'Close rankings'}).click();
    }

    const leftBlitz=await createBlitz();
    const openRapid=async(p:Page)=>{
      await p.getByRole('button',{name:/^quick match$/i}).first().click();
      await p.locator('.quick-list').getByRole('button',{name:/10\+0 Rapid/i}).click();
      await expect(ready(p).getByText('10+0 Rapid')).toBeVisible();
      return ready(p).locator('.code-box strong').innerText();
    };
    const rapid=await openRapid(phone);
    expect(rapid).not.toBe(leftBlitz);
    expect((await (await publicRooms()).json()).rooms).toContainEqual(expect.objectContaining({code:rapid,mode:'rapid'}));
    await ready(page).getByRole('button',{name:'Leave room',exact:true}).click();
    expect(await openRapid(page)).toBe(rapid);
    await ready(page).getByRole('button',{name:"I'm ready"}).click();
    await ready(phone).getByRole('button',{name:'Start match',exact:true}).tap();
    await expect(phone.getByLabel('Black clock',{exact:true})).toHaveText('10:00');
    await expect(page.getByRole('heading',{name:'10+0 Rapid'})).toBeVisible();
    await phone.getByRole('button',{name:'Resign',exact:true}).tap();
    await phone.getByRole('dialog',{name:'Confirm resignation'}).getByRole('button',{name:'Confirm resignation'}).tap();
    await expect(result(page).getByText('Resignation')).toBeVisible();
    await expect.poll(async()=>{
      const response=await request.get('/api/matches',{headers:{Authorization:`Bearer ${a}`}});
      const list=(await response.json()).matches;
      return list.filter((item:{status:string})=>item.status==='completed').map((item:{clockSeconds:number})=>item.clockSeconds).sort();
    }).toEqual([180,180,600]);
  } finally { await mobileContext.close(); }
});

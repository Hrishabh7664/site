import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import type { TanksSnapshot } from '../../src/components/gaming/tanksRenderer';

const mailpit=process.env.TEST_MAILPIT_BASE;
test.skip(process.env.TEST_TANKS_LIVE!=='1'||!mailpit,'Requires a separate Guild stack using Mailpit');
test.use({trace:'off',screenshot:'off',video:'off'});

async function account(request: APIRequestContext) {
  const email='tank.test'+randomBytes(5).toString('hex')+'_it_2025@tsdcem.ac.in';
  const password=randomBytes(20).toString('hex');
  expect((await request.post('/api/auth/register',{data:{email,password}})).status()).toBe(202);
  const mail=await request.get(mailpit+'/view/latest.txt?query='+encodeURIComponent('to:'+email));
  const code=(await mail.text()).match(/\b\d{6}\b/)?.[0];
  expect(Boolean(code)).toBe(true);
  expect((await request.post('/api/auth/verification/confirm',{data:{email,code}})).status()).toBe(200);
  const login=await request.post('/api/auth/login',{data:{email,password}});
  expect(login.status()).toBe(200);
  return await login.json() as {token: string; user: { id: string; visibleName: string }};
}

const ready=(page: Page)=>page.getByRole('dialog',{name:'Ready Room'});
function observeTanks(page: Page) {
  let latest: TanksSnapshot|undefined;
  let received=0;
  page.on('websocket',socket=>{
    if (!socket.url().includes('/game/')) return;
    socket.on('framereceived',({payload})=>{
      if (typeof payload!=='string'||!payload.startsWith('42')) return;
      const [event,data]=JSON.parse(payload.slice(2));
      if (event==='game:snapshot'&&data.gameId==='tankwars') {
        latest=data;
        received=performance.now();
      }
    });
  });
  return { latest:()=>latest, received:()=>received };
}
const fire=(page: Page)=>page.getByRole('button',{name:'Fire and dash'});

test('authenticated Tanks rooms run simultaneously with desktop clicks, mobile taps, round resets and empty cleanup',async({browser,baseURL,request},info)=>{
  test.skip(info.project.name!=='desktop','This test opens its own desktop and mobile contexts');
  test.setTimeout(95000);
  const accounts=await Promise.all(Array.from({length:6},()=>account(request)));
  const sessions=await Promise.all(accounts.map(async(account,index)=>{
    const mobile=index%2===1;
    const context=await browser.newContext({baseURL,viewport:mobile?{width:390,height:720}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile});
    context.setDefaultTimeout(8000);
    context.setDefaultNavigationTimeout(12000);
    const page=await context.newPage();
    const frames=observeTanks(page);
    await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),account.token);
    await page.goto('/gaming');
    return { ...account, context, page, frames };
  }));
  const [red,blue,otherHost,otherGuest,green,yellow]=sessions;
  const call=async(player:typeof red,path:string,data?:object)=>{
    const options={headers:{Authorization:'Bearer '+player.token}};
    return data===undefined?request.get('/api'+path,options):request.post('/api'+path,{...options,data});
  };
  async function join(page: Page,code: string) {
    await page.getByRole('button',{name:/join by code/i}).click();
    await page.getByLabel(/6-character room code/i).fill(code);
    await page.getByRole('button',{name:/^join room$/i}).click();
  }
  async function create(player:typeof red,map:string,size:number) {
    const game=player.page.getByRole('article').filter({has:player.page.getByRole('heading',{name:'CAMPUS TANKS',exact:true})});
    await game.getByRole('button',{name:'CREATE',exact:true}).click();
    await player.page.locator('select[name="map"]').selectOption(map);
    await player.page.locator('select[name="maxPlayers"]').selectOption(String(size));
    if (size===4) await player.page.getByText('PRIVATE',{exact:true}).click();
    await player.page.getByRole('button',{name:/^create room$/i}).click();
    return ready(player.page).locator('.code-box strong').innerText();
  }
  async function lineUpShot(round: number) {
    // Use the same one-click control as a player. A straight opening lane exists on Dust.
    for (let attempt=0;attempt<5;attempt++) {
      await expect.poll(()=>red.frames.latest()?.phase).toBe('playing');
      const deadline=performance.now()+4500;
      while(performance.now()<deadline) {
        const value=red.frames.latest();
        const shooter=value?.players[0], target=value?.players[1];
        if (value?.round===round&&shooter&&target) {
          const turn=Math.PI*2;
          const ahead=(Math.atan2(target.y-shooter.y,target.x-shooter.x)-shooter.angle+turn*2)%turn;
          const delay=ahead/1.85*1000-(performance.now()-red.frames.received())-8;
          if(delay>4&&delay<220) {
            await red.page.waitForTimeout(delay);
            await fire(red.page).evaluate(button=>(button as HTMLButtonElement).click());
            break;
          }
        }
        await red.page.waitForTimeout(14);
      }
      try {
        await expect.poll(()=>red.frames.latest()?.roundWinner,{timeout:2100,intervals:[25,50,100]}).toBe(red.user.id);
        return;
      } catch {
        const latest=red.frames.latest();
        if (latest?.roundWinner===red.user.id) return;
        if (latest?.round!==round||latest.phase!=='playing') throw new Error('Round '+round+' ended without the expected winner');
      }
    }
    throw new Error('The player could not time a shot in the opening lane');
  }
  try {
    const base={gameId:'tankwars',map:'Dust',mode:'ffa',visibility:'public'};
    for(const maxPlayers of [1,5]) expect((await call(red,'/rooms',{...base,maxPlayers})).status()).toBe(400);
    const [dust,bunker]=await Promise.all([create(red,'Dust',2),create(otherHost,'Bunker',4)]);
    const listings=await (await call(blue,'/rooms?gameId=tankwars')).json();
    expect(listings.rooms).toContainEqual(expect.objectContaining({code:dust,maxPlayers:2}));
    expect(listings.rooms).not.toContainEqual(expect.objectContaining({code:bunker}));
    await expect(ready(red.page).getByRole('button',{name:'Waiting for players',exact:true})).toBeDisabled();
    expect((await call(red,'/rooms/'+dust+'/start',{})).status()).toBe(409);
    await join(blue.page,dust);
    for (const player of [otherGuest,green,yellow]) await join(player.page,bunker);
    for (const player of [blue,otherGuest,green,yellow]) await ready(player.page).getByRole('button',{name:"I'm ready"}).click();
    await Promise.all([red,otherHost].map(player=>ready(player.page).getByRole('button',{name:'Start match',exact:true}).click()));
    for (const player of sessions) await expect(fire(player.page)).toBeInViewport({ratio:.99});
    await expect.poll(()=>otherGuest.frames.latest()?.phase).toBe('playing');
    await expect.poll(()=>red.frames.latest()?.phase).toBe('playing');
    expect(otherGuest.frames.latest()?.players.map(tank=>tank.color)).toEqual([0,1,2,3]);
    expect(red.frames.latest()?.players.map(tank=>tank.id)).toEqual([red.user.id,blue.user.id]);
    expect(otherGuest.frames.latest()?.map).toBe('Bunker');
    expect(red.frames.latest()?.map).toBe('Dust');
    const before=otherGuest.frames.latest()?.players.find(tank=>tank.id===otherGuest.user.id);
    await fire(otherGuest.page).tap();
    await expect.poll(()=>otherHost.frames.latest()?.players.find(tank=>tank.id===otherGuest.user.id)?.ammo).toBe(2);
    await expect.poll(()=>{
      const tank=otherHost.frames.latest()?.players.find(tank=>tank.id===otherGuest.user.id);
      return Math.hypot((tank?.x??0)-(before?.x??0),(tank?.y??0)-(before?.y??0));
    }).toBeGreaterThan(12);
    expect(red.frames.latest()?.players.every(tank=>tank.ammo===3)).toBe(true);
    const emptyAt=performance.now();
    await Promise.all([otherHost,otherGuest,green,yellow].map(player=>player.context.close()));
    await expect.poll(async()=>(await call(otherHost,'/rooms/code/'+bunker)).status(),{timeout:5100,intervals:[100,200]}).toBe(404);
    expect(performance.now()-emptyAt).toBeGreaterThan(2700);
    expect((await call(red,'/rooms/code/'+dust)).status()).toBe(200);
    await expect.poll(async()=>{
      const history=await (await call(otherHost,'/matches')).json();
      return history.matches[0]?.status;
    }).toBe('abandoned');

    for(let round=1;round<=3;round++) {
      await expect.poll(()=>blue.frames.latest()?.round,{timeout:6000}).toBe(round);
      await lineUpShot(round);
      await expect.poll(()=>blue.frames.latest()?.players[0]?.score).toBe(round);
    }
    await expect(red.page.getByRole('region',{name:'Match result'})).toContainText(red.user.visibleName+' wins');
    const history=await (await call(red,'/matches')).json();
    expect(history.matches[0]).toMatchObject({gameId:'tankwars',status:'completed',score:3,winner:true});
  } finally {
    await Promise.all(sessions.map(player=>player.context.close()));
  }
});

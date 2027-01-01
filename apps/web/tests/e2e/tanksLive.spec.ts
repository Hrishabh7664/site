import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import type { TanksSnapshot } from '../../src/components/gaming/tanksRenderer';

const mailpit=process.env.TEST_MAILPIT_BASE;
test.skip(process.env.TEST_TANKS_LIVE!=='1'||!mailpit,'Requires a separate Guild stack using Mailpit');
test.use({trace:'off',screenshot:'off',video:'off'});

test('Scrapyard and Iron Titan synchronize across authenticated desktop and mobile matches',async({browser,baseURL,request},info)=>{
  test.skip(info.project.name!=='desktop','This test opens its own desktop and mobile contexts');
  test.setTimeout(65000);
  const sessions=await Promise.all(Array.from({length:4},async(_,index)=>{
    const user=await account(request), mobile=index%2===1;
    const context=await browser.newContext({baseURL,viewport:mobile?{width:390,height:720}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile});
    const page=await context.newPage();
    const frames=observeTanks(page);
    await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),user.token);
    await page.goto('/gaming');
    return {context,page,frames};
  }));
  try {
    await Promise.all(['Scrapyard','Iron Titan'].map(async(map,index)=>{
      const [host,guest]=sessions.slice(index*2,index*2+2);
      const game=host.page.getByRole('article').filter({has:host.page.getByRole('heading',{name:'CAMPUS TANKS',exact:true})});
      await game.getByRole('button',{name:'CREATE',exact:true}).click();
      const picker=host.page.locator('select[name="map"]');
      await expect(picker.locator('option')).toHaveText(['Random','Dust','Scrapyard','Labyrinth','Iron Titan']);
      await picker.selectOption(map);
      await host.page.getByText('PRIVATE',{exact:true}).click();
      await host.page.getByRole('button',{name:/^create room$/i}).click();
      const code=await ready(host.page).locator('.code-box strong').innerText();
      await expect(ready(host.page)).toContainText(map);
      await guest.page.getByRole('button',{name:/join by code/i}).click();
      await guest.page.getByLabel(/6-character room code/i).fill(code);
      await guest.page.getByRole('button',{name:/^join room$/i}).click();
      await expect(ready(guest.page)).toContainText(map);
      await ready(guest.page).getByRole('button',{name:"I'm ready"}).click();
      await ready(host.page).getByRole('button',{name:'Start match',exact:true}).click();
      for(const client of [host,guest]) {
        await expect(fire(client.page)).toBeInViewport({ratio:.99});
        await expect.poll(()=>client.frames.latest()?.phase).toBe('playing');
        expect(client.frames.latest()?.map).toBe(map);
      }
      if(map==='Scrapyard') {
        const barrels=(client:typeof host)=>client.frames.latest()?.obstacles.filter(item=>item.kind==='barrel');
        expect(barrels(host)?.length).toBeGreaterThan(8);
        expect(barrels(guest)).toEqual(barrels(host));
        await fire(guest.page).tap();
        await expect.poll(()=>host.frames.shots(1)).toBe(1);
        expect(host.frames.latest()?.boss).toBeUndefined();
      } else {
        const initial=host.frames.latest()!.boss!;
        expect(initial).toMatchObject({hp:5,maxHp:5});
        expect(guest.frames.latest()?.boss?.hp).toBe(5);
        for(const client of [host,guest]) {
          const meter=client.page.getByRole('meter',{name:'Iron Titan health'});
          await expect(meter).toHaveAttribute('aria-valuenow','5');
          await expect(meter).toBeInViewport({ratio:1});
        }
        await guest.page.setViewportSize({width:844,height:390});
        await expect(guest.page.getByRole('meter',{name:'Iron Titan health'})).toBeInViewport({ratio:1});
        await expect.poll(()=>{
          const current=guest.frames.latest()!.boss!;
          return Math.hypot(current.x-initial.x,current.y-initial.y);
        },{timeout:3500}).toBeGreaterThan(20);
        await expect.poll(()=>guest.frames.shots(9),{timeout:5000}).toBeGreaterThanOrEqual(4);
        await expect.poll(()=>host.frames.shots(9)).toBeGreaterThanOrEqual(4);
        const point=host.frames.latest()!.boss!, other=guest.frames.latest()!.boss!;
        expect(Math.hypot(point.x-other.x,point.y-other.y)).toBeLessThan(22);
      }
    }));
  } finally {
    await Promise.all(sessions.map(session=>session.context.close()));
  }
});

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
  let previous: TanksSnapshot|undefined;
  const shots=new Map<number,number>();
  const sent=new Map<string,number>();
  let observedPress:number|undefined;
  page.on('websocket',socket=>{
    if (!socket.url().includes('/game/')) return;
    socket.on('framesent',({payload})=>{
      if (typeof payload!=='string'||!payload.startsWith('42')) return;
      const [event,data]=JSON.parse(payload.slice(2));
      if (event==='game:input'&&data.tankAction==='press') sent.set('press',performance.now());
    });
    socket.on('framereceived',({payload})=>{
      if (typeof payload!=='string'||!payload.startsWith('42')) return;
      const [event,data]=JSON.parse(payload.slice(2));
      if (event==='game:snapshot'&&data.gameId==='tankwars') {
        previous=latest;
        latest=data;
        if (data.players.some((tank:{pressed:boolean})=>tank.pressed)&&!previous?.players.some(tank=>tank.pressed)) observedPress=performance.now();
        for(const effect of data.effects) if(effect.kind==="fire") shots.set(effect.id,effect.color);
        received=performance.now();
      }
    });
  });
  return { latest:()=>latest, previous:()=>previous, received:()=>received, observedPress:()=>observedPress, sentPress:()=>sent.get('press'), shots:(color:number)=>[...shots.values()].filter(value=>value===color).length };
}
const fire=(page: Page)=>page.getByRole('button',{name:'Fire or hold to drive'});

async function expectArenaLayout(page: Page) {
  await expect(page.locator('#root')).toBeHidden();
  await expect(page.getByRole('button',{name:'Exit to Arcade'})).toBeInViewport({ratio:1});
  await expect.poll(()=>page.evaluate(()=>{
    const canvas=document.querySelector<HTMLCanvasElement>('.tank-arena canvas')!;
    const surface=canvas.getBoundingClientRect(), field=document.querySelector('.tank-playfield')!.getBoundingClientRect();
    const top=document.querySelector('.tank-top')!.getBoundingClientRect(), scores=document.querySelector('.tank-hud')!.getBoundingClientRect();
    const projection=canvas.dataset.mapProjection?.split(',').map(Number);
    if (!projection) return false;
    const [left,upper,right,bottom,scaleX,scaleY]=projection;
    const avoids=(hud:DOMRect)=>right<=hud.left+1||left>=hud.right-1||bottom<=hud.top+1||upper>=hud.bottom-1;
    return surface.x===0&&surface.y===0&&Math.abs(surface.width-innerWidth)<1&&Math.abs(surface.height-innerHeight)<1&&
      field.width>0&&field.height>0&&left>=field.left-1&&upper>=field.top-1&&avoids(top)&&avoids(scores)&&
      right<=field.right+1&&bottom<=field.bottom+1&&Math.abs(scaleX-scaleY)<.0001&&
      (Math.abs(right-left-field.width)<1||Math.abs(bottom-upper-field.height)<1);
  })).toBe(true);
}

test('authenticated Tanks rooms run simultaneously with desktop clicks, mobile taps, round resets and empty cleanup',async({browser,baseURL,request},info)=>{
  test.skip(info.project.name!=='desktop','This test opens its own desktop and mobile contexts');
  test.setTimeout(140000);
  const accounts=await Promise.all(Array.from({length:14},()=>account(request)));
  const sessions=await Promise.all(accounts.map(async(account,index)=>{
    const mobile=index%2===1;
    const context=await browser.newContext({baseURL,viewport:mobile?{width:390,height:720}:{width:1280,height:800},isMobile:mobile,hasTouch:mobile});
    context.setDefaultTimeout(8000);
    context.setDefaultNavigationTimeout(12000);
    const page=await context.newPage();
    const frames=observeTanks(page);
    await page.addInitScript(()=>{
      const original=CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage=function(this:CanvasRenderingContext2D,image:CanvasImageSource,...args:number[]) {
        if(image instanceof HTMLCanvasElement&&image.width===1100&&image.height===800&&this.canvas.closest('.tank-arena')){
          const matrix=this.getTransform(), bounds=this.canvas.getBoundingClientRect();
          const points=[[0,0],[image.width,0],[0,image.height],[image.width,image.height]]
            .map(([x,y])=>matrix.transformPoint(new DOMPoint(x,y)));
          const xs=points.map(point=>bounds.x+point.x*bounds.width/this.canvas.width);
          const ys=points.map(point=>bounds.y+point.y*bounds.height/this.canvas.height);
          this.canvas.dataset.mapProjection=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys),
            Math.hypot(matrix.a,matrix.b),Math.hypot(matrix.c,matrix.d)].join(',');
        }
        Reflect.apply(original,this,[image,...args]);
      };
    });
    await page.addInitScript(token=>localStorage.setItem('campus_session_token',token),account.token);
    await page.goto('/gaming');
    return { ...account, context, page, frames };
  }));
  const [red,blue,otherHost,otherGuest,green,yellow,fullHost,...fullGuests]=sessions;
  const four=[otherHost,otherGuest,green,yellow], eight=[fullHost,...fullGuests];
  const latencies:number[]=[];
  const turns=(a:number,b:number)=>Math.atan2(Math.sin(a-b),Math.cos(a-b));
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
    if (size>2) await player.page.getByText('PRIVATE',{exact:true}).click();
    await player.page.getByRole('button',{name:/^create room$/i}).click();
    return ready(player.page).locator('.code-box strong').innerText();
  }
  async function lineUpShot(round: number) {
    const angularSpeed=2.22;
    let leadMs=12;
    for (let attempt=0;attempt<12;attempt++) {
      const current=red.frames.latest();
      if (current?.round===round&&current.roundWinner===red.user.id) return;
      await expect.poll(()=>red.frames.latest()?.phase).toBe('playing');
      const deadline=performance.now()+3300;
      let fired: { angle: number; spin: number; previousShot: number } | undefined;
      while(performance.now()<deadline) {
        const value=red.frames.latest();
        const shooter=value?.players[0], target=value?.players[1];
        if (value?.round===round&&shooter?.ammo&&target) {
          const turn=Math.PI*2;
          const last=red.frames.previous()?.players[0];
          const spin=last?Math.sign(turns(shooter.angle,last.angle)):0;
          const angle=Math.atan2(target.y-shooter.y,target.x-shooter.x);
          const ahead=(spin*(angle-shooter.angle)+turn*2)%turn;
          const delay=ahead/angularSpeed*1000-(performance.now()-red.frames.received())-leadMs;
          if(spin&&delay>6&&delay<220) {
            const previousShot=Math.max(-1,...value.effects.filter(effect=>effect.kind==='fire'&&effect.color===shooter.color).map(effect=>effect.id));
            fired={angle,spin,previousShot};
            await fire(red.page).evaluate((button, delayMs)=>new Promise<void>(resolve=>{
              setTimeout(()=>{(button as HTMLButtonElement).click();resolve();},delayMs);
            }),delay);
            break;
          }
        }
        await red.page.waitForTimeout(14);
      }
      if (!fired) continue;
      const shotAim=fired;
      const shot=()=>red.frames.latest()?.effects.find(effect=>effect.kind==='fire'&&effect.color===0&&effect.id>shotAim.previousShot);
      await expect.poll(()=>shot()?.angle,{timeout:850,intervals:[15,35,70]}).toBeDefined();
      const error=turns(shot()!.angle!,shotAim.angle);
      if (Math.abs(error)>.037) {
        // Correct the next shot using the server's angle and retry after a miss.
        leadMs=Math.max(-100,Math.min(180,leadMs+shotAim.spin*error/angularSpeed*1000));
        continue;
      }
      try {
        await expect.poll(()=>red.frames.latest()?.roundWinner,{timeout:1550,intervals:[25,50,100]}).toBe(red.user.id);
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
    for(const maxPlayers of [1,9]) expect((await call(red,'/rooms',{...base,maxPlayers})).status()).toBe(400);
    const [dust,labyrinth,full]=await Promise.all([create(red,'Dust',2),create(otherHost,'Labyrinth',4),create(fullHost,'Dust',8)]);
    const listings=await (await call(blue,'/rooms?gameId=tankwars')).json();
    expect(listings.rooms).toContainEqual(expect.objectContaining({code:dust,maxPlayers:2}));
    expect(listings.rooms).not.toContainEqual(expect.objectContaining({code:labyrinth}));
    await expect(ready(red.page).getByRole('button',{name:'Waiting for players',exact:true})).toBeDisabled();
    expect((await call(red,'/rooms/'+dust+'/start',{})).status()).toBe(409);
    await join(blue.page,dust);
    await Promise.all([joinFour(),joinEight()]);
    async function joinFour(){for(const player of four.slice(1)) await join(player.page,labyrinth);}
    async function joinEight(){for(const player of fullGuests) await join(player.page,full);}
    await Promise.all([blue,...four.slice(1),...fullGuests].map(player=>ready(player.page).getByRole('button',{name:"I'm ready"}).click()));
    await Promise.all([red,otherHost,fullHost].map(player=>ready(player.page).getByRole('button',{name:'Start match',exact:true}).click()));
    for (const player of sessions) await expect(fire(player.page)).toBeInViewport({ratio:.99});
    await expect.poll(()=>otherGuest.frames.latest()?.phase).toBe('playing');
    await expect.poll(()=>red.frames.latest()?.phase).toBe('playing');
    expect(otherGuest.frames.latest()?.players.map(tank=>tank.color)).toEqual([0,1,2,3]);
    expect(red.frames.latest()?.players.map(tank=>tank.id)).toEqual([red.user.id,blue.user.id]);
    expect(otherGuest.frames.latest()?.map).toBe('Labyrinth');
    expect(red.frames.latest()?.map).toBe('Dust');
    await expect.poll(()=>fullHost.frames.latest()?.phase).toBe('playing');
    expect(fullHost.frames.latest()?.players.map(tank=>tank.color)).toEqual([0,1,2,3,4,5,6,7]);
    expect(fullHost.frames.latest()).toMatchObject({width:1100,height:800});
    expect(fullHost.frames.latest()?.players.map(tank=>tank.id)).toEqual(eight.map(player=>player.user.id));

    const desktop=fullHost.page, phone=fullGuests[0].page;
    for(const client of [desktop,phone]) {
      await expect(client.getByRole('group',{name:'Round scoreboard'}).locator('.tank-score')).toHaveCount(8);
      await expectArenaLayout(client);
    }
    await phone.setViewportSize({width:844,height:390});
    await expectArenaLayout(phone);
    await phone.setViewportSize({width:390,height:720});
    await expectArenaLayout(phone);
    await desktop.getByRole('button',{name:'Enter fullscreen'}).click();
    await expect.poll(()=>desktop.evaluate(()=>document.fullscreenElement?.classList.contains('tank-game'))).toBe(true);
    await expectArenaLayout(desktop);
    await desktop.getByRole('button',{name:'Exit fullscreen'}).click();
    await expect.poll(()=>desktop.evaluate(()=>document.fullscreenElement===null)).toBe(true);

    const tapper=otherGuest, observer=otherHost;
    const grab=(watch:typeof red, player:typeof red)=>watch.frames.latest()?.players.find(tank=>tank.id===player.user.id);
    const before=grab(observer,tapper)!;
    const angle=before.angle;
    await expect.poll(()=>turns(grab(observer,tapper)!.angle,angle),{intervals:[20],timeout:400}).toBeGreaterThan(.1);
    await fire(tapper.page).tap();
    await expect.poll(()=>observer.frames.shots(before.color)).toBe(1);
    await expect.poll(()=>grab(observer,tapper),{intervals:[20,50]}).toMatchObject({x:before.x,y:before.y,pressed:false});
    const afterTap=grab(observer,tapper)!.angle;
    await expect.poll(()=>turns(grab(observer,tapper)!.angle,afterTap),{intervals:[20],timeout:400}).toBeLessThan(-.1);

    const touch=await tapper.context.newCDPSession(tapper.page);
    const touchArea=(await fire(tapper.page).boundingBox())!;
    const touchPoint={x:touchArea.x+touchArea.width/2,y:touchArea.y+touchArea.height/2};
    await expect.poll(()=>grab(observer,tapper)?.ammo).toBe(3);
    await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[touchPoint]});
    await expect.poll(()=>observer.frames.shots(before.color)).toBe(2);
    await expect.poll(()=>grab(observer,tapper)?.moving,{intervals:[20,50]}).toBe(true);
    latencies.push(observer.frames.observedPress()!-tapper.frames.sentPress()!);
    const driving=grab(observer,tapper)!, distance=(a:typeof driving,b:typeof driving)=>Math.hypot(a.x-b.x,a.y-b.y);
    await expect.poll(()=>distance(grab(observer,tapper)!,driving),{intervals:[30,60]}).toBeGreaterThan(23);
    // A continued hold survives an ammo refill without launching a second shot.
    await expect.poll(()=>grab(observer,tapper),{intervals:[30,60]}).toMatchObject({pressed:true,angle:driving.angle,ammo:3});
    expect(observer.frames.shots(before.color)).toBe(2);
    await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect.poll(()=>grab(observer,tapper)?.moving).toBe(false);
    const touchStopped=grab(observer,tapper)!;
    await expect.poll(()=>turns(grab(observer,tapper)!.angle,touchStopped.angle),{intervals:[20],timeout:400}).toBeGreaterThan(.1);
    expect(distance(grab(observer,tapper)!,touchStopped)).toBe(0);

    const watchFull=fullGuests[0];
    const crateId=8;
    const crate=(client:typeof red)=>client.frames.latest()?.obstacles.find(box=>box.id===crateId);
    const initialCrate=crate(fullHost)!;
    const pushArea=(await fire(watchFull.page).boundingBox())!;
    const pushPoint={x:pushArea.x+pushArea.width/2,y:pushArea.y+pushArea.height/2};
    const pushTouch=await watchFull.context.newCDPSession(watchFull.page);
    await expect.poll(()=>{
      const driver=grab(watchFull,watchFull)!;
      const aim=Math.atan2(initialCrate.y+initialCrate.height/2-driver.y,initialCrate.x+initialCrate.width/2-driver.x);
      return Math.abs(turns(driver.angle,aim));
    },{intervals:[12],timeout:4500}).toBeLessThan(.14);
    await pushTouch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[pushPoint]});
    await expect.poll(()=>{
      const moved=crate(fullHost);
      return moved?Math.hypot(moved.x-initialCrate.x,moved.y-initialCrate.y):0;
    },{intervals:[30,60],timeout:2500}).toBeGreaterThan(12);
    await pushTouch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
    await expect.poll(()=>grab(fullHost,watchFull)?.pressed).toBe(false);
    await expect.poll(()=>{
      const local=crate(watchFull),remote=crate(fullHost);
      return local&&remote&&Math.hypot(local.x-remote.x,local.y-remote.y)<.04;
    }).toBe(true);

    const box=(await fire(fullHost.page).boundingBox())!;
    await fullHost.page.mouse.move(box.x+box.width/2,box.y+box.height/2);
    await fullHost.page.mouse.down();
    await expect.poll(()=>watchFull.frames.shots(0)).toBe(1);
    await expect.poll(()=>grab(watchFull,fullHost)?.moving).toBe(true);
    latencies.push(watchFull.frames.observedPress()!-fullHost.frames.sentPress()!);
    const remote=grab(watchFull,fullHost)!, local=grab(fullHost,fullHost)!;
    expect(distance(remote,local)).toBeLessThan(34);
    await fullHost.page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    await expect.poll(()=>grab(watchFull,fullHost)?.pressed).toBe(false);
    await fullHost.page.mouse.up();

    await expect.poll(()=>grab(watchFull,fullHost)?.ammo).toBe(3);
    await fullHost.page.keyboard.down('Space');
    await expect.poll(()=>watchFull.frames.shots(0)).toBe(2);
    await expect.poll(()=>grab(watchFull,fullHost)?.moving).toBe(true);
    latencies.push(watchFull.frames.observedPress()!-fullHost.frames.sentPress()!);
    await fullHost.page.keyboard.up('Space');
    await expect.poll(()=>grab(watchFull,fullHost)?.pressed).toBe(false);
    expect(watchFull.frames.shots(0)).toBe(2);

    await fullHost.page.keyboard.down('Space');
    await expect.poll(()=>grab(watchFull,fullHost)?.pressed).toBe(true);
    latencies.push(watchFull.frames.observedPress()!-fullHost.frames.sentPress()!);
    await fullHost.context.close();
    await expect.poll(()=>grab(watchFull,fullHost)).toMatchObject({online:false,moving:false,pressed:false});
    expect(latencies.every(sample=>sample>=0&&sample<500)).toBe(true);
    console.log('Tanks observed press propagation (ms): '+latencies.map(sample=>sample.toFixed(1)).join(', '));

    expect(red.frames.latest()?.players.every(tank=>tank.ammo===3)).toBe(true);
    const emptyAt=performance.now();
    await Promise.all([...four,...fullGuests].map(player=>player.context.close()));
    for(const [host,code] of [[otherHost,labyrinth],[fullHost,full]] as const) {
      await expect.poll(async()=>(await call(host,'/rooms/code/'+code)).status(),{timeout:4600,intervals:[100,200]}).toBe(404);
      await expect.poll(async()=>{
        const history=await (await call(host,'/matches')).json();
        return history.matches[0]?.status;
      }).toBe('abandoned');
    }
    expect(performance.now()-emptyAt).toBeGreaterThan(2700);
    expect((await call(red,'/rooms/code/'+dust)).status()).toBe(200);
    for(let round=1;round<=3;round++) {
      await expect.poll(()=>blue.frames.latest()?.round,{timeout:6000}).toBe(round);
      await lineUpShot(round);
      await expect.poll(()=>blue.frames.latest()?.players[0]?.score).toBe(round);
    }
    await expect(red.page.getByRole('region',{name:'Match result'})).toContainText(red.user.visibleName+' wins');
    const history=await (await call(red,'/matches')).json();
    expect(history.matches[0]).toMatchObject({gameId:'tankwars',status:'completed',score:3,winner:true});
    await red.page.getByRole('button',{name:'Return to Arcade'}).click();
    await expect(red.page.locator('#root')).toBeVisible();
  } finally {
    await Promise.all(sessions.map(player=>player.context.close()));
  }
});

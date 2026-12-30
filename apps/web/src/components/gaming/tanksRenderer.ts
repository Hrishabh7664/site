export type Tank = { id: string; color: number; x: number; y: number; angle: number; alive: boolean; score: number; ammo: number; pressed: boolean; moving: boolean; online: boolean };
type Shell = { id: number; x: number; y: number; vx: number; vy: number; color: number };
type Effect = { id: number; x: number; y: number; kind: 'fire' | 'impact' | 'wood' | 'tank'; color: number; angle?: number };
type Obstacle = { id: number; x: number; y: number; width: number; height: number; kind: 'wood' | 'steel' | 'barrel'; hp: number };
type Titan = { x:number; y:number; angle:number; hp:number; maxHp:number; warning:'shot'|'burst'|null };
export type TanksSnapshot = {
  gameId: 'tankwars'; width: number; height: number; map: string; round: number; totalRounds: number; maxAmmo: number;
  phase: 'waiting' | 'countdown' | 'playing' | 'intermission' | 'finished'; seconds: number; roundWinner: string | null;
  players: Tank[]; obstacles: Obstacle[]; projectiles: Shell[]; effects: Effect[];
  boss?: Titan;
};
export type Frame = { state: TanksSnapshot; previous: TanksSnapshot | null; received: number; interval: number };
type Context = CanvasRenderingContext2D;
const TAU = Math.PI*2;
const TITAN_BURST_PIGMENT = 9;
export const PIGMENTS = [
  { hue: '#f05d55', light: '#ff9a7e', dark: '#a43131' },
  { hue: '#48a9ed', light: '#8fd7ff', dark: '#2466a7' },
  { hue: '#7fba5e', light: '#c5e884', dark: '#466e3d' },
  { hue: '#f4c34c', light: '#ffe88d', dark: '#af701f' },
  { hue: '#a485e0', light: '#d4bbff', dark: '#66439c' },
  { hue: '#48c4b8', light: '#9ceee2', dark: '#297a74' },
  { hue: '#fa974e', light: '#ffc294', dark: '#a6532f' },
  { hue: '#db78a9', light: '#ffc1df', dark: '#963f71' },
  { hue: '#db8546', light: '#ffd478', dark: '#5c3c37' },
  { hue: '#35c7df', light: '#b1f7ff', dark: '#18485d' },
];

function shape(ctx: Context, points: number[], fill: string, stroke?: string) {
  ctx.beginPath();
  ctx.moveTo(points[0]!,points[1]!);
  for (let i=2;i<points.length;i+=2) ctx.lineTo(points[i]!,points[i+1]!);
  ctx.closePath();
  ctx.fillStyle=fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle=stroke;
    ctx.stroke();
  }
}

function disc(ctx: Context, x: number, y: number, radius: number, fill: string | CanvasGradient) {
  ctx.fillStyle=fill;
  ctx.beginPath();
  ctx.arc(x,y,radius,0,TAU);
  ctx.fill();
}

function rounded(ctx: Context, x: number, y: number, w: number, h: number, r: number, fill: string) {
  ctx.fillStyle=fill;
  ctx.beginPath();
  ctx.roundRect(x,y,w,h,r);
  ctx.fill();
}

function seeded(seed: number) {
  let value=seed;
  return () => {
    value=(Math.imul(value,1664525)+1013904223)>>>0;
    return value/4294967296;
  };
}

function shrub(ctx: Context, x: number, y: number, scale: number, random: () => number) {
  ctx.save();
  ctx.translate(x,y);
  ctx.scale(scale,scale);
  disc(ctx,3,6,14,'#73593848');
  for (let i=0;i<12;i++) {
    ctx.save();
    ctx.rotate(i*TAU/12);
    const length=8+random()*12;
    shape(ctx,[0,3,length*.68,-4,length,0,length*.58,4],i%3===0?'#929c52':i%2===0?'#61723d':'#758945');
    ctx.restore();
  }
  disc(ctx,0,0,4,'#a9ab5b');
  ctx.restore();
}

function makeFloor(state: TanksSnapshot) {
  const { width,height }=state;
  const floor=document.createElement('canvas');
  floor.width=width;
  floor.height=height;
  const ctx=floor.getContext('2d')!;
  const themes = {
    Dust: {seed:51, sand:['#efd29c','#d4ae75','#bc8c5c'], patches:[[.25,.26],[.75,.74],[.33,.16],[.67,.84],[.47,.48],[.53,.52]]},
    Bunker: {seed:82, sand:['#ddad79','#c89064','#ad7158'], patches:[[.24,.16],[.72,.83],[.65,.19],[.35,.81]]},
    Scrapyard: {seed:231, sand:['#e5be92','#bc8c6b','#9d6653'], patches:[[.15,.22],[.85,.78],[.42,.73],[.58,.27]]},
    Labyrinth: {seed:451, sand:['#d5cfb0','#b8aa87','#8b8478'], patches:[[.35,.16],[.65,.84],[.22,.6],[.78,.4]]},
    'Iron Titan': {seed:139, sand:['#ded09a','#b9a779','#928657'], patches:[[.24,.35],[.76,.65],[.37,.52],[.63,.48],[.45,.2],[.55,.8],[.66,.29],[.34,.71]]},
  };
  const theme=themes[state.map as keyof typeof themes]??themes.Dust;
  const random=seeded(theme.seed);
  const sand=ctx.createLinearGradient(0,0,width,height);
  sand.addColorStop(0,theme.sand[0]!);
  sand.addColorStop(.5,theme.sand[1]!);
  sand.addColorStop(1,theme.sand[2]!);
  ctx.fillStyle=sand;
  ctx.fillRect(0,0,width,height);
  for (let i=0;i<170;i++) {
    const x=random()*width,y=random()*height,r=15+random()*90;
    const dune=ctx.createRadialGradient(x,y,0,x,y,r);
    dune.addColorStop(0,i%2?'#fff4b950':'#8a4c212c');
    dune.addColorStop(1,'#bb875700');
    disc(ctx,x,y,r,dune);
  }
  for (let i=0;i<4900;i++) {
    const x=random()*width,y=random()*height;
    ctx.fillStyle=i%3?'#7d4d3325':'#fff2c75c';
    ctx.fillRect(x,y,1+random()*3,1+random()*2);
  }
  for (let i=0;i<25;i++) {
    const x=45+random()*(width-90), y=45+random()*(height-90);
    ctx.strokeStyle='#8f5e392b';
    ctx.lineWidth=2;
    for(let line=0;line<3;line++) {
      ctx.beginPath();
      ctx.moveTo(x,y+line*4);
      ctx.quadraticCurveTo(x+12,y+line*4+8,x+34,y+line*4+6);
      ctx.stroke();
    }
  }
  ctx.lineWidth=8;
  ctx.strokeStyle='#614c38';
  ctx.strokeRect(5,5,width-10,height-10);
  ctx.lineWidth=2;
  ctx.strokeStyle='#ffe8ac9c';
  ctx.strokeRect(12,12,width-24,height-24);
  for (const [u,v] of theme.patches) {
    const x=u!*width,y=v!*height;
    const grass=ctx.createRadialGradient(x,y,8,x,y,49);
    grass.addColorStop(0,'#85894d8c');
    grass.addColorStop(1,'#85894d00');
    disc(ctx,x,y,49,grass);
    for(let blade=0;blade<32;blade++) {
      const angle=random()*TAU, scatter=Math.sqrt(random())*42;
      const bx=x+Math.cos(angle)*scatter, by=y+Math.sin(angle)*scatter;
      shape(ctx,[bx-4,by,bx-3,by-6,bx,by-2,bx+3,by-8,bx+4,by],blade%3?'#7b854e91':'#a0a05bba');
    }
  }
  if(state.map==='Labyrinth') {
    ctx.lineWidth=1;
    ctx.strokeStyle='#53504828';
    for(let x=26;x<width-50;x+=48) for(let y=26;y<height-50;y+=48) ctx.strokeRect(x,y,43,43);
  }
  if(state.map==='Scrapyard') {
    for(let i=0;i<23;i++) {
      const x=60+random()*(width-120),y=60+random()*(height-120);
      ctx.save();ctx.translate(x,y);ctx.rotate(random()*TAU);
      for(let j=0;j<6;j++) rounded(ctx,j*6,-5,4,10,1,'#593f3335');
      ctx.restore();
    }
  }
  if(state.map==='Iron Titan') {
    ctx.setLineDash([13,15]);
    ctx.strokeStyle='#54463169';
    ctx.lineWidth=4;
    ctx.beginPath();ctx.arc(width/2,height/2,76,0,TAU);ctx.stroke();
    ctx.setLineDash([]);
  }
  for (const [u,v] of [[.03,.05],[.062,.032],[.022,.32],[.032,.35],[.021,.66],[.968,.05],[.942,.032],[.972,.32],[.98,.66],[.968,.69],[.029,.932],[.06,.965],[.91,.956],[.954,.963],[.98,.928]] as const) {
    shrub(ctx,u*width,v*height,.70+random()*.44,random);
  }
  for (const [u,v] of [[.05,.08],[.95,.08],[.05,.92],[.95,.92]] as const) {
    const x=u*width,y=v*height;
    const right=x>width/2, bottom=y>height/2;
    ctx.save();
    ctx.translate(x,y);
    ctx.scale(right?-1:1,bottom?-1:1);
    ctx.lineWidth=4;
    ctx.strokeStyle='#624c3577';
    ctx.beginPath();
    ctx.moveTo(-18,23);
    ctx.lineTo(-18,-16);
    ctx.lineTo(24,-16);
    ctx.stroke();
    ctx.restore();
  }
  return floor;
}

function paintObstacle(ctx: Context, box: Obstacle) {
  const { x,y,width:w,height:h }=box;
  rounded(ctx,x+4,y+8,w,h,7,'#60463158');
  ctx.save();
  ctx.translate(x,y);
  if (box.kind==='steel') {
    rounded(ctx,0,0,w,h,6,'#383944');
    rounded(ctx,3,3,w-6,h-9,5,'#747b83');
    rounded(ctx,7,6,w-14,h-15,4,'#9aa1a3');
    const long=w>h;
    const length=long?w:h;
    ctx.save();
    if (!long) {
      ctx.translate(w,0);
      ctx.rotate(Math.PI/2);
    }
    const breadth=long?h:w;
    rounded(ctx,10,breadth-20,length-20,10,3,'#e9b747');
    for(let n=13;n<length-20;n+=16) shape(ctx,[n,breadth-10,n+8,breadth-10,n+15,breadth-20,n+7,breadth-20],'#343744');
    ctx.restore();
    for (const bx of [9,w-9]) for (const by of [9,h-10]) disc(ctx,bx,by,2.5,'#41454b');
  } else if (box.kind==='barrel') {
    rounded(ctx,1,1,w-2,h-2,11,'#584032');
    rounded(ctx,4,3,w-8,h-7,9,'#a0563d');
    rounded(ctx,9,6,w-18,h-13,6,'#d5764a');
    for(const band of [9,h-15]) {
      rounded(ctx,3,band,w-6,5,2,'#373b41');
      rounded(ctx,7,band,w-14,1,1,'#a9a398');
    }
    disc(ctx,w*.64,h*.49,4,'#6f3f31');
    disc(ctx,w*.64,h*.49,2,'#efb174');
  } else {
    rounded(ctx,0,0,w,h,5,'#613724');
    rounded(ctx,3,3,w-6,h-7,4,box.hp===2?'#bb7243':'#a35a36');
    for (let p=8;p<w-6;p+=10) {
      ctx.fillStyle='#7b442d';
      ctx.fillRect(p,5,2,h-11);
      ctx.fillStyle='#e09659';
      ctx.fillRect(p+2,5,1,h-12);
    }
    shape(ctx,[4,12,12,4,w-4,h-13,w-12,h-5],'#dc995c','#7b442d');
    shape(ctx,[w-12,4,w-4,12,12,h-5,4,h-12],'#c6814b','#7b442d');
    if (box.hp===1) shape(ctx,[2,h*.36,13,h*.53,23,h*.42,33,h*.68,48,h*.75,36,h*.6,28,h*.4,14,h*.43],'#673628');
  }
  ctx.restore();
}

function paintTank(ctx: Context, tank: Tank, own: boolean, time: number) {
  const paint=PIGMENTS[tank.color]!;
  disc(ctx,tank.x+2,tank.y+5,25,'#61462c52');
  if (own) {
    ctx.beginPath();
    ctx.arc(tank.x,tank.y,29,0,TAU);
    ctx.lineWidth=2;
    ctx.strokeStyle='#fff1be';
    ctx.stroke();
  }
  ctx.save();
  ctx.translate(tank.x,tank.y);
  ctx.rotate(tank.angle);
  ctx.lineWidth=2;
  const tread= tank.moving ? (time/34)%5 : 0;
  for (const y of [-17,9]) {
    if (tank.moving) {
      for (let i=0;i<3;i++) disc(ctx,-23-i*6,y+4+Math.sin(time/90-i)*3,3+i*1.3,'#f5d5a05c');
    }
    rounded(ctx,-20,y,39,9,4,'#252a30');
    for (let x=-17+tread;x<17;x+=5) rounded(ctx,x,y+1,2,7,1,'#64616a');
  }
  shape(ctx,[-19,-8,-12,-15,12,-15,20,-7,20,7,12,15,-12,15,-19,8],paint.dark,'#282930');
  shape(ctx,[-16,-7,-11,-12,11,-12,17,-7,17,7,11,12,-11,12,-16,7],paint.hue);
  shape(ctx,[-15,-8,-10,-12,12,-12,16,-8],paint.light);
  rounded(ctx,1,-4,29,8,3,'#303339');
  rounded(ctx,7,-3,18,3,1,paint.light);
  rounded(ctx,23,-6,8,12,2,paint.dark);
  rounded(ctx,27,-4,4,8,1,'#26282e');
  disc(ctx,-3,0,9,paint.dark);
  disc(ctx,-4,-1,7,paint.light);
  disc(ctx,-4,-1,4,paint.hue);
  rounded(ctx,-16,-4,4,8,1,'#513d35');
  ctx.restore();
  for(let i=0;i<3;i++) {
    rounded(ctx,tank.x-12+i*8,tank.y-32,6,4,2,i<tank.ammo?paint.light:'#665046');
  }
}

function paintShell(ctx: Context, shell: Shell, time: number, trail: number) {
  const direction=Math.atan2(shell.vy,shell.vx);
  ctx.save();
  ctx.translate(shell.x,shell.y);
  ctx.rotate(direction);
  if(shell.color===TITAN_BURST_PIGMENT) {
    const paint=PIGMENTS[TITAN_BURST_PIGMENT]!;
    disc(ctx,0,0,10,'#38cce950');
    disc(ctx,0,0,6,paint.dark);
    disc(ctx,0,0,4.7,paint.hue);
    disc(ctx,1,-1,2.1,paint.light);
    ctx.restore();
    return;
  }
  for (let i=0;i<9;i++) {
    const offset=i*5.2+6;
    if (offset>trail) break;
    const wobble=Math.sin(time/145-i*.84+shell.id)*i*.55;
    ctx.globalAlpha=(1-i/9)*.44;
    disc(ctx,-offset,wobble,2.3+i*.78,i%2?'#fff3d2':'#e3d4be');
  }
  ctx.globalAlpha=1;
  const paint=PIGMENTS[shell.color]!;
  shape(ctx,[-9,-3,3,-4,7,0,3,4,-9,3],paint.light,'#61372b');
  disc(ctx,3,0,2.6,'#fff6d0');
  ctx.restore();
}

function paintTitan(ctx:Context,titan:Titan,time:number,moving:boolean) {
  const {x,y,angle,warning}=titan;
  disc(ctx,x+4,y+7,36,'#39272758');
  ctx.save();
  ctx.translate(x,y);
  ctx.rotate(angle);
  if(warning) {
    ctx.save();
    ctx.globalAlpha=.45+.27*Math.sin(time/65);
    if(warning==='burst') {
      for(let index=0;index<4;index++) {
        shape(ctx,[35,-5,73,-3,96,0,73,3,35,5],'#9cf4ff');
        ctx.rotate(TAU/4);
      }
    } else {
      for(const side of [-8,8]) shape(ctx,[36,side-3,98,side,36,side+3],'#ffd478');
    }
    ctx.restore();
  }
  for(const tread of [-27,14]) {
    rounded(ctx,-31,tread,61,13,5,'#22232b');
    for(let j=-26+(moving?time/28%6:0);j<26;j+=6) rounded(ctx,j,tread+2,3,9,1,'#68616a');
  }
  ctx.lineWidth=2;
  shape(ctx,[-30,-12,-21,-24,15,-24,29,-14,28,14,15,24,-21,24,-30,12],'#3e424d','#23252e');
  shape(ctx,[-26,-8,-17,-19,14,-20,24,-11,24,10,13,18,-18,18,-26,9],'#626976');
  shape(ctx,[-24,-9,-17,-19,13,-20,22,-13,11,-13,-20,-11],'#8b949c');
  for(const side of [-15,15]) {
    rounded(ctx,-21,side-2,35,4,2,'#383741');
    disc(ctx,15,side,2,'#ee765a');
  }
  for(const side of [-8,8]) {
    rounded(ctx,0,side-4,36,8,3,'#343744');
    rounded(ctx,8,side-3,19,2,1,'#757b86');
    rounded(ctx,28,side-5,9,10,3,'#262834');
    rounded(ctx,33,side-2,4,4,1,warning==='shot'?'#ffc56d':'#a3423b');
  }
  disc(ctx,-6,0,13,'#403742');
  disc(ctx,-6,-1,10,'#2e3340');
  disc(ctx,-6,-1,6,warning==='burst'?'#9cf4ff':'#ef6e54');
  ctx.restore();
}

function paintEffect(ctx: Context, effect: Effect, age: number) {
  const radius=effect.kind==='tank'?65:effect.kind==='wood'?42:28;
  const progress=age/.70;
  const random=seeded(effect.id);
  ctx.save();
  ctx.translate(effect.x,effect.y);
  if (effect.kind==='fire') {
    if (age<.15) {
      ctx.rotate(effect.angle ?? 0);
      ctx.globalAlpha=1-age/.15;
      const burst=effect.color===TITAN_BURST_PIGMENT;
      shape(ctx,[0,-3,10,-10,13,-4,26,0,13,4,10,10,0,3],burst?'#a2f7ff':'#fff5ab');
      disc(ctx,5,0,4,burst?'#e0ffff':'#fffde1');
    }
  } else {
    if (progress<.27) {
      const glow=ctx.createRadialGradient(0,0,0,0,0,radius*.58);
      glow.addColorStop(0,'#ffffdf');
      glow.addColorStop(.33,'#ffb355');
      glow.addColorStop(1,'#ff762e00');
      ctx.globalAlpha=1-progress/.27;
      disc(ctx,0,0,radius*.58,glow);
    }
    ctx.globalAlpha=Math.max(0,1-progress)*.75;
    ctx.strokeStyle='#ffedab';
    ctx.lineWidth=(1-progress)*6+1;
    ctx.beginPath();
    ctx.arc(0,0,4+radius*progress,0,TAU);
    ctx.stroke();
    const colors=effect.kind==='wood'?['#6a412b','#a5643c','#e2a466']:['#fff0a6','#f69243','#bd4f32','#54505b'];
    for(let i=0;i<18;i++) {
      const angle=random()*TAU, speed=.35+random()*.8;
      const x=Math.cos(angle)*radius*progress*speed,y=Math.sin(angle)*radius*progress*speed;
      const size=(1.5+random()*5)*(1-progress*.6);
      if(i%2===0) disc(ctx,x,y,size,colors[i%colors.length]!);
      else shape(ctx,[x-size,y+1,x+size,y-size,x+size/2,y+size],colors[i%colors.length]!);
    }
  }
  ctx.restore();
}

export function tanksRenderer(canvas: HTMLCanvasElement, playfield: HTMLElement, frame: () => Frame | null, userId: string) {
  const ctx=canvas.getContext('2d');
  if (!ctx) return () => {};
  let floor: HTMLCanvasElement | null=null;
  let frameId=0;
  let observedRound=0;
  const births=new Map<number,number>();
  const shotOrigins=new Map<number,{x:number;y:number}>();
  let field={x:0,y:0,width:0,height:0};
  const resize=()=>{
    const dpr=Math.min(devicePixelRatio||1,2);
    const surface=canvas.getBoundingClientRect(), area=playfield.getBoundingClientRect();
    const width=Math.round(surface.width*dpr), height=Math.round(surface.height*dpr);
    if (canvas.width!==width) canvas.width=width;
    if (canvas.height!==height) canvas.height=height;
    field={x:(area.x-surface.x)*dpr,y:(area.y-surface.y)*dpr,width:area.width*dpr,height:area.height*dpr};
  };
  const observer=new ResizeObserver(resize);
  observer.observe(canvas);
  observer.observe(playfield);
  resize();
  function render(time: number) {
    frameId=requestAnimationFrame(render);
    const sample=frame();
    if (!sample || !ctx || field.width<=0 || field.height<=0) return;
    const { state, previous, received, interval }=sample;
    const { width,height }=state;
    const landscapeFit=Math.min(field.width/width,field.height/height);
    const portraitFit=Math.min(field.width/height,field.height/width);
    const portrait=portraitFit>landscapeFit;
    const scale=Math.max(landscapeFit,portraitFit);
    const blend=Math.max(0,Math.min(1,(time-received)/interval));
    ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.save();
    ctx.translate(field.x+field.width/2,field.y+field.height/2);
    ctx.scale(scale,scale);
    if (portrait) ctx.rotate(Math.PI/2);
    ctx.translate(-width/2,-height/2);
    if (!floor) floor=makeFloor(state);
    ctx.drawImage(floor,0,0);
    if (observedRound!==state.round) {
      observedRound=state.round;
      births.clear();
      shotOrigins.clear();
    }
    const presentEffects=new Set(state.effects.map(effect=>effect.id));
    for (const id of births.keys()) if (!presentEffects.has(id)) births.delete(id);
    for (const box of state.obstacles) {
      const old=previous?.round===state.round?previous.obstacles.find(obstacle=>obstacle.id===box.id):undefined;
      const display=old?{...box,x:old.x+(box.x-old.x)*blend,y:old.y+(box.y-old.y)*blend}:box;
      paintObstacle(ctx,display);
    }
    for (const tank of state.players) {
      if (!tank.alive) continue;
      const old=previous?.round===state.round ? previous.players.find(item=>item.id===tank.id && item.alive) : undefined;
      const delta=old ? Math.atan2(Math.sin(tank.angle-old.angle),Math.cos(tank.angle-old.angle)) : 0;
      paintTank(ctx,old?{...tank,x:old.x+(tank.x-old.x)*blend,y:old.y+(tank.y-old.y)*blend,angle:old.angle+delta*blend}:tank,tank.id===userId,time);
    }
    const titan=state.boss;
    if(titan&&titan.hp>0) {
      const old=previous?.round===state.round?previous.boss:undefined;
      const delta=old?Math.atan2(Math.sin(titan.angle-old.angle),Math.cos(titan.angle-old.angle)):0;
      const display=old?{...titan,x:old.x+(titan.x-old.x)*blend,y:old.y+(titan.y-old.y)*blend,angle:old.angle+delta*blend}:titan;
      paintTitan(ctx,display,time,!!old&&Math.hypot(titan.x-old.x,titan.y-old.y)>.15);
    }
    const liveShots=new Set(state.projectiles.map(shell=>shell.id));
    for (const id of shotOrigins.keys()) if (!liveShots.has(id)) shotOrigins.delete(id);
    for (const shell of state.projectiles) {
      const old=previous?.projectiles.find(item=>item.id===shell.id);
      const display=old?{...shell,x:old.x+(shell.x-old.x)*blend,y:old.y+(shell.y-old.y)*blend}:shell;
      const origin=shotOrigins.get(shell.id)??shell;
      shotOrigins.set(shell.id,origin);
      paintShell(ctx,display,time,Math.hypot(display.x-origin.x,display.y-origin.y));
    }
    for (const effect of state.effects) {
      if (!births.has(effect.id)) births.set(effect.id,time);
      const age=(time-births.get(effect.id)!)/1000;
      if (age<.70) paintEffect(ctx,effect,age);
    }
    ctx.restore();
  }
  frameId=requestAnimationFrame(render);
  return ()=>{ cancelAnimationFrame(frameId); observer.disconnect(); };
}

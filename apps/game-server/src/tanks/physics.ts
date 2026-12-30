type Body = { x: number; y: number; vx: number; vy: number; inverseMass: number };
export type DiscBody = Body & { radius: number };
export type BoxBody = Body & { width: number; height: number; drag?: number };
type Contact = { nx: number; ny: number; depth: number };

const TANK_ACCELERATION = 1250;
const TANK_BRAKING = 3200;
const FREESTANDING_DRAG = 370;
const MAX_COVER_SPEED = 155;
const CONTACT_FRICTION = .16;
const CONTACT_PASSES = 8;
const CONTACT_TOLERANCE = .001;

function drive(body: Body, vx: number, vy: number, maxChange: number) {
  const dx=vx-body.vx, dy=vy-body.vy;
  const change=Math.hypot(dx,dy);
  const ratio=change>maxChange?maxChange/change:1;
  body.vx+=dx*ratio;
  body.vy+=dy*ratio;
}

function constrain(body: DiscBody|BoxBody, width: number, height: number) {
  const circle='radius' in body;
  const min=circle?body.radius:0;
  const maxX=width-(circle?body.radius:body.width), maxY=height-(circle?body.radius:body.height);
  if(body.x<=min) {body.x=min;body.vx=Math.max(0,body.vx);}
  if(body.y<=min) {body.y=min;body.vy=Math.max(0,body.vy);}
  if(body.x>=maxX) {body.x=maxX;body.vx=Math.min(0,body.vx);}
  if(body.y>=maxY) {body.y=maxY;body.vy=Math.min(0,body.vy);}
}

// Contact normals point away from B toward A. A zero restitution impulse removes
// only closing speed, leaving the tangent available for sliding.
function resolve(a: Body,b: Body,{nx,ny,depth}:Contact) {
  const inverseMass=a.inverseMass+b.inverseMass;
  const correction=depth/inverseMass;
  a.x+=nx*correction*a.inverseMass;
  a.y+=ny*correction*a.inverseMass;
  b.x-=nx*correction*b.inverseMass;
  b.y-=ny*correction*b.inverseMass;

  const relativeX=a.vx-b.vx, relativeY=a.vy-b.vy;
  const closing=relativeX*nx+relativeY*ny;
  if (closing>=0) return;
  const normalImpulse=-closing/inverseMass;
  const tangentX=-ny, tangentY=nx;
  const tangentImpulse=-(relativeX*tangentX+relativeY*tangentY)/inverseMass;
  const limit=normalImpulse*CONTACT_FRICTION;
  const friction=Math.max(-limit, Math.min(limit,tangentImpulse));
  const impulseX=nx*normalImpulse+tangentX*friction;
  const impulseY=ny*normalImpulse+tangentY*friction;
  a.vx+=impulseX*a.inverseMass;
  a.vy+=impulseY*a.inverseMass;
  b.vx-=impulseX*b.inverseMass;
  b.vy-=impulseY*b.inverseMass;
}

function discs(a: DiscBody,b: DiscBody):Contact|undefined {
  const dx=a.x-b.x, dy=a.y-b.y, radius=a.radius+b.radius, square=dx*dx+dy*dy;
  if(square>=(radius-CONTACT_TOLERANCE)**2) return;
  const length=Math.sqrt(square);
  return length?{nx:dx/length,ny:dy/length,depth:radius-length}:{nx:1,ny:0,depth:radius};
}

function discBox(tank: DiscBody, box: BoxBody):Contact|undefined {
  const left=tank.x-box.x, top=tank.y-box.y, right=box.width-left, bottom=box.height-top;
  const dx=left<0?left:Math.max(0,-right), dy=top<0?top:Math.max(0,-bottom);
  const square=dx*dx+dy*dy;
  if(square>=(tank.radius-CONTACT_TOLERANCE)**2) return;
  if(square>0) {
    const length=Math.sqrt(square);
    return {nx:dx/length,ny:dy/length,depth:tank.radius-length};
  }
  // A center already inside a box exits through the nearest face.
  const horizontal=Math.min(left,right), vertical=Math.min(top,bottom);
  return horizontal<=vertical
    ? {nx:left<=right?-1:1,ny:0,depth:horizontal+tank.radius}
    : {nx:0,ny:top<=bottom?-1:1,depth:vertical+tank.radius};
}

function boxes(a: BoxBody,b: BoxBody):Contact|undefined {
  const halfX=(a.width+b.width)/2, halfY=(a.height+b.height)/2;
  const dx=a.x-b.x+(a.width-b.width)/2, dy=a.y-b.y+(a.height-b.height)/2;
  const overlapX=halfX-Math.abs(dx), overlapY=halfY-Math.abs(dy);
  if(overlapX<=CONTACT_TOLERANCE||overlapY<=CONTACT_TOLERANCE) return;
  return overlapX<=overlapY
    ? {nx:dx>=0?1:-1,ny:0,depth:overlapX}
    : {nx:0,ny:dy>=0?1:-1,depth:overlapY};
}

export function advanceBodies<Tank extends DiscBody>(
  tanks: readonly Tank[], cover: readonly BoxBody[], arena:{width:number;height:number},
  dt:number, driveAngle:(tank:Tank)=>number|null, driveSpeed:number|((tank:Tank)=>number)
) {
  const movable=cover.filter(box=>box.inverseMass>0);
  const bodies=[...tanks,...movable];
  for(const tank of tanks){
    const angle=driveAngle(tank);
    if(angle===null) drive(tank,0,0,TANK_BRAKING*dt);
    else {
      const speed=typeof driveSpeed==='number'?driveSpeed:driveSpeed(tank);
      drive(tank,Math.cos(angle)*speed,Math.sin(angle)*speed,TANK_ACCELERATION*dt);
    }
  }
  for(const box of movable) {
    const speed=Math.hypot(box.vx,box.vy);
    if(!speed) continue;
    const ratio=Math.max(0,Math.min(speed,MAX_COVER_SPEED)-(box.drag??FREESTANDING_DRAG)*dt)/speed;
    box.vx*=ratio;
    box.vy*=ratio;
  }
  for(const body of bodies) {
    body.x+=body.vx*dt;
    body.y+=body.vy*dt;
    constrain(body,arena.width,arena.height);
  }

  // Small fixed substeps and bounded passes resolve simultaneous contacts without
  // a tank or crate being moved through a wall by a neighboring correction.
  for(let pass=0;pass<CONTACT_PASSES;pass++) {
    let corrected=false;
    for(const [i,tank] of tanks.entries()) {
      for(let j=i+1;j<tanks.length;j++) {
        const other=tanks[j]!, contact=discs(tank,other);
        if(!contact) continue;
        resolve(tank,other,contact);
        corrected=true;
      }
      for(const box of cover) {
        const contact=discBox(tank,box);
        if(!contact) continue;
        resolve(tank,box,contact);
        corrected=true;
      }
    }
    for(const [i,box] of movable.entries()) {
      for(let j=i+1;j<movable.length;j++) {
        const other=movable[j]!, contact=boxes(box,other);
        if(!contact) continue;
        resolve(box,other,contact);
        corrected=true;
      }
      for(const wall of cover) {
        if(wall.inverseMass>0) continue;
        const contact=boxes(box,wall);
        if(!contact) continue;
        resolve(box,wall,contact);
        corrected=true;
      }
    }
    if(!corrected) break;
    for(const body of bodies) constrain(body,arena.width,arena.height);
  }
}

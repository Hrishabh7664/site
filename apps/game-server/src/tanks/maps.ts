import type { BoxBody } from './physics.js';

export type CoverKind = 'steel' | 'wood' | 'barrel';
export type Obstacle = BoxBody & { id: number; kind: CoverKind; hp: number; destructible: boolean; drag: number };
type Point = { x: number; y: number };
type CoverPlacement = [kind: CoverKind, x: number, y: number, width: number, height: number, lightweight?: boolean];
export type TankMap = {
  width: number;
  height: number;
  spawns: readonly Point[];
  cover: readonly CoverPlacement[];
  boss?: { spawn: Point; patrol: readonly Point[] };
};

const SIZE = { width:1100, height:800 };
const material = {
  steel: {hp:1,inverseMass:0,destructible:false,drag:370},
  wood: {hp:2,inverseMass:.8,destructible:true,drag:370},
  barrel: {hp:1,inverseMass:1.12,destructible:true,drag:270},
} as const;

const legacyCover: Record<string, readonly CoverPlacement[]> = {
  Dust: [
    ['steel', 267, 315, 118, 43], ['steel', 715, 442, 118, 43],
    ['wood', 478, 283, 54, 54], ['wood', 535, 283, 54, 54],
    ['wood', 511, 463, 54, 54], ['wood', 568, 463, 54, 54],
    ['steel', 240, 489, 47, 89], ['steel', 813, 222, 47, 89],
    ['wood', 206, 184, 56, 54], ['wood', 838, 562, 56, 54],
    ['wood', 784, 120, 46, 47], ['wood', 270, 633, 46, 47],
    ['steel', 355, 139, 102, 35, true], ['steel', 643, 626, 102, 35, true],
    ['wood', 637, 240, 48, 48], ['wood', 415, 512, 48, 48],
  ],
  Bunker: [
    ['steel', 450, 357, 200, 86], ['steel', 228, 319, 42, 149], ['steel', 830, 332, 42, 149],
    ['wood', 345, 267, 55, 55], ['wood', 700, 478, 55, 55],
    ['wood', 349, 482, 55, 55], ['wood', 696, 263, 55, 55],
    ['steel', 195, 166, 112, 33, true], ['steel', 793, 601, 112, 33, true],
    ['steel', 590, 171, 102, 33], ['steel', 408, 596, 102, 33],
    ['wood', 839, 190, 52, 48], ['wood', 209, 562, 52, 48],
    ['wood', 463, 216, 50, 50], ['wood', 587, 534, 50, 50],
  ],
};

const SPAWNS = [
  { x: 106, y: 400 }, { x: 133, y: 115 }, { x: 550, y: 106 }, { x: 967, y: 115 },
  { x: 994, y: 400 }, { x: 967, y: 685 }, { x: 550, y: 694 }, { x: 133, y: 685 },
];
function mirror(placements: readonly CoverPlacement[]): CoverPlacement[] {
  return [...placements,...placements.map(([kind,x,y,width,height,lightweight]):CoverPlacement=>
    [kind,SIZE.width-x-width,SIZE.height-y-height,width,height,lightweight])];
}

const layout=(cover:readonly CoverPlacement[]):TankMap=>({...SIZE,spawns:SPAWNS,cover});

export const TANK_MAPS:Readonly<Record<string,TankMap>> = {
  Dust:layout(legacyCover.Dust!),
  // Keep the definition for admitted rooms and historical identifiers.
  Bunker:layout(legacyCover.Bunker!),
  Scrapyard:layout(mirror([
    ['steel',216,301,96,36],['steel',372,189,68,32,true],
    ['wood',247,151,48,48],['wood',300,154,48,48],['barrel',305,224,42,42],
    ['barrel',365,329,42,42],['wood',432,321,48,48],
    ['barrel',464,212,42,42],['wood',524,241,48,48],['barrel',600,257,42,42],
    ['steel',649,169,103,36],['wood',772,165,46,46],
    ['barrel',741,227,42,42],['wood',871,230,47,47],
    ['wood',297,400,48,48],['barrel',436,485,42,42],
  ])),
  Labyrinth:layout(mirror([
    ['steel',213,185,177,26],['steel',364,211,26,115],
    ['steel',176,251,26,103],['steel',202,329,73,25],
    ['steel',251,418,26,127],['steel',277,520,113,25],
    ['steel',443,153,25,147],['steel',468,275,102,25],
    ['steel',639,175,25,148],['steel',664,175,169,26],
    ['steel',810,250,26,113],['steel',718,339,92,24],
    ['steel',485,339,130,24],['wood',313,263,33,33],
  ])),
  'Iron Titan': {
    ...layout(mirror([
      ['steel',228,268,111,34],['steel',352,141,39,118],['steel',703,144,103,37],
      ['steel',814,262,36,71],['wood',450,203,49,50],['wood',599,218,48,48],
      ['wood',313,474,55,48],['barrel',429,292,41,41],['barrel',735,303,41,41],
      ['wood',856,176,40,44],
    ])),
    boss:{spawn:{x:550,y:400},patrol:[{x:365,y:400},{x:550,y:353},{x:735,y:400},{x:550,y:447}]},
  },
};

export function getTankMap(name:string):TankMap {
  return Object.hasOwn(TANK_MAPS,name)?TANK_MAPS[name]!:TANK_MAPS.Dust!;
}

export function makeCover(map:TankMap):Obstacle[] {
  return map.cover.map(([kind,x,y,width,height,lightweight],id)=>{
    const properties=material[kind];
    return {id,kind,x,y,width,height,vx:0,vy:0,...properties,inverseMass:lightweight ? .32 : properties.inverseMass};
  });
}

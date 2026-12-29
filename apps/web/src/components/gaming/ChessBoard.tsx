import { useRef, useState, type CSSProperties, type PointerEvent } from 'react';

export type PieceKind = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type Color = 'w' | 'b';
export type Square = string;
export const pieceNames: Record<PieceKind, string> = { p:'Pawn', n:'Knight', b:'Bishop', r:'Rook', q:'Queen', k:'King' };
const files = 'abcdefgh';
const silhouettes: Record<PieceKind,string> = {
  p:'M24 8a7 7 0 0 1 3 13l2 9 7 7H12l7-7 2-9a7 7 0 0 1 3-13Z',
  n:'M13 36c0-9 9-11 12-17l-5 2-6-1-3-4 10-8 1-5 5 5c8 1 11 8 11 15l-2 13Z',
  b:'M24 5c3 2 11 9 11 16a11 11 0 0 1-6 10l7 5H12l7-5a11 11 0 0 1-6-10c0-7 8-14 11-16Z',
  r:'M10 10h6v6h5v-6h6v6h5v-6h6v12l-6 5v7l5 3H11l5-3v-7l-6-5Z',
  q:'m7 14 9 7 3-10 5 10 5-10 3 10 9-7-7 17 3 6H11l3-6Z',
  k:'M22 3h4v5h5v4h-5v5c4-6 14-4 14 3 0 5-4 8-7 11l4 6H11l4-6c-3-3-7-6-7-11 0-7 10-9 14-3v-5h-5V8h5Z'
};
const accents: Partial<Record<PieceKind,string>> = {
  n:'M25 12h1m2 7c6 6 5 12 3 16', b:'m27 12-6 12m-2 7h10',
  r:'M12 22h24m-20 5h16', q:'M15 29h18', k:'M24 18v12m-9 1h18', p:'M20 22h8'
};

// Original Guild pieces drawn on a 48-unit artboard.
export function ChessPiece({ kind, color }: {kind:PieceKind;color:Color}) {
  const light = color === 'w';
  return <svg viewBox="0 0 48 48" className="chess-piece" aria-hidden="true">
    <g fill={light?'#f2dfb6':'#30384b'} stroke={light?'#4a3b38':'#111624'} strokeWidth="1.65" strokeLinejoin="round">
      <path d={silhouettes[kind]}/>
      {kind==='q'&&[7,19,29,41].map((x,index)=><circle key={x} cx={x} cy={index===0||index===3?13:10} r="2.4"/>)}
      <path d="M13 36h22l6 4v4H7v-4Z"/>
    </g>
    <path d={`M10 41h28 ${accents[kind]??''}`} fill="none" opacity=".78" stroke={light?'#ab835d':'#8995a7'} strokeWidth="1.6" strokeLinecap="round"/>
  </svg>;
}

export function fenPieces(fen: string) {
  const board: Record<Square,{kind:PieceKind;color:Color}> = {};
  fen.split(' ')[0].split('/').forEach((row,index) => {
    let file = 0;
    for (const symbol of row) {
      if (/[1-8]/.test(symbol)) file += Number(symbol);
      else board[`${files[file++]}${8-index}`] = { kind:symbol.toLowerCase() as PieceKind, color:symbol===symbol.toUpperCase()?'w':'b' };
    }
  });
  return board;
}

type Motion = { from:Square; to:Square; key:string };
type Props = {
  fen:string; orientation:Color; selected:Square|null; checked:Square|undefined;
  legal:Array<{to:Square;captured?:PieceKind}>; previous?:Motion; premove?:[Square,Square]; animated:boolean;
  onSelect:(square:Square)=>void; onDrag:(from:Square,to:Square)=>void; canPick:(square:Square)=>boolean;
};
export function ChessBoard({ fen,orientation,selected,checked,legal,previous,premove,animated,onSelect,onDrag,canPick }:Props) {
  const pieces = fenPieces(fen);
  const drag = useRef<{ from:Square;x:number;y:number;id:number }|null>(null);
  const suppressClick = useRef(false);
  const [ghost,setGhost] = useState<{from:Square;x:number;y:number;size:number}|null>(null);
  const rows = orientation === 'w' ? [8,7,6,5,4,3,2,1] : [1,2,3,4,5,6,7,8];
  const columns = orientation === 'w' ? [...files] : [...files].reverse();
  const start = (event:PointerEvent<HTMLDivElement>) => {
    suppressClick.current = false;
    const square = (event.target as HTMLElement).closest<HTMLElement>('[data-square]')?.dataset.square;
    if (event.button !== 0 || !square || !canPick(square)) return;
    drag.current = { from:square,x:event.clientX,y:event.clientY,id:event.pointerId };
  };
  const move = (event:PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    if (!active || active.id !== event.pointerId || (!ghost && Math.hypot(event.clientX-active.x,event.clientY-active.y)<7)) return;
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.setPointerCapture(event.pointerId);
    setGhost({from:active.from,x:event.clientX,y:event.clientY,size:event.currentTarget.clientWidth/8});
  };
  const end = (event:PointerEvent<HTMLDivElement>) => {
    const active = drag.current;
    drag.current = null;
    if (!ghost || !active) return;
    const target = document.elementFromPoint(event.clientX,event.clientY)?.closest<HTMLElement>('[data-square]');
    suppressClick.current = true;
    setGhost(null);
    if (target?.dataset.square && event.currentTarget.contains(target)) onDrag(active.from,target.dataset.square);
  };
  const delta = previous && [
    columns.indexOf(previous.from[0])-columns.indexOf(previous.to[0]),
    rows.indexOf(Number(previous.from[1]))-rows.indexOf(Number(previous.to[1]))
  ];
  return <div className="chess-board" role="grid" aria-label="Chess board" data-orientation={orientation}
    onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={()=>{drag.current=null;setGhost(null);}}>
    {rows.map((rank,y)=><div role="row" key={rank} className="chess-board-row">
      {columns.map((file,x)=>{
        const square = `${file}${rank}`, piece = pieces[square], target = legal.find(move=>move.to===square);
        const animate = animated && previous?.to===square && delta;
        const classes = ['chess-square',(x+y)%2?'dark':'light',previous?.from===square||previous?.to===square?'previous':'',
          selected===square?'selected':'',checked===square?'checked':'',premove?.includes(square)?'queued':''].join(' ');
        return <button type="button" role="gridcell" key={square} data-square={square} className={classes}
          aria-label={`${square} ${piece?`${piece.color==='w'?'white':'black'} ${pieceNames[piece.kind]}`:'empty'}${target?', legal move':''}`}
          onClick={()=>{
            if (suppressClick.current) { suppressClick.current=false; return; }
            onSelect(square);
          }}>
          {x===0&&<span className="chess-coordinate rank" aria-hidden="true">{rank}</span>}
          {y===7&&<span className="chess-coordinate file" aria-hidden="true">{file}</span>}
          {target&&<span className={`chess-target ${target.captured?'capture':''}`} aria-hidden="true"/>}
          {piece&&ghost?.from!==square&&<span key={animate?previous!.key:square} className={animate?'chess-piece-wrap moved':'chess-piece-wrap'}
            style={animate?{'--move-x':`${delta[0]*100}%`,'--move-y':`${delta[1]*100}%`} as CSSProperties:undefined}>
            <ChessPiece {...piece}/>
          </span>}
        </button>;
      })}
    </div>)}
    {ghost&&pieces[ghost.from]&&<span className="chess-drag-ghost" style={{left:ghost.x,top:ghost.y,width:ghost.size}}><ChessPiece {...pieces[ghost.from]}/></span>}
  </div>;
}

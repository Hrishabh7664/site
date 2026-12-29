import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Chess } from 'chess.js';
import { ChessSimulation, hasMatingMaterial } from '../dist/chess/index.js';

function match(mode='blitz',fen) {
  let now=0;
  const game=new ChessSimulation({players:[{id:'white'},{id:'black'}],config:{mode}},()=>now,fen?new Chess(fen):undefined);
  const advance=ms=>{now+=ms;game.tick(1);};
  game.addPlayer('white');
  game.addPlayer('black');
  return {game,advance};
}
const play=(game,id,from,to,promotion)=>game.input(id,{seq:1,from,to,promotion});

test('chess rejects illegal and out of turn moves and detects checkmate',()=>{
  const {game}=match();
  play(game,'black','e7','e5');
  play(game,'white','e2','e5');
  assert.equal(game.snapshot('white').moves.length,0);
  play(game,'white','f2','f3');play(game,'white','g2','g4');
  assert.equal(game.snapshot('white').moves.length,1);
  play(game,'black','e7','e5');play(game,'white','g2','g4');play(game,'black','d8','h4');
  assert.equal(game.snapshot('white').reason,'checkmate');
  assert.deepEqual(game.snapshot('white').moves,['f3','e5','g4','Qh4#']);
  assert.equal(game.result()[1].winner,true);
});

test('legal targets, castling, en passant, and required promotion come from the server',()=>{
  const castle=match('blitz','r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1').game;
  assert.ok(castle.snapshot('white').legalMoves.some(move=>move.from==='e1'&&move.to==='g1'));
  assert.equal(castle.snapshot('black').legalMoves.length,0);
  play(castle,'white','e1','g1');
  assert.equal(castle.chess.get('f1').type,'r');
  assert.equal(castle.snapshot('black').history[0].san,'O-O');
  const passant=match('blitz','4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1').game;
  play(passant,'white','e5','d6');
  assert.equal(passant.chess.get('d5'),undefined);
  assert.equal(passant.snapshot('white').history[0].captured,'p');
  const promotion=match('blitz','7k/P7/8/8/8/8/8/7K w - - 0 1').game;
  play(promotion,'white','a7','a8');
  play(promotion,'white','a7','a8','k');
  assert.equal(promotion.snapshot('white').moves.length,0);
  assert.equal(promotion.snapshot('white').legalMoves.filter(move=>move.to==='a8').length,4);
  play(promotion,'white','a7','a8','n');
  assert.equal(promotion.chess.get('a8').type,'n');
  assert.equal(promotion.snapshot('white').reason,'insufficient_material');
});

test('chess detects repetition, fifty moves, stalemate, agreement and resignation',()=>{
  const {game}=match();
  for(let round=0;round<2;round++){play(game,'white','g1','f3');play(game,'black','g8','f6');play(game,'white','f3','g1');play(game,'black','f6','g8');}
  assert.equal(game.snapshot('white').reason,'repetition');
  assert.equal(game.result()[0].score,.5);
  const fifty=match('blitz','4k3/8/8/8/8/8/8/R3K3 w - - 99 50').game;
  play(fifty,'white','a1','a2');
  assert.equal(fifty.snapshot('white').reason,'fifty_moves');
  const stale=match('blitz','k7/8/1QK5/8/8/8/8/8 w - - 0 1').game;
  play(stale,'white','b6','c7');
  assert.equal(stale.snapshot('white').reason,'stalemate');
  const agreed=match().game;
  agreed.input('white',{seq:1,offerDraw:true});
  agreed.input('white',{seq:2,acceptDraw:true});
  assert.equal(agreed.finished(),false);
  agreed.input('black',{seq:1,acceptDraw:true});
  assert.equal(agreed.snapshot('white').reason,'agreement');
  const resigned=match().game;
  resigned.input('white',{seq:1,resign:true});
  assert.equal(resigned.result()[1].winner,true);
});

test('3+0 and 10+0 independently track active clock and reconnect without reset',()=>{
  for(const [mode,initial] of [['blitz',180000],['rapid',600000]]){
    const {game,advance}=match(mode);
    advance(2100);
    assert.equal(game.snapshot('white').whiteMs,initial-2100);
    assert.equal(game.snapshot('white').blackMs,initial);
    play(game,'white','e2','e4');
    game.removePlayer('black');advance(1500);game.addPlayer('black');
    assert.equal(game.snapshot('black').blackMs,initial-1500);
    assert.equal(game.snapshot('black').whiteMs,initial-2100);
    advance(initial);
    assert.equal(game.snapshot('black').reason,'clock');
    assert.equal(game.result()[0].winner,true);
    play(game,'black','e7','e5');
    assert.deepEqual(game.snapshot('white').moves,['e4']);
  }
});

test('timeout draws with no possible mate by material and allows helpmate material',()=>{
  const bare=match('blitz','4k3/8/8/8/8/8/8/R3K3 w - - 0 1');
  bare.advance(180000);
  assert.equal(bare.game.snapshot('white').reason,'timeout_insufficient_material');
  assert.equal(bare.game.result()[0].score,.5);
  assert.equal(hasMatingMaterial(new Chess('4k1n1/8/8/8/8/8/8/Q3K3 w - - 0 1'),'b'),false);
  assert.equal(hasMatingMaterial(new Chess('4k1n1/8/8/8/8/8/P7/4K3 w - - 0 1'),'b'),true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {DECK,rng,invariant} from '../core/engine.mjs';
import {startTable,view,act,preview,auto,done} from '../core/table.mjs';
import {publicContributors} from '../core/contributors.mjs';
import {awareness,moveSummary,newCompletedTurn,seatColor,revealMeld} from '../client/awareness.mjs';

const players=[{id:'a',name:'Alice'},{id:'b',name:'Bob'}];
function fixture(){
 const t=startTable(players,2,rng(12),0);
 t.players=players.map(p=>({...p,bot:false}));
 const hands=[[0,1,2,10,20,30,40],[3,4,11,21,31,41,50]],pile=[51];
 Object.assign(t.g,{hands,pile,stock:DECK.filter(c=>!hands.flat().includes(c)&&!pile.includes(c)),melds:[],turn:0,phase:'draw',known:[[],[]]});
 invariant(t.g);return t;
}
function draw(t){act(t,t.players[t.g.turn].id,{type:'draw',source:'stock',rev:t.rev},rng(3),0);}
function play(t,ops,discard){act(t,t.players[t.g.turn].id,{type:'play',ops,discard,rev:t.rev},rng(3),0);invariant(t.g);}
function pass(t){draw(t);play(t,[],t.g.hands[t.g.turn][0]);}

test('each public card retains its actual contributor across layoff, eight-move history truncation and serialization',()=>{
 const t=fixture();draw(t);play(t,[{type:'meld',cards:[0,1,2]}],10);
 draw(t);play(t,[{type:'lay',index:0,card:3},{type:'lay',index:0,card:4}],11);
 const expected={0:0,1:0,2:0,3:1,4:1};assert.deepEqual(view(t,'a').contributors,expected);assert.deepEqual(view(t,'b').contributors,expected);assert.deepEqual(view(t,'spectator').contributors,expected);
 assert.equal(t.g.melds[0].owner,0);assert.equal(view(t,'a').turnNumber,2);
 for(let i=0;i<10;i++)pass(t);
 assert.equal(t.history.length,8);assert(t.history.every(h=>!h.ops.length));
 const restored=JSON.parse(JSON.stringify(t));assert.deepEqual(view(restored,'a').contributors,expected);
 assert.deepEqual(view(startTable(players,2,rng(1),0),'a').contributors,{});
});
test('legacy snapshots recover only witnessed cards; unknown contributions remain neutral',()=>{
 const t=fixture();draw(t);play(t,[{type:'meld',cards:[0,1,2]}],10);draw(t);play(t,[{type:'lay',index:0,card:3}],11);
 delete t.contributors;t.history=t.history.slice(0,1);
 assert.deepEqual(view(t,'a').contributors,{3:1});assert(!Object.hasOwn(t,'contributors'));
 pass(t);assert.deepEqual(t.contributors,{3:1});
 assert.deepEqual(publicContributors(t.g.melds,t.history,{0:0,3:1,10:0,1:99,2:-1},2),{0:0,3:1});
});
test('staged cards remain private, atomic invalid play does not record contributors',()=>{
 const t=fixture();draw(t);const v=view(t,'a'),p=preview(v.hand,v.melds,[{type:'meld',cards:[0,1,2]}],0);
 assert.equal(p.melds.length,1);assert.deepEqual(view(t,'b').contributors,{});
 const old=JSON.stringify(t);assert.throws(()=>play(t,[{type:'meld',cards:[0,1,2]}],99));assert.equal(JSON.stringify(t),old);
});
test('last move distinguishes actual actor from meld owner, survives draw and presence updates',()=>{
 const t=fixture();draw(t);play(t,[{type:'meld',cards:[0,1,2]}],10);const before=view(t,'a');draw(t);const afterDraw=view(t,'a');assert(!newCompletedTurn(before,afterDraw));
 play(t,[{type:'lay',index:0,card:3},{type:'lay',index:0,card:4}],11);const after=view(t,'a'),a=awareness(after);
 assert(newCompletedTurn(afterDraw,after));assert(!newCompletedTurn(after,structuredClone(after)));assert.equal(a.last.player,1);assert.deepEqual(a.affected,[0]);assert.deepEqual([...a.recentCards],[3,4]);assert.deepEqual(moveSummary(a.last),{meld:[],add:[3,4],count:2,discard:11});assert.equal(a.latestBySeat.get(0).player,0);
 draw(t);assert.deepEqual([...awareness(view(t,'a')).recentCards],[3,4]);
 assert(!newCompletedTurn(after,{...after,turnNumber:0,rev:after.rev+1,history:[]}));assert.equal(new Set(Array.from({length:6},(_,i)=>seatColor(i))).size,6);
});
test('six-seat simulations never attribute hidden cards or change the card invariant',()=>{
 for(let seed=1;seed<=25;seed++){
  const random=rng(seed),t=startTable(players,6,random,0),expected={};
  while(!done(t)){
   auto(t,random,t.deadline);invariant(t.g);
   const last=t.history[0];if(last)for(const op of last.ops)for(const c of op.type==='meld'?op.cards:[op.card])expected[c]=last.player;
   for(const id of [t.players[0].id,'spectator'])assert.deepEqual(view(t,id).contributors,expected);
  }
 }
});
test('follow only scrolls the meld container and does not move already visible groups',()=>{
 const container={scrollTop:100,getBoundingClientRect:()=>({top:20,bottom:120,height:100})};
 const group=(top,bottom)=>({getBoundingClientRect:()=>({top,bottom,height:bottom-top})});
 assert(!revealMeld(container,group(30,90)));assert.equal(container.scrollTop,100);
 assert(revealMeld(container,group(140,180)));assert.equal(container.scrollTop,160);
 assert(revealMeld(container,group(0,80)));assert.equal(container.scrollTop,140);
});

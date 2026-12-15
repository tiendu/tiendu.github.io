import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeHand,layoffOps,canComplete} from '../client/suggest.mjs';
import {preview,startTable,act,view} from '../core/table.mjs';
import {DECK,rng,valid,invariant} from '../core/engine.mjs';
import {plans} from '../ai/legacy.mjs';
const run={owner:1,cards:[30,31,32]}; // 5–7 clubs
const hand=[28,29,33,10,23,49,12];

test('multi-card layoffs extend both ends in a valid order regardless of selection order',()=>{
 for(const cards of [[28,29,33],[33,28,29],[29,33,28]]){
  const ops=layoffOps(run,cards,0);assert.equal(ops.length,3);assert.equal(ops[0].card,29);
  const p=preview(hand,[run],ops,0);assert.deepEqual(p.hand,[10,23,49,12]);assert(valid(p.melds[0].cards));assert.equal(p.melds[0].cards.length,6);
 }
 assert.equal(layoffOps(run,[28,33],0),null); // gap
 assert.equal(layoffOps(run,[29,29],0),null); // duplicate
 assert.equal(layoffOps(run,[29,12],0),null); // mixed suits
 assert.equal(layoffOps(run,[],0),null);
 assert.deepEqual(layoffOps({cards:[0,13,26]},[39],2),[{type:'lay',index:2,card:39}]);
});
test('suggest finds mixed winning batch and hints without mutating the hand or table',()=>{
 const melds=[run],before=JSON.stringify([hand,melds]),a=analyzeHand(hand,melds);
 assert.equal(a.choices[0].left.length,0);assert.equal(a.choices[0].cards.length,6);assert.equal(a.choices[0].discard,12);
 assert(a.choices[0].ops.some(o=>o.type==='meld'));assert(a.choices[0].ops.some(o=>o.type==='lay'));
 for(const c of [28,29,33])assert(a.layCards.has(c));for(const c of [10,23,49])assert(a.meldCards.has(c));assert(a.targets.has(0));
 assert.equal(JSON.stringify([hand,melds]),before);assert.deepEqual(analyzeHand([...hand].reverse(),melds),a);
});
test('suggestion does not immediately discard the taken card or strand it',()=>{
 const a=analyzeHand(hand,[run],12);assert(a.choices.length);assert(a.choices.every(p=>p.discard!==12));
 assert.equal(canComplete([12],[run],12),false);assert.equal(canComplete([33],[run],33),true);
 assert.equal(canComplete([12,3],[run],12),true);assert.equal(canComplete([],[run],12),true);
 assert.equal(analyzeHand([0,13],[],13).choices.length,0);
});
test('suggestions use the existing authoritative play protocol and preserve all cards',()=>{
 const t=startTable([{id:'a',name:'A'},{id:'b',name:'B'}],2,rng(1),0),g=t.g;
 g.turn=0;g.phase='play';g.hands=[[...hand],[1,2,3]];g.melds=[structuredClone(run)];g.pile=[4];g.stock=DECK.filter(c=>![...g.hands.flat(),...run.cards,4].includes(c));g.known=[[],[]];g.taken=null;invariant(g);
 const a=analyzeHand(g.hands[0],g.melds).choices[0];
 const msg={type:'play',ops:a.ops,discard:a.discard,rev:t.rev};assert(JSON.stringify(msg).length<=512);act(t,t.players[0].id,msg,rng(2),0);invariant(g);assert.equal(g.winner,0);assert.equal(view(t,t.players[0].id).hand.length,0);
});
test('top suggested batches match the legal-plan oracle across sampled hands',()=>{
 const random=rng(143);let checked=0;
 for(let i=0;i<100;i++){
  const pool=DECK.filter(c=>!run.cards.includes(c));const h=[];for(let j=0;j<8;j++)h.push(pool.splice(Math.floor(random()*pool.length),1)[0]);const taken=i%2?h[0]:null;
  const choices=analyzeHand(h,[run],taken).choices,oracle=plans(h,[run],taken).filter(p=>p.ops.length);
  assert(choices.length<=12);if(!oracle.length){assert.equal(choices.length,0);continue;}checked++;
  assert.equal(choices[0].left.length,Math.min(...oracle.map(p=>p.left.length)));
  for(const c of choices){const p=preview(h,[run],c.ops,0);assert.deepEqual([...p.hand].filter(x=>x!==c.discard).sort((a,b)=>a-b),[...c.left].sort((a,b)=>a-b));assert(c.discard===null?!p.hand.length:p.hand.includes(c.discard)&&c.discard!==taken);}
 }
 assert(checked>20);
});

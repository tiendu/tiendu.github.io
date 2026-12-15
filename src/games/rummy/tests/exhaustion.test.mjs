import test from 'node:test';
import assert from 'node:assert/strict';
import {DECK,draw,apply,invariant,rng,observation,STALEMATE_ROUNDS} from '../core/engine.mjs';
import {startTable,act,auto,view,done,prepareTurn} from '../core/table.mjs';
import {decide,PROFILES} from '../ai/ai.mjs';
import {command,tick,roomView} from '../server/room.mjs';

// Every fixture contains all 52 cards, including the cards already melded.
function exhausted(n=2){
 const t=startTable(Array.from({length:n},(_,i)=>({id:`p${i}`,name:`P${i}`})),n,rng(1),0);
 const first=Math.min(n,3)*2,second=(n-Math.min(n,3))*2;
 const hands=Array.from({length:n},(_,i)=>i<3?[2*i,2*i+1]:[13+2*(i-3),14+2*(i-3)]);
 Object.assign(t.g,{hands,stock:[],pile:[26],melds:[DECK.slice(first,13),DECK.slice(13+second,26),DECK.slice(27,39),DECK.slice(39,52)].map(cards=>({owner:0,cards})),known:hands.map(()=>[])});
 invariant(t.g);return t;
}
function take(t){const p=t.g.turn,id=t.players[p].id;prepareTurn(t,rng(2));if(t.g.phase==='draw')act(t,id,{type:'draw',source:'pile',rev:t.rev},rng(2),0);return {id,p};}
function pass(t){const {id,p}=take(t);act(t,id,{type:'play',ops:[],discard:t.g.hands[p].find(c=>c!==t.g.taken),rev:t.rev},rng(3),0);invariant(t.g);}

test('forced discard loops end after exactly three full rounds for 2–6 seats',()=>{
 for(let n=2;n<=6;n++){
  const t=exhausted(n),limit=STALEMATE_ROUNDS*n;
  assert.equal(view(t,t.players[0].id).canDrawStock,false);
  for(let i=1;i<=limit;i++){assert(!done(t));pass(t);assert.equal(t.g.forcedNoProgress,i);}
  assert(done(t));assert.equal(t.g.winner,null);assert.equal(t.g.stallReason,'no-progress');assert.equal(t.deadline,0);
  const v=view(t,t.players[0].id);assert.equal(v.forcedLimit,limit);assert.equal(v.results.length,n);assert(v.sessionStats.every(r=>r.wins===0));
 }
});
test('last stock draw is not a forced turn; invalid draws are atomic',()=>{
 const t=exhausted();const g=t.g;g.stock.push(g.hands[0].pop());invariant(g);
 const id=t.players[0].id;act(t,id,{type:'draw',source:'stock',rev:t.rev},rng(2),0);
 act(t,id,{type:'play',ops:[],discard:g.hands[0][0],rev:t.rev},rng(2),0);
 assert.equal(g.forcedNoProgress,0);
 const u=exhausted(),before=JSON.stringify(u);assert.throws(()=>act(u,u.players[0].id,{type:'draw',source:'stock',rev:0},rng(1),0),/empty stock/);assert.equal(JSON.stringify(u),before);
});
test('recycled stock preserves top discard, hides drawn card, and reports public event',()=>{
 const t=exhausted(),g=t.g;g.pile.unshift(g.hands[0].pop(),g.hands[1].pop());invariant(g);
 g.forcedNoProgress=4;const id=t.players[0].id;act(t,id,{type:'draw',source:'stock',rev:0},rng(3),0);
 assert.deepEqual(g.pile,[26]);assert.equal(g.stock.length,1);assert.equal(g.recycles,1);assert.equal(view(t,t.players[1].id).source.card,null);assert.equal(view(t,id).source.recycled,true);
 act(t,id,{type:'play',ops:[],discard:g.hands[0][0],rev:t.rev},rng(3),0);
 assert.equal(g.forcedNoProgress,0);assert.equal(t.history[0].recycled,true);assert.equal(t.history[0].took,null);invariant(g);
});
test('layoff resets the forced-turn counter; a win takes priority over draw limits',()=>{
 const t=exhausted(2);t.g.turn=1;t.g.forcedNoProgress=5;
 let {id}=take(t);act(t,id,{type:'play',ops:[{type:'lay',index:0,card:3}],discard:2,rev:t.rev},rng(1),0);
 assert.equal(t.g.forcedNoProgress,0);assert(!done(t));invariant(t.g);
 const u=exhausted(2);u.g.turn=1;u.g.forcedNoProgress=5;u.g.moves=239;
 ({id}=take(u));act(u,id,{type:'play',ops:[{type:'lay',index:0,card:3},{type:'lay',index:2,card:26}],discard:2,rev:u.rev},rng(1),0);
 assert.equal(u.g.winner,1);assert.equal(u.g.stalled,false);invariant(u.g);
});
test('legacy saved tables without counters stay readable and progress normally',()=>{
 const t=exhausted();delete t.g.forcedNoProgress;delete t.g.stallReason;
 assert.equal(view(t,t.players[0].id).forcedNoProgress,0);pass(t);assert.equal(t.g.forcedNoProgress,1);assert(!done(t));
});
test('runtime AI takes the only legal draw and produces legal endgame plans',()=>{
 for(const style of Object.keys(PROFILES)){
  const t=exhausted(6);t.players[0].profile=style;
  assert.equal(decide(observation(t.g,0),style),'pile');auto(t,rng(4),0);invariant(t.g);assert.equal(t.rev,done(t)?2:3);
 }
});
test('online room applies forced draws and returns final standings without awarding wins',()=>{
 const t=exhausted(6),r={room:'123456',host:t.players[0].id,seats:6,players:t.players.map(p=>({id:p.id,name:p.name})),table:t},online=new Set(t.players.map(p=>p.id));
 for(let i=0;i<18;i++){
  const p=t.g.turn,id=t.players[p].id;assert.equal(roomView(r,id,online).table.results,null);
  prepareTurn(t,rng(1));assert.equal(t.g.phase,'play');
  command(r,id,{type:'play',ops:[],discard:t.g.hands[p].find(c=>c!==t.g.taken),rev:t.rev},online,rng(1),0);
 }
 const v=roomView(r,r.host,online).table;assert.equal(v.stallReason,'no-progress');assert.equal(v.results.length,6);assert(v.sessionStats.every(s=>!s.wins));assert.equal(tick(r,100000,rng(1)),false);
});
test('240-turn safeguard remains independent of forced-draw counter',()=>{
 const t=exhausted();t.g.moves=239;pass(t);assert.equal(t.g.stallReason,'turn-limit');assert(done(t));
});

test('stock automatically refills before the next player sees the draw phase',()=>{
 const t=exhausted(),g=t.g;
 g.stock.push(g.hands[0].pop());
 const id=t.players[0].id;
 act(t,id,{type:'draw',source:'stock',rev:0},rng(7),0);
 assert.equal(g.stock.length,0);assert.equal(g.recycles,0);
 const discarded=g.hands[0][0];
 act(t,id,{type:'play',ops:[],discard:discarded,rev:t.rev},rng(7),0);
 assert.equal(g.phase,'draw');assert.equal(g.turn,1);assert.deepEqual(g.stock,[26]);assert.deepEqual(g.pile,[discarded]);
 assert.equal(g.recycles,1);assert.equal(t.history[0].recycledAfter,true);assert.equal(t.history[0].recycled,false);
 const next=view(t,t.players[1].id);assert.equal(next.stock,1);assert(next.canDrawStock);assert.equal(next.discard,discarded);assert.equal(next.results,null);
 // The next player can still take the face-up discard instead of drawing stock.
 act(t,t.players[1].id,{type:'draw',source:'pile',rev:t.rev},rng(8),0);
 assert.equal(g.taken,discarded);assert.equal(g.stock.length,1);assert.equal(g.recycles,1);invariant(g);
});

test('automatic reshuffle is seeded and keeps the latest discard out of the stock',()=>{
 function finish(seed){
  const t=exhausted(6),g=t.g;
  g.stock.push(g.hands[0].pop());g.pile.unshift(...g.hands[1].splice(0,1),...g.hands[2].splice(0,1));
  const id=t.players[0].id;act(t,id,{type:'draw',source:'stock',rev:0},rng(seed),0);
  const expected=[...g.pile];const discard=g.hands[0][0];
  act(t,id,{type:'play',ops:[],discard,rev:t.rev},rng(seed),0);
  assert.deepEqual(g.pile,[discard]);assert.deepEqual([...g.stock].sort((a,b)=>a-b),expected.sort((a,b)=>a-b));invariant(g);return g.stock;
 }
 assert.deepEqual(finish(12),finish(12));
});

test('a terminal turn does not reshuffle and preserves final standings',()=>{
 const t=exhausted(),g=t.g;g.stock.push(g.hands[0].pop());g.moves=239;
 const id=t.players[0].id;act(t,id,{type:'draw',source:'stock',rev:0},rng(2),0);
 act(t,id,{type:'play',ops:[],discard:g.hands[0][0],rev:t.rev},rng(3),0);
 assert(done(t));assert.equal(g.stallReason,'turn-limit');assert.equal(g.recycles,0);assert.equal(t.history[0].recycledAfter,false);assert.equal(view(t,id).results.length,2);invariant(g);
});


test('mandatory draw is automatic, public and idempotent before the next turn',()=>{
 for(let n=2;n<=6;n++){
  const t=exhausted(n),g=t.g,first=t.players[0].id,next=t.players[1].id;
  assert(prepareTurn(t,rng(1)));assert.equal(g.phase,'play');assert.equal(g.taken,26);
  const discard=g.hands[0][0];const rev=t.rev;const count=g.hands[1].length;
  act(t,first,{type:'play',ops:[],discard,rev},rng(2),100);
  const v=view(t,next),other=view(t,first);
  assert.equal(g.turn,1);assert.equal(g.phase,'play');assert.equal(g.taken,discard);
  assert.equal(g.hands[1].length,count+1);assert.equal(g.pile.length,0);
  assert.equal(v.source.forced,true);assert.equal(v.source.card,discard);assert.equal(v.taken,discard);
  assert.equal(other.taken,null);assert.equal(other.source.card,discard);assert.equal(other.results,null);
  assert.equal(t.history[0].forced,true);assert.equal(t.rev,rev+2);
  assert.equal(t.deadline,30100);
  const snapshot=JSON.stringify(t);
  assert.equal(prepareTurn(t,rng(3)),false);
  assert.throws(()=>act(t,next,{type:'draw',source:'pile',rev:t.rev},rng(3),101),/draw phase/);
  assert.throws(()=>act(t,next,{type:'play',ops:[],discard,rev:t.rev},rng(3),101),/cannot return picked discard/);
  assert.throws(()=>act(t,next,{type:'play',ops:[],discard:g.hands[1][0],rev:rev+1},rng(3),101),/Not your current turn/);
  assert.equal(JSON.stringify(t),snapshot);invariant(g);
 }
});
test('normal draw choices remain manual; an exhausted saved table can normalize safely',()=>{
 const t=exhausted(),g=t.g;g.stock.push(g.hands[0].pop());
 const before=JSON.stringify(t);assert(!prepareTurn(t,rng(1)));assert.equal(JSON.stringify(t),before);
 const u=exhausted();u.g.pile.unshift(u.g.hands[0].pop());
 assert(prepareTurn(u,rng(1)));assert.equal(u.g.phase,'draw');assert.equal(u.g.stock.length,1);assert.deepEqual(u.g.pile,[26]);assert.equal(u.g.recycles,1);assert(!prepareTurn(u,rng(1)));invariant(u.g);
 const old=exhausted();const restored=structuredClone(old);assert(prepareTurn(restored,rng(1)));assert.equal(restored.g.taken,26);assert.equal(restored.deadline,old.deadline);assert(!prepareTurn(restored));invariant(restored.g);
});
test('legacy no-draw state ends safely instead of invoking AI on an empty pile',()=>{
 const t=exhausted(),g=t.g;g.hands[0].push(g.pile.pop());invariant(g);
 auto(t,rng(1),0);assert(done(t));assert.equal(g.stallReason,'no-draw');assert.equal(t.deadline,0);assert.equal(t.rev,1);assert.equal(view(t,t.players[0].id).results.length,2);invariant(g);
});
test('timeout after automatic draw does not draw twice or consume next seat turn',()=>{
 const t=exhausted(6),g=t.g;const online=new Set(t.players.map(p=>p.id));
 const r={room:'123456',host:t.players[0].id,seats:6,players:t.players.map(p=>({id:p.id,name:p.name})),table:t};
 prepareTurn(t,rng(1));const p=g.turn,rev=t.rev,drawn=g.taken;
 assert(!tick(r,t.deadline-1,rng(1)));assert(tick(r,t.deadline,rng(1)));
 assert.equal(g.moves,1);assert.equal(t.history[0].player,p);assert.equal(t.history[0].took,drawn);assert.equal(t.history[0].forced,true);
 if(!done(t)){assert.equal(g.turn,1);assert.equal(g.phase,'play');assert.equal(t.rev,rev+2);assert.equal(roomView(r,t.players[1].id,online).table.source.forced,true);}
 invariant(g);
});

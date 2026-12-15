import test from 'node:test';
import assert from 'node:assert/strict';
import {rng,invariant,observation,DECK} from '../core/engine.mjs';
import {startTable,act,auto,view,done,BOT_MS,TURN_MS} from '../core/table.mjs';
import {initRoom,joinRoom,leaveRoom,transferHost,command,roomView,tick} from '../server/room.mjs';
import {plans,decide} from '../ai/ai.mjs';

function room(n=2){
 let seq=0;const uuid=()=>`u${++seq}`,r=initRoom({room:'123456',id:'r',token:'secret',expires:3600000}),online=new Set();
 for(let i=0;i<n;i++){const p=joinRoom(r,{name:`P${i}`,token:'secret'},online,uuid);online.add(p.id);}
 return {r,online,uuid};
}
function finish(r,online,random){while(!done(r.table)){assert(tick(r,r.table.deadline,random));invariant(r.table.g);}}

test('full lobby reclaims an offline non-host seat, never a live seat',()=>{
 const {r,online,uuid}=room(6),host=r.host,old=r.players[1];
 assert.throws(()=>joinRoom(r,{name:'New'},online,uuid),/Room full/);
 online.delete(old.id);const guest=joinRoom(r,{name:'New'},online,uuid);
 assert.equal(r.players.length,6);assert.equal(r.host,host);assert(!r.players.includes(old));assert(r.players.includes(guest));
 assert.throws(()=>joinRoom(r,{key:old.key},online,uuid),/Invalid reconnect key/);
});
test('a disconnected member keeps their active seat and cannot be evicted by new joins',()=>{
 const {r,online,uuid}=room(6),random=rng(1),old=r.players[1];command(r,r.host,{type:'start',seats:6},online,random,0);online.delete(old.id);
 assert.throws(()=>joinRoom(r,{name:'New'},online,uuid),/Match already running/);
 assert.equal(joinRoom(r,{key:old.key},online,uuid),old);assert(r.table.players.some(p=>p.id===old.id));
});
test('explicit departure transfers host and accelerates only departed seats',()=>{
 const {r,online,uuid}=room(2),random=rng(8),host=r.host,next=r.players[1].id;command(r,host,{type:'start',seats:2},online,random,0);
 const t=r.table,g=t.g;g.turn=t.players.findIndex(p=>p.id===host);t.deadline=TURN_MS;const hand=[...g.hands[g.turn]],p=g.turn;
 leaveRoom(r,host,online,uuid,100);online.delete(host);
 assert.equal(r.host,next);assert.equal(t.deadline,100+BOT_MS);assert.deepEqual(g.hands[p],hand);assert.equal(t.players[p].bot,false);
 assert.throws(()=>command(r,host,{type:'draw',source:'stock',rev:t.rev},online,random,101),/Join first/);
 assert(tick(r,t.deadline,random));invariant(g);if(!done(t)){assert.equal(t.players[g.turn].id,next);assert(t.deadline>=TURN_MS);}
});
test('host transfer recovers an empty host pointer and never chooses an offline member when online exists',()=>{
 const {r,online,uuid}=room(3),old=r.host;online.delete(old);online.delete(r.players[1].id);
 leaveRoom(r,old,online,uuid,0);assert.equal(r.host,r.players[1].id);
 r.host=null;transferHost(r,online);assert.equal(r.host,r.players[1].id);
});
test('returning member missed by rematch has no private hand and can join subsequent rematch',()=>{
 const {r,online,uuid}=room(3),random=rng(4),returning=r.players[2];command(r,r.host,{type:'start',seats:3},online,random,0);finish(r,online,random);
 online.delete(returning.id);command(r,r.host,{type:'start',seats:2},online,random,0);
 assert.equal(joinRoom(r,{key:returning.key},online,uuid),returning);online.add(returning.id);
 const v=roomView(r,returning.id,online).table;assert.equal(v.you,-1);assert.deepEqual(v.hand,[]);assert.equal(v.results,null);
 assert.throws(()=>command(r,returning.id,{type:'draw',source:'stock',rev:v.rev},online,random,1),/Not your current turn/);
 finish(r,online,random);command(r,r.host,{type:'start',seats:3},online,random,0);assert(roomView(r,returning.id,online).table.you>=0);
});
test('offline host and invalid rematch cannot mutate room state',()=>{
 const {r,online}=room(2),random=rng(1),before=JSON.stringify(r);online.delete(r.host);
 assert.throws(()=>command(r,r.host,{type:'start',seats:2},online,random,0),/Join first/);assert.equal(JSON.stringify(r),before);
 online.add(r.host);assert.throws(()=>command(r,r.host,{type:'start',seats:1},online,random,0));assert.equal(JSON.stringify(r),before);
});
test('card invariant rejects out-of-deck integers even when the card count is 52',()=>{
 const t=startTable([{id:'a',name:'A'}],2,rng(1),0);t.g.stock[0]=52;assert.throws(()=>invariant(t.g),/invariant/);
});
test('mixed random legal human moves and AI play preserve state and finish for every seat count',()=>{
 for(let n=2;n<=6;n++)for(let seed=0;seed<20;seed++){
  const random=rng(87000+n*100+seed),t=startTable([{id:'human',name:'H'}],n,random,0);
  while(!done(t)){
   const p=t.g.turn,id=t.players[p].id,rev=t.rev,moves=t.g.moves;
   if(t.players[p].bot)auto(t,random,0);
   else{
    if(t.g.phase==='draw'){const source=t.g.stock.length&&t.g.pile.length?(random()<.5?'stock':'pile'):t.g.stock.length?'stock':'pile';act(t,id,{type:'draw',source,rev:t.rev},random,0);}
    const o=observation(t.g,p),legal=plans(o.hand,o.melds,o.taken),a=legal[Math.floor(random()*legal.length)];assert(a);act(t,id,{type:'play',ops:a.ops,discard:a.discard,rev:t.rev},random,0);
   }
   assert.equal(t.g.moves,moves+1);assert(t.rev>rev);invariant(t.g);
   for(const player of t.players){const v=view(t,player.id);assert.deepEqual(v.hand,t.g.hands[v.you]);assert(!('stockOrder'in v));if(!done(t))assert.equal(v.results,null);}
  }
  assert(t.g.moves<=240);assert.equal(t.deadline,0);assert.equal(view(t,'human').results.length,n);
 }
});

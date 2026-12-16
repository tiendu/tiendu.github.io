import test from 'node:test';
import assert from 'node:assert/strict';
import {tableSound} from '../client/sound.mjs';
import {startTable,view,act,auto} from '../core/table.mjs';
import {rng} from '../core/engine.mjs';

const snapshot=(patch={})=>({rev:10,you:0,turn:0,phase:'draw',winner:null,stalled:false,recycles:0,source:null,history:[],...patch});
const kind=(a,b,opts)=>tableSound(a,b,opts)?.kind??null;
const turn=(patch={})=>({player:1,draw:'stock',took:null,ops:[],discard:2,recycledAfter:false,...patch});

test('sound follows accepted real engine draws and discards, not presence-only updates',()=>{
 const t=startTable([{id:'a',name:'A'},{id:'b',name:'B'}],2,rng(91),0);
 const id=t.players[0].id;
 const initial=view(t,id);assert.equal(kind(null,initial),'cardTurn');
 act(t,id,{type:'draw',source:'stock',rev:t.rev},rng(92),0);
 const drawn=view(t,id);assert.equal(kind(initial,drawn),'cardDraw');
 assert.equal(kind(drawn,structuredClone(drawn)),null);
 act(t,id,{type:'play',ops:[],discard:t.g.hands[0][0],rev:t.rev},rng(93),0);
 const discarded=view(t,id);assert.equal(kind(drawn,discarded),'cardDiscard');
 auto(t,rng(94),0);
 const next=view(t,id);assert.equal(kind(discarded,next),next.winner===null?'cardTurn':'cardLoss');
});

test('reconnects, old revisions, stale presence and old results are silent',()=>{
 const a=snapshot(),b=snapshot({rev:11,phase:'play',source:{player:0,source:'stock'}});
 assert.equal(kind(a,b,{resync:true}),null);
 assert.equal(kind(null,b,{resync:true}),null);
 assert.equal(kind(b,a),null);
 assert.equal(kind(a,{...a,deadline:999}),null);
 assert.equal(kind(a,{...a,rev:11,deadline:999}),null);
 assert.equal(kind(null,snapshot({winner:0})),null);
 assert.equal(kind(a,null),null);
});

test('combined bot turns and forced draws produce just one turn cue',()=>{
 const a=snapshot({turn:1}),b=snapshot({rev:13,turn:0,phase:'play',source:{player:0,source:'pile',card:2,forced:true},history:[turn()]});
 assert.deepEqual(tableSound(a,b),{kind:'cardTurn',intensity:0});
 assert.equal(kind(b,structuredClone(b)),null);
});

test('public melds play once; local staging is not repeated on commit',()=>{
 const a=snapshot({you:2,turn:0,phase:'play'}),last=turn({player:0,ops:[{type:'meld',cards:[0,1,2]},{type:'lay',index:0,card:3}],discard:4});
 const b=snapshot({you:2,rev:11,turn:1,history:[last]});
 assert.deepEqual(tableSound(a,b),{kind:'cardMeld',intensity:.5});
 assert.equal(kind({...a,you:0},{...b,you:0},{staged:true}),'cardDiscard');
 assert.equal(kind({...a,you:0},{...b,you:0}),'cardMeld');
 assert.equal(kind(b,{...b,rev:12,history:[{...last,recycledAfter:true}]}),'cardShuffle');
});

test('result cues are distinct, prioritized and not repeated',()=>{
 const a=snapshot({phase:'play'});
 for(const [change,expected] of [[{winner:0},'cardWin'],[{winner:1},'cardLoss'],[{stalled:true},'cardDrawGame']]){
  const b=snapshot({rev:11,...change,history:[turn()]});
  assert.equal(kind(a,b),expected);assert.equal(kind(b,{...b,rev:12}),null);
  assert.equal(kind({...a,you:-1},{...b,you:-1}),null);
  assert.equal(kind(b,snapshot({rev:12})),'cardTurn');
 }
 assert.equal(kind(null,snapshot({turn:1})),'cardDeal');
});

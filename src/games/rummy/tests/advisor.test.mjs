import test from 'node:test';
import assert from 'node:assert/strict';
import {DECK,create,rng,observation,draw,apply,invariant} from '../core/engine.mjs';
import {allMelds,plans} from '../core/solver.mjs';
import {analyzeHand,drawAdvice,inspectCard,publicObservation} from '../client/suggest.mjs';
import {evaluatedDraw,fastDraw,fastPlay,decide,PROFILES} from '../ai/ai.mjs';
import {loadPreferences,savePreferences,normalizePreferences,defaults} from '../client/preferences.mjs';
import {startTable,view} from '../core/table.mjs';
import {roomView} from '../server/room.mjs';
import {animateChange} from '../client/motion.mjs';

test('discard-only advice is legal, retains useful pairs, and does not mark phantom melds',()=>{
 const a=analyzeHand([4,5,25],[],null);assert.equal(a.choices[0].discard,25);assert.equal(a.meldCards.size,0);assert.equal(a.layCards.size,0);assert(a.choices.every(p=>!p.ops.length));
 const taken=analyzeHand([4,5,25],[],25);assert(taken.choices.every(p=>p.discard!==25));
});
test('mixed batches and discard-only option remain available; empty hand can finish',()=>{
 const a=analyzeHand([0,1,2,13,26,39,50],[]);assert(a.choices.some(p=>p.ops.length));assert(a.choices.some(p=>!p.ops.length));assert(a.choices.length<=12);
 assert.equal(analyzeHand([],[]).choices[0].discard,null);
});
test('inspector excludes exposed completion cards, never wraps Ace',()=>{
 assert.deepEqual(inspectCard(4,[4,5],[],3),{melds:0,targets:0,outs:1});
 assert.deepEqual(inspectCard(4,[4,5,6],[{cards:[1,2,3]}]),{melds:1,targets:1,outs:0});
 assert.equal(inspectCard(0,[0,12],[]).outs,0);assert.equal(inspectCard(50,[4,5],[]),null);
});
test('public draw advice is deterministic, legal, and only uses the viewer projection',()=>{
 const t=startTable([{id:'a',name:'A'},{id:'b',name:'B'}],2,rng(23),0),v=view(t,t.players[0].id),before=JSON.stringify(v);
 assert(['stock','pile'].includes(drawAdvice(v)));assert.equal(drawAdvice(v),drawAdvice(v));assert.equal(JSON.stringify(v),before);
 assert(!('hands' in publicObservation(v)));assert.equal(drawAdvice({...v,you:1}),null);assert.equal(drawAdvice({...v,stock:0,canDrawStock:false}), 'pile');assert.equal(drawAdvice({...v,stock:0,canDrawStock:false,discard:null}),null);
});
test('evaluated draw takes a certain win and remains legal on varied states',()=>{
 const o={me:0,hand:[0,1],counts:[2,3],stock:46,pile:[2],melds:[],known:[[],[]],turn:0,phase:'draw',taken:null,moves:0};
 for(const style of Object.keys(PROFILES))assert.equal(evaluatedDraw(o,style),'pile');
 for(let n=2;n<=6;n++)for(let i=0;i<10;i++){
  const random=rng(n*100+i),g=create(n,random);for(let j=0;j<8&&g.winner===null&&!g.stalled;j++){
   const p=g.turn,o=observation(g,p),before=JSON.stringify(o),d=evaluatedDraw(o,'balanced');assert.equal(d,evaluatedDraw(o,'balanced'));assert.equal(JSON.stringify(o),before);
   draw(g,p,d,random);apply(g,p,fastPlay(observation(g,p)),random);invariant(g);
  }
 }
});
test('runtime draw policy is gated to four seats, play stays unchanged',()=>{
 for(let n=2;n<=6;n++){const g=create(n,rng(n)),o=observation(g,0);assert.equal(decide(o,'balanced'),(n===4?evaluatedDraw:fastDraw)(o,'balanced'));}
});
test('preferences round-trip, default safely, and tolerate blocked storage',()=>{
 const data=new Map(),storage={getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)};
 assert.deepEqual(loadPreferences(storage),defaults);savePreferences({suggest:false,hints:false,animations:true},storage);assert.deepEqual(loadPreferences(storage),{suggest:false,hints:false,animations:true});
 assert.deepEqual(normalizePreferences({suggest:'false',animations:false}),{suggest:true,hints:true,animations:false});assert.deepEqual(loadPreferences({getItem(){throw Error('blocked');}}),defaults);assert.doesNotThrow(()=>savePreferences(defaults,{setItem(){throw Error('blocked');}}));
});
test('room projection exposes expiry but not reconnect credentials',()=>{
 const r={room:'123456',host:'a',seats:2,expires:null,players:[{id:'a',name:'A',key:'secret'}],table:null};const v=roomView(r,'a',new Set(['a']));assert.equal(v.expires,null);assert(!('key' in v.players[0]));
});
test('forced draw animation starts at prior actor, not stale discard pile',()=>{
 const oldMatch=globalThis.matchMedia;globalThis.matchMedia=()=>({matches:false});
 try{const calls=[],rect=(left)=>({left,top:0,width:40,height:40});const tile={dataset:{ruCard:'5'},hasAttribute:k=>k==='data-ru-card',getBoundingClientRect:()=>rect(100),animate:frames=>calls.push(frames)};
 const root={classList:{contains:()=>false},querySelectorAll:selector=>selector==='.ru-flight'?[]:[tile],querySelector:()=>null};
 const before={cards:new Map(),seats:new Map([[1,rect(10)]]),stock:rect(30),discard:rect(50)};
 animateChange(root,before,{rev:1,discard:2,history:[]},{rev:3,discard:null,you:0,turn:0,phase:'play',source:{source:'pile',card:5,player:0,forced:true},history:[{player:1,discard:5,ops:[]}]});
 assert.equal(calls.length,1);assert.match(calls[0][0].transform,/translate\(-90px/);
 }finally{globalThis.matchMedia=oldMatch;}
});

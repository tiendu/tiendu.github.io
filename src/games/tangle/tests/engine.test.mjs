import test from 'node:test';
import assert from 'node:assert/strict';
import {geometryFor} from '../engine/geometry.mjs';
import {createGame,createSearchCache,createSession,solve,replay,replayState} from '../engine/engine.mjs';
import {separation} from '../engine/physics.mjs';
import {readFileSync} from 'node:fs';
const g=geometryFor('easy'),close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
const fixture=()=>JSON.parse(readFileSync(new URL('../data/catalog.json',import.meta.url),'utf8')).find(b=>b.d==='easy');
test('radial arrows go straight out or through the centre, not along a tangent',()=>{
 for(const path of [[0,8],[8,0]]){const game=createGame(g,[path]),m=game.models[0],r=game.physicsTap(game.initial,0);assert.equal(r.kind,'escape');assert.equal(r.state[0],-1);close(m.at(m.length+r.offset)[1],0);assert.ok(Math.abs(m.at(r.offset)[0])>g.rings.length);}
 const m=createGame(g,[[8,0]]).models[0];assert.ok(m.stops.some(s=>Math.hypot(...m.at(m.length+s))<1e-7));
});
test('straightening occurs at the exact sub-checkpoint offset in both angular directions',()=>{
 for(const path of [[8,0,1],[8,0,7]]){const game=createGame(g,[path]),m=game.models[0],r=game.tap(game.initial,0);assert.equal(r.kind,'straighten');close(r.offset,1);assert.ok(!m.isCircular(1));assert.ok(m.isCircular(2));close(m.radialLength(2),0);assert.ok(game.solved(r.state));}
});
test('a collision after the dissolve point does not block a clear; before it does',()=>{
 const after=createGame(g,[[8,0,1],[14,3]]),r=after.tap(after.initial,0);assert.equal(r.kind,'straighten');close(r.offset,1);assert.deepEqual(r.state,[-1,0]);assert.ok(!after.solved(r.state));
 const before=createGame(g,[[8,0,1],[12,2]]);assert.equal(before.tap(before.initial,0).kind,'blocked');assert.equal(before.tap(before.tap(before.initial,1).state,0).kind,'straighten');
});
test('external collision keeps the last safe checkpoint; a freed arrow resumes',()=>{
 const game=createGame(g,[[8,0],[4,16]]),r=game.tap(game.initial,0);assert.equal(r.kind,'shift');close(r.offset,1);assert.deepEqual(r.state,[1,0]);assert.deepEqual(game.initial,[0,0]);assert.equal(game.tap(r.state,0).kind,'blocked');assert.equal(game.tap(game.tap(r.state,1).state,0).kind,'escape');
 const a=createGame(g,[[0,8],[24,25,9]]);assert.equal(a.tap(a.initial,0).kind,'blocked');assert.equal(a.tap(a.tap(a.initial,1).state,0).kind,'escape');
});
test('self-contact blocks rather than removing a long angular arrow',()=>{
 const game=createGame(g,[[24,8,0,1,2,3,4,5,6]]),m=game.models[0],r=game.tap(game.initial,0);assert.equal(r.kind,'shift');assert.equal(r.blocker,0);assert.ok(m.length>2*Math.PI);assert.equal(game.tap(r.state,0).kind,'blocked');assert.ok(!game.solved(r.state));
});
test('Undo restores shifted, straightened and escaped arrows; blocked taps do not count',()=>{
 const game=createGame(g,[[8,0],[4,16]]),s=createSession(game);assert.equal(s.move(0).kind,'shift');assert.equal(s.move(0).kind,'blocked');assert.equal(s.moves,1);assert.ok(s.undo());assert.deepEqual(s.state,game.initial);
 const a=createGame(g,[[8,0,1],[24,40]]),u=createSession(a);assert.equal(u.move(0).kind,'straighten');assert.equal(u.move(1).kind,'escape');assert.ok(a.solved(u.state));assert.ok(u.undo());assert.deepEqual(u.state,[-1,0]);assert.ok(u.undo());assert.deepEqual(u.state,a.initial);u.restart();assert.equal(u.undoCount,0);
});
test('a certified board requires partial movement and the witness replays',()=>{
 const b=fixture(),game=createGame(g,b.paths);assert.equal(solve(game,{policy:'clear-only'}).status,'exhausted');const r=solve(game,{budget:500});assert.equal(r.status,'solved');assert.ok(r.moves.some(m=>m.kind==='shift'));assert.ok(r.moves.some(m=>m.kind==='straighten'));assert.ok(replay(game,r.moves));assert.equal(solve(game,{budget:1}).status,'budget');
});
test('invalid intersecting initial arrows are rejected',()=>assert.throws(()=>createGame(g,[[0,1],[1,2]]),/overlap/));
test('initial circular strands disappear, including in mixed boards',()=>{
 const game=createGame(g,[[0,1],[3,4],[24,40]]);assert.deepEqual(game.initial,[-1,-1,0]);assert.equal(game.tap(game.initial,0).kind,'noop');assert.ok(!game.solved(game.initial));assert.ok(game.solved(game.tap(game.initial,2).state));
 const arcs=createGame(g,[[0,1],[3,4]]);assert.ok(arcs.solved(arcs.initial));assert.deepEqual(arcs.initial,[-1,-1]);
});
test('a radial shaft stays tangled through the centre',()=>{
 const game=createGame(g,[[8,0]]),m=game.models[0];for(let k=0;k<m.stops.length;k++){assert.ok(!m.isCircular(k));assert.ok(m.radialLength(k)>0);assert.ok(!game.solved([k]));}assert.ok(game.solved([-1]));
});
test('solver witness ends at first victory; trailing actions are rejected',()=>{
 const game=createGame(g,[[8,0,1],[24,40]]),r=solve(game);assert.equal(r.status,'solved');assert.ok(replay(game,r.moves));assert.throws(()=>replay(game,[...r.moves,{id:1,kind:'escape'}]),/Invalid witness/);
});
test('session journal restores exact checkpoints and undo history atomically',()=>{
 const game=createGame(g,[[8,0],[4,16]]),a=createSession(game);a.move(0);a.move(1);a.undo();const snap=a.snapshot(),b=createSession(game);b.restore(JSON.parse(JSON.stringify(snap)));assert.deepEqual(a.state,b.state);assert.equal(b.moves,1);assert.equal(b.undoCount,1);assert.throws(()=>b.restore({actions:[0,0],undoCount:0}),/Invalid action/);assert.deepEqual(b.snapshot(),snap);assert.ok(b.undo());assert.deepEqual(b.state,game.initial);
});
test('a restored victory is terminal and Undo restores the last tangled state',()=>{
 const game=createGame(g,[[8,0,1],[24,40]]),a=createSession(game);for(const m of solve(game).moves)a.move(m.id);const b=createSession(game);b.restore(a.snapshot());assert.ok(game.solved(b.state));assert.ok(b.undo());assert.ok(!game.solved(b.state));assert.throws(()=>b.restore({actions:[...a.snapshot().actions,1],undoCount:0}),/Invalid action/);
});
test('continuous sampled shaft and head stay clear across radial and circular moves',()=>{
 for(const paths of [[[8,0],[4,16]],[[8,0,1],[14,3]],[[8,0,1],[12,2]],[[0,8],[24,25,9]]]){
  const game=createGame(g,paths);let state=game.initial;for(let i=0;i<state.length;i++){const m=game.physicsTap(state,i),model=game.models[i];if(m.state===state)continue;const start=model.stops[state[i]],count=Math.max(1,Math.ceil((m.offset-start)/.013));for(let j=0;j<=count;j++){const o=start+(m.offset-start)*j/count;for(let k=0;k<state.length;k++)if(k!==i&&state[k]>=0)assert.ok(separation(model.inkAt(o),game.models[k].ink(state[k])).lo>0,`overlap ${paths} at ${o}`);}state=m.state;}
 }
});

test('search cache preserves exact transitions across route reuse, reordering and eviction',()=>{
 const cache=createSearchCache(g,{maxModels:5,maxPairs:50});
 const paths=[[8,0],[4,16],[24,40]];
 for(const p of [paths,[paths[2],paths[0],paths[1]],[[8,0,1],[24,40]],paths]){
  const a=createGame(g,p),b=createGame(g,p,{cache});let state=a.initial;
  for(let t=0;t<30&&!a.solved(state);t++){
   const aa=state.map((_,id)=>a.tap(state,id)),bb=state.map((_,id)=>b.tap(state,id));assert.deepEqual(bb,aa);
   const next=aa.find(m=>m.state!==state);if(!next)break;state=next.state;
  }
 }
 assert.ok(cache.stats().models<=5);assert.ok(cache.stats().pairs<=50);
 assert.throws(()=>createGame(geometryFor('hard'),paths,{cache}),/geometry mismatch/);
});

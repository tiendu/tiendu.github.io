import test from 'node:test';
import assert from 'node:assert/strict';
import {geometryFor} from '../engine/geometry.mjs';
import {createGame,createSession,solve,replay,replayState} from '../engine/engine.mjs';
const g=geometryFor('easy');
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);
test('radial arrows go straight out or through the centre, not along a tangent',()=>{
 for(const path of [[0,8],[8,0]]){const game=createGame(g,[path]),m=game.models[0],r=game.physicsTap(game.initial,0);assert.equal(r.kind,'escape');assert.equal(r.state[0],-1);close(m.at(m.length+r.offset)[1],0);assert.ok(Math.abs(m.at(r.offset)[0])>g.rings.length);}
 const m=createGame(g,[[8,0]]).models[0];assert.ok(m.stops.some(s=>Math.hypot(...m.at(m.length+s))<1e-7));
});
test('clockwise and counterclockwise heads follow their original ring for one accumulated orbit',()=>{
 for(const path of [[0,1],[1,0]]){const game=createGame(g,[path]),m=game.models[0],r=game.physicsTap(game.initial,0);assert.equal(r.kind,'orbit');close(r.offset,2*Math.PI);for(const o of m.stops)close(Math.hypot(...m.at(m.length+o)),1);}
});
test('external collision stops at a safe prior node and preserves the new occupancy',()=>{
 const game=createGame(g,[[0,1],[3,4]]),r=game.physicsTap(game.initial,0);assert.equal(r.kind,'shift');assert.equal(r.to,1);assert.equal(r.blocker,1);assert.deepEqual(game.initial,[0,0]);assert.deepEqual(r.state,[1,0]);close(r.offset,Math.PI/4);
 const again=game.physicsTap(r.state,0);assert.equal(again.kind,'blocked');assert.strictEqual(again.state,r.state);
});
test('radial blockers stop inward and outward movement; a freed arrow can resume',()=>{
 const a=createGame(g,[[0,8],[24,25]]);assert.equal(a.tap(a.initial,0).kind,'blocked');assert.equal(a.tap(a.tap(a.initial,1).state,0).kind,'escape');
 const b=createGame(g,[[8,0],[4,5]]),r=b.tap(b.initial,0);assert.equal(r.kind,'shift');close(r.offset,1);assert.deepEqual(r.state,[1,0]);
});
test('a long angular arrow can self-contact before a complete revolution',()=>{
 const game=createGame(g,[[24,8,0,1,2,3,4,5,6]]),m=game.models[0],r=game.physicsTap(game.initial,0);assert.equal(r.kind,'self');assert.ok(r.offset>0&&r.offset<2*Math.PI);assert.ok(m.length>2*Math.PI);
});
test('history restores shifted and dissolved arrows; no-op is not a move',()=>{
 const game=createGame(g,[[0,1],[3,4],[9,25]]),s=createSession(game),r=s.move(0);assert.equal(r.kind,'shift');assert.equal(s.move(0).kind,'blocked');assert.equal(s.moves,1);assert.ok(s.undo());assert.deepEqual(s.state,game.initial);assert.equal(s.undoCount,1);
 const one=createGame(g,[[0,8]]),u=createSession(one);u.move(0);assert.ok(one.solved(u.state));assert.ok(u.undo());assert.deepEqual(u.state,one.initial);u.restart();assert.equal(u.undoCount,0);assert.equal(u.moves,0);
});
test('a two-arrow puzzle needs partial movement, and the witness is replayable',()=>{
 const game=createGame(g,[[8,0,1],[5,6]]);assert.equal(solve(game,{policy:'clear-only'}).status,'exhausted');const r=solve(game);assert.equal(r.status,'solved');assert.ok(r.moves.some(m=>m.kind==='shift'));assert.ok(replay(game,r.moves));assert.equal(solve(game,{budget:1}).status,'budget');
});
test('invalid intersecting initial arrows are rejected',()=>{assert.throws(()=>createGame(g,[[0,1],[1,2]]),/overlap/);});

// Mixed directions and arbitrary number of independent arcs do not add rules.
test('all independent arcs are terminal, regardless of ring or direction',()=>{
 for(let mask=0;mask<8;mask++){const p=[[0,1],[3,4],[6,7]].map((a,i)=>mask&(1<<i)?a.slice().reverse():a);const game=createGame(g,p);assert.ok(game.solved(game.initial));assert.equal(game.metrics(game.initial).tangled,0);assert.equal(game.tap(game.initial,0).kind,'noop');assert.deepEqual(solve(game).moves,[]);}
});
test('three independent arcs do not dissolve midgame while another strand is radial',()=>{
 for(let mask=0;mask<8;mask++){const p=[[40,41,42,43],[48,49,50,51],[59,60,61,62]].map((a,i)=>mask&(1<<i)?a.slice().reverse():a);const game=createGame(g,[...p,[8,0]]),s=createSession(game);assert.ok(!game.solved(s.state));assert.equal(game.metrics(s.state).tangled,1);assert.deepEqual(s.state,[0,0,0,0]);assert.equal(s.move(3).kind,'escape');assert.ok(game.solved(s.state));assert.deepEqual(s.state,[0,0,0,-1]);assert.equal(s.move(0).kind,'noop');assert.ok(s.undo());assert.deepEqual(s.state,game.initial);}
});
test('last partial shift straightens the retained shaft without removing any arrow',()=>{
 const game=createGame(g,[[8,0,1],[5,6],[40,41,42,43],[51,50,49,48],[59,60,61,62]]),s=createSession(game);assert.equal(game.metrics(s.state).radial,1);assert.equal(s.move(0).kind,'shift');assert.deepEqual(game.metrics(s.state),{remaining:5,tangled:0,radial:0});assert.ok(game.solved(s.state));assert.equal(s.move(1).kind,'noop');assert.equal(s.moves,1);assert.ok(s.undo());assert.ok(!game.solved(s.state));s.restart();assert.deepEqual(s.state,game.initial);
});
test('angular head is not enough; partial tail on radial edge must count',()=>{
 const game=createGame(g,[[8,0,1],[5,6]]),m=game.models[0];assert.equal(m.angular,true);assert.ok(!m.isCircular(0));assert.ok(m.radialLength(1)>0);assert.ok(m.isCircular(2));assert.equal(m.radialLength(2),0);assert.ok(!game.solved([1,0]));assert.ok(game.solved([2,0]));
});
test('a radial shaft remains tangled through centre and after crossing',()=>{
 const game=createGame(g,[[8,0]]),m=game.models[0];for(let k=0;k<m.stops.length;k++){assert.ok(!m.isCircular(k));assert.ok(m.radialLength(k)>0);assert.ok(!game.solved([k]));}assert.ok(game.solved([-1]));
});
test('solver witness ends at first victory; trailing actions are rejected',()=>{
 const game=createGame(g,[[8,0,1],[5,6]]),r=solve(game);assert.equal(r.status,'solved');assert.ok(replay(game,r.moves));assert.throws(()=>replay(game,[...r.moves,{id:1,kind:'orbit'}]),/Invalid witness/);
});

test('session journal restores exact checkpoints and undo history atomically',()=>{
 const game=createGame(g,[[0,1],[3,4],[9,25]]),a=createSession(game);a.move(0);a.move(2);a.undo();const snap=a.snapshot(),b=createSession(game);b.restore(JSON.parse(JSON.stringify(snap)));assert.deepEqual(a.state,b.state);assert.equal(b.moves,1);assert.equal(b.undoCount,1);assert.throws(()=>b.restore({actions:[0,0],undoCount:0}),/Invalid action/);assert.deepEqual(b.snapshot(),snap);assert.ok(b.undo());assert.deepEqual(b.state,game.initial);
});
test('a restored victory is terminal and Undo restores the last tangled state',()=>{
 const game=createGame(g,[[8,0,1],[5,6]]),a=createSession(game);for(const m of solve(game).moves)a.move(m.id);const b=createSession(game);b.restore(a.snapshot());assert.ok(game.solved(b.state));assert.ok(b.undo());assert.ok(!game.solved(b.state));assert.throws(()=>b.restore({actions:[...a.snapshot().actions,1],undoCount:0}),/Invalid action/);
});
test('continuous sampled shaft and head stay clear across radial centre and circular shifts',async()=>{
 const {separation}=await import('../engine/physics.mjs');
 for(const paths of [[[8,0],[4,5]],[[0,1],[3,4],[9,25]],[[8,0,1],[5,6]],[[0,8],[24,25]]]){
  const game=createGame(g,paths);let state=game.initial;for(let i=0;i<state.length;i++){const m=game.physicsTap(state,i),model=game.models[i];if(m.state===state)continue;const start=model.stops[state[i]],count=Math.max(1,Math.ceil((m.offset-start)/.013));for(let j=0;j<=count;j++){const o=start+(m.offset-start)*j/count;for(let k=0;k<state.length;k++)if(k!==i&&state[k]>=0)assert.ok(separation(model.inkAt(o),game.models[k].ink(state[k])).lo>0,`overlap ${paths} at ${o}`);}state=m.state;}
 }
});

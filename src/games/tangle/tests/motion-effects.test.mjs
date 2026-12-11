import test from 'node:test';
import assert from 'node:assert/strict';
import {fromCatalog,seedFor,legal} from '../engine/puzzle.mjs';
import {geometryFor,pathModel,pose,collisionOffset,collisionTiming,collisionFrame,foldCorridor,escapeBoundary,trajectory,launchFrame,exitOffset,exitParticles} from '../engine/motion.mjs';
const board=fromCatalog(seedFor('easy','C',0)),g=geometryFor(board),alive=new Set(board.arrows.map(a=>a.id));
const model=a=>pathModel(g,a.nodes),travel=a=>Math.max(0,collisionOffset(board,a,alive,g)-.17);
const near=board.arrows.find(a=>!legal(a,alive)&&travel(a)<1),far=board.arrows.find(a=>!legal(a,alive)&&travel(a)>3);
test('near and far bonks use distance-dependent timing and exact recovery',()=>{
 for(const a of [near,far]){const m=model(a),dist=travel(a),timing=collisionTiming(dist),corridor=foldCorridor(board,a,alive,m,dist,g);assert.equal(timing.far,a===far);assert.equal(timing.hold,a===far?45:0);assert.deepEqual(collisionFrame(m,dist,0,timing,corridor).pose,pose(m));assert.deepEqual(collisionFrame(m,dist,timing.total,timing,corridor).pose,pose(m));
 for(let t=0;t<=timing.total;t+=3){const f=collisionFrame(m,dist,t,timing,corridor);assert.ok(f.offset>=0&&f.offset<=dist+1e-9);assert.equal(f.pose.head,pose(m,f.offset).head);assert.ok(!/NaN|Infinity/.test(f.pose.d))}
 const f=collisionFrame(m,dist,timing.approach+timing.compress,timing,corridor);assert.equal(f.offset,dist);assert.ok(f.compression>0);if(a===far){assert.ok(corridor);assert.ok(f.pose.d!==pose(m,dist,f.compression).d)}else assert.equal(corridor,null);
 }
});
test('folds are restricted to pre-contact straight extension, with a fallback',()=>{
 const m=model(far),dist=travel(far),c=foldCorridor(board,far,alive,m,dist,g);assert.ok(c.begin>=.4&&c.end<dist&&c.amplitude<=.2);assert.equal(foldCorridor(board,far,alive,m,1,g),null);const timing=collisionTiming(dist),f=collisionFrame(m,dist,timing.approach+timing.compress,timing,null);assert.equal(f.fold,null);assert.deepEqual(f.pose,pose(m,dist,f.compression));
});
test('blocked trace ends at rendered contact tip, successful trace is straight to circle boundary',()=>{
 const m=model(far),dist=travel(far),blocked=trajectory(m,dist);assert.ok(Math.hypot(...blocked.tip.map((v,i)=>v-m.at(m.length+dist+.17)[i]))<1e-9);assert.equal(blocked.body,'');
 for(const a of board.arrows){const m=model(a),boundary=escapeBoundary(m,board.radius),tr=trajectory(m,exitOffset(board,m),{body:true,limit:boundary});assert.equal(tr.body,pose(m).d);assert.ok(Math.abs(Math.hypot(...tr.tip)-(board.radius+.42))<1e-8);const v=tr.tip.map((x,i)=>x-m.tip[i]);assert.ok(Math.abs(v[0]*m.dir[1]-v[1]*m.dir[0])<1e-8);assert.ok(tr.ray.startsWith('M')&&tr.ray.includes('L'));}
});
test('launch acceleration and ink pulse finish cleanly, exit marks fade',()=>{
 const m=model(board.arrows.find(a=>legal(a,alive))),dist=exitOffset(board,m);const a=launchFrame(m,dist,.1),b=launchFrame(m,dist,.2);assert.ok(a.ink>1&&b.offset>a.offset*2);assert.equal(launchFrame(m,dist,1).offset,dist);assert.equal(launchFrame(m,dist,1).ink,1);assert.equal(exitParticles(m,board.radius,0).opacity,0);assert.ok(exitParticles(m,board.radius,.5).opacity>.9);assert.ok(exitParticles(m,board.radius,1).opacity<1e-8);
});

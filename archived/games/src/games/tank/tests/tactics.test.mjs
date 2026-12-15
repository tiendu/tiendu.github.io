import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld,step,HZ} from '../core/world.mjs';
import {cell,TILE} from '../core/maps.mjs';
import {siegePressure,updateCamping,camperFor,visibleTo,firingLane,pressureWeights,completionBonus} from '../core/tactics.mjs';
import {stageResultRows} from '../client/presentation.mjs';
function field(ids=['p'],stage=6){const g=createWorld(ids,7);if(stage!==1){g.stage=stage-1;g.status='clear';g.nextIn=0;step(g);}g.tiles.fill(0);g.spawnIn=9999;return g;}
function enemy(kind=0){return {id:'enemy',team:'enemy',kind,role:0,x:8.5,y:6.5,dir:2,hp:kind===3?4:1,cool:100,shield:0,dead:false,slide:-1};}
test('siege pressure is gradual, bounded and slower in solo; elimination is exempt',()=>{
 const solo=field(),coop=field(['p','q']),opening=field(['p'],1);
 for(const g of [solo,coop,opening])g.elapsed=65;
 assert.equal(siegePressure(solo).tier,0);assert.equal(siegePressure(coop).tier,1);assert.equal(siegePressure(opening).tier,0);
 solo.elapsed=9999;coop.elapsed=9999;
 assert.equal(siegePressure(solo).tier,4);assert.equal(siegePressure(solo).extra,1);assert.equal(siegePressure(coop).extra,3);
 assert.ok(siegePressure(solo).interval>siegePressure(coop).interval);assert.ok(siegePressure(coop).fire>=.7);
 const weights=[10,25,30,35],newWeights=pressureWeights(weights,4);assert.equal(newWeights.reduce((a,b)=>a+b,0),100);assert.ok(newWeights.every(n=>n>=0));assert.deepEqual(weights,[10,25,30,35]);
});
test('real HQ hit resets team pressure; ordinary kills do not',()=>{
 const g=field();g.elapsed=200;const hq=g.bases[1];const hp=hq.hp;
 g.bullets=[{id:999,team:'ally',owner:'p',x:hq.x,y:hq.y+.6,dir:0,speed:9,level:0}];step(g);
 assert.equal(hq.hp,hp-1);assert.equal(g.pressure,0);assert.equal(siegePressure(g).tier,0);assert.equal(g.lastHQProgress,g.elapsed);
 g.elapsed+=100;assert.equal(siegePressure(g).tier,1);
});
test('camping tracks an area, not movement; only escaping resets active camping',()=>{
 const g=field(),p=g.players[0];Object.assign(p,{x:8.5,y:8.5});updateCamping(g);
 g.elapsed=20;p.x+=1;updateCamping(g);assert.equal(p.camp.active,false);
 g.elapsed=36;p.x-=1;updateCamping(g);assert.equal(p.camp.active,true);
 const e=enemy();assert.equal(camperFor(g,e),p);
 p.x+=3;updateCamping(g);assert.equal(p.camp.active,true);
 p.x+=2;updateCamping(g);assert.equal(p.camp.active,false);
});
test('co-op HQ defenders are exempt from personal camping targeting; elimination never detects',()=>{
 const g=field(['p','q']),p=g.players[0],q=g.players[1];Object.assign(p,{x:g.bases[0].x,y:g.bases[0].y-3});Object.assign(q,{x:7.5,y:7.5});updateCamping(g);g.elapsed=30;updateCamping(g);
 assert.equal(p.camp,undefined);assert.ok(q.camp.active);assert.equal(camperFor(g,enemy()),q);
 const early=field(['p'],1);early.elapsed=999;updateCamping(early);assert.equal(early.players[0].camp,null);assert.equal(camperFor(early,enemy()),null);
});
test('forest conceals distant tanks until a real shot reveals them, but not nearby tanks',()=>{
 const g=field(),p=g.players[0],e=enemy();Object.assign(p,{x:4.5,y:4.5,dir:0});g.tiles[cell(4,4)]=TILE.forest;
 assert.equal(visibleTo(g,e,p),false);assert.equal(visibleTo(g,{x:4.5,y:6.5},p),true);
 step(g,{p:{dir:-1,fire:true}});assert.equal(visibleTo(g,e,p),true);g.tick+=HZ*2;assert.equal(visibleTo(g,e,p),false);
});
test('gunner firing lanes respect masonry, partial gaps, steel and cardinal alignment',()=>{
 const g=field(),a={x:4.25,y:4.5},b={x:4.25,y:8.5};assert.equal(firingLane(g,a,b),2);
 const n=cell(4,6);g.tiles[n]=TILE.brick;assert.equal(firingLane(g,a,b),-1);
 g.brickMasks[n]=10;assert.equal(firingLane(g,a,b),2);g.tiles[n]=TILE.steel;assert.equal(firingLane(g,a,b),-1);assert.equal(firingLane(g,a,{x:5.5,y:8.5}),-1);
});
test('ice coasts briefly then stops, and track phase follows actual movement',()=>{
 const g=field(),p=g.players[0];Object.assign(p,{x:6.5,y:6.5,shield:0});g.tiles.fill(TILE.ice);
 step(g,{p:{dir:1,fire:false}});const x=p.x,phase=p.track;step(g);assert.ok(p.x>x);assert.notEqual(p.track,phase);
 for(let i=0;i<HZ;i++)step(g);assert.equal(p.x,8.5);assert.equal(p.cellMove,null);const stopped=p.x,track=p.track;step(g);assert.equal(p.x,stopped);assert.equal(p.track,track);
});
test('stage summary is once-only and time bonus is bounded; old snapshots remain readable',()=>{
 const g=field(['p'],1);g.elapsed=200;assert.equal(completionBonus(g),0);g.elapsed=80;g.killed=g.rules.total;g.livesLost=2;step(g);
 assert.equal(g.status,'clear');assert.equal(g.summary.livesLost,2);assert.equal(g.summary.killed,g.rules.total);assert.ok(g.summary.bonus<500&&g.summary.bonus>0);const score=g.score;
 step(g);assert.equal(g.score,score);assert.deepEqual(stageResultRows(g.summary)[3],['TIME','1:20']);assert.deepEqual(stageResultRows(null),[]);
});
test('wrecks are temporary non-solid cosmetics and new state survives JSON snapshots',()=>{
 const g=field(),e=enemy();g.enemies=[e];e.hp=1;g.bullets=[{id:999,owner:'p',team:'ally',x:e.x,y:e.y+.6,dir:0,speed:9}];e.aiDir=0;e.aiUntil=1e9;step(g);
 assert.equal(g.wrecks.length,1);assert.ok(g.effects.some(e=>e.type==='blast'));assert.deepEqual(JSON.parse(JSON.stringify(g)),g);
 for(let i=0;i<HZ*4;i++)step(g);assert.equal(g.wrecks.length,0);
});

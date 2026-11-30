import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld, step, HZ, stageRules} from '../core/world.mjs';
import {enemyKind} from '../core/difficulty.mjs';

test('opening progression teaches one enemy type at a time',()=>{
 assert.deepEqual([1,2,3,4,5].map(s=>stageRules(s,1).total),[12,14,16,18,20]);
 assert.deepEqual([1,2,3,4,5].map(s=>stageRules(s,1).cap),[2,2,3,3,3]);
 assert.deepEqual(stageRules(1,1).enemyWeights,[100,0,0,0]);
 assert.equal(stageRules(2,1).enemyWeights[2],0);
 assert.equal(stageRules(3,1).enemyWeights[3],0);
 for(const r of [0,.5,.99999,1])assert.equal(enemyKind(stageRules(1,1).enemyWeights,r),0);
});
test('co-op and bots scale gradually; endurance remains bounded indefinitely',()=>{
 for(let h=1;h<=4;h++)for(let b=0;b<=4-h;b++){
  let prev=stageRules(1,h,b);
  for(let s=2;s<=1000;s++){
   const r=stageRules(s,h,b);
   assert.ok(r.total>=prev.total&&r.cap>=prev.cap&&r.interval<=prev.interval+1e-9);
   assert.ok(r.enemySpeed>=prev.enemySpeed&&r.enemyFire<=prev.enemyFire);
   assert.ok(r.cap<=10&&r.interval>=1.25&&r.enemySpeed<=1.12&&r.enemyFire>=1);
   assert.equal(r.enemyWeights.reduce((a,b)=>a+b,0),100);
   assert.ok(r.enemyWeights.every(x=>x>=0));prev=r;
  }
 }
 assert.deepEqual([0,1,2,3].map(b=>stageRules(1,1,b).total),[12,14,16,18]);
 assert.deepEqual([1,2,3,4].map(h=>stageRules(1,h).total),[12,18,24,30]);
 assert.ok(stageRules(1,1,3).cap<stageRules(1,4).cap);
});
test('spawn grace, stage one cap and enemy types apply to actual simulation',()=>{
 const g=createWorld(['p']);
 assert.equal(g.players[0].lives,5);assert.equal(g.bases[0].hp,3);
 for(let i=0;i<HZ*2;i++)step(g);
 assert.equal(g.spawned,0);
 for(let i=0;i<HZ*12&&g.status==='playing';i++){
  step(g);assert.ok(g.enemies.length<=2);assert.ok(g.enemies.every(e=>e.kind===0));
 }
 assert.ok(g.spawned>=1);
});
test('bot bullets cannot damage friendly HQ but human bullets can',()=>{
 const g=createWorld(['p'],1);g.tiles.fill(0);g.spawnIn=999;
 const b=g.bases[0];
 const shot=owner=>({id:999,owner,team:'ally',x:b.x,y:b.y-.6,dir:2,speed:8,steel:false});
 g.bullets=[shot('bot:0')];step(g);assert.equal(b.hp,3);
 g.bullets=[shot('p')];step(g);assert.equal(b.hp,2);
});
test('death loses one upgrade, successful stages grant one recovery life once',()=>{
 const g=createWorld(['p'],1);g.tiles.fill(0);g.spawnIn=999;
 const p=g.players[0];p.level=3;p.shield=0;
 g.bullets=[{id:999,owner:'enemy',team:'enemy',x:p.x,y:p.y-.6,dir:2,speed:8,steel:false}];
 step(g);assert.equal(p.lives,4);assert.equal(p.level,2);
 g.players[1].lives=0;g.players[1].dead=true;g.killed=g.rules.total;
 step(g);assert.equal(g.status,'clear');assert.equal(p.lives,5);assert.equal(g.players[1].lives,1);
 for(let i=0;i<90;i++)step(g);
 assert.equal(g.stage,2);assert.equal(p.lives,5);assert.equal(p.level,2);assert.equal(g.players[1].dead,false);
 assert.equal(g.rules.total,stageRules(2,1,1).total);
});
test('solo ends when human is out, not after the remaining bots die',()=>{
 const g=createWorld(['p'],3);g.players[0].lives=0;g.players[0].dead=true;step(g);assert.equal(g.status,'over');
});
test('legacy checkpoint rules remain readable and adopt new rules next stage',()=>{
 const g=createWorld(['p']);g.rules={objective:'elimination',total:20,cap:4,interval:3.075};g.spawnIn=0;
 step(g);assert.equal(g.spawned,1);assert.equal(g.rules.total,20);
 g.killed=20;step(g);for(let i=0;i<90;i++)step(g);
 assert.equal(g.stage,2);assert.deepEqual(g.rules,stageRules(2,1));
});

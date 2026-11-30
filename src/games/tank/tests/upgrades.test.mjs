import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld,step,HZ,R} from '../core/world.mjs';
import {TILE,cell} from '../core/maps.mjs';
import {brickMask,steelHP,restoreBrick,terrainBlocks} from '../core/terrain.mjs';
import {tankPosition} from '../client/render.mjs';
const n=cell(4,4);
function field(){const g=createWorld(['p']);g.tiles.fill(TILE.empty);g.spawnIn=999;return g;}
function shell(g,x,y,dir,level,team='ally'){
 g.bullets=[{id:999,owner:team==='ally'?'p':'e',team,x,y,dir,speed:9,level,steel:level===3}];step(g);
}
test('all upgrade ranks remove the expected masonry from every direction',()=>{
 for(const [x,y,d,bit,face] of [[4.25,3.9,2,1,3],[4.75,5.1,0,8,12],[3.9,4.75,1,4,5],[5.1,4.25,3,2,10]]){
  for(const level of [0,1,2,3]){const g=field();restoreBrick(g,n);shell(g,x,y,d,level);assert.equal(brickMask(g,n),15^(level===3?15:level?face:bit));assert.equal(g.bullets.length,0);}
 }
});
test('strong shells still need to touch an intact quadrant, and do not pierce adjacent tiles',()=>{
 const g=field();restoreBrick(g,n);g.brickMasks[n]=10;shell(g,4.25,3.9,2,3);for(let i=0;i<5;i++)step(g);assert.equal(brickMask(g,n),10);
 restoreBrick(g,n);restoreBrick(g,cell(4,5));shell(g,4.25,3.9,2,3);assert.equal(g.tiles[n],0);assert.equal(brickMask(g,cell(4,5)),15);assert.equal(g.bullets.length,0);
});
test('steel stays solid until the third heavy hit; lesser and enemy rounds cannot damage it',()=>{
 const g=field();g.tiles[n]=TILE.steel;
 for(const level of [0,1,2]){shell(g,4.5,3.9,2,level);assert.equal(steelHP(g,n),3);}
 shell(g,4.5,3.9,2,3,'enemy');assert.equal(steelHP(g,n),3);
 for(const hp of [2,1,0]){shell(g,4.5,3.9,2,3);assert.equal(steelHP(g,n),hp);assert.equal(terrainBlocks(g,4.5,4.5,R),hp>0);assert.equal(g.bullets.length,0);}
 assert.ok(!Object.hasOwn(g.steelDamage,n));
});
test('steel damage survives checkpoints, old steel defaults to intact and stage reset clears damage',()=>{
 const g=field();delete g.steelDamage;g.tiles[n]=TILE.steel;shell(g,4.5,3.9,2,3);const restored=JSON.parse(JSON.stringify(g));assert.equal(steelHP(restored,n),2);restoreBrick(restored,n);assert.equal(brickMask(restored,n),15);assert.ok(!Object.hasOwn(restored.steelDamage,n));g.status='clear';g.nextIn=0;step(g);assert.deepEqual(g.steelDamage,{});
});
test('Twin alternates real muzzle positions in all four directions with no extra simultaneous shots',()=>{
 for(const dir of [0,1,2,3]){
  const g=field(),p=g.players[0];Object.assign(p,{x:10.5,y:9.5,level:2,dir});
  step(g,{p:{dir:-1,fire:true}});const a=g.bullets[0];assert.equal(g.bullets.length,1);assert.equal(a.level,2);assert.equal(p.shotBarrel,0);
  for(let i=0;i<8;i++)step(g,{p:{dir:-1,fire:true}});assert.equal(g.bullets.length,2);const b=g.bullets[1];assert.equal(p.shotBarrel,1);
  const lateral=dir%2?'y':'x';assert.ok(Math.abs(Math.abs(a[lateral]-b[lateral])-.24)<1e-9);
  for(let i=0;i<8;i++)step(g,{p:{dir:-1,fire:true}});assert.equal(g.bullets.length,2);
 }
});
test('projectile rank is fixed at firing time, including after losing a rank',()=>{
 const g=field(),p=g.players[0];Object.assign(p,{x:4.5,y:5.5,level:3,dir:0});restoreBrick(g,n);step(g,{p:{dir:-1,fire:true}});p.level=0;for(let i=0;i<4;i++)step(g);assert.equal(g.tiles[n],TILE.empty);
});
test('upgrades emit a unique effect and reset Twin barrel sequence',()=>{
 const g=field(),p=g.players[0];p.level=1;p.nextBarrel=1;g.pickups=[{x:p.x,y:p.y,id:99,kind:0,ttl:3}];step(g);assert.equal(p.level,2);assert.equal(p.nextBarrel,0);assert.equal(g.effects.filter(e=>e.type==='upgrade').length,1);
});
test('interpolation does not draw through solid obstacles or partial brick',()=>{
 const g=field(),p={x:4.1,y:4.1},t={x:4.8,y:4.1};restoreBrick(g,n);g.brickMasks[n]=1;assert.equal(tankPosition(g,t,p,.5),t);g.tiles[n]=0;const pos=tankPosition(g,t,p,.5);assert.ok(Math.abs(pos.x-4.45)<1e-9);assert.equal(pos.y,4.1);
});

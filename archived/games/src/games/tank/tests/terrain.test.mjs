import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMap, validateMap, TILE, WIDTH, HEIGHT, WORLD_VERSION, PLAYER_SPAWNS, cell, passable } from '../core/maps.mjs';
import { brickMask, terrainBlocks, restoreBrick, hitBrick } from '../core/terrain.mjs';
import { createWorld, step, R, HZ, PLAYER_SPEED } from '../core/world.mjs';

function field(){const g=createWorld(['p']);g.tiles.fill(TILE.empty);g.spawnIn=999;return g;}
function shot(g,x,y,dir,team='ally'){g.bullets=[{id:999,owner:team==='ally'?'p':'e',team,x,y,dir,speed:9,steel:false}];step(g);}
const n=cell(4,4);

test('all four quadrants can be destroyed individually from actual projectile paths',()=>{
 for(const [x,y,dir,bit] of [[3.9,4.25,1,1],[5.1,4.25,3,2],[3.9,4.75,1,4],[5.1,4.75,3,8]]){
  const g=field();restoreBrick(g,n);shot(g,x,y,dir);assert.equal(brickMask(g,n),15^bit);assert.equal(g.tiles[n],TILE.brick);assert.equal(g.bullets.length,0);
 }
});
test('centerline shots open a tank-width route in two hits in all four directions',()=>{
 for(const [x,y,dir,after] of [[4.5,3.9,2,12],[4.5,5.1,0,3],[3.9,4.5,1,10],[5.1,4.5,3,5]]){
  const g=field();restoreBrick(g,n);shot(g,x,y,dir);assert.equal(brickMask(g,n),after);
  assert.ok(terrainBlocks(g,4.5,4.5,R));
  shot(g,x,y,dir);for(let i=0;i<4&&g.bullets.length;i++)step(g);
  assert.equal(g.tiles[n],TILE.empty);assert.equal(brickMask(g,n),0);assert.ok(!Object.hasOwn(g.brickMasks,n));assert.ok(!terrainBlocks(g,4.5,4.5,R));
 }
});
test('shots pass through a cleared lane without damaging the other half',()=>{
 const g=field();restoreBrick(g,n);g.brickMasks[n]=10;shot(g,4.25,3.9,2);for(let i=0;i<5;i++)step(g);
 assert.equal(brickMask(g,n),10);assert.ok(g.bullets[0].y>5);assert.ok(terrainBlocks(g,4.25,4.5,R));
 assert.ok(!terrainBlocks(g,4.25,4.5,.2));
});
test('AABB sees thin overlapping quadrants and permits travel across cleared adjacent corners',()=>{
 const g=field();restoreBrick(g,n);g.brickMasks[n]=8;
 assert.ok(terrainBlocks(g,4.2,4.2,R));assert.ok(!terrainBlocks(g,4.1,4.1,R));
 // Centerline of the adjacent tile boundary can fit in a full-width opening.
 restoreBrick(g,cell(3,4));g.brickMasks[cell(3,4)]=5;g.brickMasks[n]=10;
 assert.ok(!terrainBlocks(g,4,4.5,R));assert.ok(terrainBlocks(g,4.5,4.5,R));
});
test('brick damage round-trips over JSON, legacy walls default to intact, repair restores full mask',()=>{
 const g=field();delete g.brickMasks;g.tiles[n]=TILE.brick;assert.equal(brickMask(g,n),15);
 assert.ok(hitBrick(g,n,4.1,4.1,2));assert.equal(brickMask(JSON.parse(JSON.stringify(g)),n),14);
 restoreBrick(g,n);assert.equal(brickMask(g,n),15);assert.ok(!Object.hasOwn(g.brickMasks,n));
});
test('HQ fortification pickup restores damaged brick; next stage clears old masks',()=>{
 const g=field(),p=g.players[0],hq=g.bases[0],k=cell(Math.floor(hq.x)-1,Math.floor(hq.y)-1);
 restoreBrick(g,k);g.brickMasks[k]=8;g.pickups=[{...p,kind:5,ttl:10}];step(g);
 assert.equal(brickMask(g,k),15);g.brickMasks[k]=8;g.status='clear';g.nextIn=0;step(g);assert.deepEqual(g.brickMasks,{});
});
test('mud slows tanks 35%, bridge is passable, water blocks tanks; bullets pass all three',()=>{
 for(const terrain of [TILE.empty,TILE.mud,TILE.bridge,TILE.water]){
  const g=field(),p=g.players[0];Object.assign(p,{x:4.5,y:4.5});g.tiles[n]=terrain;g.tiles[cell(5,4)]=terrain;
  const x=p.x;step(g,{p:{dir:1,fire:false}});
  const distance=p.x-x;assert.ok(Math.abs(distance-(terrain===TILE.water?0:PLAYER_SPEED/HZ*(terrain===TILE.mud?.65:1)))<1e-9);
  shot(g,3.9,4.5,1);assert.equal(g.bullets.length,1);assert.equal(g.tiles[n],terrain);
 }
});
test('opening stages teach terrain individually, then introduce bridge and mud',()=>{
 const expected=[TILE.brick,TILE.steel,TILE.forest,TILE.water,TILE.ice];
 for(let s=1;s<=5;s++){
  const {tiles}=makeMap(s,7);assert.ok(tiles.includes(expected[s-1]));
  for(const t of expected.slice(s))assert.ok(!tiles.includes(t));
 }
 assert.ok(makeMap(7,7).tiles.includes(TILE.bridge));assert.ok(makeMap(8,7).tiles.includes(TILE.mud));
});
test('themed procedural maps stay connected and river bridges are genuine crossings',()=>{
 let rivers=0,muds=0;const variants=new Set();
 for(let seed=0;seed<500;seed++){
  const m=makeMap(11,seed);assert.ok(validateMap(m));
  variants.add([...new Set(m.tiles)].sort().join(','));if(m.tiles.includes(TILE.mud))muds++;
  if(m.tiles.includes(TILE.bridge)){
   rivers++;const row=m.tiles.slice(7*WIDTH,8*WIDTH);
   assert.equal(row.filter(t=>t===TILE.bridge).length,2);assert.ok(row.every(t=>t===TILE.water||t===TILE.bridge));
   for(const x of [3,11])assert.ok(passable(m.tiles[cell(x,6)])&&passable(m.tiles[cell(x,8)]));
  }
 }
 assert.ok(rivers>0&&muds>0&&variants.size>=5);
});
test('a tank can drive through a fully opened brick lane, but not through a half tile',()=>{
 const g=field(),p=g.players[0];Object.assign(p,{x:4.5,y:5.5});restoreBrick(g,n);g.brickMasks[n]=3;
 for(let i=0;i<20;i++)step(g,{p:{dir:0,fire:false}});
 assert.equal(p.y,5.5);assert.equal(p.cellMove,null);
 shot(g,4.5,5.1,0);for(let i=0;i<4&&g.bullets.length;i++)step(g);
 assert.equal(g.tiles[n],TILE.empty);
 for(let i=0;i<20;i++)step(g,{p:{dir:0,fire:false}});
 assert.ok(p.y<4);
});

test('compact geometry keeps all seats, reinforcements and HQ approaches valid',()=>{
 assert.equal(WIDTH,15);assert.equal(HEIGHT,15);
 for(const stage of [1,6,7,11,21,41,100])for(let seed=0;seed<100;seed++){
  const m=makeMap(stage,seed);assert.equal(m.geometry,WORLD_VERSION);assert.equal(m.tiles.length,225);
  for(const p of [...PLAYER_SPAWNS,...m.spawns]){assert.ok(p.x>=R&&p.x<=WIDTH-R&&p.y>=R&&p.y<=HEIGHT-R);assert.ok(!terrainBlocks(m,p.x,p.y,R));}
  assert.equal(new Set(m.spawns.map(p=>`${p.x},${p.y}`)).size,m.spawns.length);
 }
});

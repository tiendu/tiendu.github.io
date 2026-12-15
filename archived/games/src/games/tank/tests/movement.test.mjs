import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld,step,DT,PLAYER_SPEED,HZ,predictMovement,NEUTRAL} from '../core/world.mjs';
import {cell,TILE,HEIGHT} from '../core/maps.mjs';
import {terrainBlocks} from '../core/terrain.mjs';
import {tankPosition} from '../client/render.mjs';
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
function field(ids=['p']){
 const g=createWorld(ids);g.tiles.fill(TILE.empty);g.spawnIn=9999;
 Object.assign(g.players[0],{x:6.5,y:6.5});return g;
}
function drive(g,dir,n=1){for(let i=0;i<n;i++)step(g,{p:{dir,fire:false}});}
function center(t){near(t.x,Math.floor(t.x)+.5);near(t.y,Math.floor(t.y)+.5);assert.ok(!t.cellMove);}
test('human moves only along one cardinal axis',()=>{
 for(const [dir,dx,dy] of [[0,0,-1],[1,1,0],[2,0,1],[3,-1,0]]){
  const g=field(),p=g.players[0],{x,y}=p;drive(g,dir,10);
  near(p.x,x+dx*PLAYER_SPEED*DT*10);near(p.y,y+dy*PLAYER_SPEED*DT*10);
 }
});
test('release finishes the committed cell and never starts another',()=>{
 for(let n=1;n<=15;n++){
  const g=field(),p=g.players[0];drive(g,1,n);const goal=p.cellMove?.toX??p.x;
  drive(g,-1,30);near(p.x,goal);near(p.y,6.5);center(p);assert.equal(p.moving,false);
 }
});
test('perpendicular turn waits for the destination center',()=>{
 const g=field(),p=g.players[0];drive(g,1,3);drive(g,0,3);near(p.y,6.5);assert.equal(p.dir,1);
 drive(g,0,4);near(p.x,7.5);assert.ok(p.y<6.5);assert.equal(p.dir,0);drive(g,-1,30);center(p);near(p.y,5.5);
});
test('reversal waits for the destination center',()=>{
 const g=field(),p=g.players[0];drive(g,1,3);const x=p.x;drive(g,3,3);assert.ok(p.x>x);near(p.y,6.5);drive(g,3,4);assert.ok(p.x<7.5);drive(g,-1,30);center(p);near(p.x,6.5);
});
test('continuous solid wall blocks entry at the cell center',()=>{
 const g=field(),p=g.players[0];for(let y=0;y<HEIGHT;y++)g.tiles[cell(7,y)]=TILE.steel;
 drive(g,1,40);near(p.x,6.5);near(p.y,6.5);center(p);assert.equal(p.dir,1);assert.equal(terrainBlocks(g,p.x,p.y,.34),false);
});
test('reserved destination prevents another tank entering or swapping cells',()=>{
 const g=field(['p','q']),p=g.players[0],q=g.players[1];Object.assign(q,{x:8.5,y:6.5});
 for(let i=0;i<20;i++)step(g,{p:{dir:1,fire:false},q:{dir:3,fire:false}});
 near(p.x,7.5);near(q.x,8.5);center(p);center(q);
});
test('origin remains reserved until traversal finishes',()=>{
 const g=field(['p','q']),p=g.players[0],q=g.players[1];Object.assign(q,{x:6.5,y:7.5});
 for(let i=0;i<7;i++)step(g,{p:{dir:1,fire:false},q:{dir:0,fire:false}});
 near(q.y,7.5);assert.ok(p.cellMove);step(g,{p:NEUTRAL,q:{dir:0,fire:false}});assert.ok(q.y<7.5);
});
test('HQ and any surviving brick quadrant prevent cell entry',()=>{
 const g=field(),p=g.players[0],n=cell(7,6);g.tiles[n]=TILE.brick;g.brickMasks[n]=8;drive(g,1,20);center(p);near(p.x,6.5);
 g.tiles[n]=TILE.empty;delete g.brickMasks[n];Object.assign(g.bases[0],{x:8.5,y:6.5});drive(g,1,40);center(p);near(p.x,7.5);
});
test('mud slows full-cell traversal; ice permits one extra cell on release',()=>{
 const g=field(),p=g.players[0];g.tiles.fill(TILE.mud);drive(g,1,10);near(p.x,6.5+PLAYER_SPEED*.65*DT*10);drive(g,-1,30);center(p);near(p.x,7.5);
 g.tiles.fill(TILE.ice);drive(g,0);drive(g,-1,40);center(p);near(p.y,4.5);
});
test('freeze pauses a reserved traversal immediately and thaw resumes it',()=>{
 const g=field();const e={id:'e',team:'enemy',kind:0,role:0,x:2.5,y:2.5,dir:2,hp:1,dead:false,cool:100,shield:0,aiDir:2,aiUntil:1e9};g.enemies=[e];step(g);assert.ok(e.cellMove);const y=e.y,m=structuredClone(e.cellMove);g.freeze=6;drive(g,-1,50);near(e.y,y);assert.deepEqual(e.cellMove,m);assert.equal(e.moving,false);g.freeze=0;while(e.cellMove)step(g);center(e);near(e.y,3.5);
});
test('online interpolation uses cardinal legs instead of a diagonal shortcut',()=>{
 const g=field(),p={x:5.5,y:5.5},t={x:5.8,y:5.7,team:'ally',dir:1};
 const early=tankPosition(g,t,p,.2),late=tankPosition(g,t,p,.8);
 near(early.x,p.x);assert.ok(early.y>p.y);near(late.y,t.y);assert.ok(late.x>p.x);near(tankPosition(g,t,p,1).x,t.x);near(tankPosition(g,t,p,1).y,t.y);
});
test('prediction does not mutate reserved segment and agrees across fractional steps',()=>{
 const g=field(),p=g.players[0];drive(g,1,7);const before=structuredClone(g),input={dir:0,fire:false};
 const a=predictMovement(g,p,input,DT/2),b=predictMovement(g,a,input,DT/2),c=predictMovement(g,p,input,DT);assert.deepEqual(g,before);near(b.x,c.x);near(b.y,c.y);near(b.cellMove.progress,c.cellMove.progress);
});
test('stage end settles living tanks at reserved destination',()=>{
 const g=field(),p=g.players[0];drive(g,1,2);g.killed=g.rules.total;drive(g,-1);assert.equal(g.status,'clear');center(p);near(p.x,7.5);
});

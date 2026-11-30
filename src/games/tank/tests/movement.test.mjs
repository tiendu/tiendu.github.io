import test from 'node:test';
import assert from 'node:assert/strict';
import {createWorld,step,DT,R,PLAYER_SPEED} from '../core/world.mjs';
import {cell,TILE,HEIGHT} from '../core/maps.mjs';
import {terrainBlocks} from '../core/terrain.mjs';
import {tankPosition} from '../client/render.mjs';
const near=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,`${a} != ${b}`);
function field(ids=['p']){
 const g=createWorld(ids);g.tiles.fill(TILE.empty);g.spawnIn=9999;
 Object.assign(g.players[0],{x:6.27,y:6.71});return g;
}
function drive(g,dir,n=1){for(let i=0;i<n;i++)step(g,{p:{dir,fire:false}});}
test('human moves only along the requested cardinal axis, even off-center',()=>{
 for(const [dir,dx,dy] of [[0,0,-1],[1,1,0],[2,0,1],[3,-1,0]]){
  const g=field(),p=g.players[0],{x,y}=p;drive(g,dir,10);
  near(p.x,x+dx*PLAYER_SPEED*DT*10);near(p.y,y+dy*PLAYER_SPEED*DT*10);
 }
});
test('turns, reversals and neutral input take effect immediately',()=>{
 const g=field(),p=g.players[0],{x,y}=p;
 drive(g,1);drive(g,3);near(p.x,x);near(p.y,y);
 drive(g,0);near(p.x,x);near(p.y,y-PLAYER_SPEED*DT);assert.equal(p.dir,0);
 const pos={x:p.x,y:p.y};drive(g,-1,10);near(p.x,pos.x);near(p.y,pos.y);
});
test('continuous solid wall stops at its surface without sideways drift',()=>{
 const g=field(),p=g.players[0];for(let y=0;y<HEIGHT;y++)g.tiles[cell(7,y)]=TILE.steel;
 drive(g,1,40);near(p.x,7-R,0.0001);near(p.y,6.71);assert.equal(terrainBlocks(g,p.x,p.y,R),false);
});
test('buffered early turn follows the previous heading only toward a clear opening',()=>{
 const g=field(),p=g.players[0];Object.assign(p,{x:6.56,y:6.87});
 g.tiles[cell(7,7)]=TILE.brick;g.tiles[cell(7,5)]=TILE.brick;
 drive(g,0);const start={x:p.x,y:p.y};
 for(let i=0;i<20;i++){const {x,y}=p;drive(g,1);assert.ok(Math.abs(p.x-x)+Math.abs(p.y-y)<=PLAYER_SPEED*DT+1e-8);assert.ok(Math.abs(p.x-x)<1e-8||Math.abs(p.y-y)<1e-8);assert.equal(terrainBlocks(g,p.x,p.y,R),false);}
 assert.ok(p.x>8);assert.ok(Math.abs(p.y-6.5)<=.16+1e-8);assert.ok(start.y-p.y>0&&start.y-p.y<=.5+1e-8);
});
test('stationary tank never receives unsolicited sideways assistance',()=>{
 const g=field(),p=g.players[0];Object.assign(p,{x:6.56,y:6.9});g.tiles[cell(7,7)]=TILE.brick;
 drive(g,1,25);near(p.x,7-R,.0001);near(p.y,6.9);
});
test('other tanks and HQs block without sideways pushing',()=>{
 const g=field(['p','q']),p=g.players[0],q=g.players[1];Object.assign(p,{x:6.1,y:6.71});Object.assign(q,{x:7.4,y:6.5});
 drive(g,1,30);near(p.x,q.x-2*R,.0001);near(p.y,6.71);near(q.x,7.4);near(q.y,6.5);
 g.bases[0].x=8;g.bases[0].y=6.4;Object.assign(q,{x:12,y:12});drive(g,1,30);near(p.x,8-2*R,.0001);near(p.y,6.71);
});
test('partial masonry remains solid and a cleared wall allows straight motion',()=>{
 const g=field(),p=g.players[0],n=cell(7,6);g.tiles[n]=TILE.brick;g.brickMasks[n]=8;
 Object.assign(p,{x:6.56,y:6.71});drive(g,1,35);near(p.x,7.5-R,.0001);near(p.y,6.71);
 g.tiles[n]=TILE.empty;delete g.brickMasks[n];drive(g,1,15);assert.ok(p.x>8);near(p.y,6.71);
});
test('mud speed and ice momentum retain cardinal movement',()=>{
 const g=field(),p=g.players[0];g.tiles.fill(TILE.mud);const {x,y}=p;drive(g,1,10);near(p.x,x+PLAYER_SPEED*.65*DT*10);near(p.y,y);
 g.tiles.fill(TILE.ice);drive(g,0);const before={x:p.x,y:p.y};drive(g,-1,30);near(p.x,before.x);assert.ok(p.y<before.y&&before.y-p.y<1);const stopped=p.y;drive(g,-1);near(p.y,stopped);
});
test('online human interpolation uses cardinal legs instead of a diagonal shortcut',()=>{
 const g=field(),p={x:5.5,y:5.5},t={x:5.8,y:5.7,team:'ally',dir:1};
 const early=tankPosition(g,t,p,.2),late=tankPosition(g,t,p,.8);
 near(early.x,p.x);assert.ok(early.y>p.y);near(late.y,t.y);assert.ok(late.x>p.x);
 near(tankPosition(g,t,p,1).x,t.x);near(tankPosition(g,t,p,1).y,t.y);
});

test('buffered turn is cancelled by release or reversal, without residual drift',()=>{
 for(const next of [-1,3]){
  const g=field(),p=g.players[0];Object.assign(p,{x:6.56,y:6.87});
  g.tiles[cell(7,7)]=TILE.brick;g.tiles[cell(7,5)]=TILE.brick;
  drive(g,0);drive(g,1);const y=p.y,x=p.x;assert.ok(p.turn);
  drive(g,next,3);near(p.y,y);assert.equal(p.turn,null);
  if(next===-1)near(p.x,x);else assert.ok(p.x<x);
 }
});
test('a turn against a continuous wall does not carry on along the old heading',()=>{
 const g=field(),p=g.players[0];Object.assign(p,{x:6.56,y:6.87});
 for(let y=0;y<HEIGHT;y++)g.tiles[cell(7,y)]=TILE.steel;
 drive(g,0);const y=p.y;drive(g,1,10);near(p.y,y);near(p.x,7-R,.0001);
});

import { WIDTH, HEIGHT, TILE, cell } from './maps.mjs';
import { hitBrick, hitSteel } from './terrain.mjs';
import { DT, DIRS, R } from './movement.mjs';
import { noteHQProgress } from './tactics.mjs';
import { effect } from './effects.mjs';
const overlaps=(a,b,r)=>Math.abs(a.x-b.x)<r&&Math.abs(a.y-b.y)<r;
// Relative swept AABB test for two shells moving during the same substep.
export function shellsCross(a0,a1,b0,b1,r=.22){
 let enter=0,exit=1;
 for(const axis of ['x','y']){
  const offset=a0[axis]-b0[axis],velocity=a1[axis]-b1[axis]-offset;
  if(Math.abs(velocity)<1e-12){if(Math.abs(offset)>r)return false;continue;}
  const t1=(-r-offset)/velocity,t2=(r-offset)/velocity;
  enter=Math.max(enter,Math.min(t1,t2));exit=Math.min(exit,Math.max(t1,t2));
  if(enter>exit)return false;
 }
 return true;
}
function bulletStep(g,b,dt,kill){
 const [dx,dy]=DIRS[b.dir];
  b.x+=dx*b.speed*dt;b.y+=dy*b.speed*dt;
  if(b.x<0||b.y<0||b.x>=WIDTH||b.y>=HEIGHT)return false;
  const n=cell(Math.floor(b.x),Math.floor(b.y)),tile=g.tiles[n];
  const level=b.team==='ally'?(b.level??(b.steel?3:0)):0;
  if(tile===TILE.brick&&hitBrick(g,n,b.x,b.y,b.dir,level)){effect(g,b.x,b.y,'brick',{level});return false;}
  if(tile===TILE.steel){const damaged=hitSteel(g,n,level>=3);effect(g,b.x,b.y,damaged?'metal':'spark',{level});return false;}
  for(const base of g.bases)if(base.hp>0&&overlaps(b,base,.47)){
   if(b.team==='ally'||base.team==='ally'){base.maxHP??=base.hp;base.hp--;if(base.team==='enemy')noteHQProgress(g);effect(g,base.x,base.y,base.hp?'hq-hit':'hq-blast',{critical:base.team==='ally'&&base.hp===1,ttl:base.hp ? .5 : 1.1,duration:base.hp ? .5 : 1.1});if(base.team==='enemy'&&!base.hp){g.score+=1000;const p=g.players.find(p=>p.id===b.owner);if(p)p.score+=1000;}}return false;
  }
  const targets=b.team==='ally'?g.enemies:g.players;
  for(const t of targets)if(!t.dead&&overlaps(b,t,R+.06)){if(t.shield<=0||t.team==='enemy'){t.hp--;if(t.hp<=0)kill(g,t,b.owner);else effect(g,b.x,b.y,'spark');}return false;}
 return true;
}
export function advanceBullets(g,kill){
 // All shells advance on the same clock. Swept relative segments prevent
 // opposing shells from tunneling through one another between samples.
 const substeps=Math.max(1,Math.ceil(Math.max(0,...g.bullets.map(b=>b.speed))*DT/.08));
 for(let n=0;n<substeps&&g.bullets.length;n++){
  const previous=new Map(g.bullets.map(b=>[b.id,{x:b.x,y:b.y}]));
  g.bullets=g.bullets.filter(b=>bulletStep(g,b,DT/substeps,kill));
  const removed=new Set();
  for(let i=0;i<g.bullets.length;i++)for(let j=i+1;j<g.bullets.length;j++){
   const a=g.bullets[i],b=g.bullets[j];
   if(a.team===b.team||removed.has(a.id)||removed.has(b.id))continue;
   if(shellsCross(previous.get(a.id),a,previous.get(b.id),b)){
    removed.add(a.id);removed.add(b.id);effect(g,(a.x+b.x)/2,(a.y+b.y)/2,'spark');
   }
  }
  g.bullets=g.bullets.filter(b=>!removed.has(b.id));
 }
}

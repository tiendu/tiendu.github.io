import { TILE } from './maps.mjs';
import { terrainBlocks } from './terrain.mjs';
import { tileAt } from './tactics.mjs';
import { effect } from './effects.mjs';
export const HZ=30, DT=1/HZ, DIRS=[[0,-1],[1,0],[0,1],[-1,0]], R=.34;
export const PLAYER_SPEED=4;
const overlaps=(a,b,r=R*2)=>Math.abs(a.x-b.x)<r&&Math.abs(a.y-b.y)<r;
// A moving tank reserves both endpoints until its traversal completes. This
// forbids swaps, crossing traffic, spawning into a reserved tile and repairs
// that would put masonry in the tank's path.
export function occupies(t,x,y,r=R*2){
 const point={x,y},m=t.cellMove;
 return overlaps(t,point,r)||!!m&&(overlaps({x:m.fromX,y:m.fromY},point,r)||overlaps({x:m.toX,y:m.toY},point,r));
}
function entityBlocks(g,t,x,y){
 return [...g.players,...g.enemies,...g.bases.filter(b=>b.hp>0)].some(o=>o!==t&&!o.dead&&occupies(o,x,y));
}
export function blocked(g,t,x,y){return terrainBlocks(g,x,y,R)||entityBlocks(g,t,x,y);}
export function settle(t){
 if(t.cellMove){t.x=t.cellMove.toX;t.y=t.cellMove.toY;}
 t.cellMove=null;t.iceCarry=false;t.moving=false;t.pendingDir=-1;t.lastDir=-1;
}
// Coordinates are continuous only during a committed one-cell traversal.
// A new direction is evaluated at the next center; neutral finishes the
// current step. No off-axis nudge, teleport on input, or half-cell stop.
export function move(g,t,dir,speed,dt=DT,allowIce=true){
 let remaining=dt,travel=0;
 // Remember only the newest *changed* direction until the next center.
 // Holding the current traversal direction never queues an extra cell.
 if(t.team==='ally'){
  if(dir>=0&&dir!==t.lastDir)t.pendingDir=t.cellMove&&dir!==t.cellMove.dir?dir:-1;
  t.lastDir=dir;
 }
 while(remaining>1e-9){
  let m=t.cellMove;
  if(!m){
   let next=dir>=0?dir:(t.pendingDir??-1);t.pendingDir=-1;
   const tile=tileAt(g,t.x,t.y);
   if(next<0&&allowIce&&tile===TILE.ice&&t.iceCarry)next=t.dir;
   t.iceCarry=false;
   if(next<0)break;
   t.dir=next;
   const [dx,dy]=DIRS[next],toX=t.x+dx,toY=t.y+dy;
   // At tile centers a complete cell (including all brick quadrants)
   // must be clear. Both endpoints are reserved before advancing.
   if(blocked(g,t,toX,toY))break;
   m={fromX:t.x,fromY:t.y,toX,toY,dir:next,progress:0,speed:speed*(tile===TILE.mud?.65:1)};
   t.cellMove=m;
   t.iceCarry=allowIce&&dir>=0&&tile===TILE.ice;
  }
  t.dir=m.dir;
  const distance=Math.min(1-m.progress,remaining*m.speed),progress=m.progress+distance;
  remaining-=distance/m.speed;travel+=distance;
  if(progress>=1-1e-9){
   t.x=m.toX;t.y=m.toY;t.cellMove=null;
   if(t.team==='enemy'){t.aiUntil=0;break;} // choose a fresh route at each center
  }else{
   t.x=m.fromX+(m.toX-m.fromX)*progress;t.y=m.fromY+(m.toY-m.fromY)*progress;
   t.cellMove={...m,progress};break;
  }
 }
 t.moving=!!t.cellMove||travel>1e-9;t.track=((t.track??0)+travel*12)%3;
 if(travel>.015&&tileAt(g,t.x,t.y)===TILE.mud&&g.tick%6===0)effect(g,t.x,t.y,'mud',{dir:t.dir,ttl:.45,duration:.45});
}
// Predict movement only. No combat, pickups, RNG, or authoritative mutations.
export function predictMovement(g,t,input,dt=DT,tick=g.tick+1){
 const next={...t};if(t.dead||g.status!=='playing'||dt<=0)return next;
 const view={...g,tick,players:g.players.map(p=>p.id===t.id?next:p),effects:[]};
 move(view,next,input.dir,PLAYER_SPEED,Math.max(0,Math.min(DT,dt)));
 return next;
}
export function movementPositionClear(g,t,x,y){
 return !blocked(g,g.players.find(p=>p.id===t.id)??t,x,y);
}

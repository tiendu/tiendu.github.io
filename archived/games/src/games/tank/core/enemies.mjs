import { WIDTH, HEIGHT, TILE, cell, passable } from './maps.mjs';
import { DIRS, blocked } from './movement.mjs';
import { nearest, visibleTo, firingLane, flank, camperFor } from './tactics.mjs';
// Grid BFS routes through brick only when the tank can shoot its way through.
function route(g,t,target,rand,breakBricks=true){
 const x=Math.floor(t.x),y=Math.floor(t.y),start=cell(x,y),goal=cell(Math.floor(target.x),Math.floor(target.y));
 if(start===goal)return -1;
 const first=new Int16Array(WIDTH*HEIGHT).fill(-2),q=[start];first[start]=-1;
 const order=[0,1,2,3];const offset=Math.floor(rand(g)*4);order.push(...order.splice(0,offset));
 const occupied=new Set(g.bases.filter(b=>b.hp>0).map(b=>cell(Math.floor(b.x),Math.floor(b.y))));
 for(const o of [...g.players,...g.enemies])if(o!==t&&!o.dead){
  occupied.add(cell(Math.floor(o.x),Math.floor(o.y)));
  if(o.cellMove){const m=o.cellMove;occupied.add(cell(Math.floor(m.fromX),Math.floor(m.fromY)));occupied.add(cell(Math.floor(m.toX),Math.floor(m.toY)));}
 }
 for(let i=0;i<q.length;i++){
  const n=q[i],xx=n%WIDTH,yy=Math.floor(n/WIDTH);
  for(const d of order){const [dx,dy]=DIRS[d],nx=xx+dx,ny=yy+dy,k=cell(nx,ny);if(nx<0||ny<0||nx>=WIDTH||ny>=HEIGHT||first[k]!==-2)continue;
   const tile=g.tiles[k];if(k!==goal&&(occupied.has(k)||(!passable(tile)&&!(breakBricks&&tile===TILE.brick))))continue;
   first[k]=n===start?d:first[n];if(k===goal)return first[k];q.push(k);
  }
 }
 return -1;
}
function orderableDirections(g,t){return DIRS.map((_,d)=>d).filter(d=>{const [dx,dy]=DIRS[d];return !blocked(g,t,t.x+dx,t.y+dy);});}
export function enemyCommand(g,t,rand){
 const allies=g.players.filter(p=>!p.dead&&visibleTo(g,t,p));
 const base=g.bases[0],siege=g.rules.objective==='siege';
 let target,aim=-1;
 const camper=camperFor(g,t),human=nearest(t,allies);
 if(t.kind===0)target=(!siege?(t.role===1?human:t.role===2?nearest(t,allies.filter(p=>p.y<HEIGHT/2)):null):null)||base;
 else if(t.kind===1){const prey=camper||human;target=prey?(Math.hypot(t.x-prey.x,t.y-prey.y)>4?flank(g,t,prey):prey):base;}
 else if(t.kind===2){target=camper||human||base;aim=firingLane(g,t,target,9);}
 else target=camper||base;
 if(t.kind===0&&siege&&camper&&t.role===1)target=camper;
 if(!target)return {dir:-1,fire:false};
 if(aim>=0&&Math.hypot(target.x-t.x,target.y-t.y)>2){t.dir=aim;t.iceCarry=false;return {dir:-1,fire:true};}
 if(t.aiUntil<=g.tick||t.aiUntil===undefined){t.aiDir=route(g,t,target,rand,t.kind!==1);if(t.aiDir<0&&t.kind===1){const prey=camper||human||base;t.aiDir=route(g,t,prey,rand,false);if(t.aiDir<0)t.aiDir=route(g,t,base,rand);}if(t.aiDir<0||rand(g)<.10){const choices=orderableDirections(g,t);t.aiDir=choices.length?choices[Math.floor(rand(g)*choices.length)]:-1;}t.aiUntil=g.tick+5+Math.floor(rand(g)*12);}
 if(t.aiDir>=0){const [dx,dy]=DIRS[t.aiDir],x=t.x+dx,y=t.y+dy;
  if(blocked(g,t,x,y)){t.dir=t.aiDir;t.aiUntil=g.tick+3;return {dir:-1,fire:true};}}
 return {dir:t.aiDir,fire:true};
}

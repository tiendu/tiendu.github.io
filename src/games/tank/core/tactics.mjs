import { WIDTH, HEIGHT, TILE, cell, passable } from './maps.mjs';
import { brickMask } from './terrain.mjs';
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export const nearest=(from,items)=>items.reduce((best,p)=>!best||dist(from,p)<dist(from,best)?p:best,null);
export function tileAt(g,x,y){return x<0||y<0||x>=WIDTH||y>=HEIGHT?TILE.steel:g.tiles[cell(Math.floor(x),Math.floor(y))];}
export function concealed(g,t){return tileAt(g,t.x,t.y)===TILE.forest && (t.revealUntil??0)<=g.tick;}
export function visibleTo(g,observer,target){return !concealed(g,target)||dist(observer,target)<=2.5;}
// Progress is team-wide. It is never a damage or score penalty for an individual.
export function siegePressure(g){
 if(g.rules.objective!=='siege')return {tier:0,fire:1,interval:1,extra:0};
 const humans=g.players.filter(p=>!p.bot).length;
 const delay=humans===1?75:60;
 const tier=Math.min(4,Math.floor(Math.max(0,g.elapsed-(g.lastHQProgress??g.elapsed))/delay));
 return {tier,fire:1-tier*(humans===1?.045:.065),interval:1-tier*(humans===1?.06:.085),extra:tier>=3?(humans===1?1:tier-1):0};
}
export function noteHQProgress(g){g.lastHQProgress=g.elapsed;g.pressure=0;}
export function updateCamping(g){
 if(g.rules.objective!=='siege')return;
 const humans=g.players.filter(p=>!p.bot),solo=humans.length===1;
 for(const p of humans){
  if(p.dead){delete p.camp;continue;}
  // A co-op defender beside the allied HQ is legitimate, even if the team stalls.
  if(!solo&&dist(p,g.bases[0])<=4){delete p.camp;continue;}
  const c=p.camp;
  if(!c||dist(c,p)>(c.active?4:2.5)){p.camp={x:p.x,y:p.y,since:g.elapsed,active:false};continue;}
  if(dist(c,p)<=2.5&&g.elapsed-c.since>=(solo?35:25))c.active=true;
 }
}
export function camperFor(g,t){
 if(g.rules.objective!=='siege')return null;
 return nearest(t,g.players.filter(p=>!p.bot&&!p.dead&&p.camp?.active&&visibleTo(g,t,p)));
}
// Firing lanes use the exact cardinal line, not diagonal proximity.
export function firingLane(g,from,to,max=8){
 const dx=to.x-from.x,dy=to.y-from.y;
 if(Math.abs(dx)>.40&&Math.abs(dy)>.40||dist(from,to)>max)return -1;
 const dir=Math.abs(dx)>Math.abs(dy)?(dx>0?1:3):(dy>0?2:0);
 const sx=dir===1?1:dir===3?-1:0,sy=dir===2?1:dir===0?-1:0;
 for(let d=.4;d<dist(from,to)-.4;d+=.2){
  const x=from.x+sx*d,y=from.y+sy*d,tile=tileAt(g,x,y);
  if(tile===TILE.steel)return -1;
  if(tile===TILE.brick){const n=cell(Math.floor(x),Math.floor(y)),q=(y%1>=.5?2:0)+(x%1>=.5?1:0);if(brickMask(g,n)&(1<<q))return -1;}
 }
 return dir;
}
// Pick a nearby passable flank that differs from the enemy's direct approach.
export function flank(g,t,target){
 const x=Math.floor(target.x),y=Math.floor(target.y),horizontal=Math.abs(t.x-target.x)>Math.abs(t.y-target.y);
 const offsets=horizontal?[[0,-3],[0,3],[-3,0],[3,0]]:[[-3,0],[3,0],[0,-3],[0,3]];
 const spots=offsets.map(([dx,dy])=>({x:x+dx+.5,y:y+dy+.5})).filter(p=>passable(tileAt(g,p.x,p.y))&&!g.bases.some(b=>b.hp>0&&dist(b,p)<1));
 return nearest(t,spots.filter(p=>dist(t,p)>1.2))||target;
}
export function pressureWeights(weights,tier){
 if(!weights||tier<2)return weights;
 const shift=Math.min(weights[0],tier*3),out=[...weights];out[0]-=shift;out[1]+=Math.ceil(shift/2);out[2]+=Math.floor(shift/2);return out;
}
export function completionBonus(g){
 // Bounded, once per stage. Slower clears earn no bonus, but are never penalized.
 const target=g.rules.objective==='siege'?120:150;
 return Math.max(0,Math.floor(500*(1-Math.max(0,g.elapsed-target/2)/(target/2))/50)*50);
}

import { WIDTH, HEIGHT, TILE, cell, passable, makeMap, PLAYER_SPAWNS } from './maps.mjs';
export const HZ=30, DT=1/HZ, DIRS=[[0,-1],[1,0],[0,1],[-1,0]], R=.34;
export const NEUTRAL=Object.freeze({dir:-1,fire:false});
const kinds=[{speed:2.2,hp:1,shot:6},{speed:3.6,hp:1,shot:6},{speed:2.3,hp:1,shot:10},{speed:1.65,hp:4,shot:7}];
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const overlaps=(a,b,r=R*2)=>Math.abs(a.x-b.x)<r&&Math.abs(a.y-b.y)<r;
function rand(g){let n=g.rng>>>0||1;n^=n<<13;n^=n>>>17;n^=n<<5;g.rng=n>>>0;return g.rng/4294967296;}
export function validInput(m){return Number.isInteger(m?.dir)&&m.dir>=-1&&m.dir<=3&&typeof m.fire==='boolean';}
export function stageRules(stage,count){return {objective:stage<6?'elimination':'siege',total:20+10*(count-1),cap:Math.min(14,2+2*count+Math.floor((stage-1)/10)),interval:Math.max(.65,3.6-.48*count-.045*stage)};}
function player(id,seat,bot){return {id,seat,bot,team:'ally',...PLAYER_SPAWNS[seat],dir:0,hp:1,lives:3,level:0,score:0,cool:0,shield:2,respawn:0,dead:false,slide:-1};}
export function createWorld(ids,botCount=0,seed=1){
 if(!Array.isArray(ids)||!ids.length||ids.length>4||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||id.startsWith('bot:'))||!Number.isInteger(botCount)||botCount<0||ids.length+botCount>4)throw Error('Choose 1–4 seats.');
 const players=[...ids.map((id,i)=>player(id,i,false)),...Array.from({length:botCount},(_,i)=>player('bot:'+i,ids.length+i,true))];
 const g={seed:seed>>>0,rng:seed>>>0||1,stage:1,tick:0,players,score:0,nextId:1,status:'playing',effects:[]}; loadStage(g);return g;
}
function loadStage(g){
 const map=makeMap(g.stage,(g.seed+Math.imul(g.stage,2654435761))>>>0);Object.assign(g,map);
 g.enemies=[];g.bullets=[];g.pickups=[];g.effects=[];g.rules=stageRules(g.stage,g.players.filter(p=>p.lives>0).length||1);g.spawned=0;g.killed=0;g.spawnIn=1;g.freeze=0;g.elapsed=0;g.nextIn=0;g.status='playing';
 for(const p of g.players){Object.assign(p,PLAYER_SPAWNS[p.seat],{dir:0,dead:p.lives<=0,respawn:0,shield:2,cool:0,slide:-1});}
}
function tileAt(g,x,y){return x<0||y<0||x>=WIDTH||y>=HEIGHT?TILE.steel:g.tiles[cell(Math.floor(x),Math.floor(y))];}
function blocked(g,t,x,y){
 if(x<R||y<R||x>WIDTH-R||y>HEIGHT-R)return true;
 for(const xx of [x-R,x+R])for(const yy of [y-R,y+R])if(!passable(tileAt(g,xx,yy)))return true;
 return [...g.players,...g.enemies,...g.bases.filter(b=>b.hp>0)].some(o=>o!==t&&!o.dead&&overlaps({x,y},o));
}
function move(g,t,dir,speed){
 if(dir>=0){t.dir=dir;t.slide=dir;}else if(tileAt(g,t.x,t.y)===TILE.ice&&t.slide>=0)dir=t.slide;else{t.slide=-1;return;}
 const [dx,dy]=DIRS[dir];let x=t.x,y=t.y;
 // Align to tile lanes on turns, but never teleport through an obstacle.
 const axis=dx?'y':'x', target=Math.floor(t[axis])+.5, correction=clamp(target-t[axis],-speed*DT,speed*DT);
 if(Math.abs(correction)>.001){const xx=x+(axis==='x'?correction:0),yy=y+(axis==='y'?correction:0);if(!blocked(g,t,xx,yy)){x=xx;y=yy;}}
 const xx=x+dx*speed*DT,yy=y+dy*speed*DT;
 if(!blocked(g,t,xx,yy)){x=xx;y=yy;}else t.slide=-1;
 t.x=x;t.y=y;
}
function effect(g,x,y,type){g.effects.push({id:g.nextId++,x,y,type,ttl:.35});}
function fire(g,t){
 const limit=t.team==='ally'&&t.level>=2?2:1;
 if(t.cool>0||g.bullets.filter(b=>b.owner===t.id).length>=limit)return;
 const [dx,dy]=DIRS[t.dir];g.bullets.push({id:g.nextId++,owner:t.id,team:t.team,x:t.x+dx*.36,y:t.y+dy*.36,dir:t.dir,speed:t.team==='ally'?(t.level>=1?11:8):kinds[t.kind].shot,steel:t.team==='ally'&&t.level>=3});
 t.cool=t.team==='ally'?(t.level>=1?.22:.38):.7+rand(g)*.8;effect(g,t.x+dx*.47,t.y+dy*.47,'flash');
}
function kill(g,t,owner){
 effect(g,t.x,t.y,'blast');t.dead=true;
 if(t.team==='ally'){t.lives--;t.level=0;t.respawn=1.5;t.slide=-1;}
 else {g.killed++;const p=g.players.find(p=>p.id===owner);const points=g.rules.objective==='siege'&&g.killed>g.rules.total?0:[100,200,300,400][t.kind];if(p)p.score+=points;g.score+=points;
  if(g.killed%5===0&&g.killed<=g.rules.total&&g.pickups.length<3){const spots=[];for(let y=2;y<16;y++)for(let x=1;x<WIDTH-1;x++)if(passable(g.tiles[cell(x,y)])&&!g.bases.some(b=>overlaps({x:x+.5,y:y+.5},b)))spots.push({x:x+.5,y:y+.5});if(spots.length){const p=spots[Math.floor(rand(g)*spots.length)];g.pickups.push({...p,id:g.nextId++,kind:Math.floor(rand(g)*6),ttl:18});}}}
}
function bulletStep(g,b){
 const [dx,dy]=DIRS[b.dir];const steps=Math.ceil(b.speed*DT/.12);
 for(let i=0;i<steps;i++){
  b.x+=dx*b.speed*DT/steps;b.y+=dy*b.speed*DT/steps;
  if(b.x<0||b.y<0||b.x>=WIDTH||b.y>=HEIGHT)return false;
  const n=cell(Math.floor(b.x),Math.floor(b.y)),tile=g.tiles[n];
  if(tile===TILE.brick||tile===TILE.steel){if(tile===TILE.brick||b.steel)g.tiles[n]=0;effect(g,b.x,b.y,tile===TILE.brick?'brick':'spark');return false;}
  for(const base of g.bases)if(base.hp>0&&overlaps(b,base,.47)){
   if(b.team==='ally'||base.team==='ally'){base.hp--;effect(g,base.x,base.y,base.hp?'spark':'blast');if(base.team==='enemy'&&!base.hp){g.score+=1000;const p=g.players.find(p=>p.id===b.owner);if(p)p.score+=1000;}}return false;
  }
  const targets=b.team==='ally'?g.enemies:g.players;
  for(const t of targets)if(!t.dead&&overlaps(b,t,R+.06)){if(t.shield<=0||t.team==='enemy'){t.hp--;if(t.hp<=0)kill(g,t,b.owner);else effect(g,b.x,b.y,'spark');}return false;}
 }
 return true;
}
// Grid BFS routes through brick only when the tank can shoot its way through.
function route(g,t,target,breakBricks=true){
 const x=Math.floor(t.x),y=Math.floor(t.y),start=cell(x,y),goal=cell(Math.floor(target.x),Math.floor(target.y));
 if(start===goal)return -1;
 const first=new Int16Array(WIDTH*HEIGHT).fill(-2),q=[start];first[start]=-1;
 const order=[0,1,2,3];const offset=Math.floor(rand(g)*4);order.push(...order.splice(0,offset));
 const bases=new Set(g.bases.filter(b=>b.hp>0).map(b=>cell(Math.floor(b.x),Math.floor(b.y))));
 for(let i=0;i<q.length;i++){
  const n=q[i],xx=n%WIDTH,yy=Math.floor(n/WIDTH);
  for(const d of order){const [dx,dy]=DIRS[d],nx=xx+dx,ny=yy+dy,k=cell(nx,ny);if(nx<0||ny<0||nx>=WIDTH||ny>=HEIGHT||first[k]!==-2)continue;
   const tile=g.tiles[k];if(k!==goal&&(bases.has(k)||(!passable(tile)&&!(breakBricks&&tile===TILE.brick))))continue;
   first[k]=n===start?d:first[n];if(k===goal)return first[k];q.push(k);
  }
 }
 return -1;
}
function ai(g,t){
 const allies=g.players.filter(p=>!p.dead),enemies=g.enemies.filter(p=>!p.dead),enemyBases=g.bases.filter(b=>b.team==='enemy'&&b.hp>0);
 const nearest=(xs)=>xs.reduce((best,p)=>!best||Math.hypot(p.x-t.x,p.y-t.y)<Math.hypot(best.x-t.x,best.y-t.y)?p:best,null);
 const target=t.team==='ally'?(nearest(enemies.filter(e=>e.y>12))||nearest(enemyBases)||nearest(enemies)):(t.role===1?nearest(allies):t.role===2?nearest(allies.filter(p=>p.y<8)):null)||g.bases[0];
 if(!target)return {dir:-1,fire:false};
 if(t.aiUntil<=g.tick||t.aiUntil===undefined){t.aiDir=route(g,t,target);if(t.aiDir<0||rand(g)<.16)t.aiDir=Math.floor(rand(g)*4);t.aiUntil=g.tick+5+Math.floor(rand(g)*12);}
 // Bots avoid firing directly at their own HQ.
 const [dx,dy]=DIRS[t.aiDir];const base=g.bases[0],danger=t.team==='ally'&&((dx&&Math.abs(base.y-t.y)<.45&&(base.x-t.x)*dx>0)||(dy&&Math.abs(base.x-t.x)<.45&&(base.y-t.y)*dy>0));
 return {dir:t.aiDir,fire:!danger};
}
function spawn(g){
 if(g.enemies.length>=g.rules.cap||g.spawnIn>0)return;
 if(g.rules.objective==='elimination'&&g.spawned>=g.rules.total)return;
 const bases=g.bases.filter(b=>b.team==='enemy'&&b.hp>0);let spots=g.spawns;
 if(g.rules.objective==='siege'){
  if(!bases.length)return;
  spots=g.spawns.filter(p=>bases.some(b=>b.x===p.baseX));
 }
 const free=spots.filter(p=>!blocked(g,{},p.x,p.y));if(!free.length){g.spawnIn=.3;return;}
 const pos=free[Math.floor(rand(g)*free.length)],r=rand(g),hard=Math.min(.65,(g.stage-1)*.025),kind=r<.52-hard?0:r<.72-hard*.5?1:r<.91-hard*.25?2:3;
 g.enemies.push({x:pos.x,y:pos.y,id:'e'+g.nextId++,team:'enemy',kind,role:Math.floor(rand(g)*3),dir:2,hp:kinds[kind].hp,dead:false,cool:.3,shield:0,slide:-1});g.spawned++;
 g.spawnIn=Math.max(.45,g.rules.interval-Math.min(1.2,g.elapsed/100));
}
function applyPickup(g,p,kind){
 if(kind===0)p.level=Math.min(3,p.level+1);
 if(kind===1)p.lives=Math.min(9,p.lives+1);
 if(kind===2)p.shield=8;
 if(kind===3)g.freeze=6;
 if(kind===4)for(const e of g.enemies)if(!e.dead)kill(g,e,p.id);
 if(kind===5){const b=g.bases[0],x=Math.floor(b.x),y=Math.floor(b.y);for(const [dx,dy] of [[-1,0],[1,0],[-1,-1],[0,-1],[1,-1]])if(![...g.players,...g.enemies].some(t=>!t.dead&&overlaps(t,{x:x+dx+.5,y:y+dy+.5},.85)))g.tiles[cell(x+dx,y+dy)]=TILE.brick;}
}
export function step(g,inputs={}){
 g.tick++;g.effects=g.effects.filter(e=>(e.ttl-=DT)>0);
 if(g.status==='over')return g;
 if(g.status==='clear'){g.nextIn-=DT;if(g.nextIn<=1e-9){g.stage++;loadStage(g);}return g;}
 g.elapsed+=DT;g.freeze=Math.max(0,g.freeze-DT);g.spawnIn-=DT;
 for(const t of [...g.players,...g.enemies]){
  t.cool=Math.max(0,t.cool-DT);t.shield=Math.max(0,t.shield-DT);
  if(t.dead){if(t.team==='ally'&&t.lives>0&&(t.respawn-=DT)<=0){const p=PLAYER_SPAWNS[t.seat];if(!blocked(g,t,p.x,p.y))Object.assign(t,p,{dead:false,hp:1,shield:2,dir:0});}continue;}
  if(t.team==='enemy'&&g.freeze>0)continue;
  const input=t.team==='enemy'||t.bot?ai(g,t):validInput(inputs[t.id])?inputs[t.id]:NEUTRAL;
  move(g,t,input.dir,t.team==='ally'?3.4:kinds[t.kind].speed+Math.min(.8,g.stage*.02));if(input.fire)fire(g,t);
 }
 g.bullets=g.bullets.filter(b=>bulletStep(g,b));
 for(let i=0;i<g.bullets.length;i++)for(let j=i+1;j<g.bullets.length;j++){const a=g.bullets[i],b=g.bullets[j];if(a.team!==b.team&&overlaps(a,b,.22)){a.gone=b.gone=true;}}
 g.bullets=g.bullets.filter(b=>!b.gone);
 for(const pickup of g.pickups){pickup.ttl-=DT;const p=g.players.find(p=>!p.dead&&overlaps(p,pickup,.65));if(p){pickup.ttl=0;applyPickup(g,p,pickup.kind);}}
 g.pickups=g.pickups.filter(p=>p.ttl>0);g.enemies=g.enemies.filter(e=>!e.dead);
 if(g.bases[0].hp<=0||g.players.every(p=>p.lives<=0)){g.status='over';return g;}
 if(g.rules.objective==='elimination'?g.killed>=g.rules.total:!g.bases.some(b=>b.team==='enemy'&&b.hp>0)){g.status='clear';g.nextIn=3;g.bullets=[];g.enemies=[];return g;}
 spawn(g);return g;
}

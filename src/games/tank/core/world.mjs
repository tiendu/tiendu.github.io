import { WIDTH, HEIGHT, TILE, cell, passable, makeMap, PLAYER_SPAWNS } from './maps.mjs';
import { terrainBlocks, hitBrick, restoreBrick, hitSteel } from './terrain.mjs';
import { stageRules, startingLives, enemyKind } from './difficulty.mjs';
import { nearest, visibleTo, firingLane, flank, siegePressure, noteHQProgress, updateCamping, camperFor, pressureWeights, completionBonus } from './tactics.mjs';
export { stageRules } from './difficulty.mjs';
export const HZ=30, DT=1/HZ, DIRS=[[0,-1],[1,0],[0,1],[-1,0]], R=.34;
export const PLAYER_SPEED=3;
export const NEUTRAL=Object.freeze({dir:-1,fire:false});
const kinds=[{speed:2.2,hp:1,shot:6},{speed:3.6,hp:1,shot:6},{speed:2.3,hp:1,shot:10},{speed:1.65,hp:4,shot:7}];
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n));
const overlaps=(a,b,r=R*2)=>Math.abs(a.x-b.x)<r&&Math.abs(a.y-b.y)<r;
function rand(g){let n=g.rng>>>0||1;n^=n<<13;n^=n>>>17;n^=n<<5;g.rng=n>>>0;return g.rng/4294967296;}
export function validInput(m){return Number.isInteger(m?.dir)&&m.dir>=-1&&m.dir<=3&&typeof m.fire==='boolean';}
function player(id,seat,bot,humans){return {id,seat,bot,team:'ally',...PLAYER_SPAWNS[seat],dir:0,hp:1,lives:startingLives(humans,bot),level:0,score:0,cool:0,shield:2,respawn:0,dead:false,slide:-1};}
export function createWorld(ids,botCount=0,seed=1){
 if(!Array.isArray(ids)||!ids.length||ids.length>4||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||id.startsWith('bot:'))||!Number.isInteger(botCount)||botCount<0||ids.length+botCount>4)throw Error('Choose 1–4 seats.');
 const players=[...ids.map((id,i)=>player(id,i,false,ids.length)),...Array.from({length:botCount},(_,i)=>player('bot:'+i,ids.length+i,true,ids.length))];
 const g={seed:seed>>>0,rng:seed>>>0||1,stage:1,tick:0,players,score:0,nextId:1,status:'playing',effects:[]}; loadStage(g);return g;
}
function loadStage(g){
 const map=makeMap(g.stage,(g.seed+Math.imul(g.stage,2654435761))>>>0);Object.assign(g,map);g.brickMasks={};g.steelDamage={};g.wrecks=[];g.lastHQProgress=0;g.pressure=0;g.summary=null;g.stageStartScore=g.score;g.livesLost=0;
 g.enemies=[];g.bullets=[];g.pickups=[];g.effects=[];g.rules=stageRules(g.stage,g.players.filter(p=>!p.bot).length,g.players.filter(p=>p.bot).length);g.bases[0].hp=g.rules.allyHP;for(const b of g.bases)b.maxHP=b.hp;g.spawned=0;g.killed=0;g.spawnIn=g.rules.firstSpawn;g.freeze=0;g.elapsed=0;g.nextIn=0;g.status='playing';
 for(const p of g.players){Object.assign(p,PLAYER_SPAWNS[p.seat],{dir:0,dead:p.lives<=0,respawn:0,hp:1,shield:g.rules.shield,cool:0,slide:-1,aiUntil:0,shotTick:-100,shotBarrel:0,nextBarrel:0,track:0,iceSpeed:0,revealUntil:0,camp:null,turn:null,requestDir:-1,moving:false,spawnUntil:g.tick+Math.round(HZ*.45)});}
}
function tileAt(g,x,y){return x<0||y<0||x>=WIDTH||y>=HEIGHT?TILE.steel:g.tiles[cell(Math.floor(x),Math.floor(y))];}
function entityBlocks(g,t,x,y){
 return [...g.players,...g.enemies,...g.bases.filter(b=>b.hp>0)].some(o=>o!==t&&!o.dead&&overlaps({x,y},o));
}
function blocked(g,t,x,y){return terrainBlocks(g,x,y,R)||entityBlocks(g,t,x,y);}
// Find the furthest collision-free position along one cardinal segment.
function advance(g,t,x,y,dx,dy,budget){
 if(!blocked(g,t,x+dx*budget,y+dy*budget))return budget;
 let lo=0,hi=budget;
 for(let i=0;i<12;i++){const mid=(lo+hi)/2;if(blocked(g,t,x+dx*mid,y+dy*mid))hi=mid;else lo=mid;}
 return lo;
}
function clearPath(g,t,x,y,dx,dy,distance){
 const n=Math.max(1,Math.ceil(distance/.04));
 for(let i=1;i<=n;i++)if(blocked(g,t,x+dx*distance*i/n,y+dy*distance*i/n))return false;
 return true;
}
// A turn can be held slightly early: continue the *previous* heading only
// toward a verified nearby opening. No arbitrary left/right wall nudges.
function humanMove(g,t,dir,budget,assist){
 const [dx,dy]=DIRS[dir],x=t.x,y=t.y;
 const distance=advance(g,t,x,y,dx,dy,budget);
 const turn=t.turn,probe=Math.max(budget,.12);
 if(assist&&turn?.dir===dir&&g.tick<=turn.until&&terrainBlocks(g,x+dx*probe,y+dy*probe,R)&&!entityBlocks(g,t,x+dx*probe,y+dy*probe)){
  const [px,py]=DIRS[turn.from];
  // Only follow the previous heading, and only toward a centerline that
  // actually permits the requested turn. Never cross another vehicle.
  const axis=px?'x':'y',v=t[axis],sign=px||py;
  const center=Math.floor(v)+.5;
  const gap=(center-v)*sign;
  if(gap>1e-6&&gap<=.5&&clearPath(g,t,x,y,px,py,gap)&&clearPath(g,t,x+px*gap,y+py*gap,dx,dy,.45)){
   const d=Math.min(budget,gap);
   // One axis per tick. Complete the buffered turn on the next tick.
   return {x:x+px*d,y:y+py*d,stopped:false,heading:turn.from};
  }
 }
 t.turn=null;
 return {x:x+dx*distance,y:y+dy*distance,stopped:distance<budget-1e-8};
}
function move(g,t,dir,speed,dt=DT){
 const ice=tileAt(g,t.x,t.y)===TILE.ice,held=dir>=0;
 if(!held){t.turn=null;t.requestDir=-1;}
 if(held){
  if(t.team==='ally'&&!t.bot&&t.requestDir!==dir){
   const from=t.requestDir;
   t.turn=from>=0&&from%2!==dir%2&&t.moving?{dir,from,until:g.tick+Math.round(HZ*.3)}:null;
   t.requestDir=dir;
  }
  t.dir=dir;t.slide=dir;t.iceSpeed=ice?speed:0;}
 else if(ice&&t.slide>=0&&(t.iceSpeed??0)>0){t.iceSpeed=Math.max(0,t.iceSpeed-speed*dt/0.32);speed=t.iceSpeed;dir=t.slide;if(speed<=0){t.slide=-1;return;}}
 else{t.slide=-1;t.iceSpeed=0;t.turn=null;t.requestDir=-1;t.moving=false;return;}
 if(tileAt(g,t.x,t.y)===TILE.mud)speed*=.65;
 const [dx,dy]=DIRS[dir];let x=t.x,y=t.y,stopped=false;
 if(t.team==='ally'&&!t.bot){
  const result=humanMove(g,t,dir,speed*dt,held&&!ice);
  ({x,y,stopped}=result);
  t.dir=result.heading??dir;
 }else{
  // AI still follows centered tile lanes for its grid-based navigation.
  const axis=dx?'y':'x', target=Math.floor(t[axis])+.5, correction=clamp(target-t[axis],-speed*dt,speed*dt);
  if(Math.abs(correction)>.001){const xx=x+(axis==='x'?correction:0),yy=y+(axis==='y'?correction:0);if(!blocked(g,t,xx,yy)){x=xx;y=yy;}}
  const xx=x+dx*speed*dt,yy=y+dy*speed*dt;
  if(!blocked(g,t,xx,yy)){x=xx;y=yy;}else stopped=true;
 }
 if(stopped){t.slide=-1;t.iceSpeed=0;}
 const distance=Math.hypot(x-t.x,y-t.y);t.moving=distance>1e-6;t.track=((t.track??0)+distance*12)%3;
 if(distance>.015&&tileAt(g,x,y)===TILE.mud&&g.tick%6===0)effect(g,x,y,'mud',{dir,ttl:.45,duration:.45});
 t.x=x;t.y=y;
}
// Predict movement only. No combat, pickups, RNG, or authoritative mutations.
export function predictMovement(g,t,input,dt=DT,tick=g.tick+1){
 const next={...t};if(t.dead||g.status!=='playing')return next;
 const view={...g,tick,players:g.players.map(p=>p.id===t.id?next:p),effects:[]};
 move(view,next,input.dir,PLAYER_SPEED,Math.max(0,Math.min(DT,dt)));
 return next;
}
export function movementPositionClear(g,t,x,y){
 return !blocked(g,g.players.find(p=>p.id===t.id)??t,x,y);
}
function effect(g,x,y,type,detail={}){g.effects.push({id:g.nextId++,x,y,type,ttl:.35,...detail});}
function fire(g,t){
 const limit=t.team==='ally'&&t.level>=2?2:1;
 if(t.cool>0||g.bullets.filter(b=>b.owner===t.id).length>=limit)return;
 const [dx,dy]=DIRS[t.dir],level=t.team==='ally'?(t.level??0):0;
 const barrel=level===2?(t.nextBarrel??0):0;
 // The barrels alternate; no extra shot, damage or cooldown is granted.
 // Local +x rotates with the tank, i.e. (-dy,dx).
 const offset=level===2?(barrel===0?-.12:.12):0;
 if(level===2)t.nextBarrel=1-barrel;
 t.shotTick=g.tick;t.shotBarrel=barrel;t.revealUntil=g.tick+HZ*2;
 const x=t.x-dy*offset,y=t.y+dx*offset;
 g.bullets.push({id:g.nextId++,owner:t.id,team:t.team,x:x+dx*.32,y:y+dy*.32,dir:t.dir,speed:t.team==='ally'?(level>=1?11:9):kinds[t.kind].shot,level,steel:level===3});
 t.cool=t.team==='ally'?(level>=1?.22:.32):(.7+rand(g)*.8)*(g.rules.enemyFire??1)*siegePressure(g).fire;
 effect(g,x+dx*.39,y+dy*.39,'flash',{level,dir:t.dir,team:t.team,owner:t.id});
}
function kill(g,t,owner){
 effect(g,t.x,t.y,'blast',{ttl:.8,duration:.8,team:t.team,level:t.level??0});t.dead=true;
 (g.wrecks??=[]).push({x:t.x,y:t.y,dir:t.dir,team:t.team,seat:t.seat??0,kind:t.kind??0,level:t.level??0,ttl:3});if(g.wrecks.length>24)g.wrecks.shift();
 if(t.team==='ally'){t.lives--;g.livesLost=(g.livesLost??0)+1;t.level=g.rules.recovery?Math.max(0,t.level-1):0;t.respawn=1.5;t.slide=-1;t.iceSpeed=0;delete t.camp;}
 else {g.killed++;const p=g.players.find(p=>p.id===owner);const points=g.rules.objective==='siege'&&g.killed>g.rules.total?0:[100,200,300,400][t.kind];if(p)p.score+=points;g.score+=points;
  if(g.killed%(g.rules.pickupEvery??5)===0&&g.killed<=g.rules.total&&g.pickups.length<3)dropPickup(g);}
}
// Put early rewards within a short, reachable trip of a living human, not in
// arbitrary isolated terrain. Later stages keep the original distributed drops.
function dropPickup(g){
 const spots=[];
 for(let y=2;y<HEIGHT-2;y++)for(let x=1;x<WIDTH-1;x++){
  const p={x:x+.5,y:y+.5};
  if(passable(g.tiles[cell(x,y)])&&!g.bases.some(b=>overlaps(p,b))&&!g.pickups.some(b=>overlaps(p,b)))spots.push(p);
 }
 const human=g.players.find(p=>!p.bot&&!p.dead);
 let choices=spots;
 if(g.rules.recovery&&g.stage<=5&&human){
  const start=cell(Math.floor(human.x),Math.floor(human.y)), seen=new Map([[start,0]]), q=[start];
  for(let i=0;i<q.length;i++){
   const n=q[i],d=seen.get(n);if(d>=6)continue;
   for(const [dx,dy] of DIRS){const x=n%WIDTH+dx,y=Math.floor(n/WIDTH)+dy,k=cell(x,y);
    if(x<0||x>=WIDTH||y<0||y>=HEIGHT||seen.has(k)||!passable(g.tiles[k])||g.bases.some(b=>b.hp>0&&Math.floor(b.x)===x&&Math.floor(b.y)===y))continue;
    seen.set(k,d+1);q.push(k);
   }
  }
  const near=spots.filter(p=>{const d=seen.get(cell(Math.floor(p.x),Math.floor(p.y)));return d>=2&&d<=6&&!g.enemies.some(e=>!e.dead&&Math.hypot(e.x-p.x,e.y-p.y)<2);});
  if(near.length)choices=near;
 }
 if(!choices.length)return;
 const p=choices[Math.floor(rand(g)*choices.length)];
 const kind=g.rules.recovery&&g.stage<=5&&g.killed===g.rules.pickupEvery&&g.players.some(p=>!p.bot&&p.level<3)?0:Math.floor(rand(g)*6);
 const ttl=g.rules.recovery&&g.stage<=5?25:18;g.pickups.push({...p,id:g.nextId++,kind,ttl,maxTTL:ttl});
}
function bulletStep(g,b){
 const [dx,dy]=DIRS[b.dir];const steps=Math.ceil(b.speed*DT/.12);
 for(let i=0;i<steps;i++){
  b.x+=dx*b.speed*DT/steps;b.y+=dy*b.speed*DT/steps;
  if(b.x<0||b.y<0||b.x>=WIDTH||b.y>=HEIGHT)return false;
  const n=cell(Math.floor(b.x),Math.floor(b.y)),tile=g.tiles[n];
  const level=b.team==='ally'?(b.level??(b.steel?3:0)):0;
  if(tile===TILE.brick&&hitBrick(g,n,b.x,b.y,b.dir,level)){effect(g,b.x,b.y,'brick',{level});return false;}
  if(tile===TILE.steel){const damaged=hitSteel(g,n,level>=3);effect(g,b.x,b.y,damaged?'metal':'spark',{level});return false;}
  for(const base of g.bases)if(base.hp>0&&overlaps(b,base,.47)){
   if((b.team==='ally'||base.team==='ally')&&!(base.team==='ally'&&b.team==='ally'&&g.players.some(p=>p.id===b.owner&&p.bot))){base.maxHP??=base.hp;base.hp--;if(base.team==='enemy')noteHQProgress(g);effect(g,base.x,base.y,base.hp?'hq-hit':'hq-blast',{ttl:base.hp ? .5 : 1.1,duration:base.hp ? .5 : 1.1});if(base.team==='enemy'&&!base.hp){g.score+=1000;const p=g.players.find(p=>p.id===b.owner);if(p)p.score+=1000;}}return false;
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
 const allies=g.players.filter(p=>!p.dead&&visibleTo(g,t,p)),enemies=g.enemies.filter(p=>!p.dead&&visibleTo(g,t,p)),enemyBases=g.bases.filter(b=>b.team==='enemy'&&b.hp>0);
 const base=g.bases[0],siege=g.rules.objective==='siege';
 let target,aim=-1,guard=false;
 if(t.team==='ally'){
  const role=g.players.filter(p=>p.bot).indexOf(t);
  const threat=nearest(siege?base:t,enemies.filter(e=>e.y>HEIGHT*.55));
  if(!siege)target=threat||nearest(t,enemies);
  else if(role===0){guard=!threat;target=threat||{x:base.x,y:base.y-3};}
  else if(role===1)target=nearest(t,enemies)||nearest(t,enemyBases);
  else target=nearest(t,enemyBases)||nearest(t,enemies);
  // A defender without immediate threats holds a safe position instead of firing blindly.
  if(guard&&Math.hypot(t.x-target.x,t.y-target.y)<.7)return {dir:-1,fire:false};
 }else{
  const camper=camperFor(g,t),human=nearest(t,allies);
  if(t.kind===0)target=(!siege?(t.role===1?human:t.role===2?nearest(t,allies.filter(p=>p.y<HEIGHT/2)):null):null)||base;
  else if(t.kind===1){const prey=camper||human;target=prey?(Math.hypot(t.x-prey.x,t.y-prey.y)>4?flank(g,t,prey):prey):base;}
  else if(t.kind===2){target=camper||human||base;aim=firingLane(g,t,target,9);}
  else target=camper||base;
  if(t.kind===0&&siege&&camper&&t.role===1)target=camper;
 }
 if(!target)return {dir:-1,fire:false};
 if(aim>=0&&Math.hypot(target.x-t.x,target.y-t.y)>2){t.dir=aim;t.slide=-1;t.iceSpeed=0;return {dir:-1,fire:true};}
 if(t.aiUntil<=g.tick||t.aiUntil===undefined){t.aiDir=route(g,t,target,!guard&&t.kind!==1);if(t.aiDir<0&&t.kind===1)t.aiDir=route(g,t,target);if(t.aiDir<0||rand(g)<.16)t.aiDir=Math.floor(rand(g)*4);t.aiUntil=g.tick+5+Math.floor(rand(g)*12);}
 const [dx,dy]=DIRS[t.aiDir],danger=t.team==='ally'&&((dx&&Math.abs(base.y-t.y)<.45&&(base.x-t.x)*dx>0)||(dy&&Math.abs(base.x-t.x)<.45&&(base.y-t.y)*dy>0));
 return {dir:t.aiDir,fire:!danger&&!guard};
}
function spawn(g){
 const pressure=siegePressure(g);if(g.enemies.length>=Math.min(12,g.rules.cap+pressure.extra)||g.spawnIn>0)return;
 if(g.rules.objective==='elimination'&&g.spawned>=g.rules.total)return;
 const bases=g.bases.filter(b=>b.team==='enemy'&&b.hp>0);let spots=g.spawns;
 if(g.rules.objective==='siege'){
  if(!bases.length)return;
  spots=g.spawns.filter(p=>bases.some(b=>b.x===p.baseX));
 }
 const free=spots.filter(p=>!blocked(g,{},p.x,p.y));if(!free.length){g.spawnIn=.3;return;}
 const pos=free[Math.floor(rand(g)*free.length)],r=rand(g),hard=Math.min(.65,(g.stage-1)*.025),kind=g.rules.enemyWeights?enemyKind(pressureWeights(g.rules.enemyWeights,pressure.tier),r):r<.52-hard?0:r<.72-hard*.5?1:r<.91-hard*.25?2:3;
 g.enemies.push({x:pos.x,y:pos.y,id:'e'+g.nextId++,team:'enemy',kind,role:Math.floor(rand(g)*3),dir:2,hp:kinds[kind].hp,dead:false,cool:g.rules.spawnGrace??.3,shield:0,slide:-1,track:0,iceSpeed:0,spawnUntil:g.tick+Math.round(HZ*.45)});g.spawned++;effect(g,pos.x,pos.y,'spawn',{ttl:.45,duration:.45,team:'enemy'});
 g.spawnIn=g.rules.recovery?g.rules.interval*pressure.interval:Math.max(.45,g.rules.interval-Math.min(1.2,g.elapsed/100));
}
function applyPickup(g,p,kind){
 if(kind===0&&p.level<3){p.level++;p.nextBarrel=0;p.shotTick=-100;effect(g,p.x,p.y,'upgrade',{level:p.level});}
 if(kind!==0)effect(g,p.x,p.y,'pickup',{kind,ttl:.55,duration:.55});
 if(kind===1)p.lives=Math.min(9,p.lives+1);
 if(kind===2)p.shield=8;
 if(kind===3)g.freeze=6;
 if(kind===4)for(const e of g.enemies)if(!e.dead)kill(g,e,p.id);
 if(kind===5){const b=g.bases[0],x=Math.floor(b.x),y=Math.floor(b.y);for(const [dx,dy] of [[-1,0],[1,0],[-1,-1],[0,-1],[1,-1]])if(![...g.players,...g.enemies].some(t=>!t.dead&&overlaps(t,{x:x+dx+.5,y:y+dy+.5},.85)))restoreBrick(g,cell(x+dx,y+dy));}
}
export function step(g,inputs={}){
 g.tick++;g.effects=g.effects.filter(e=>(e.ttl-=DT)>0);g.wrecks=(g.wrecks??[]).filter(w=>(w.ttl-=DT)>0);
 if(g.status==='over')return g;
 if(g.status==='clear'){g.nextIn-=DT;if(g.nextIn<=1e-9){g.stage++;loadStage(g);}return g;}
 g.lastHQProgress??=g.elapsed;g.elapsed+=DT;g.pressure=siegePressure(g).tier;updateCamping(g);g.freeze=Math.max(0,g.freeze-DT);g.spawnIn-=DT;
 for(const t of [...g.players,...g.enemies]){
  t.cool=Math.max(0,t.cool-DT);t.shield=Math.max(0,t.shield-DT);
  if(t.dead){if(t.team==='ally'&&t.lives>0&&(t.respawn-=DT)<=0){const p=PLAYER_SPAWNS[t.seat];if(!blocked(g,t,p.x,p.y))Object.assign(t,p,{dead:false,hp:1,shield:g.rules.shield??2,dir:0,aiUntil:0,shotTick:-100,shotBarrel:0,nextBarrel:0,track:0,iceSpeed:0,revealUntil:0,camp:null,turn:null,requestDir:-1,moving:false,spawnUntil:g.tick+Math.round(HZ*.45)});}continue;}
  if(t.team==='enemy'&&(g.freeze>0||(t.spawnUntil??0)>g.tick))continue;
  const input=t.team==='enemy'||t.bot?ai(g,t):validInput(inputs[t.id])?inputs[t.id]:NEUTRAL;
  move(g,t,input.dir,t.team==='ally'?PLAYER_SPEED:g.rules.enemySpeed!==undefined?kinds[t.kind].speed*g.rules.enemySpeed:kinds[t.kind].speed+Math.min(.8,g.stage*.02));if(input.fire)fire(g,t);
 }
 g.bullets=g.bullets.filter(b=>bulletStep(g,b));
 for(let i=0;i<g.bullets.length;i++)for(let j=i+1;j<g.bullets.length;j++){const a=g.bullets[i],b=g.bullets[j];if(a.team!==b.team&&overlaps(a,b,.22)){a.gone=b.gone=true;}}
 g.bullets=g.bullets.filter(b=>!b.gone);
 for(const pickup of g.pickups){pickup.ttl-=DT;const p=g.players.find(p=>!p.dead&&overlaps(p,pickup,.65));if(p){pickup.ttl=0;applyPickup(g,p,pickup.kind);}}
 g.pickups=g.pickups.filter(p=>p.ttl>0);g.enemies=g.enemies.filter(e=>!e.dead);
 if(g.bases[0].hp<=0||g.players.filter(p=>!p.bot).every(p=>p.lives<=0)){g.status='over';return g;}
 if(g.rules.objective==='elimination'?g.killed>=g.rules.total:!g.bases.some(b=>b.team==='enemy'&&b.hp>0)){const bonus=completionBonus(g);g.score+=bonus;g.summary={stage:g.stage,killed:g.killed,hq:g.bases.filter(b=>b.team==='enemy'&&b.hp<=0).length,livesLost:g.livesLost??0,seconds:Math.floor(g.elapsed),bonus,score:g.score,earned:g.score-(g.stageStartScore??g.score)};if(g.rules.recovery){const humans=g.players.filter(p=>!p.bot).length;for(const p of g.players){const cap=startingLives(humans,p.bot);if(p.lives<cap)p.lives++;}}g.status='clear';g.nextIn=3;g.bullets=[];g.enemies=[];return g;}
 spawn(g);return g;
}

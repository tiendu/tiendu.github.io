import { WIDTH, HEIGHT, TILE, cell, passable, makeMap, PLAYER_SPAWNS } from './maps.mjs';
import { restoreBrick } from './terrain.mjs';
import { advanceBullets } from './combat.mjs';
import { effect } from './effects.mjs';
import { enemyCommand } from './enemies.mjs';
import { stageRules, startingLives, enemyKind } from './difficulty.mjs';
import { siegePressure, updateCamping, pressureWeights, completionBonus } from './tactics.mjs';
export { stageRules } from './difficulty.mjs';
import { HZ, DT, DIRS, R, PLAYER_SPEED, occupies, blocked, settle, move } from './movement.mjs';
export { HZ, DT, DIRS, R, PLAYER_SPEED, predictMovement, movementPositionClear } from './movement.mjs';
export const NEUTRAL=Object.freeze({dir:-1,fire:false});
const kinds=[{speed:2.2,hp:1,shot:6},{speed:3.6,hp:1,shot:6},{speed:2.3,hp:1,shot:10},{speed:1.65,hp:4,shot:7}];
const overlaps=(a,b,r=R*2)=>Math.abs(a.x-b.x)<r&&Math.abs(a.y-b.y)<r;
function rand(g){let n=g.rng>>>0||1;n^=n<<13;n^=n>>>17;n^=n<<5;g.rng=n>>>0;return g.rng/4294967296;}
export function validInput(m){return Number.isInteger(m?.dir)&&m.dir>=-1&&m.dir<=3&&typeof m.fire==='boolean';}
function player(id,seat,humans){return {id,seat,team:'ally',...PLAYER_SPAWNS[seat],dir:0,hp:1,lives:startingLives(humans),level:0,score:0,cool:0,shield:2,respawn:0,dead:false};}
export function createWorld(ids,seed=1){
 if(!Array.isArray(ids)||!ids.length||ids.length>4||new Set(ids).size!==ids.length||ids.some(id=>typeof id!=='string'||id.startsWith('bot:')))throw Error('Choose 1–4 seats.');
 const players=ids.map((id,i)=>player(id,i,ids.length));
 const g={seed:seed>>>0,rng:seed>>>0||1,stage:1,tick:0,players,score:0,nextId:1,status:'playing',effects:[]}; loadStage(g);return g;
}
function loadStage(g){
 const map=makeMap(g.stage,(g.seed+Math.imul(g.stage,2654435761))>>>0);Object.assign(g,map);g.brickMasks={};g.steelDamage={};g.wrecks=[];g.lastHQProgress=0;g.pressure=0;g.summary=null;g.defeat=null;g.stageStartScore=g.score;g.livesLost=0;
 g.enemies=[];g.bullets=[];g.pickups=[];g.effects=[];g.rules=stageRules(g.stage,g.players.length);g.bases[0].hp=g.rules.allyHP;for(const b of g.bases)b.maxHP=b.hp;g.spawned=0;g.killed=0;g.spawnIn=g.rules.firstSpawn;g.freeze=0;g.elapsed=0;g.nextIn=0;g.status='playing';
 for(const p of g.players){Object.assign(p,PLAYER_SPAWNS[p.seat],{dir:0,dead:p.lives<=0,respawn:0,hp:1,shield:g.rules.shield,cool:0,aiUntil:0,shotTick:-100,shotBarrel:0,nextBarrel:0,track:0,revealUntil:0,camp:null,moving:false,cellMove:null,iceCarry:false,pendingDir:-1,lastDir:-1,spawnUntil:g.tick+Math.round(HZ*.45)});}
}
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
 effect(g,t.x,t.y,'blast',{ttl:.8,duration:.8,team:t.team,level:t.level??0});t.dead=true;t.cellMove=null;t.iceCarry=false;t.moving=false;t.pendingDir=-1;t.lastDir=-1;
 (g.wrecks??=[]).push({x:t.x,y:t.y,dir:t.dir,team:t.team,seat:t.seat??0,kind:t.kind??0,level:t.level??0,ttl:3});if(g.wrecks.length>24)g.wrecks.shift();
 if(t.team==='ally'){t.lives--;g.livesLost=(g.livesLost??0)+1;t.level=g.rules.recovery?Math.max(0,t.level-1):0;t.respawn=1.5;delete t.camp;}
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
 const human=g.players.find(p=>!p.dead)??g.players.find(p=>p.lives>0);
 let choices=spots;
 if(human){
  const start=cell(Math.floor(human.x),Math.floor(human.y)), seen=new Map([[start,0]]), q=[start];
  for(let i=0;i<q.length;i++){
   const n=q[i],d=seen.get(n);
   for(const [dx,dy] of DIRS){const x=n%WIDTH+dx,y=Math.floor(n/WIDTH)+dy,k=cell(x,y);
    if(x<0||x>=WIDTH||y<0||y>=HEIGHT||seen.has(k)||!passable(g.tiles[k])||g.bases.some(b=>b.hp>0&&Math.floor(b.x)===x&&Math.floor(b.y)===y))continue;
    seen.set(k,d+1);q.push(k);
   }
  }
  choices=spots.filter(p=>seen.has(cell(Math.floor(p.x),Math.floor(p.y))));
  const near=choices.filter(p=>{const d=seen.get(cell(Math.floor(p.x),Math.floor(p.y)));return d>=2&&d<=6&&!g.enemies.some(e=>!e.dead&&Math.hypot(e.x-p.x,e.y-p.y)<2);});
  if(g.rules.recovery&&g.stage<=5&&near.length)choices=near;
 }
 if(!choices.length)return;
 const p=choices[Math.floor(rand(g)*choices.length)];
 const kind=g.rules.recovery&&g.stage<=5&&g.killed===g.rules.pickupEvery&&g.players.some(p=>p.level<3)?0:Math.floor(rand(g)*6);
 const ttl=g.rules.recovery&&g.stage<=5?25:18;g.pickups.push({...p,id:g.nextId++,kind,ttl,maxTTL:ttl});
}
function spawn(g){
 const pressure=siegePressure(g);if(g.stage<=5&&g.spawned>0&&!g.enemies.length)g.spawnIn=Math.min(g.spawnIn,.8);if(g.enemies.length>=Math.min(12,g.rules.cap+pressure.extra)||g.spawnIn>0)return;
 if(g.rules.objective==='elimination'&&g.spawned>=g.rules.total)return;
 const bases=g.bases.filter(b=>b.team==='enemy'&&b.hp>0);let spots=g.spawns;
 if(g.rules.objective==='siege'){
  if(!bases.length)return;
  spots=g.spawns.filter(p=>bases.some(b=>b.x===p.baseX));
 }
 let free=spots.filter(p=>!blocked(g,{},p.x,p.y));
 if(!free.length){free=spots.flatMap(p=>DIRS.map(([dx,dy])=>({x:p.x+dx,y:p.y+dy}))).filter(p=>p.y>=.5&&p.y<=3.5&&!blocked(g,{},p.x,p.y)&&g.players.every(t=>t.dead||Math.hypot(t.x-p.x,t.y-p.y)>2));}
 if(!free.length){g.spawnIn=.3;return;}
 const pos=free[Math.floor(rand(g)*free.length)],r=rand(g),hard=Math.min(.65,(g.stage-1)*.025),kind=g.rules.enemyWeights?enemyKind(pressureWeights(g.rules.enemyWeights,pressure.tier),r):r<.52-hard?0:r<.72-hard*.5?1:r<.91-hard*.25?2:3;
 g.enemies.push({x:pos.x,y:pos.y,id:'e'+g.nextId++,team:'enemy',kind,role:Math.floor(rand(g)*3),dir:2,hp:kinds[kind].hp,dead:false,cool:g.rules.spawnGrace??.3,shield:0,track:0,cellMove:null,iceCarry:false,moving:false,spawnUntil:g.tick+Math.round(HZ*.45)});g.spawned++;effect(g,pos.x,pos.y,'spawn',{ttl:.45,duration:.45,team:'enemy'});
 g.spawnIn=g.rules.recovery?g.rules.interval*pressure.interval:Math.max(.45,g.rules.interval-Math.min(1.2,g.elapsed/100));
}
function applyPickup(g,p,kind){
 if(kind===0&&p.level<3){p.level++;p.nextBarrel=0;p.shotTick=-100;effect(g,p.x,p.y,'upgrade',{level:p.level});}
 else if(kind===0){p.score+=200;g.score+=200;effect(g,p.x,p.y,'bonus',{points:200,ttl:.8,duration:.8});}
 if(kind!==0)effect(g,p.x,p.y,'pickup',{kind,ttl:.55,duration:.55});
 if(kind===1)p.lives=Math.min(9,p.lives+1);
 if(kind===2)p.shield=8;
 if(kind===3)g.freeze=6;
 if(kind===4)for(const e of g.enemies)if(!e.dead)kill(g,e,p.id);
 if(kind===5){const b=g.bases[0],x=Math.floor(b.x),y=Math.floor(b.y);for(const [dx,dy] of [[-1,0],[1,0],[-1,-1],[0,-1],[1,-1]])if(![...g.players,...g.enemies].some(t=>!t.dead&&occupies(t,x+dx+.5,y+dy+.5,.85))){restoreBrick(g,cell(x+dx,y+dy));effect(g,x+dx+.5,y+dy+.5,'repair',{ttl:.65,duration:.65});}}
}
export function step(g,inputs={}){
 g.tick++;g.effects=g.effects.filter(e=>(e.ttl-=DT)>0);g.wrecks=(g.wrecks??[]).filter(w=>(w.ttl-=DT)>0);
 if(g.status==='over')return g;
 if(g.status==='clear'){g.nextIn-=DT;if(g.nextIn<=1e-9){g.stage++;loadStage(g);}return g;}
 g.lastHQProgress??=g.elapsed;g.elapsed+=DT;g.pressure=siegePressure(g).tier;updateCamping(g);g.freeze=Math.max(0,g.freeze-DT);g.spawnIn-=DT;
 for(const t of [...g.players,...g.enemies]){
  t.cool=Math.max(0,t.cool-DT);t.shield=Math.max(0,t.shield-DT);
  if(t.dead){if(t.team==='ally'&&t.lives>0&&(t.respawn-=DT)<=0){const p=PLAYER_SPAWNS[t.seat];if(!blocked(g,t,p.x,p.y))Object.assign(t,p,{dead:false,hp:1,shield:g.rules.shield??2,dir:0,aiUntil:0,shotTick:-100,shotBarrel:0,nextBarrel:0,track:0,revealUntil:0,camp:null,moving:false,cellMove:null,iceCarry:false,pendingDir:-1,lastDir:-1,spawnUntil:g.tick+Math.round(HZ*.45)});}continue;}
  const frozen=t.team==='enemy'&&g.freeze>0;
  if(t.team==='enemy'&&(t.spawnUntil??0)>g.tick)continue;
  if(frozen){t.moving=false;continue;}
  const input=t.team==='enemy'?(t.cellMove?{dir:t.cellMove.dir,fire:true}:enemyCommand(g,t,rand)):validInput(inputs[t.id])?inputs[t.id]:NEUTRAL;
  move(g,t,input.dir,t.team==='ally'?PLAYER_SPEED:g.rules.enemySpeed!==undefined?kinds[t.kind].speed*g.rules.enemySpeed:kinds[t.kind].speed+Math.min(.8,g.stage*.02),DT,true);if(input.fire)fire(g,t);
 }
 advanceBullets(g,kill);
 for(const pickup of g.pickups){pickup.ttl-=DT;const p=g.players.find(p=>!p.dead&&overlaps(p,pickup,.65));if(p){pickup.ttl=0;applyPickup(g,p,pickup.kind);}}
 g.pickups=g.pickups.filter(p=>p.ttl>0);g.enemies=g.enemies.filter(e=>!e.dead);
 if(g.bases[0].hp<=0||g.players.every(p=>p.lives<=0)){for(const t of [...g.players,...g.enemies])if(!t.dead)settle(t);g.defeat=g.bases[0].hp<=0?'HQ DESTROYED':'NO LIVES LEFT';g.status='over';return g;}
 if(g.rules.objective==='elimination'?g.killed>=g.rules.total:!g.bases.some(b=>b.team==='enemy'&&b.hp>0)){const bonus=completionBonus(g);g.score+=bonus;g.summary={stage:g.stage,killed:g.killed,hq:g.bases.filter(b=>b.team==='enemy'&&b.hp<=0).length,livesLost:g.livesLost??0,seconds:Math.floor(g.elapsed),bonus,score:g.score,earned:g.score-(g.stageStartScore??g.score)};g.summary.livesRecovered=0;if(g.rules.recovery){const humans=g.players.length;for(const p of g.players){const cap=startingLives(humans);if(p.lives<cap){p.lives++;g.summary.livesRecovered++;}}}for(const p of g.players)if(!p.dead)settle(p);g.status='clear';g.nextIn=3;g.bullets=[];g.enemies=[];return g;}
 spawn(g);return g;
}

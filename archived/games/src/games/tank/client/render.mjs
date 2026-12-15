import { WIDTH, HEIGHT, TILE, PLAYER_SPAWNS } from '../core/maps.mjs';
import { brickMask, steelHP, terrainBlocks } from '../core/terrain.mjs';
import { drawHQ, drawPickup, drawWreck, drawExplosion, shoreline } from './art.mjs';
import { concealed } from '../core/tactics.mjs';
import { COLORS, sprite } from './sprites.mjs';
export { COLORS } from './sprites.mjs';
const SIZE=32, R=.34;
// Interpolation is cosmetic: use cardinal legs for all tanks, not a
// diagonal shortcut across a turn or a corner. Reject obstructed paths.
function clearSegment(g,a,b){
 const dx=b.x-a.x,dy=b.y-a.y,n=Math.max(1,Math.ceil(Math.hypot(dx,dy)/.08));
 for(let i=0;i<=n;i++)if(terrainBlocks(g,a.x+dx*i/n,a.y+dy*i/n,R))return false;
 return true;
}
export function tankPosition(g,t,p,alpha){
 if(!p||p.dead||Math.hypot(p.x-t.x,p.y-t.y)>=1)return t;
 const dx=t.x-p.x,dy=t.y-p.y,a=Math.max(0,Math.min(1,alpha));
 if(Math.abs(dx)>1e-9&&Math.abs(dy)>1e-9){
  // Latest facing is the best available hint for the final leg. Intermediate
  // inputs are not in snapshots, so snap to the authoritative position if unsafe.
  const horizontal=t.dir===1||t.dir===3;
  const corner=horizontal?{x:p.x,y:t.y}:{x:t.x,y:p.y};
  if(!clearSegment(g,p,corner)||!clearSegment(g,corner,t))return t;
  const first=horizontal?Math.abs(dy):Math.abs(dx),second=horizontal?Math.abs(dx):Math.abs(dy);
  const d=a*(first+second);
  if(d<first)return {x:p.x+(corner.x-p.x)*d/first,y:p.y+(corner.y-p.y)*d/first};
  return {x:corner.x+(t.x-corner.x)*(d-first)/second,y:corner.y+(t.y-corner.y)*(d-first)/second};
 }
 if(!clearSegment(g,p,t))return t;
 return {x:p.x+dx*a,y:p.y+dy*a};
}
function tile(c,t,x,y,tick,mask=15,hp=3){
 const rect=(color,a,b,w,h)=>{c.fillStyle=color;c.fillRect(x+a,y+b,w,h);};
 if(t===TILE.brick){
  // Render surviving masonry only. Missing chunks expose the ordinary floor;
  // dark mortar, stepped highlights and a shadow make intact cover legible.
  for(let q=0;q<4;q++)if(mask&(1<<q)){
   const a=(q%2)*16,b=(q>>1)*16;
   rect('#5b3126',a,b,16,16);
   rect('#a55739',a+1,b+1,14,6);rect('#d18352',a+1,b+1,14,1);
   rect('#a55739',a+1,b+9,6,6);rect('#b66b43',a+9,b+9,6,6);
   rect('#d18352',a+1,b+9,6,1);rect('#d18352',a+9,b+9,6,1);
   rect('#422b24',a,b+15,16,1);rect('#422b24',a+15,b,1,16);
  }
 }
 else if(t===TILE.steel){
  rect('#454f53',0,0,SIZE,SIZE);
  for(let a of [0,16])for(let b of [0,16]){
   rect(hp===3?'#8c9b9c':hp===2?'#778688':'#606b6d',a+1,b+1,14,14);rect('#c4d0cb',a+1,b+1,14,2);rect('#566466',a+4,b+4,8,8);rect('#d5e0db',a+2,b+2,2,2);
   if(hp<3){rect('#343b3b',a+3,b+6,5,2);rect('#343b3b',a+7,b+8,4,2);rect('#343b3b',a+10,b+10,3,2);}
   if(hp===1){rect('#313939',a+7,b+2,2,11);rect('#313939',a+3,b+11,9,2);rect('#b28259',a+9,b+4,4,3);}
  }
 }
 else if(t===TILE.water){rect('#173e59',0,0,SIZE,SIZE);for(let j=0;j<4;j++)rect('#367d9c',(j*9+Math.floor(tick/5))%19,j*8+3,11,2);}
 else if(t===TILE.ice){rect('#718f96',0,0,SIZE,SIZE);rect('#aec4c2',3,7,20,1);rect('#a3bfbe',10,24,18,1);}
 else if(t===TILE.mud){rect('#534337',0,0,SIZE,SIZE);for(let i=0;i<9;i++){const a=(i*11+3)%25,b=(i*7+4)%26;rect(i%2?'#806344':'#6a523c',a,b,7,4);rect('#44372d',a+1,b+3,5,1);}rect('#9b7950',6,25,9,1);}
 else if(t===TILE.bridge){rect('#173e59',0,0,SIZE,SIZE);rect('#4f3828',2,0,28,32);for(let y=0;y<32;y+=8){rect('#a78255',3,y+1,26,6);rect('#c5a477',4,y+1,24,1);}rect('#60472f',2,0,3,32);rect('#60472f',27,0,3,32);rect('#d0ae79',3,0,1,32);rect('#d0ae79',28,0,1,32);for(const y of [3,27]){rect('#3c3028',3,y,4,3);rect('#3c3028',25,y,4,3);rect('#d0ae79',4,y,2,1);rect('#d0ae79',26,y,2,1);}}
 else if(t===TILE.forest){for(let i=0;i<26;i++){const a=(i*13+3)%27,b=(i*7+5)%27;rect(i%2?'#3d643a':'#28492c',a,b,6,5);rect('#537748',a,b,4,1);}}
}
// Static ground, masonry and foliage are rebuilt only when terrain changes.
// Water remains animated on the visible canvas.
const terrainCache=new WeakMap();
function layers(canvas,g){
 const key=g.stage+':'+g.tiles.join('')+':'+JSON.stringify(g.brickMasks??{})+':'+JSON.stringify(g.steelDamage??{});
 let layer=terrainCache.get(canvas);if(layer?.key===key)return layer;
 const make=()=>{const el=document.createElement('canvas');el.width=WIDTH*SIZE;el.height=HEIGHT*SIZE;return el;};
 const ground=make(),forest=make(),c=ground.getContext('2d'),f=forest.getContext('2d'),water=[];
 for(let y=0;y<HEIGHT;y++)for(let x=0;x<WIDTH;x++){
  c.fillStyle=(x+y)%2?'#19211e':'#1b2420';c.fillRect(x*SIZE,y*SIZE,SIZE,SIZE);const n=y*WIDTH+x,t=g.tiles[n];
  if(t===TILE.forest)tile(f,t,x*SIZE,y*SIZE,0);else if(t===TILE.water)water.push([x,y]);else tile(c,t,x*SIZE,y*SIZE,0,brickMask(g,n),steelHP(g,n));
 }
 layer={key,ground,forest,water};terrainCache.set(canvas,layer);return layer;
}
export function draw(canvas,g,me,previous=null,alpha=1,reduced=false,local=null){
 const c=canvas.getContext('2d');if(!c)return;c.imageSmoothingEnabled=false;c.fillStyle='#131a18';c.fillRect(0,0,canvas.width,canvas.height);if(!g)return;
 c.save();const shock=!reduced&&g.effects.find(e=>e.type==='hq-blast'||e.type==='hq-hit'||(e.level===3&&['brick','metal'].includes(e.type)));if(shock){const strength=shock.type==='hq-blast'?3:1.5;const fade=Math.min(1,shock.ttl/(shock.duration??.35));c.translate(Math.round(Math.sin(g.tick*2.7)*strength*fade),Math.round(Math.cos(g.tick*3.4)*strength*fade));}
 const layer=layers(canvas,g);c.drawImage(layer.ground,0,0);
 for(const [x,y] of layer.water){tile(c,TILE.water,x*SIZE,y*SIZE,g.tick);shoreline(c,g.tiles,x,y);}
 for(const b of g.bases)drawHQ(c,b,g.tick);
 for(const w of g.wrecks??[])drawWreck(c,w);
 for(const p of g.players)if(p.dead&&p.lives>0&&g.status==='playing'){
  const spawn=PLAYER_SPAWNS[p.seat],x=spawn.x*SIZE,y=spawn.y*SIZE;
  c.save();c.strokeStyle=COLORS[p.seat];c.globalAlpha=.7;c.strokeRect(x-13,y-13,26,26);c.fillStyle=COLORS[p.seat];c.font='bold 10px monospace';c.textAlign='center';c.fillText(p.respawn>0?String(Math.ceil(p.respawn)):'WAIT',x,y+4);c.restore();
 }
 let own=null;
 const prior=previous?.stage===g.stage?previous:null;
 const old=new Map([...(prior?.players??[]),...(prior?.enemies??[])].map(t=>[t.id,t]));
 const tanks=[...g.players,...g.enemies].map(t=>local?.id===t.id&&!t.dead?{...t,...local}:t);
 const position=t=>local?.id===t.id?t:tankPosition(g,t,old.get(t.id),alpha);
 for(const t of tanks){
  if(t.dead)continue;
  const pos=position(t),x=Math.round(pos.x*SIZE),y=Math.round(pos.y*SIZE);
  const recoil=t.localRecoil??(g.tick-(t.shotTick??-100)<4?1+(t.shotBarrel??0):0);
  c.save();c.translate(x,y);c.rotate(t.dir*Math.PI/2);
  // No opaque shadow rectangle; the transparent sprite itself fits the hull.
  if((t.spawnUntil??0)>g.tick)c.globalAlpha=reduced?.7:(g.tick%4<2?.35:.85);
  c.drawImage(sprite(t,Math.floor(t.track??0)%3,recoil),-16,-16,32,32);
  if(t.team==='enemy'&&t.kind===3&&t.hp<4){c.fillStyle='#42382e';c.fillRect(-5,-3,3,2);if(t.hp<=2){c.fillRect(4,1,3,5);c.fillStyle='#b17f4f';c.fillRect(5,2,1,2);}if(t.hp===1){c.fillStyle='#39372e';c.fillRect(-2,4,5,3);}}
  if(t.team==='enemy'&&g.freeze>0){c.strokeStyle='#a3e7f3';c.globalAlpha=.8;c.strokeRect(-12,-12,24,24);c.fillStyle='#bceaf2';c.fillRect(-10,-9,4,2);c.fillRect(5,8,5,2);}
  c.restore();
  if(t.shield>0){c.strokeStyle='#d3ebeb';c.globalAlpha=.45+.25*Math.sin(g.tick);c.beginPath();c.arc(x,y,13,0,Math.PI*2);c.stroke();c.globalAlpha=1;}
  if(t.id===me&&t.team==='ally')own={x,y,seat:t.seat};
  if(t.team==='ally'&&t.id!==me&&!concealed(g,t)){c.fillStyle=COLORS[t.seat];c.font='bold 9px monospace';c.textAlign='center';c.fillText('P'+(t.seat+1),x,y-16);}
  else if(t.team==='enemy'&&t.kind===3&&!concealed(g,t)){c.fillStyle='#dc9870';c.fillRect(x-9,y-16,18*t.hp/4,2);}
 }
 c.drawImage(layer.forest,0,0);
 // A firing tank briefly emerges from camouflage; your own tank is always readable.
 for(const t of tanks)if(!t.dead&&g.tiles[Math.floor(t.y)*WIDTH+Math.floor(t.x)]===TILE.forest&&(t.id===me||!concealed(g,t))){
  const pos=position(t);c.save();c.translate(Math.round(pos.x*SIZE),Math.round(pos.y*SIZE));c.rotate(t.dir*Math.PI/2);c.globalAlpha=t.id===me?.85:1;c.drawImage(sprite(t,Math.floor(t.track??0)%3,0),-16,-16,32,32);c.restore();
 }
 for(const p of g.pickups)drawPickup(c,p,g.tick,reduced);
 const oldBullets=new Map((prior?.bullets??[]).map(b=>[b.id,b]));
 for(const b of g.bullets){
  const level=b.team==='ally'?(b.level??(b.steel?3:0)):0;
  const prev=oldBullets.get(b.id),a=Math.max(0,Math.min(1,alpha));
  const x=prev?prev.x+(b.x-prev.x)*a:b.x,y=prev?prev.y+(b.y-prev.y)*a:b.y;
  c.save();c.translate(Math.round(x*SIZE),Math.round(y*SIZE));c.rotate(b.dir*Math.PI/2);
  if(level>=1){c.fillStyle=level===3?'#e8a75a':'#c49a50';c.globalAlpha=.55;c.fillRect(level===3?-2:-1,2,level===3?4:2,level===3?9:5);c.globalAlpha=1;}
  c.fillStyle=b.team==='ally'?'#fff0b1':'#f7a16a';const w=level===3?5:level>=1?3:2;c.fillRect(-w/2,-3,w,6);c.restore();
 }
 for(const e of g.effects){
  const r=Math.max(0,Math.min(1,1-e.ttl/(e.duration??.35))),level=e.level??0;
  c.save();c.translate(e.x*SIZE,e.y*SIZE);
  if(e.type==='blast'||e.type==='hq-blast'){drawExplosion(c,e,r,reduced);}
  else if(e.type==='spawn'){c.globalAlpha=1-r*.8;c.strokeStyle=e.team==='enemy'?'#f5a477':'#d9e5c8';c.lineWidth=1.5;c.strokeRect(-12*r,-12*r,24*r,24*r);c.strokeRect(-16,-16,32,32);}
  else if(e.type==='bonus'){c.globalAlpha=1-r;c.fillStyle='#ffe6a0';c.font='bold 10px monospace';c.textAlign='center';c.fillText('+'+e.points,0,-10-r*12);}
  else if(e.type==='repair'){c.globalAlpha=1-r;c.strokeStyle='#a9dc91';c.strokeRect(-15,-15,30,30);}
  else if(e.type==='pickup'){c.strokeStyle=['#efc85e','#9cd484','#83bddf','#9edbe0','#e18b70','#d2a16f'][e.kind]??'#efc85e';c.globalAlpha=1-r;c.beginPath();c.arc(0,0,7+r*15,0,Math.PI*2);c.stroke();}
  else if(e.type==='mud'){if(!reduced){c.rotate((e.dir??0)*Math.PI/2);c.globalAlpha=(1-r)*.5;c.fillStyle='#332c25';c.fillRect(-8,3,3,8);c.fillRect(5,3,3,8);c.fillStyle='#92714e';for(let i=0;i<4;i++)c.fillRect(Math.cos(i*2+e.id)*r*9,5+Math.sin(i*2+e.id)*r*6,2,2);}}
  else if(e.type==='upgrade'){c.strokeStyle='#ffe6a0';c.globalAlpha=1-r;c.lineWidth=2;c.beginPath();c.arc(0,0,9+r*12,0,Math.PI*2);c.stroke();}
  else if(e.type==='flash'){
   if(r<.48){c.rotate((e.dir??0)*Math.PI/2);c.globalAlpha=1-r*2;const w=level===3?6:3;c.fillStyle='#ffae43';c.fillRect(-w,-w,w*2,w*2);c.fillStyle='#fff1b5';c.fillRect(-w/2,-w-2,w,w+3);}
  }else{
   const metal=e.type==='metal'||e.type==='spark'||e.type==='hq-hit',brick=e.type==='brick';
   const count=level===3?9:6,reach=e.type==='blast'?22:brick?13:metal?11:9;
   c.globalAlpha=1-r;for(let i=0;i<count;i++){const angle=i*Math.PI*2/count+e.id,d=reach*r; c.fillStyle=brick?(i%2?'#b7754e':'#d18b60'):metal?(i%2?'#d5e0db':'#f9d78a'):'#ffb84d';const size=brick?3:metal?2:4;c.fillRect(Math.cos(angle)*d-size/2,Math.sin(angle)*d-size/2,size,metal?1:size);}
  }
  c.restore();
 }
 if(own){const {x,y,seat}=own;c.strokeStyle=COLORS[seat];c.lineWidth=1;c.beginPath();c.arc(x,y,13,0,Math.PI*2);c.stroke();c.font='bold 10px monospace';c.textAlign='center';c.lineWidth=2;c.strokeStyle='#101715';c.strokeText('YOU',x,y-17);c.fillStyle=COLORS[seat];c.fillText('YOU',x,y-17);c.lineWidth=1;}
 c.restore();
}

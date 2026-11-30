import { WIDTH, HEIGHT, TILE } from '../core/maps.mjs';
const SIZE=32;
export const COLORS=['#e5bb52','#75bd78','#69b4e5','#de8795'];
const shades=[['#9a762c','#e5bb52','#f5d98d'],['#376c47','#75bd78','#b2e1a7'],['#365b89','#69b4e5','#a8d9ff'],['#8e4657','#de8795','#ffc3c8']];
const gray=['#515b5b','#8e9c98','#c5cec6'];
const sprites=new Map();
function sprite(t,frame){
 const key=[t.team,t.seat,t.kind,t.level,frame].join(':');if(sprites.has(key))return sprites.get(key);
 const canvas=document.createElement('canvas');canvas.width=canvas.height=32;const c=canvas.getContext('2d');
 const [dark,mid,light]=t.team==='ally'?shades[t.seat]:gray;
 const kind=t.team==='enemy'?t.kind:0,level=t.level??0,wide=kind===3?25:kind===1?17:22,x=(32-wide)>>1;
 const rect=(color,x,y,w,h)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
 rect('#111717',x,7,5,23);rect('#111717',32-x-5,7,5,23);
 for(let y=7+frame;y<29;y+=4){rect('#68736b',x+1,y,3,2);rect('#68736b',32-x-4,y,3,2);}
 rect(dark,x+4,6,wide-8,24);rect(mid,x+5,7,wide-10,21);rect(light,x+5,8,2,17);rect(dark,32-x-7,8,2,18);
 rect('#293731',12,24,8,4);for(let y=24;y<28;y+=2)rect('#637168',12,y,8,1);
 const turret=kind===3||level>=3?12:10;rect(dark,16-turret/2,12,turret,11);rect(mid,17-turret/2,11,turret-2,10);rect(light,18-turret/2,12,turret-4,2);
 const barrel=kind===2||kind===3||level>=3?5:3;rect(dark,16-Math.floor(barrel/2),1,barrel,15);rect(light,15,2,2,12);rect(mid,14-(barrel>3?1:0),1,barrel+2,3);
 if(level>=1||kind===3){rect(light,x+3,12,3,10);rect(dark,32-x-6,12,3,10);}
 if(level>=2){rect(mid,10,7,3,6);rect(mid,19,7,3,6);}
 rect('#35413b',15,18,3,3);rect('#f1b17a',x+5,28,2,1);rect('#f1b17a',32-x-7,28,2,1);
 sprites.set(key,canvas);return canvas;
}
function tile(c,t,x,y,tick){
 const rect=(color,a,b,w,h)=>{c.fillStyle=color;c.fillRect(x+a,y+b,w,h);};
 if(t===TILE.brick){rect('#5b3126',0,0,SIZE,SIZE);for(let j=0;j<4;j++)for(let i=-1;i<2;i++){const a=i*16+(j%2)*8; c.save();c.beginPath();c.rect(x,y,SIZE,SIZE);c.clip();rect('#a55739',a+1,j*8+1,14,6);rect('#d18352',a+1,j*8+1,14,1);c.restore();}}
 else if(t===TILE.steel){rect('#454f53',0,0,SIZE,SIZE);for(let a of [0,16])for(let b of [0,16]){rect('#8c9b9c',a+1,b+1,14,14);rect('#c4d0cb',a+1,b+1,14,2);rect('#566466',a+4,b+4,8,8);rect('#d5e0db',a+2,b+2,2,2);}}
 else if(t===TILE.water){rect('#173e59',0,0,SIZE,SIZE);for(let j=0;j<4;j++)rect('#367d9c',(j*9+Math.floor(tick/5))%19,j*8+3,11,2);}
 else if(t===TILE.ice){rect('#718f96',0,0,SIZE,SIZE);rect('#aec4c2',3,7,20,1);rect('#a3bfbe',10,24,18,1);}
 else if(t===TILE.forest){for(let i=0;i<12;i++){const a=(i*13+3)%27,b=(i*7+5)%27;rect(i%2?'#3d643a':'#28492c',a,b,6,5);rect('#537748',a,b,4,1);}}
}
function base(c,b){const x=b.x*SIZE,y=b.y*SIZE;c.save();c.translate(x,y);c.fillStyle=b.hp?(b.team==='ally'?'#b9c8a8':'#b95048'):'#4b4540';c.fillRect(-13,-13,26,26);c.fillStyle='#202b28';c.fillRect(-9,-9,18,18);c.fillStyle=b.team==='ally'?'#e7d9a1':'#e37d67';if(b.hp){c.fillRect(-3,-8,6,16);c.fillRect(-8,-3,16,6);c.fillStyle='#deded3';c.font='bold 9px monospace';c.textAlign='center';c.fillText(String(b.hp),0,12);}else{c.fillRect(-6,-2,12,4);c.rotate(Math.PI/4);c.fillRect(-7,-2,14,4);}c.restore();}
export function draw(canvas,g,me,previous=null,alpha=1){
 const c=canvas.getContext('2d');if(!c)return;c.imageSmoothingEnabled=false;c.fillStyle='#131a18';c.fillRect(0,0,canvas.width,canvas.height);if(!g)return;
 for(let y=0;y<HEIGHT;y++)for(let x=0;x<WIDTH;x++){c.fillStyle=(x+y)%2?'#19211e':'#1b2420';c.fillRect(x*SIZE,y*SIZE,SIZE,SIZE);const t=g.tiles[y*WIDTH+x];if(t!==TILE.forest)tile(c,t,x*SIZE,y*SIZE,g.tick);}
 for(const b of g.bases)base(c,b);
 let own=null;
 const old=new Map([...(previous?.players??[]),...(previous?.enemies??[])].map(t=>[t.id,t]));
 for(const t of [...g.players,...g.enemies]){if(t.dead)continue;const p=old.get(t.id),smooth=p&&!p.dead&&Math.hypot(p.x-t.x,p.y-t.y)<1;const x=(smooth?p.x+(t.x-p.x)*alpha:t.x)*SIZE,y=(smooth?p.y+(t.y-p.y)*alpha:t.y)*SIZE;c.save();c.translate(x,y);c.fillStyle='#0e1411';c.fillRect(-10,-8,20,21);c.rotate(t.dir*Math.PI/2);c.drawImage(sprite(t,Math.floor(g.tick/3)%4),-13,-13,26,26);c.restore();if(t.shield>0){c.strokeStyle='#d3ebeb';c.globalAlpha=.45+.25*Math.sin(g.tick);c.beginPath();c.arc(x,y,14,0,Math.PI*2);c.stroke();c.globalAlpha=1;}if(t.id===me&&t.team==='ally')own={x,y,seat:t.seat};if(t.team==='ally'){c.fillStyle=COLORS[t.seat];c.font='bold 9px monospace';c.textAlign='center';if(t.id!==me)c.fillText(t.bot?'BOT':'P'+(t.seat+1),x,y-16);}else if(t.kind===3){c.fillStyle='#dc9870';c.fillRect(x-9,y-15,18*t.hp/4,2);}}
 for(let y=0;y<HEIGHT;y++)for(let x=0;x<WIDTH;x++)if(g.tiles[y*WIDTH+x]===TILE.forest)tile(c,TILE.forest,x*SIZE,y*SIZE,g.tick);
 for(const p of g.pickups){c.fillStyle='#202724';c.fillRect(p.x*SIZE-10,p.y*SIZE-10,20,20);c.strokeStyle='#e9ca72';c.strokeRect(p.x*SIZE-10,p.y*SIZE-10,20,20);c.fillStyle='#ffe099';c.font='bold 15px monospace';c.textAlign='center';c.fillText(['★','+','S','F','!','H'][p.kind],p.x*SIZE,p.y*SIZE+5);}
 for(const b of g.bullets){c.fillStyle=b.team==='ally'?'#fff0b1':'#f7a16a';c.fillRect(b.x*SIZE-2,b.y*SIZE-2,4,4);}
 for(const e of g.effects){const r=(.35-e.ttl)/.35;c.fillStyle=e.type==='brick'?'#b7754e':e.type==='spark'?'#e5e7d6':'#ffb84d';c.globalAlpha=Math.max(0,e.ttl/.35);for(let i=0;i<6;i++){const angle=i*Math.PI/3+e.id;const d=(e.type==='blast'?22:9)*r;c.fillRect(e.x*SIZE+Math.cos(angle)*d-2,e.y*SIZE+Math.sin(angle)*d-2,4,4);}c.globalAlpha=1;}
 if(own){const {x,y,seat}=own;c.strokeStyle=COLORS[seat];c.lineWidth=2;c.beginPath();c.arc(x,y,17,0,Math.PI*2);c.stroke();c.lineWidth=1;c.fillStyle='#101715';c.fillRect(x-15,y-30,30,12);c.fillStyle=COLORS[seat];c.font='bold 11px monospace';c.textAlign='center';c.fillText('YOU',x,y-20);}
 if(g.status==='over'){c.fillStyle='#101715c9';c.fillRect(0,canvas.height/2-33,canvas.width,66);c.fillStyle='#f5e2a8';c.font='bold 27px monospace';c.textAlign='center';c.fillText(g.status==='over'?'GAME OVER':'STAGE CLEAR',canvas.width/2,canvas.height/2+9);}
}

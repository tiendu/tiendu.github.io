import { TILE, WIDTH, HEIGHT } from '../core/maps.mjs';
const SIZE=32;
function rect(c,color,x,y,w,h){c.fillStyle=color;c.fillRect(x,y,w,h);}
export function drawHQ(c,b,tick){
 c.save();c.translate(b.x*SIZE,b.y*SIZE);
 const ally=b.team==='ally', hp=b.hp, max=b.maxHP??Math.max(1,hp), damage=1-hp/max;
 if(!hp){rect(c,'#3c4035',-11,-11,22,22);for(let i=0;i<14;i++){rect(c,['#66695a','#8b8270','#272d27'][i%3],(i*7)%21-11,(i*13)%21-11,3+i%4,3);}
  rect(c,'#20251f',-6,-6,12,12);rect(c,'#8f5636',-2,0,4,5);c.restore();return;}
 rect(c,'#111a17',-14,-12,28,24);rect(c,'#46524a',-12,-14,24,28);
 rect(c,ally?'#8ba98b':'#a8584b',-11,-11,22,22);rect(c,ally?'#c1c8a5':'#d1896c',-10,-10,20,2);
 for(const x of [-12,7])for(const y of [-12,7]){rect(c,'#252f2a',x,y,5,5);rect(c,'#a0aba0',x+1,y+1,3,1);}
 rect(c,'#27362e',-7,-7,14,14);
 if(ally){c.fillStyle='#f0dc9e';c.beginPath();c.moveTo(-6,-4);c.lineTo(-2,-2);c.lineTo(0,-6);c.lineTo(2,-2);c.lineTo(6,-4);c.lineTo(4,3);c.lineTo(1,2);c.lineTo(0,6);c.lineTo(-1,2);c.lineTo(-4,3);c.closePath();c.fill();}
 else {rect(c,'#efb08b',-5,-4,10,8);rect(c,'#efb08b',-2,-6,4,12);rect(c,'#6e392e',-2,-2,4,4);}
 if(damage>0){rect(c,'#4e4939',-10,-2,4,2);rect(c,'#4e4939',-7,0,2,5);}
 if(damage>=.5){rect(c,'#503a2e',6,-7,4,5);rect(c,'#503a2e',3,-4,4,2);rect(c,'#9b7751',7,-7,2,2);}
 rect(c,'#19211e',-11,10,22,3);rect(c,ally?'#a9df9a':'#ed9d73',-10,11,Math.max(1,20*hp/max),1);
 c.font='bold 9px monospace';c.textAlign='center';c.fillStyle='#f5e9c9';c.strokeStyle='#18211c';c.lineWidth=2;c.strokeText(String(hp),0,-15);c.fillText(String(hp),0,-15);c.restore();
}
const pickupColors=['#efc85e','#9cd484','#83bddf','#9edbe0','#e18b70','#d2a16f'];
export function drawPickup(c,p,tick,reduced=false){
 const color=pickupColors[p.kind]??'#e7c578',bob=reduced?0:Math.sin(tick/8+(Number(p.id)||0))*1.4;
 c.save();c.translate(p.x*SIZE,p.y*SIZE+bob);
 rect(c,'#111a16',-11,-11,22,22);rect(c,'#29342d',-9,-9,18,18);
 c.strokeStyle=color;c.lineWidth=1;c.strokeRect(-10,-10,20,20);
 if(p.kind===0){c.fillStyle=color;c.beginPath();for(let i=0;i<10;i++){const a=-Math.PI/2+i*Math.PI/5,r=i%2?3:7;const x=Math.cos(a)*r,y=Math.sin(a)*r;i?c.lineTo(x,y):c.moveTo(x,y);}c.closePath();c.fill();}
 else if(p.kind===1){rect(c,color,-2,-7,4,14);rect(c,color,-7,-2,14,4);}
 else if(p.kind===2){c.fillStyle=color;c.beginPath();c.moveTo(0,-7);c.lineTo(6,-4);c.lineTo(5,3);c.lineTo(0,7);c.lineTo(-5,3);c.lineTo(-6,-4);c.closePath();c.fill();rect(c,'#d8ebe8',-1,-4,2,7);}
 else if(p.kind===3){c.strokeStyle=color;c.lineWidth=1.5;for(let i=0;i<3;i++){c.save();c.rotate(i*Math.PI/3);c.beginPath();c.moveTo(0,-7);c.lineTo(0,7);c.moveTo(-3,-5);c.lineTo(0,-2);c.lineTo(3,-5);c.moveTo(-3,5);c.lineTo(0,2);c.lineTo(3,5);c.stroke();c.restore();}}
 else if(p.kind===4){c.fillStyle=color;c.beginPath();c.arc(-1,1,5.5,0,Math.PI*2);c.fill();rect(c,'#ffe4a0',2,-7,2,4);rect(c,'#ffe4a0',4,-8,3,2);rect(c,'#f2c8ab',-4,-2,2,2);}
 else {rect(c,color,-7,-6,14,12);for(let y of [-2,2])rect(c,'#654832',-7,y,14,1);rect(c,'#654832',-1,-6,1,4);rect(c,'#654832',2,-2,1,4);rect(c,'#654832',-1,2,1,4);}
 const fraction=Math.max(0,Math.min(1,p.ttl/(p.maxTTL??18)));rect(c,'#1b2420',-9,8,18,2);rect(c,p.ttl<4?'#f18d71':color,-9,8,18*fraction,2);
 c.restore();
}
export function drawWreck(c,w){
 c.save();c.translate(w.x*SIZE,w.y*SIZE);c.rotate(w.dir*Math.PI/2);c.globalAlpha=Math.min(.8,w.ttl/1.2);
 rect(c,'#151a17',-9,-8,4,17);rect(c,'#151a17',5,-8,4,17);rect(c,'#3f4338',-5,-6,10,13);rect(c,'#6e6550',-4,0,3,5);rect(c,'#252923',1,-5,5,6);rect(c,'#a76339',0,1,2,3);c.restore();
}
export function drawExplosion(c,e,r,reduced=false){
 const hq=e.type==='hq-blast',radius=hq?25:17;
 c.save();c.globalAlpha=Math.max(0,1-r);
 if(r<.35){c.fillStyle='#ffbf62';c.beginPath();c.arc(0,0,radius*(.35+r),0,Math.PI*2);c.fill();c.fillStyle='#fff0b4';c.beginPath();c.arc(0,0,radius*(.18+r*.35),0,Math.PI*2);c.fill();}
 if(!reduced){for(let i=0;i<(hq?12:8);i++){const a=i*2.399+e.id,d=radius*r*(.8+i%3*.2);rect(c,i%2?'#a19a7b':'#514c40',Math.cos(a)*d,Math.sin(a)*d,3,3);}}
 for(let i=0;i<4;i++){c.globalAlpha=(1-r)*.35;c.fillStyle='#777c71';c.beginPath();c.arc(Math.sin(i*3+e.id)*radius*r*.45,-i*2-r*8,3+r*5,0,Math.PI*2);c.fill();}c.restore();
}
export function shoreline(c,tiles,x,y){
 const edge=(xx,yy)=>xx>=0&&yy>=0&&xx<WIDTH&&yy<HEIGHT&&![TILE.water,TILE.bridge].includes(tiles[yy*WIDTH+xx]);
 const px=x*SIZE,py=y*SIZE;
 if(edge(x,y-1))rect(c,'#527c7a',px,py,32,2);
 if(edge(x,y+1))rect(c,'#527c7a',px,py+30,32,2);
 if(edge(x-1,y))rect(c,'#527c7a',px,py,2,32);
 if(edge(x+1,y))rect(c,'#527c7a',px+30,py,2,32);
}

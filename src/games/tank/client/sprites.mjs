// Original transparent 32px artwork. Every painted pixel is within [3,29)
// on both axes; render at the original 32px size; collision remains independent of artwork.
export const COLORS=['#e5bb52','#75bd78','#69b4e5','#de8795'];
const shades=[['#9a762c','#e5bb52','#f5d98d'],['#376c47','#75bd78','#b2e1a7'],['#365b89','#69b4e5','#a8d9ff'],['#8e4657','#de8795','#ffc3c8']];
const gray=['#4f5a59','#96a59f','#d3d9ce'];
const cache=new Map();
export function sprite(t,frame=0,recoil=0){
 const enemy=t.team==='enemy',variant=enemy?t.kind:(t.level??0),seat=enemy?-1:t.seat;
 const key=[enemy,variant,seat,frame,recoil].join(':');if(cache.has(key))return cache.get(key);
 const canvas=document.createElement('canvas');canvas.width=canvas.height=32;const c=canvas.getContext('2d');
 const [dark,mid,light]=enemy?gray:shades[seat];
 const rect=(color,x,y,w,h)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
 const poly=(color,points)=>{c.fillStyle=color;c.beginPath();points.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.closePath();c.fill();};
 const tracks=(x,w,y=9,h=19)=>{for(const a of [x,32-x-w]){rect('#131b19',a,y,w,h);for(let b=y+frame%3;b<y+h-1;b+=3)rect('#68766d',a+1,b,w-2,2);}};
 const vent=(x,y,w)=>{rect('#283632',x,y,w,4);rect('#87928a',x+1,y+1,w-2,1);rect('#65716b',x+1,y+3,w-2,1);};
 const barrel=(x,w,y,length,brake=0,r=0)=>{rect(dark,x,y+r,w,length-r);rect(light,x+1,y+r,1,length-r);if(brake){rect(mid,x-1,y+r,w+2,brake);rect(light,x-1,y+r,w+2,1);}else rect(light,x,y+r,w,1);};
 // Scout is narrow and wedge-shaped; enemy gunner has a long turret and
 // enemy heavy is a bunker with spaced plates, not a recolored player tank.
 if(enemy&&variant===1){
  tracks(8,3,10,17);poly(dark,[[16,6],[23,13],[21,27],[11,27],[9,13]]);poly(mid,[[16,8],[21,14],[19,25],[13,25],[11,14]]);rect(light,14,12,4,5);barrel(15,2,3,12,0,recoil?2:0);vent(13,23,6);
 }else if(enemy&&variant===2){
  tracks(5,5,11,17);rect(dark,10,9,12,19);rect(mid,11,10,10,16);rect(light,11,10,2,14);rect(dark,12,9,8,13);rect(mid,13,10,6,11);barrel(14,4,3,17,2,recoil?2:0);vent(12,24,8);
 }else if(enemy&&variant===3){
  tracks(3,6,8,21);rect(dark,8,7,16,22);rect(mid,9,8,14,20);rect(light,10,8,12,2);for(const x of [4,24])for(const y of [10,16,22]){rect(dark,x,y,4,5);rect(light,x,y,4,1);}rect(dark,10,10,12,13);rect(mid,11,11,10,11);rect(light,11,11,10,2);barrel(13,6,3,14,3,recoil?2:0);vent(12,24,8);
 }else if(variant===0){ // LIGHT: exposed tracks, round turret, short bare barrel
  tracks(6,4,10,18);rect(dark,10,8,12,20);rect(mid,11,9,10,18);rect(light,11,9,2,16);poly(dark,[[13,10],[19,10],[22,13],[22,19],[19,22],[13,22],[10,19],[10,13]]);poly(mid,[[13,11],[19,11],[21,14],[21,18],[18,21],[14,21],[11,18],[11,14]]);rect(light,13,12,6,2);barrel(14,3,5,12,0,recoil?2:0);rect('#39463d',14,17,4,3);vent(12,24,8);
 }else if(variant===1){ // STRIKER: arrowhead glacis, diamond turret and long muzzle brake
  tracks(5,5,13,15);poly(dark,[[16,5],[26,13],[23,27],[9,27],[6,13]]);poly(mid,[[16,7],[24,14],[21,26],[11,26],[8,14]]);poly(light,[[16,7],[20,12],[12,12]]);poly(dark,[[16,10],[23,15],[20,21],[16,24],[12,21],[9,15]]);poly(mid,[[16,12],[21,16],[19,20],[16,22],[13,20],[11,16]]);rect(light,14,13,4,2);barrel(14,4,3,14,3,recoil?2:0);vent(11,24,10);
 }else if(variant===2){ // TWIN: broad rectangular turret and two alternating barrels
  tracks(3,6,8,21);rect(dark,8,7,16,22);rect(mid,9,8,14,20);for(const x of [4,24]){rect(dark,x,12,4,13);rect(light,x,12,4,2);rect(mid,x,14,4,9);}rect(dark,9,11,14,13);rect(mid,10,12,12,10);rect(light,10,12,12,2);barrel(9,4,3,13,3,recoil===1?2:0);barrel(19,4,3,13,3,recoil===2?2:0);rect('#39463d',14,18,4,3);vent(9,24,6);vent(17,24,6);
 }else{ // TITAN: octagonal casemate, segmented side armour and massive gun
  tracks(3,6,10,19);poly(dark,[[10,9],[22,9],[27,13],[27,24],[22,29],[10,29],[5,24],[5,13]]);poly(mid,[[11,11],[21,11],[25,14],[25,23],[21,27],[11,27],[7,23],[7,14]]);for(const x of [4,24])for(const y of [10,16,22]){rect(dark,x,y,4,5);rect(light,x,y,4,1);rect(mid,x,y+1,4,3);}poly(dark,[[12,12],[20,12],[24,16],[24,21],[20,25],[12,25],[8,21],[8,16]]);poly(light,[[12,13],[20,13],[22,16],[22,20],[19,23],[13,23],[10,20],[10,16]]);rect(mid,12,15,8,6);barrel(12,8,3,16,4,recoil?3:0);rect('#283632',14,4+(recoil?3:0),4,2);rect(dark,12,20,8,3);vent(11,25,10);
 }
 cache.set(key,canvas);return canvas;
}

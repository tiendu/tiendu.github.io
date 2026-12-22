import {artHash,mixColor} from "./art.mjs";

// All marks are deterministic, bounded, printable ASCII and presentation-only.
export function waterParticles(cols,rows,t,water,density=1) {
  const count=Math.floor(Math.min(180,cols*rows*(.017+water.haze*.07))*(.55+.45*density));
  const marks=[], wrap=(v,n)=>(v%n+n)%n;
  const quiet=mixColor(water.mid,water.beam,.12+water.haze*.08);
  const bright=mixColor(water.mid,water.beam,.23+water.haze*.08);
  for(let i=0;i<count;i++){
    const z=artHash(i+981),speed=.12+z*.22;
    const x=Math.floor(wrap(artHash(i+102)*cols+t*speed+Math.sin(t*.17+i)*1.5,cols));
    const y=2+Math.floor(wrap(artHash(i+500)*(rows-5)+t*(.025+z*.055),Math.max(1,rows-5)));
    marks.push({x,y,char:z>.87?"'":".",color:z>.65?bright:quiet});
  }
  return marks;
}
export function surfaceRipple(x,elapsed,cols,rows) {
  if(!Number.isFinite(elapsed)||elapsed<0||elapsed>2.2)return [];
  const p=elapsed/2.2,center=Math.round(x*(cols-1)),rad=Math.max(1,Math.round((.025+p*.13)*cols));
  const marks=[];
  for(const side of [-1,1])for(let i=0;i<4;i++){
    const px=center+side*(rad+i),y=Math.round(1+Math.sin(i*.72+p*5)*.65);
    if(px>=0&&px<cols&&y>=0&&y<rows)marks.push({x:px,y,char:i===0?"~":i===3?".":"-",strength:(1-p)*(.65-i*.08)});
  }
  return marks;
}
export function cleaningFlecks(progress,cols,rows,seed) {
  if(!Number.isFinite(progress)||progress<0||progress>=1)return [];
  const marks=[];
  for(let i=0;i<Math.min(22,Math.round(cols/8));i++){
    const x=Math.floor(artHash(i*23+seed)*cols),y=Math.floor((.88-progress*.50-artHash(i*31+seed)*.10)*rows);
    if(y>=0&&y<rows)marks.push({x,y,char:i%3?"." :"'",strength:(1-progress)*.3});
  }
  return marks;
}

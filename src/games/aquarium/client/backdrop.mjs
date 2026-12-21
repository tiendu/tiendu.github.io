import { artHash, mixColor } from "./art.mjs";
import { aquascapeLayout } from "../layout.mjs";

// Distant silhouettes are optical scenery, not additional living organisms.
// Keep most of the open water unmarked for legibility on narrow screens.
export function distantScenery(state, cols, rows, water) {
  const layout=aquascapeLayout(state), seed=Math.floor(state.createdAt/1000)%9973;
  const marks=[], bottom=Math.floor(rows*.89);
  const add=(x,y,char,strength)=>{
    x=Math.round(x);y=Math.round(y);
    if(x<1||x>=cols-1||y<rows*.34||y>=bottom)return;
    marks.push({x,y,char,color:mixColor(water.mid,water.beam,strength*(.45+water.level*.55)*(1-water.haze*.68))});
  };
  for(const [i,peak] of layout.peaks.entries()){
    const center=peak*cols, span=cols*layout.width;
    for(let x=Math.max(1,Math.round(center-span));x<Math.min(cols-1,center+span);x++){
      const envelope=Math.max(0,1-Math.abs(x-center)/span);
      const h=Math.floor(rows*(.08+.10*envelope)+artHash(seed+x)*rows*.04);
      for(let y=bottom-h;y<bottom;y++){
        const noise=artHash(seed+x*11+y*73);
        if(noise<.21*envelope)add(x,y,noise<.08?":":".",.10+.07*envelope);
      }
    }
    const count=Math.max(3,Math.round(span*.58));
    for(let j=0;j<count;j++){
      const base=center+(artHash(seed+i*29+j*97)-.5)*span*1.6;
      const h=rows*(.09+artHash(seed+j*37+i*31)*.20);
      const lean=(artHash(seed+j*13+9)-.5)*span*.49;
      for(let y=1;y<h;y++){
        const t=y/h,x=base+lean*t*t;
        if(artHash(seed+j*211+y*41)>.44)add(x,bottom-y,Math.abs(lean)<1?"'":lean>0?"/":"\\",.09+.07*(1-t));
        if(j%3===0&&y%4===0)add(x+(j%2?1:-1),bottom-y,":",.09);
      }
    }
  }
  return marks;
}

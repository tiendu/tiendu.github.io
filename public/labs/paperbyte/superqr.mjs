// SuperQR is a printable square of ordinary PB1 QR codes, with four
// circular fiducials for locating and rectifying a photograph of the sheet.
import { MAX_CHUNKS } from "./codec.mjs?v=2";
export const SUPER_TILE = 600;
export const SUPER_BORDER = 144;
export const MARKER_RADIUS = 52;

export function superLayout(count) {
  if (!Number.isInteger(count) || count < 1 || count > MAX_CHUNKS) throw new Error("Invalid SuperQR count.");
  const grid = Math.ceil(Math.sqrt(count));
  return {grid, side:grid*SUPER_TILE+2*SUPER_BORDER};
}

export function paintSuperQR(ctx, codes) {
  const {grid,side}=superLayout(codes.length);
  ctx.fillStyle="#fff";ctx.fillRect(0,0,side,side);
  const center=SUPER_BORDER/2;
  for(const x of [center,side-center])for(const y of [center,side-center]){
    for(const [radius,color] of [[MARKER_RADIUS,"#000"],[36,"#fff"],[18,"#000"]]){
      ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,radius,0,Math.PI*2);ctx.fill();
    }
  }
  ctx.imageSmoothingEnabled=false;
  codes.forEach((qr,i)=>{
    const modules=qr.width/3;
    const scale=Math.floor(SUPER_TILE/modules);
    const size=modules*scale,offset=Math.floor((SUPER_TILE-size)/2);
    ctx.drawImage(qr,SUPER_BORDER+i%grid*SUPER_TILE+offset,
      SUPER_BORDER+Math.floor(i/grid)*SUPER_TILE+offset,size,size);
  });
}

// Unit square -> clockwise quadrilateral. This is a true projective mapping,
// rather than an affine rotation, so camera perspective is corrected as well.
export function projective(points) {
  const [a,b,c,d]=points;
  const dx1=b.x-c.x,dx2=d.x-c.x,dx3=a.x-b.x+c.x-d.x;
  const dy1=b.y-c.y,dy2=d.y-c.y,dy3=a.y-b.y+c.y-d.y;
  const det=dx1*dy2-dx2*dy1;
  if(Math.abs(det)<1e-8)return null;
  const g=(dx3*dy2-dx2*dy3)/det,h=(dx1*dy3-dx3*dy1)/det;
  const u=b.x-a.x+g*b.x,v=d.x-a.x+h*d.x;
  const w=b.y-a.y+g*b.y,z=d.y-a.y+h*d.y;
  return (x,y)=>{
    const k=g*x+h*y+1;
    return {x:(u*x+v*y+a.x)/k,y:(w*x+z*y+a.y)/k};
  };
}

const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const cross=(a,b,c)=>(b.x-a.x)*(c.y-b.y)-(b.y-a.y)*(c.x-b.x);

function rings(image) {
  // Detect on a reduced image; crop the payload from the full resolution later.
  const factor=Math.min(1,1200/Math.max(image.width,image.height));
  const w=Math.max(1,Math.round(image.width*factor)),h=Math.max(1,Math.round(image.height*factor));
  if(Math.min(w,h)<40)return [];
  const sx=image.width/w,sy=image.height/h;
  const gray=new Uint8Array(w*h),hist=new Uint32Array(256);
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const i=(Math.floor((y+.5)*sy)*image.width+Math.floor((x+.5)*sx))*4;
    const l=(image.data[i]*77+image.data[i+1]*150+image.data[i+2]*29)>>8;
    gray[y*w+x]=l;hist[l]++;
  }
  let sum=0;
  for(let i=0;i<256;i++)sum+=i*hist[i];
  let left=0,total=0,best=-1,threshold=127;
  for(let i=0;i<255;i++){
    left+=hist[i];total+=i*hist[i];
    if(!left||left===gray.length)continue;
    const delta=total/left-(sum-total)/(gray.length-left);
    const score=left*(gray.length-left)*delta*delta;
    if(score>best){best=score;threshold=i;}
  }
  // Allow antialiased edges for ideal binary images, with Otsu for photos.
  threshold=Math.max(45,Math.min(210,threshold));
  const seen=new Uint8Array(w*h),queue=new Int32Array(w*h),found=[];
  const dark=(x,y)=>{
    x=Math.round(x);y=Math.round(y);
    return x>=0&&y>=0&&x<w&&y<h&&gray[y*w+x]<=threshold;
  };
  const minSide=9,maxSide=Math.min(w,h)*.27;
  for(let start=0;start<gray.length;start++){
    if(seen[start]||gray[start]>threshold)continue;
    seen[start]=1;queue[0]=start;
    let end=1,minX=w,minY=h,maxX=0,maxY=0;
    for(let head=0;head<end;head++){
      const p=queue[head],x=p%w,y=(p/w)|0;
      if(x<minX)minX=x;if(x>maxX)maxX=x;if(y<minY)minY=y;if(y>maxY)maxY=y;
      for(const n of [x>0?p-1:-1,x<w-1?p+1:-1,y>0?p-w:-1,y<h-1?p+w:-1]){
        if(n>=0&&!seen[n]&&gray[n]<=threshold){seen[n]=1;queue[end++]=n;}
      }
    }
    const bw=maxX-minX+1,bh=maxY-minY+1,density=end/(bw*bh);
    if(Math.min(bw,bh)<minSide||Math.max(bw,bh)>maxSide||
       bw/bh<.45||bw/bh>2.2||density<.22||density>.65)continue;
    const x=(minX+maxX)/2,y=(minY+maxY)/2;
    if(!dark(x,y))continue;
    let gap=0,outer=0;
    for(let k=0;k<8;k++){
      const a=k*Math.PI/4,dx=Math.cos(a)*bw,dy=Math.sin(a)*bh;
      if(!dark(x+dx*.26,y+dy*.26))gap++;
      if(dark(x+dx*.42,y+dy*.42))outer++;
    }
    if(gap<6||outer<5)continue;
    found.push({x:(x+.5)*sx,y:(y+.5)*sy,width:bw*sx,height:bh*sy,quality:gap+outer});
  }
  return found.sort((a,b)=>b.width*b.height*b.quality-a.width*a.height*a.quality).slice(0,12);
}

function order(p) {
  const center={x:p.reduce((s,c)=>s+c.x,0)/4,y:p.reduce((s,c)=>s+c.y,0)/4};
  const q=[...p].sort((a,b)=>Math.atan2(a.y-center.y,a.x-center.x)-Math.atan2(b.y-center.y,b.x-center.x));
  // Start with the most top-left corner; any 90-degree orientation is valid.
  let first=0;
  for(let i=1;i<4;i++)if(q[i].x+q[i].y<q[first].x+q[first].y)first=i;
  return [...q.slice(first),...q.slice(0,first)];
}

export function findSuperQR(image) {
  const candidates=rings(image);
  let best=null,bestScore=0;
  for(let a=0;a<candidates.length;a++)for(let b=a+1;b<candidates.length;b++)
    for(let c=b+1;c<candidates.length;c++)for(let d=c+1;d<candidates.length;d++){
      const p=order([candidates[a],candidates[b],candidates[c],candidates[d]]);
      if(p.some((v,i)=>cross(v,p[(i+1)%4],p[(i+2)%4])<=0))continue;
      const lengths=p.map((v,i)=>dist(v,p[(i+1)%4]));
      if(Math.min(...lengths)<60||Math.max(...lengths)/Math.min(...lengths)>3)continue;
      const map=projective(p);if(!map)continue;
      const positions=[[0,0],[1,0],[1,1],[0,1]];
      // Infer grid size from the fiducial diameter relative to the local
      // scale of the perspective transform, at each of the four corners.
      const ratios=positions.map(([x,y],i)=>{
        const o=map(x,y),u=map(x+.001,y),v=map(x,y+.001);
        const local=Math.sqrt(Math.abs((u.x-o.x)*(v.y-o.y)-(v.x-o.x)*(u.y-o.y)))*1000;
        return Math.sqrt(p[i].width*p[i].height)/local;
      });
      if(ratios.some(n=>!Number.isFinite(n)||n<=0))continue;
      const ranked=Array.from({length:6},(_,i)=>{
        const grid=i+1,expected=2*MARKER_RADIUS/(grid*SUPER_TILE+SUPER_BORDER);
        const error=ratios.reduce((s,r)=>s+Math.abs(Math.log(r/expected)),0)/4;
        return {grid,error};
      }).sort((a,b)=>a.error-b.error);
      if(ranked[0].error>.32)continue;
      const area=Math.abs(p.reduce((s,q,i)=>s+q.x*p[(i+1)%4].y-q.y*p[(i+1)%4].x,0))/2;
      const score=area/(1+ranked[0].error*5);
      if(score>bestScore){bestScore=score;best={points:p,map,grids:ranked.map(x=>x.grid),grid:ranked[0].grid};}
    }
  // A pristine exported PNG has known integer marker centres. Snap only
  // when all four match exactly (within detection downsampling tolerance).
  if(best){
    const side=best.grid*SUPER_TILE+2*SUPER_BORDER,m=SUPER_BORDER/2;
    const exact=[{x:m,y:m},{x:side-m,y:m},{x:side-m,y:side-m},{x:m,y:side-m}];
    if(image.width===side&&image.height===side&&best.points.every((p,i)=>dist(p,exact[i])<3)){
      best.points=exact;best.map=projective(exact);
    }
  }
  return best;
}

export function superTileSize(board,grid) {
  return Math.min(...board.points.map((v,i)=>dist(v,board.points[(i+1)%4])))*SUPER_TILE/(grid*SUPER_TILE+SUPER_BORDER);
}

// Sample the rectified tile directly, without creating a huge warped canvas.
// Each tile includes the original white QR quiet zone.
export function extractSuperTile(image,board,grid,index,size=600) {
  const span=grid*SUPER_TILE+SUPER_BORDER;
  const step=SUPER_TILE/span;
  const offset=SUPER_BORDER/2/span;
  const x0=offset+(index%grid)*step,y0=offset+Math.floor(index/grid)*step;
  const data=new Uint8ClampedArray(size*size*4).fill(255);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const p=board.map(x0+(x+.5)*step/size,y0+(y+.5)*step/size);
    const px=Math.floor(p.x-.5),py=Math.floor(p.y-.5);
    if(px<0||py<0||px+1>=image.width||py+1>=image.height)continue;
    const fx=p.x-.5-px,fy=p.y-.5-py;
    const a=(py*image.width+px)*4,b=a+image.width*4,to=(y*size+x)*4;
    for(let c=0;c<3;c++){
      const top=image.data[a+c]*(1-fx)+image.data[a+4+c]*fx;
      const bottom=image.data[b+c]*(1-fx)+image.data[b+4+c]*fx;
      data[to+c]=top*(1-fy)+bottom*fy;
    }
  }
  return {data,width:size,height:size};
}

// Full PB3/PB4 packets have known QR-Q versions and geometry:
// 109 modules at five pixels, or 85 modules at six pixels in a 600-pixel cell. If the ordinary
// reader struggles on a photographed sheet, recover the module centres and
// rebuild a sharp binary tile. The QR's own correction and PB3 CRC still apply.
function snapPrintTile(tile,dx=0,dy=0,modules=109) {
  const scale=Math.floor(600/(modules+8)),offset=Math.floor((600-(modules+8)*scale)/2)+4*scale;
  const {data}=tile,bits=new Uint8Array(modules*modules);
  const lum=i=>(data[i]*77+data[i+1]*150+data[i+2]*29)>>8;
  let low=255,high=0;
  for(let i=0;i<data.length;i+=16){const v=lum(i);low=Math.min(low,v);high=Math.max(high,v);}
  const threshold=(low+high)/2;
  for(let y=0;y<modules;y++)for(let x=0;x<modules;x++){
    const left=offset+x*scale,top=offset+y*scale;
    let total=0;
    for(let yy=Math.floor(scale/2)-1;yy<=Math.floor(scale/2)+1;yy++)for(let xx=Math.floor(scale/2)-1;xx<=Math.floor(scale/2)+1;xx++)
      total+=lum(((top+yy+dy)*600+left+xx+dx)*4);
    bits[y*modules+x]=Number(total/9<threshold);
  }
  // Three finder patterns must be present. This skips empty cells and
  // avoids running the QR reader on an unrelated or cropped image.
  let finders=0;
  for(const left of [0,modules-7])for(const top of [0,modules-7]){
    let matches=0;
    for(let y=0;y<7;y++)for(let x=0;x<7;x++){
      const expected=x===0||x===6||y===0||y===6||(x>=2&&x<=4&&y>=2&&y<=4);
      if(bits[(top+y)*modules+left+x]===Number(expected))matches++;
    }
    if(matches>=43)finders++;
  }
  if(finders<3)return null;
  const clean=new Uint8ClampedArray(600*600*4).fill(255);
  for(let y=0;y<modules;y++)for(let x=0;x<modules;x++){
    if(!bits[y*modules+x])continue;
    for(let yy=0;yy<scale;yy++)for(let xx=0;xx<scale;xx++){
      const i=((offset+y*scale+yy)*600+offset+x*scale+xx)*4;clean[i]=clean[i+1]=clean[i+2]=0;
    }
  }
  return clean;
}

// Retry at different sample resolutions; dense QR modules can alias when
// a photographed sheet is projected back onto a fixed pixel grid.
export function readSuperTile(image,board,grid,index,scan,sizes=[600,720,900,1080]) {
  for(const size of sizes){
    const tile=extractSuperTile(image,board,grid,index,size);
    const value=scan(tile.data,size,size,{inversionAttempts:"dontInvert"})?.data;
    if(value)return value;
    if(size===600&&grid<=4){
      for(const modules of [85,109])for(const [dx,dy] of [[0,0],[-1,0],[1,0],[0,-1],[0,1]]){
        const raster=snapPrintTile(tile,dx,dy,modules);
        if(!raster)continue;
        const snapped=scan(raster,600,600,{inversionAttempts:"dontInvert"})?.data;
        if(snapped?.startsWith(modules===85?"PB4:":"PB3:"))return snapped;
      }
    }
  }
  return "";
}

// Geometry shared by the renderer and tests. Reservations cover the entire swept
// path, so independent arrows can leave together without passing through others.
export function segment(a, offset, compression=0) {
  const cells=a.cells, len=cells.length-1, [dx,dy]=a.direction, [hx,hy]=cells.at(-1);
  const at=s=>{if(s>=len)return [hx+(s-len)*dx,hy+(s-len)*dy];const i=Math.floor(s),f=s-i;return cells[i].map((v,j)=>v+(cells[i+1][j]-v)*f);};
  const end=offset+len,start=offset+Math.min(len*.85,Math.max(0,compression)),out=[at(start)];
  for(let i=Math.floor(start)+1;i<len&&i<end;i++)out.push(cells[i]);
  if(start<len&&len<end)out.push(cells[len]);
  out.push(at(end));return out;
}
export function roundedPath(cells,r=.13){
  const p=cells.filter((v,i)=>!i||v[0]!==cells[i-1][0]||v[1]!==cells[i-1][1]);
  let d=`M${p[0].join(' ')}`;
  for(let i=1;i<p.length-1;i++){
    const a=p[i-1],b=p[i],c=p[i+1],l=Math.hypot(b[0]-a[0],b[1]-a[1]),k=Math.hypot(c[0]-b[0],c[1]-b[1]);
    const t=Math.min(r,l/2,k/2),before=b.map((v,j)=>v+(a[j]-v)*t/l),after=b.map((v,j)=>v+(c[j]-v)*t/k);
    d+=` L${before.join(' ')} Q${b.join(' ')} ${after.join(' ')}`;
  }
  return d+` L${p.at(-1).join(' ')}`;
}
export function sweep(a,n){
  const out=new Set(a.cells.map(([x,y])=>y*n+x));let [x,y]=a.cells.at(-1),[dx,dy]=a.direction;
  while((x+=dx)>=0&&x<n&&(y+=dy)>=0&&y<n)out.add(y*n+x);
  return out;
}
export const overlaps=(a,b)=>[...a].some(x=>b.has(x));
export function readyJobs(queue,running){
  const blocked=[...running],ready=[];
  for(const job of queue){if(!blocked.some(s=>overlaps(s,job.sweep)))ready.push(job);blocked.push(job.sweep);}
  return ready;
}
// Stop before the first occupied or reserved cell, allowing for head geometry.
export function collisionTravel(a, occ, n, reservations=[]){
  let [x,y]=a.cells.at(-1),[dx,dy]=a.direction,distance=0;
  while((x+=dx)>=0&&x<n&&(y+=dy)>=0&&y<n){
    distance++;const i=y*n+x;
    if(occ[i]>=0||reservations.some(s=>s.has(i)))return Math.max(0,distance-.85);
  }
  return 0;
}

// Decorative marks only: never change the occupied cells or the swept path.
const noEffect={d:'',opacity:0};
const clamp01=x=>Math.max(0,Math.min(1,x));
function marksAt([x,y],[dx,dy],marks){
  const point=([u,v])=>`${x+dx*u-dy*v} ${y+dy*u+dx*v}`;
  return marks.map(([a,b])=>`M${point(a)} L${point(b)}`).join(' ');
}
export function shotEffect(a,cells,p){
  if(p<=0||p>=.86)return noEffect;
  // Keep a short launch accent at the original tip, even when the moving
  // head leaves the clipped SVG almost immediately (e.g. an edge arrow).
  if(p<.30)return {d:marksAt(a.cells.at(-1),a.direction,[
    [[-.38,-.42],[-.84,-.65]], [[-.38,.42],[-.84,.65]], [[-.65,0],[-1.10,0]]
  ]),opacity:Math.min(1,p*20,(.30-p)*9)};
  return {d:marksAt(cells.at(-1),a.direction,[
    [[-.40,-.38],[-1.10,-.38]], [[-.40,.38],[-1.10,.38]]
  ]),opacity:Math.min(1,(p-.30)*16,(.86-p)*6)};
}
export function impactEffect(a,travel,p){
  if(p<=.16||p>=.78)return noEffect;
  const [x,y]=a.cells.at(-1),[dx,dy]=a.direction;
  const spread=1+clamp01((p-.16)/.62)*.35;
  return {d:marksAt([x+dx*travel,y+dy*travel],a.direction,[
    [[.30,-.34],[.46,-.68*spread]], [[.08,-.42],[-.10,-.75*spread]],
    [[.30,.34],[.46,.68*spread]], [[.08,.42],[-.10,.75*spread]]
  ]),opacity:Math.min(1,(p-.16)*14,(.78-p)*3)};
}

// Distance is measured to the first blocker cell, not the remaining clearance.
export function collisionTiming(travel){
  const far=travel>3-.85+1e-8;
  const approach=far?Math.min(240,120+travel*16):Math.round(60+travel*27);
  const compress=far?125:75,hold=far?45:0,back=far?230:155;
  return {far,approach,compress,hold,back,total:approach+compress+hold+back};
}
const smooth=p=>{p=clamp01(p);return p*p*(3-2*p);};
export function collisionPose(a,travel,ms){
  const {far,approach,compress,hold,back,total}=collisionTiming(travel);
  const t=Math.max(0,ms),contact=t-approach;
  let offset=0,squash=0;
  if(t<approach)offset=travel*(t/approach)**1.7;
  else if(contact<compress){offset=travel;squash=smooth(contact/compress);}
  else if(contact<compress+hold){offset=travel;squash=1;}
  else if(t<total){const q=clamp01((contact-compress-hold)/back);offset=travel*(1-smooth(q));squash=(1-q)**2;}
  const len=a.cells.length-1;
  // Shrink from the tail along its own path; never move the head through the obstacle.
  const strength=far?Math.min(.78,.45+travel*.035):.14;
  const cells=segment(a,offset,len*strength*squash);
  // Folds only inside the straight, already-traversed exit corridor. Their
  // lateral displacement stays inside the current cell lane (no whole-arrow scale).
  if(far&&squash>.001&&offset>.8){
    const [hx,hy]=a.cells.at(-1),[dx,dy]=a.direction;
    const tip=cells.at(-1),tail=cells[0],tailAlong=(tail[0]-hx)*dx+(tail[1]-hy)*dy;
    const reach=Math.min(2.8,offset*.8,len*.75)*squash;
    const begin=Math.max(.15,offset-reach,tailAlong+.02);
    if(offset-begin>.12){
      const point=(u,v=0)=>[hx+dx*u-dy*v,hy+dy*u+dx*v];
      // Only discard the trailing straight extension, not earlier bends.
      const prefix=cells.slice(0,-1).filter(([x,y])=>{
        const u=(x-hx)*dx+(y-hy)*dy,v=(x-hx)*-dy+(y-hy)*dx;
        return !(Math.abs(v)<1e-8&&u>=begin&&u<=offset);
      });
      const folds=Math.min(7,Math.max(3,Math.round((offset-begin)*3)));
      const amplitude=.20*squash;
      cells.splice(0,cells.length,...prefix,point(begin),...Array.from({length:folds},(_,i)=>point(begin+(offset-begin)*(i+1)/(folds+1),amplitude*(i%2?1:-1))),tip);
    }
  }
  return {cells,offset,squash:far?squash:squash*.55,far,done:t>=total,impact:contact>=0&&contact<210?impactEffect(a,travel,.26+.52*contact/210):noEffect};
}
// The complete body leaves when its tail passes the boundary, not its tip.
export function exitTravel(a,n){
  const [x,y]=a.cells.at(-1),[dx,dy]=a.direction;
  const edge=dx===1?n-.5-x:dx===-1?x+.5:dy===1?n-.5-y:y+.5;
  return a.cells.length-1+edge+.3;
}
export function exitInk(a,n,p,last=false){
  if(p<=0||p>=1)return noEffect;
  const [x,y]=a.cells.at(-1),[dx,dy]=a.direction;
  const edge=dx===1?n-.5-x:dx===-1?x+.5:dy===1?n-.5-y:y+.5;
  const center=[x+dx*(edge-.32),y+dy*(edge-.32)];
  const spread=.25+.48*p;
  return {d:marksAt(center,a.direction,Array.from({length:last?7:5},(_,i)=>{
    const v=(i%2?1:-1)*spread*(.35+.19*i),u=-.18-p*(.2+.08*i);
    return [[u,v],[u-.035,v+.025]];
  })),opacity:Math.sin(Math.PI*p)**.6};
}

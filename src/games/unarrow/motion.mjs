// Geometry shared by the renderer and tests. Reservations cover the entire swept
// path, so independent arrows can leave together without passing through others.
export function segment(a, offset) {
  const cells=a.cells, len=cells.length-1, [dx,dy]=a.direction, [hx,hy]=cells.at(-1);
  const at=s=>{if(s>=len)return [hx+(s-len)*dx,hy+(s-len)*dy];const i=Math.floor(s),f=s-i;return cells[i].map((v,j)=>v+(cells[i+1][j]-v)*f);};
  const end=offset+len,out=[at(offset)];
  for(let i=Math.floor(offset)+1;i<len&&i<end;i++)out.push(cells[i]);
  if(offset<len&&len<end)out.push(cells[len]);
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

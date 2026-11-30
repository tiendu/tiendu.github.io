import { frillRowAt } from "./ribbon-surface.mjs";

const dot = (a,b) => a.x*b.x+a.y*b.y+a.z*b.z;
const sub = (a,b) => ({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const mix = (a,b,t) => ({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});
const distance2 = (a,b) => { const d=sub(a,b); return dot(d,d); };

// Closest point on a triangle, including edges and degenerate triangles.
// `t` is the longitudinal barycentric coordinate for reciprocal spine force.
export function closestTriangle(p,a,b,c,ta=0,tb=0,tc=1) {
  const ab=sub(b,a), ac=sub(c,a), ap=sub(p,a);
  const aa=dot(ab,ab), bb=dot(ab,ac), cc=dot(ac,ac);
  const d=dot(ap,ab), e=dot(ap,ac), det=aa*cc-bb*bb;
  if(det>1e-10) {
    const u=(cc*d-bb*e)/det, v=(aa*e-bb*d)/det;
    if(u>=0 && v>=0 && u+v<=1) {
      const point={x:a.x+ab.x*u+ac.x*v,y:a.y+ab.y*u+ac.y*v,z:a.z+ab.z*u+ac.z*v};
      return {point,t:ta+(tb-ta)*u+(tc-ta)*v,d2:distance2(p,point)};
    }
  }
  let best=null;
  for(const [s,t,ts,tt] of [[a,b,ta,tb],[b,c,tb,tc],[c,a,tc,ta]]) {
    const edge=sub(t,s), len=dot(edge,edge);
    const q=len>1e-10?Math.max(0,Math.min(1,dot(sub(p,s),edge)/len)):0;
    const point=mix(s,t,q), d2=distance2(p,point);
    if(!best||d2<best.d2) best={point,t:ts+(tt-ts)*q,d2};
  }
  return best;
}

// One frozen cross-section mesh per arm, gathered before integration. Only
// mixed tentacle/surface pairs use this narrow phase. No new particle solver.
export function contactRows(item) {
  const last=item.chain.count-1;
  const rows = Array.from({length:last+1},(_,i)=>frillRowAt(item,i));
  rows.extents = rows.map((row,i)=>Math.max(...row.map(p=>Math.hypot(
    p.x-item.chain.x[i],p.y-item.chain.y[i],p.z-(item.chain.z?.[i]??0)))));
  // Bounds are frozen with the vertices. Avoid triangle math for points
  // that cannot touch the panel even if they are near the broad-phase spine.
  rows.bounds = Array.from({length:last},(_,i)=>Array.from({length:4},(_,j)=>{
    const a=rows[i][j],b=rows[i][j+1],c=rows[i+1][j+1],d=rows[i+1][j];
    return [Math.min(a.x,b.x,c.x,d.x),Math.max(a.x,b.x,c.x,d.x),
      Math.min(a.y,b.y,c.y,d.y),Math.max(a.y,b.y,c.y,d.y),
      Math.min(a.z,b.z,c.z,d.z),Math.max(a.z,b.z,c.z,d.z)];
  }));
  return rows;
}

export function surfaceExtent(rows, chain, i) {
  if(rows.extents) return Math.max(rows.extents[i],rows.extents[i+1]);
  let max=0;
  for(const k of [i,i+1]) for(const p of rows[k]) {
    max=Math.max(max,Math.hypot(p.x-chain.x[k],p.y-chain.y[k],p.z-(chain.z?.[k]??0)));
  }
  return max;
}

export function closestFrill(p, rows, i, limit2 = Infinity) {
  let best=null;
  for(let j=0;j<4;j++) {
    const bound = rows.bounds?.[i]?.[j];
    if(bound) {
      const x=Math.max(0,bound[0]-p.x,p.x-bound[1]);
      const y=Math.max(0,bound[2]-p.y,p.y-bound[3]);
      const z=Math.max(0,bound[4]-p.z,p.z-bound[5]);
      if(x*x+y*y+z*z>=(best?.d2??limit2)) continue;
    }
    const a=rows[i][j],b=rows[i][j+1],c=rows[i+1][j+1],d=rows[i+1][j];
    for(const hit of [closestTriangle(p,a,b,c,0,0,1),closestTriangle(p,a,c,d,0,1,1)]) {
      if(hit.d2<(best?.d2??limit2)) best=hit;
    }
  }
  return best;
}

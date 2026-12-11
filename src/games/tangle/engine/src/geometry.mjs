// Unit radial pitch. Screen coordinates: positive angle is clockwise.
export const TAU=2*Math.PI;
export const CLEARANCE=.30; // shaft radius .065 + moving head half-width .215 + .02 margin
const EPS=1e-9, dot=(a,b)=>a[0]*b[0]+a[1]*b[1], sub=(a,b)=>[a[0]-b[0],a[1]-b[1]], cross=(a,b)=>a[0]*b[1]-a[1]*b[0];
const norm=a=>Math.hypot(...a), mod=(x,n)=>((x%n)+n)%n;
export function rng(seed){let x=seed|0;return()=>{x=x+0x6D2B79F5|0;let t=Math.imul(x^x>>>15,x|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};}
export const pick=(a,r)=>a[Math.floor(r()*a.length)];
export const PROFILES=Object.freeze({easy:{rings:[8,16,16,32],count:12,budget:1400,mean:.17,free:4,depth:.35,core:.55},medium:{rings:[8,16,16,32,32],count:18,budget:2200,mean:.27,free:4,depth:.45,core:.70},hard:{rings:[8,16,16,32,32,32,32,32],count:28,budget:4000,mean:.37,free:3,depth:.58,core:.93},evil:{rings:[8,16,16,32,32,32,64,64,64],count:42,budget:5500,mean:.43,free:3,depth:.65,core:1}});
const polar=(r,a)=>[r*Math.cos(a),r*Math.sin(a)];
function rayPoint(o,d,p){const q=sub(p,o);return norm(sub(q,d.map(x=>x*Math.max(0,dot(q,d)))));}
function pointSegment(p,a,b){const v=sub(b,a),q=sub(p,a),t=Math.max(0,Math.min(1,dot(q,v)/dot(v,v)));return norm(sub(q,v.map(x=>x*t)));}
export function raySegmentDistance(o,d,a,b){const v=sub(b,a),q=sub(a,o),den=cross(d,v);if(Math.abs(den)>EPS){const t=cross(q,v)/den,u=cross(q,d)/den;if(t>=-EPS&&u>=-EPS&&u<=1+EPS)return 0;}return Math.min(rayPoint(o,d,a),rayPoint(o,d,b),pointSegment(o,a,b));}
// Min distance to a ray from a circular arc. Candidate extrema: endpoints,
// line intersections, normal extrema, origin-nearest point, projection boundary.
export function rayArcDistance(o,d,r,start,sweep){const contains=a=>mod(a-start,TAU)<=sweep+EPS||mod(start-a,TAU)<EPS;const n=[-d[1],d[0]],phi=Math.atan2(n[1],n[0]),psi=Math.atan2(d[1],d[0]);let angles=[start,start+sweep,phi,phi+Math.PI,Math.atan2(o[1],o[0])];for(const [a,k] of [[phi,dot(o,n)/r],[psi,dot(o,d)/r]])if(Math.abs(k)<=1+EPS){const delta=Math.acos(Math.max(-1,Math.min(1,k)));angles.push(a+delta,a-delta);}return Math.min(...angles.filter(contains).map(a=>rayPoint(o,d,polar(r,a))));}
export function geometry(rings,clearance=CLEARANCE,{sparse=false}={}){
 if(!Array.isArray(rings)||!rings.length||rings.some((n,i)=>!Number.isInteger(n)||n<4||(i&&n%rings[i-1])))throw Error('Nested sector counts required');
 const nodes=[],levels=[],edges=[],near=[],byPair=new Map(),rays=new Map();
 for(const [i,n] of rings.entries()){levels.push(Array.from({length:n},(_,j)=>{const id=nodes.length,a=TAU*j/n;nodes.push({id,ring:i+1,j,a,p:polar(i+1,a)});near.push([]);return id;}));}
 const key=(a,b)=>a+':'+b;
 function add(a,b,kind){let id=edges.length;const A=nodes[a],B=nodes[b];edges.push({id,a,b,kind,r:A.ring,start:A.a,sweep:kind==='arc'?TAU/rings[A.ring-1]:0});near[a].push(b);near[b].push(a);byPair.set(key(a,b),id);byPair.set(key(b,a),id);}
 for(const [i,level] of levels.entries()){level.forEach((a,j)=>{add(a,level[(j+1)%level.length],'arc');if(i+1<levels.length)add(a,levels[i+1][j*rings[i+1]/rings[i]],'radial');});}
 for(const e of edges)for(const [prev,head] of [[e.a,e.b],[e.b,e.a]]){const h=nodes[head],p=nodes[prev],radial=e.kind==='radial',sign=radial?Math.sign(h.ring-p.ring):prev===e.a?1:-1,d=radial?polar(sign,h.a):polar(sign,h.a+Math.PI/2),kind=radial?(sign>0?'out':'in'):(sign>0?'cw':'ccw'),hits=[];
  for(const f of edges){if(e.id===f.id)continue;const dist=f.kind==='radial'?raySegmentDistance(h.p,d,nodes[f.a].p,nodes[f.b].p):rayArcDistance(h.p,d,f.r,f.start,f.sweep);if(dist<=clearance+EPS)hits.push(f.id);}
  rays.set(key(prev,head),{head,prev,kind,d,hits,terminal:e.id});}
 const ray=p=>rays.get(key(p.at(-2),p.at(-1))),edge=(a,b)=>byPair.get(key(a,b));
 const pathEdges=p=>p.slice(1).map((b,i)=>edge(p[i],b));
 function choices(paths){const owners=new Int16Array(edges.length).fill(-1);paths.forEach((p,i)=>pathEdges(p).forEach(e=>owners[e]=i));return paths.map((p,i)=>[p,[...p].reverse()].map(q=>{const r=ray(q);if(!r)return null;const deps=[...new Set(r.hits.map(e=>owners[e]).filter(j=>j>=0))];return deps.includes(i)?null:{path:q,kind:r.kind,deps};}));}
 function blockers(paths){return choices(paths).map(a=>a[0]?.deps??null);}
 function validatePaths(paths,count){const seen=new Set();if(paths.length!==count)throw Error('Wrong arrow count');for(const p of paths){if(p.length<2)throw Error('Short path');for(let i=0;i<p.length;i++){if(!nodes[p[i]]||seen.has(p[i]))throw Error('Overlapping or invalid node');seen.add(p[i]);if(i&&!near[p[i-1]].includes(p[i]))throw Error('Nonadjacent path');}}if(!sparse&&seen.size!==nodes.length)throw Error('Incomplete coverage');return true;}
 function hamilton(r){let j=Math.floor(r()*rings[0]),p=[];for(let i=0;i<levels.length;i++){const n=rings[i],dir=r()<.5?1:-1;for(let k=0;k<n;k++)p.push(levels[i][mod(j+dir*k,n)]);j=mod(j-dir,n)*(rings[i+1]??n)/n;}for(let i=0;i<nodes.length*5;i++){if(r()<.5)p.reverse();const j=p.indexOf(pick(near[p[0]],r));if(j>1)p=p.slice(0,j).reverse().concat(p.slice(j));}return p;}
 function split(p,count,r){const parts=[];let left=p.length;for(let i=0;i<count;i++){const n=count-i,avg=left/n,len=n===1?left:Math.max(3,Math.min(left-3*(n-1),Math.round(avg*(.55+.9*r()))));parts.push(p.slice(p.length-left,p.length-left+len));left-=len;}return parts;}
 // Construct a partition by removing legal contiguous subpaths from a Hamiltonian
 // chain. All future edges are conservatively treated as occupied, apart from
 // the two cut edges. Retry if a partial partition cannot be completed.
 function peelPartition(chain,count,r){let runs=[chain],out=[],active=new Set(pathEdges(chain)),maxLen=Math.ceil(nodes.length/count*2.6);
  const feasible=(sizes,k)=>sizes.every(x=>x===0||x>=3)&&sizes.reduce((s,x)=>s+Math.ceil(x/maxLen),0)<=k&&sizes.reduce((s,x)=>s+Math.floor(x/3),0)>=k;
  while(out.length<count){const k=count-out.length-1,remaining=runs.reduce((s,p)=>s+p.length,0),target=remaining/(k+1),options=[];
   for(let j=0;j<runs.length;j++){const p=runs[j],n=p.length,other=runs.filter((_,i)=>i!==j).map(q=>q.length);
    for(let h=0;h<n;h++)for(const sign of [-1,1]){const prev=h-sign;if(prev<0||prev>=n)continue;const q=rays.get(key(p[prev],p[h])),headCut=h+sign>=0&&h+sign<n?edge(p[h],p[h+sign]):-1,hits=q.hits.filter(e=>active.has(e)&&e!==headCut);if(hits.length>1)continue;
     for(let len=3;len<=maxLen;len++){const t=h-sign*(len-1);if(t<0||t>=n)break;const lo=Math.min(t,h),hi=Math.max(t,h),tailCut=t-sign>=0&&t-sign<n?edge(p[t],p[t-sign]):-1;if(hits.length&&hits[0]!==tailCut)continue;if(!feasible([...other,lo,n-hi-1],k))continue;
      const s=2*r()+.12*nodes[p[h]].ring-.18*Math.abs(len-target)+(q.kind==='in'?.2:0);options.push({j,lo,hi,sign,s});
     }
    }
   }
   if(!options.length)return null;options.sort((a,b)=>b.s-a.s);const {j,lo,hi,sign}=options[0],p=runs[j],q=p.slice(lo,hi+1);out.push(sign===1?q:q.reverse());for(let i=Math.max(0,lo-1);i<Math.min(p.length-1,hi+1);i++)active.delete(edge(p[i],p[i+1]));runs.splice(j,1,...[p.slice(0,lo),p.slice(hi+1)].filter(x=>x.length));
  }return runs.length?null:out;
 }
 function mutate(paths,r){const p=paths.map(x=>[...x]);const i=Math.floor(r()*p.length),a=p[i];if(r()<.5)a.reverse();const end=a.at(-1),opts=[];for(let j=0;j<p.length;j++)if(j!==i){const b=p[j];for(let k=0;k<b.length;k++)if(near[end].includes(b[k])){if(k>=3)opts.push([j,k,false]);if(b.length-k-1>=3)opts.push([j,k,true]);if(k===0||k===b.length-1)opts.push([j,k,null]);}}if(!opts.length)return null;const [j,k,rev]=pick(opts,r),b=p[j];if(rev===null){if(k!==0)b.reverse();const c=a.concat(b),cut=3+Math.floor(r()*(c.length-5));p[i]=c.slice(0,cut);p[j]=c.slice(cut);}else{p[i]=a.concat(rev?b.slice(0,k+1).reverse():b.slice(k));p[j]=rev?b.slice(k+1):b.slice(0,k);}if([p[i],p[j]].some(x=>x.length<3||x.length>Math.ceil(nodes.length/paths.length*2.6)))return null;return p;}
 return {rings,nodes,levels,edges,near,ray,pathEdges,choices,blockers,validatePaths,hamilton,split,peelPartition,mutate,edge,clearance};
}

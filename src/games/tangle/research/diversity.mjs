// Structural novelty: undirected lattice edges, invariant to global rotation,
// reflection, path order and head reversal. Reversing a strand alone is not
// a new layout. Match the offline catalogue's existing 10% Jaccard gate.
export const MIN_LAYOUT_DISTANCE=.10;
export const edges=paths=>new Set(paths.flatMap(p=>p.slice(1).map((n,i)=>`${Math.min(p[i],n)}:${Math.max(p[i],n)}`)));
export function edgeDistance(a,b){let common=0;for(const e of a)if(b.has(e))common++;const total=a.size+b.size-common;return total?1-common/total:0;}
const maps=new WeakMap();
function transforms(g){if(!maps.has(g)){const all=[];for(const sign of [1,-1])for(let k=0;k<g.levels[0].length;k++){
 const m=[];for(const ring of g.levels)ring.forEach((n,j)=>{const v=sign*j+k*ring.length/g.levels[0].length;m[n]=ring[((v%ring.length)+ring.length)%ring.length];});all.push(m);
 }maps.set(g,all);}return maps.get(g);}
export function edgeSymmetries(g,paths){return transforms(g).map(m=>edges(paths.map(p=>p.map(n=>m[n]))));}
export function minimumLayoutDistance(g,paths,references){const variants=edgeSymmetries(g,paths);let min=1;for(const ref of references)for(const v of variants){min=Math.min(min,edgeDistance(v,ref));if(!min)return 0;}return min;}
export function novelty(g,paths,references,threshold=MIN_LAYOUT_DISTANCE){return minimumLayoutDistance(g,paths,references)>=threshold-1e-9;}

// Graft a region from another certified family. Select donor strands touching
// a compact angular neighborhood, remove intersecting receiver strands, and
// repair uncovered nodes. This is only a proposal; it must pass all gates.
export function graft(g,base,donor,random){
 const angle=g.nodes[donor[Math.floor(random()*donor.length)][0]].a,span=Math.PI*(.35+random()*.30),near=n=>Math.abs(Math.atan2(Math.sin(g.nodes[n].a-angle),Math.cos(g.nodes[n].a-angle)))<span;
 const insert=donor.filter(p=>p.every(near));if(insert.length<2)return null;
 const taken=new Set(insert.flat()),out=base.filter(p=>!p.some(n=>taken.has(n))).map(p=>p.slice());out.push(...insert.map(p=>p.slice()));
 const used=new Set(out.flat()),missing=new Set(base.flat().filter(n=>!used.has(n)));
 // Fill the original footprint using endpoint extension, then small paths.
 // Never introduce duplicate nodes. Length/count/density are checked later.
 for(let k=0;k<g.nodes.length&&missing.size;k++){
  const options=out.flatMap((p,i)=>[true,false].flatMap(tail=>g.near[tail?p[0]:p.at(-1)].filter(n=>missing.has(n)).map(n=>({i,tail,n}))));
  if(options.length){const {i,tail,n}=options[Math.floor(random()*options.length)];tail?out[i].unshift(n):out[i].push(n);missing.delete(n);continue;}
  const starts=[...missing].filter(n=>g.near[n].some(v=>missing.has(v)));if(!starts.length)break;
  const n=starts[Math.floor(random()*starts.length)],next=g.near[n].filter(v=>missing.has(v)),v=next[Math.floor(random()*next.length)];out.push([n,v]);missing.delete(n);missing.delete(v);
 }
 return out;
}
// Seed-free dense ring partition with independently chosen phases and sizes.
// The caller interweaves using rewire; these layouts are not assumed solvable.
export function independentPartition(g,target,random){
 const paths=[],mean=g.nodes.length/target;
 for(const ring of g.levels){const offset=Math.floor(random()*ring.length),nodes=ring.map((_,i)=>ring[(i+offset)%ring.length]);let i=0;
  while(i<nodes.length){const left=nodes.length-i;let n=Math.min(left,Math.max(2,Math.round(mean*(.65+random()*.70))));if(left-n===1)n++;const p=nodes.slice(i,i+n);paths.push(random()<.5?p:p.reverse());i+=n;}
 }return paths;
}

// Transfer nodes across a cut between consecutive strands without reversing
// either path. This preserves most of the old witness's motion directions.
export function slideCut(g,paths,random){
 const pairs=[];for(let i=0;i<paths.length;i++)for(let j=0;j<paths.length;j++)if(i!==j&&g.edge(paths[i].at(-1),paths[j][0])!==undefined&&(paths[i].length>2||paths[j].length>2))pairs.push([i,j]);
 if(!pairs.length)return null;const [i,j]=pairs[Math.floor(random()*pairs.length)],a=paths[i],b=paths[j],joined=a.concat(b);
 const cuts=[a.length-2,a.length-1,a.length+1,a.length+2].filter(n=>n>=2&&n<=joined.length-2);if(!cuts.length)return null;
 const n=cuts[Math.floor(random()*cuts.length)],p=paths.slice();p[i]=joined.slice(0,n);p[j]=joined.slice(n);return p;
}

// Elastic, node-count-preserving strands on a planar nested polar graph.
export const LEVELS=Object.freeze({easy:[8,16,16,32],medium:[8,16,16,32,32],hard:[8,16,16,32,32,32,64],evil:[8,16,16,32,32,32,64,64,64]});
export function lattice(rings){
  const nodes=[],levels=[],near=[];
  for(const [i,n] of rings.entries()){
    if(i&&n%rings[i-1])throw Error('Non-nested lattice');
    levels.push(Array.from({length:n},(_,j)=>{const id=nodes.length,a=2*Math.PI*j/n,r=i+1;nodes.push({id,r,j,a,x:r*Math.cos(a),y:r*Math.sin(a)});near.push([]);return id}));
  }
  const link=(a,b)=>{near[a].push(b);near[b].push(a)};
  levels.forEach((l,i)=>l.forEach((a,j)=>{link(a,l[(j+1)%l.length]);if(i+1<levels.length)link(a,levels[i+1][j*rings[i+1]/rings[i]])}));
  return {rings,nodes,levels,near};
}
export const straight=(g,p)=>!!p?.length&&p.every(n=>g.nodes[n].r===g.nodes[p[0]].r);
export const occupied=paths=>new Set(paths.flatMap(p=>p||[]));
export const won=paths=>paths.every(p=>!p);
export const clone=paths=>paths.map(p=>p&&[...p]);
export function validate(g,paths,{allowStraight=false}={}){
  const seen=new Set();for(const p of paths){if(!p)continue;if(p.length<2||p.length>Math.max(...g.rings))throw Error('Invalid length');for(let i=0;i<p.length;i++){const n=p[i];if(!Number.isInteger(n)||!g.nodes[n]||seen.has(n)||i&&!g.near[p[i-1]].includes(n))throw Error('Invalid or overlapping strand');seen.add(n)}if(!allowStraight&&straight(g,p))throw Error('Initially straight strand')}
  return true;
}
export function options(g,paths,id,end,used=occupied(paths)){
  const p=paths[id];if(!p)return [];return g.near[end===0?p[0]:p.at(-1)].filter(n=>!used.has(n));
}
export function shifted(p,end,to){return end===0?[to,...p.slice(0,-1)]:[...p.slice(1),to]}
// Each move advances exactly one endpoint to a currently empty adjacent node.
// The opposite endpoint retracts. Only a complete single-ring arc dissolves.
export function move(g,paths,{id,end,to},{dissolve=true,used}={}){
  if((end!==0&&end!==1)||!options(g,paths,id,end,used).includes(to))return null;
  const p=paths[id],next=shifted(p,end,to),out=paths.slice(),clear=dissolve&&straight(g,next);
  out[id]=clear?null:next;
  return {paths:out,clear,arc:next,inverse:{id,end:1-end,to:end===0?p.at(-1):p[0]}};
}
export function replay(g,initial,moves){let paths=clone(initial),clears=0;for(const [i,m] of moves.entries()){const result=move(g,paths,m);if(!result)throw Error(`Illegal witness move ${i}`);paths=result.paths;clears+=Number(result.clear)}return {paths,clears,won:won(paths)}}
export function pathD(g,p){if(!p?.length)return '';const a=g.nodes[p[0]];let d=`M ${a.x} ${a.y}`;for(let i=1;i<p.length;i++){const a=g.nodes[p[i-1]],b=g.nodes[p[i]];if(a.r===b.r){const forward=(b.j-a.j+g.rings[a.r-1])%g.rings[a.r-1]===1;d+=` A ${a.r} ${a.r} 0 0 ${Number(forward)} ${b.x} ${b.y}`}else d+=` L ${b.x} ${b.y}`}return d}

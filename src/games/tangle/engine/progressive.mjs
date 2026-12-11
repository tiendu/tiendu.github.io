import {rng,pick} from './src/geometry.mjs';
import {graphModel} from './src/engine.mjs';
import {localMasks} from './src/observations.mjs';
const avg=a=>a.length?a.reduce((s,x)=>s+x,0)/a.length:0;
const pop=x=>{let n=0;while(x){x&=x-1n;n++;}return n;};
export function empty(){return {paths:[],deps:[],closure:[],depth:[],used:new Set(),ink:new Set(),free:[]};}
// New arrow must be free against old ink and itself. Old paths are immutable.
// Edges point from an arrow to its blockers; new dependencies only point to the new index.
export function insert(s,p,g){if(p.length<2||new Set(p).size!==p.length||p.some(v=>!g.nodes[v]||s.used.has(v))||p.slice(1).some((v,i)=>!g.near[p[i]].includes(v)))return null;
 const ray=g.ray(p),es=g.pathEdges(p),ink=new Set(es);if(ray.hits.some(e=>s.ink.has(e)||ink.has(e)))return null;
 const n=s.paths.length,bit=1n<<BigInt(n),deps=s.deps.map((ds,i)=>g.ray(s.paths[i]).hits.some(e=>ink.has(e))?[...ds,n]:ds);deps.push([]);
 const closure=s.closure.slice(),depth=s.depth.slice();closure.push(0n);depth.push(1);
 // Insertion order is reverse topological; descendants already updated.
 for(let i=n-1;i>=0;i--){let c=0n,d=1;for(const j of deps[i]){c|=(1n<<BigInt(j))|closure[j];d=Math.max(d,depth[j]+1);}closure[i]=c;depth[i]=d;}
 return {paths:[...s.paths,p.slice()],deps,closure,depth,used:new Set([...s.used,...p]),ink:new Set([...s.ink,...es]),free:deps.flatMap((d,i)=>d.length?[]:[i])};}
export function structural(s){const n=s.paths.length,counts=s.closure.map(pop);return {constraint:1-s.free.length/Math.max(1,n),dependency:avg(counts)/Math.max(1,n-1),depth:Math.max(0,...s.depth)/Math.max(1,n),unlock:avg(counts),free:s.free.length,occupancy:s.used.size,branchPotential:s.deps.filter(d=>d.length>1).length/Math.max(1,n)};}
export function fromPaths(paths,g){let s=empty();for(const p of paths){s=insert(s,p,g);if(!s)return null;}return s;}
// Cheap checkpoint features: sample legal trajectories; rank only using visible local ink,
// direction, radius and exit length. Referee determines rank cost, not policy scores.
export function proxy(b,g,seed=1,reps=2){const m=graphModel(b.deps),n=m.n,R=g.rings.length,local=localMasks(b,g,m),h=b.paths.map(p=>g.nodes[p.at(-1)]),exit=b.paths.map((p,i)=>{const q=g.ray(p),v=h[i].p[0]*q.d[0]+h[i].p[1]*q.d[1];return (-v+Math.sqrt(Math.max(0,v*v+R*R-h[i].ring**2)))/R;}),r=rng(seed),errors=[0,0,0,0];let steps=0,forced=0,far=0,blocked=0,imbalance=0,branches=0,contrast=0;
 for(let t=0;t<reps;t++){let mask=m.full;while(mask){const legal=m.valid(mask),ids=m.bits.flatMap((v,i)=>mask&v?[i]:[]);forced+=+(legal.length===1);const ranks=[i=>h[i].ring,i=>2*R*+(g.ray(b.paths[i]).kind==='out')+h[i].ring,i=>-exit[i],i=>-10*pop(local[i]&mask)-exit[i]*.1];for(let j=0;j<ranks.length;j++){const score=ranks[j],best=Math.max(...legal.map(score)),above=ids.filter(i=>score(i)>best+1e-9).length,tied=ids.filter(i=>Math.abs(score(i)-best)<1e-9).length,good=legal.filter(i=>Math.abs(score(i)-best)<1e-9).length;errors[j]+=above+(tied-good)/(good+1);}
 const good=new Set(legal);for(const i of ids)if(!good.has(i)){blocked++;far+=+(!(local[i]&mask));}if(legal.length>1){branches++;const u=legal.map(i=>m.valid(mask^m.bits[i]).length-legal.length+1);imbalance+=Math.max(...u)-Math.min(...u);const c=legal.map(i=>ids.filter(j=>m.closure[j]&m.bits[i]).length);contrast+=Math.max(...c)-Math.min(...c);}steps++;mask^=m.bits[pick(legal,r)];}}
 return {forced:forced/steps,dependency:avg(m.closure.map(pop))/Math.max(1,n-1),ambiguity:far/Math.max(1,blocked),rankMin:Math.min(...errors)/steps,rankMean:avg(errors)/steps,regretProxy:imbalance/Math.max(1,branches),closureContrast:contrast/Math.max(1,branches),branchRate:branches/steps};}

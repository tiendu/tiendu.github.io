// U4 is deterministic. Freeze this module once its seeds are published.
import * as v3 from './puzzle-v3.mjs';
import { turns, occupancy, blockers, solve } from './puzzle.mjs';
export { occupancy, canEscape, blockers, solve, PENALTY, TUTORIAL, isTutorial } from './puzzle-v3.mjs';
const N=12, AREA=N*N, ALPHABET='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const DIR=[[1,0],[0,1],[-1,0],[0,-1]];
const xy=i=>[i%N,Math.floor(i/N)];
const at=(x,y)=>x>=0&&y>=0&&x<N&&y<N?y*N+x:-1;
const neighbors=Array.from({length:AREA},(_,i)=>DIR.map(([dx,dy])=>at(i%N+dx,Math.floor(i/N)+dy)));
const heads=neighbors.flatMap((ns,i)=>DIR.flatMap((d,k)=>{
  const prev=ns[(k+2)%4];if(prev<0)return [];
  const ray=[];for(let j=ns[k];j>=0;j=neighbors[j][k])ray.push(j);
  return [{i,k,prev,ray}];
}));
function rngFor(s){let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return()=>{h=(h+0x6D2B79F5)|0;let t=Math.imul(h^h>>>15,h|1);t^=t+Math.imul(t^t>>>7,t|61);return ((t^t>>>14)>>>0)/4294967296;};}
export function normalizeSeed(raw){
  let s=String(raw??'').trim();if(s.length>2048)return null;
  if(/^https?:\/\//i.test(s)){try{s=new URL(s).searchParams.get('seed')||'';}catch{return null;}}
  s=s.trim().toUpperCase();
  if(/^U4-D\d{8}$/.test(s))return v3.normalizeSeed('U3'+s.slice(2))?s:null;
  if(/^(?:U4|4)-/.test(s)){const code=s.replace(/^(?:U4|4)-/,'').replace(/[- ]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1');return code.length===6&&[...code].every(c=>ALPHABET.includes(c))?`U4-${code}`:null;}
  return v3.normalizeSeed(s);
}
export const displaySeed=s=>s.startsWith('U4-')&&!s.startsWith('U4-D')?`4-${s.slice(3)}`:v3.displaySeed(s);
export const newSeed=()=>v3.newSeed().replace('U3-','U4-');
export const dailySeed=(date=new Date())=>v3.dailySeed(date).replace('U3-','U4-');
// Normalize rotations/reflections AND traversal reversal, so repeated shapes
// cannot hide behind changes to the arrow's orientation or head placement.
export function signature(cells){
  const steps=cells.slice(1).map(([x,y],i)=>DIR.findIndex(([dx,dy])=>dx===x-cells[i][0]&&dy===y-cells[i][1]));
  const variants=[];
  for(const seq of [steps,steps.slice().reverse()])for(const sign of [1,-1])variants.push(seq.map(d=>(4+sign*(d-seq[0]))%4).join(''));
  return variants.sort()[0];
}
function topology(arrows){
  const occ=occupancy(arrows,N),deps=arrows.map(a=>blockers(a,occ,N));
  const seen=new Set(),depths=[];
  function depth(i){if(depths[i])return depths[i];if(seen.has(i))return Infinity;seen.add(i);const d=1+Math.max(0,...deps[i].map(depth));seen.delete(i);return depths[i]=d;}
  const depthMax=Math.max(...arrows.map(a=>depth(a.id)));
  const remaining=new Set(arrows.map(a=>a.id)),branch=[];
  // Deterministic greedy profile. A proxy, not an exhaustive search of all orders.
  while(remaining.size){const free=[...remaining].filter(i=>deps[i].every(j=>!remaining.has(j)));branch.push(free.length);if(!free.length)break;remaining.delete(free[0]);}
  const layers=Array.from({length:Number.isFinite(depthMax)?depthMax:0},(_,i)=>depths.filter(d=>d===i+1).length);
  return {occ,deps,depth:depthMax,branch,width:Math.max(0,...layers),layers};
}
export function analyze(arrows){
  const {occ,deps,depth,branch,width,layers}=topology(arrows),count=arrows.length;
  let covered=0,holes=0,pockets=0,contacts=0;const adjacent=arrows.map(()=>new Set()),shapes=new Map(),directions=[0,0,0,0],lengths=Array(13).fill(0),curves=Array(8).fill(0);
  for(const a of arrows){const s=signature(a.cells);shapes.set(s,(shapes.get(s)||0)+1);directions[DIR.findIndex(d=>d[0]===a.direction[0]&&d[1]===a.direction[1])]++;lengths[a.cells.length]++;curves[turns(a.cells)]++;}
  for(let i=0;i<AREA;i++){
    const id=occ[i],ns=neighbors[i];if(id<0)continue;covered++;
    for(const j of ns){if(j>=0&&occ[j]>=0&&occ[j]!==id){adjacent[id].add(occ[j]);contacts++;}}
    // A cell nestled between two sides of another arrow (orthogonal or opposite).
    const foreign=ns.filter(j=>j>=0&&occ[j]>=0&&occ[j]!==id).map(j=>occ[j]);if(new Set(foreign).size<foreign.length)pockets++;
  }
  for(let y=0;y<N-1;y++)for(let x=0;x<N-1;x++)if([at(x,y),at(x+1,y),at(x,y+1),at(x+1,y+1)].every(i=>occ[i]<0))holes++;
  return {count,coverage:covered/AREA,avgTurns:arrows.reduce((s,a)=>s+turns(a.cells),0)/count,free:deps.filter(d=>!d.length).length,depth,width,layers,branch,meanBranch:branch.reduce((a,b)=>a+b,0)/count,blockers:deps.reduce((s,d)=>s+d.length,0)/count,interlock:adjacent.reduce((s,a)=>s+a.size,0)/count,contacts:contacts/2,pockets,holes,diversity:shapes.size/count,top3:[...shapes.values()].sort((a,b)=>b-a).slice(0,3).reduce((a,b)=>a+b,0)/count,directionSpread:Math.max(...directions)-Math.min(...directions),lengths,curves};
}
function candidate(rng){
  const occ=new Int16Array(AREA).fill(-1),arrows=[],shapes=new Map(),directions=[0,0,0,0];let used=0;
  while(true){
    const available=heads.filter(h=>occ[h.i]<0&&occ[h.prev]<0&&h.ray.every(i=>occ[i]<0));if(!available.length)break;
    const open=arrows.filter(a=>a.ray.length&&a.ray.every(i=>occ[i]<0));
    const weight=new Uint8Array(AREA);for(const a of open)for(const i of a.ray)weight[i]++;
    const phase=used<45?0:used<108?1:2;const target=phase===0?9:phase===1?5:3;
    let best=null,bestScore=-Infinity;
    for(let k=0;k<Math.min(32,available.length);k++){
      const j=k+Math.floor(rng()*(available.length-k));[available[k],available[j]]=[available[j],available[k]];
      const h=available[k],path=[h.i,h.prev],forbidden=new Set([...path,...h.ray]);
      const desired=Math.max(2,Math.min(12,target+Math.floor(rng()*7)-3));let bends=0,dir=(h.k+2)%4;
      while(path.length<desired){const last=path.at(-1);let next=-1,nd=-1,bs=-Infinity;
        for(let d=0;d<4;d++){const i=neighbors[last][d];if(i<0||occ[i]>=0||forbidden.has(i)||bends+(d!==dir)>7)continue;
          let touch=0,free=0;for(const n of neighbors[i]){if(n<0)continue;if(occ[n]>=0)touch++;else if(!forbidden.has(n))free++;}
          const s=rng()*2.5+(d!==dir?.6:0)+touch*.35+weight[i]*.6+(path.length<desired-1&&free===0?-1.5:0);
          if(s>bs){bs=s;next=i;nd=d;}}
        if(next<0)break;bends+=nd!==dir;dir=nd;path.push(next);forbidden.add(next);
      }
      const cells=path.slice().reverse().map(xy),sig=signature(cells),set=new Set(path),distinct=new Set();let pockets=0,isolated=0;
      for(const i of path){const a=neighbors[i].filter(j=>j>=0&&occ[j]>=0).map(j=>occ[j]);for(const id of a)distinct.add(id);if(a.length>new Set(a).size)pockets++;
        for(const j of neighbors[i])if(j>=0&&occ[j]<0&&!set.has(j)&&neighbors[j].every(q=>q<0||occ[q]>=0||set.has(q)))isolated++;
      }
      const blocked=open.filter(a=>a.ray.some(i=>set.has(i))).length;
      const score=-Math.abs(path.length-target)*.75+bends*.45+distinct.size*.5+pockets*.7+blocked*3.8+Math.min(h.ray.length,8)*.46-directions[h.k]*.18-(shapes.get(sig)||0)*(path.length>3?2.8:.3)-isolated*1.6+rng()*2;
      if(score>bestScore){bestScore=score;best={h,path,sig,cells};}
    }
    const {h,path,sig,cells}=best,id=arrows.length;arrows.push({id,cells,direction:DIR[h.k],ray:h.ray});for(const i of path)occ[i]=id;used+=path.length;directions[h.k]++;shapes.set(sig,(shapes.get(sig)||0)+1);
  }
  // Fill leftover holes by growing tails. Never add a cell to a later arrow's
  // escape ray: the reverse-placement proof must still hold.
  for(let round=0;round<4;round++){
    let changed=false;
    for(const a of arrows){if(a.cells.length>=12)continue;const [x,y]=a.cells[0],i=at(x,y),opts=neighbors[i].filter(j=>j>=0&&occ[j]<0&&!a.ray.includes(j)&&!arrows.slice(a.id+1).some(b=>b.ray.includes(j))&&turns([xy(j),...a.cells])<=7);
      if(opts.length){const j=opts[Math.floor(rng()*opts.length)];a.cells.unshift(xy(j));occ[j]=a.id;changed=true;}}
    if(!changed)break;
  }
  const result=arrows.map(({ray,...a})=>a);
  // Reorient some outward arrows after packing, but only if the new dependency
  // graph remains acyclic. This increases actual blocking, not just visual density.
  let graph=result.map(a=>blockers(a,occ,N));
  const order=result.map(a=>a.id).sort((a,b)=>graph[a].length-graph[b].length||a-b);
  for(const id of order){
    const a=result[id],cells=a.cells.slice().reverse(),direction=cells.at(-1).map((v,j)=>v-cells.at(-2)[j]),flipped={id,cells,direction};
    const deps=blockers(flipped,occ,N);if(deps.includes(id)||deps.length<=graph[id].length)continue;
    const visited=new Set();function reaches(i){if(i===id)return true;if(visited.has(i))return false;visited.add(i);return graph[i].some(reaches);}
    if(deps.some(reaches))continue;
    const old=graph[id];graph[id]=deps;
    const memo=new Map();function depth(i){if(!memo.has(i))memo.set(i,1+Math.max(0,...graph[i].map(depth)));return memo.get(i);}
    if(Math.max(...result.map(a=>depth(a.id)))>11){graph[id]=old;continue;}
    result[id]=flipped;
  }
  return result;
}
export function accepted(m){return m.coverage>=.94&&m.count>=22&&m.count<=28&&m.avgTurns>=2.5&&m.avgTurns<=3.5&&m.free/m.count>=.12&&m.free/m.count<=.22&&m.depth>=6&&m.depth<=10&&m.holes===0;}
function quality(m){return 65*m.coverage-1.6*Math.abs(m.count-25)-4*Math.abs(m.avgTurns-3)-55*Math.abs(m.free/m.count-.19)-1.6*Math.abs(m.depth-8)+m.interlock*.8+m.pockets*.10+m.diversity*4-m.holes*4-m.directionSpread*.3;}
export function buildPuzzle(raw){const seed=normalizeSeed(raw);if(!seed)throw new Error('Invalid puzzle seed');if(!seed.startsWith('U4-'))return v3.buildPuzzle(seed);
  const rng=rngFor(seed);let best,bestScore=-Infinity;
  for(let i=0;i<12;i++){const arrows=candidate(rng),metrics=analyze(arrows),score=quality(metrics),p={seed,size:N,arrows,metrics};if(score>bestScore){best=p;bestScore=score;}if(accepted(metrics))return p;}
  return best;
}

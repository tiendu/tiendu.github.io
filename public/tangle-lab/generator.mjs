import {LEVELS,lattice,straight,occupied,options,shifted,move,replay,validate} from './engine.mjs';
export const SETTINGS={easy:{fill:.60,len:[4,8],scramble:6,mix:1},medium:{fill:.70,len:[5,12],scramble:12,mix:3},hard:{fill:.75,len:[8,20],scramble:20,mix:8},evil:{fill:.78,len:[12,27],scramble:28,mix:12}};
export function rng(seed){let a=seed>>>0;return ()=>{a=(a+0x6D2B79F5)>>>0;let t=Math.imul(a^(a>>>15),1|a);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296}}
const pick=(a,r)=>a[Math.floor(r()*a.length)];
function span(g,p){const r=p.map(n=>g.nodes[n].r);return Math.max(...r)-Math.min(...r)}
function scrambleMove(g,paths,ids,r,last,used){const choices=[];
  for(const id of ids){const p=paths[id];if(!p)continue;for(const end of [0,1])for(const to of options(g,paths,id,end,used)){
    const next=shifted(p,end,to);if(straight(g,next))continue;
    if(last&&last.id===id&&last.end===end&&last.to===to)continue;
    // Favor longer cross-ring spans, proximity to other strands, and non-repetitive movement.
    const own=new Set(p);let contact=0;for(const n of g.near[to])if(used.has(n)&&!own.has(n))contact++;
    const score=1.4*span(g,next)+.6*contact+2.8*r();choices.push({id,end,to,score});
  }}return choices.sort((a,b)=>b.score-a.score)[0];
}
export function construct(level,seed){const g=lattice(LEVELS[level]),base=SETTINGS[level],r=rng(seed),s={...base,fill:base.fill+(r()-.5)*.10,scramble:Math.round(base.scramble*(.8+.5*r())),mix:Math.round(base.mix*(.7+.7*r()))},paths=[],reverse=[];let last=null;
  function apply(m){const x=move(g,paths,m,{dissolve:false});if(!x)throw Error('Bad reverse move');paths[m.id]=x.paths[m.id];reverse.push(x.inverse);last=x.inverse}
  while(occupied(paths).size<g.nodes.length*s.fill){const used=occupied(paths),arcs=[];const requested=s.len[0]+Math.floor(r()*(s.len[1]-s.len[0]+1));
    for(let len=requested;len>=s.len[0]&&!arcs.length;len--)for(const l of g.levels){if(l.length<len)continue;for(let j=0;j<l.length;j++){const p=Array.from({length:len},(_,k)=>l[(j+k)%l.length]);if(p.some(n=>used.has(n)))continue;const own=new Set(p);const exits=[p[0],p.at(-1)].flatMap(n=>g.near[n].filter(v=>g.nodes[v].r!==g.nodes[n].r&&!used.has(v)&&!own.has(v)));if(exits.length)arcs.push(p)}}
    if(!arcs.length)break;const p=pick(arcs,r);const id=paths.length;paths.push(r()<.5?p:p.slice().reverse());let m=scrambleMove(g,paths,[id],r,null,occupied(paths));if(!m){paths.pop();break}apply(m);
    for(let j=1;j<s.scramble;j++){m=scrambleMove(g,paths,[id],r,last,occupied(paths));if(!m)break;apply(m)}
    // Mix existing strands as well; reverse replay then requires coordination, not just LIFO removal.
    for(let j=0;j<s.mix;j++){const ids=paths.map((_,i)=>i);m=scrambleMove(g,paths,ids,r,last,occupied(paths));if(!m)break;apply(m)}
  }
  for(let j=0;j<s.mix*4;j++){const m=scrambleMove(g,paths,paths.map((_,i)=>i),r,last,occupied(paths));if(!m)break;apply(m)}
  validate(g,paths);const witness=reverse.reverse();const proof=replay(g,paths,witness);if(!paths.length||!proof.won)throw Error('Incomplete reverse certificate');return {level,seed,paths,witness:compactWitness(g,paths,witness)};
}
// Erase exact global-state loops without altering dissolve order.
export function compactWitness(g,initial,moves){let p=initial,kept=[],keys=new Map([[JSON.stringify(p),0]]);for(const m of moves){const x=move(g,p,m);if(!x)throw Error('Illegal certificate');p=x.paths;const k=JSON.stringify(p);if(keys.has(k)){const n=keys.get(k);kept.length=n;for(const [key,i] of keys)if(i>n)keys.delete(key)}else{kept.push(m);keys.set(k,kept.length)}}return kept}
// A necessary condition for solo clearing: a contiguous ring interval large enough.
export function ringFits(g,fixed,len){return g.levels.some(l=>{if(l.length<len)return false;let run=0;for(let i=0;i<l.length*2;i++){run=fixed.has(l[i%l.length])?0:run+1;if(run>=len)return true}return false})}
export function solo(g,paths,id,budget=2500){const p=paths[id];if(!p)return {status:'absent',visited:0};const fixed=occupied(paths.filter((_,i)=>i!==id));if(!ringFits(g,fixed,p.length))return {status:'blocked',visited:0,reason:'ring-capacity'};
  const key=p=>p[0]<p.at(-1)?p.join(','):p.slice().reverse().join(',');
  const q=[{p,depth:0}],seen=new Set([key(p)]);let h=0;
  while(h<q.length&&h<budget){const {p,depth}=q[h++];for(const end of [0,1])for(const to of g.near[end===0?p[0]:p.at(-1)]){if(fixed.has(to)||p.includes(to))continue;const next=shifted(p,end,to);if(straight(g,next))return {status:'clear',depth:depth+1,visited:h};const k=key(next);if(!seen.has(k)){seen.add(k);q.push({p:next,depth:depth+1})}}}
  return {status:h===q.length?'blocked':'unknown',visited:h};
}
// Any surviving initial nodes in a final arc form a contiguous same-ring run.
export function clearLowerBound(g,p){let run=0,best=0,last=-1;for(const n of p){const r=g.nodes[n].r;run=r===last?run+1:1;best=Math.max(best,run);last=r}return p.length-best}
export function profile(board,budget=900,cascadeBudget=Math.min(budget,600)){const g=lattice(LEVELS[board.level]),p=board.paths,soloResults=p.map((_,i)=>solo(g,p,i,budget)),soloClear=soloResults.filter(x=>x.status==='clear').length,blocked=soloResults.filter(x=>x.status==='blocked').length,unknown=soloResults.filter(x=>x.status==='unknown').length;
  let paths=p,firstClear=-1,switches=0,last=-1,openingIds=new Set();for(const [i,m] of board.witness.entries()){if(last!==-1&&last!==m.id)switches++;last=m.id;if(firstClear<0)openingIds.add(m.id);const x=move(g,paths,m);if(!x)throw Error('Invalid profile witness');paths=x.paths;if(x.clear&&firstClear<0)firstClear=i+1}
  let rest=p.slice(),cascade=0,cascadeUnknown=0;while(true){let id=-1;cascadeUnknown=0;for(let i=0;i<rest.length;i++)if(rest[i]){const x=solo(g,rest,i,cascadeBudget);if(x.status==='clear'){id=i;break}if(x.status==='unknown')cascadeUnknown++}if(id<0)break;rest[id]=null;cascade++}
  const fill=occupied(p).size/g.nodes.length,avgSpan=p.reduce((a,x)=>a+span(g,x),0)/p.length;
  const owner=new Map();p.forEach((s,i)=>s.forEach(n=>owner.set(n,i)));const adj=p.map(()=>new Set());for(const [n,i] of owner)for(const v of g.near[n])if(owner.has(v)&&owner.get(v)!==i)adj[i].add(owner.get(v));let reached=new Set([0]),queue=[0];for(const i of queue)for(const j of adj[i])if(!reached.has(j)){reached.add(j);queue.push(j)}
  return {strands:p.length,fill,soloClear,blocked,unknown,firstClear,openingStrands:openingIds.size,switches,cascade,cascadeUnknown,avgSpan,meanContacts:adj.reduce((s,x)=>s+x.size,0)/p.length,connected:reached.size===p.length,quickClear:soloResults.filter(x=>x.status==='clear'&&x.depth<=3).length,minClearLowerBound:Math.min(...p.map(x=>clearLowerBound(g,x))),soloResults};
}
export function rank(board,p){const n=p.strands||1,hardness=p.blocked/n,clear=p.soloClear/n,cascade=p.cascade/n;const target=SETTINGS[board.level].fill;let score=4-Math.abs(target-p.fill)*8+Math.min(p.avgSpan,4)*.7+Math.min(p.meanContacts,6)*.3+(p.connected?1:0);if(board.level==='easy')return score+4*clear+3*cascade-2*p.unknown/n;
  const factor=board.level==='medium'?.55:board.level==='hard'?1:1.4;return score+factor*(12*hardness-7*clear-8*cascade-3*p.unknown/n-4*p.quickClear/n+Math.min(p.minClearLowerBound,6)*.6+(p.cascade<n&&p.cascadeUnknown===0?3:0));}
// Distance ignores endpoint/strand order and all common lattice rotations/reflections.
export function layoutSignatures(g,paths){const transforms=[];for(const sign of [1,-1])for(let k=0;k<g.rings[0];k++){const map=g.nodes.map(n=>{const l=g.levels[n.r-1],j=(sign*n.j+k*l.length/g.rings[0]+l.length)%l.length;return l[j]});const edges=[];for(const p of paths)for(let i=1;i<p.length;i++){const a=map[p[i-1]],b=map[p[i]];edges.push(Math.min(a,b)*g.nodes.length+Math.max(a,b))}edges.sort((a,b)=>a-b);transforms.push(edges)}return transforms}
export function layoutDistance(a,b){let min=1;for(const x of a){let i=0,j=0,common=0;while(i<x.length&&j<b.length){if(x[i]===b[j]){i++;j++;common++}else if(x[i]<b[j])i++;else j++}min=Math.min(min,1-common/(x.length+b.length-common||1))}return min}
export function admissible(level,p){const n=p.strands;if(n<4||p.fill<.48||p.fill>.86||!p.connected)return false;const c=p.cascade/n,b=p.blocked/n,q=p.quickClear/n;return level==='easy'?c>=.75:level==='medium'?c<=1&&b>=.12:level==='hard'?c<=.65&&b>=.30&&q<=.30:c<=.40&&b>=.35&&q<=.20;}

// Conservative certificate: remove even unknown strands as if freely clearable.
// If a nonempty core remains, no ordering of solo-only clears can solve it.
// Each removal only increases available space; blocked results must be proofs.
export function coordinationCore(g,initial,budget=0){
  const paths=initial.slice();let optimisticRemoved=0,unknownRemoved=0;
  while(true){let remove=-1,unknown=false;for(let i=0;i<paths.length;i++)if(paths[i]){
    const x=solo(g,paths,i,budget);if(x.status!=='blocked'){remove=i;unknown=x.status==='unknown';break}
  }if(remove<0)break;paths[remove]=null;optimisticRemoved++;unknownRemoved+=Number(unknown)}
  return {remaining:paths.flatMap((p,i)=>p?[i]:[]),optimisticRemoved,unknownRemoved};
}

// v3 keeps the v2 seed constructor stable. Additional reversible moves improve
// the conservative ring-capacity core, not merely a bounded solver's failure.
export function tighten(level,seed){
  const b=construct(level,seed),g=lattice(LEVELS[level]),r=rng(seed^0x9e3779b9),paths=b.paths.slice(),inverse=[];let last=null;
  const score=p=>{let blocked=0,pressure=0;for(let i=0;i<p.length;i++){
    const fixed=occupied(p.filter((_,j)=>i!==j)),len=p[i].length;let fits=0;
    for(const l of g.levels){if(l.length<len)continue;let run=0;for(let j=0;j<l.length*2;j++){run=fixed.has(l[j%l.length])?0:run+1;if(run>=len&&j-run+1<l.length)fits++}}
    if(!fits)blocked++;pressure+=1/(1+fits);
  }return blocked*3+pressure;};
  let best=paths.slice(),bestInv=[],bestScore=score(paths),current=bestScore;
  for(let i=0;i<140;i++){
    const used=occupied(paths),moves=[];for(let id=0;id<paths.length;id++)for(const end of [0,1])for(const to of options(g,paths,id,end,used)){
      if(last&&last.id===id&&last.end===end&&last.to===to)continue;
      if(!straight(g,shifted(paths[id],end,to)))moves.push({id,end,to});
    }
    if(!moves.length)break;
    const m=pick(moves,r),x=move(g,paths,m,{dissolve:false}),v=score(x.paths),temp=.5+1.2*(1-i/140);
    if(v<current&&r()>Math.exp((v-current)/temp))continue;
    paths[m.id]=x.arc;inverse.push(x.inverse);last=x.inverse;current=v;
    if(v>bestScore){bestScore=v;best=paths.slice();bestInv=inverse.slice();}
    if(bestScore>2&&coordinationCore(g,best,0).remaining.length>=Math.max(2,Math.ceil(best.length*.45)))break;
  }
  const witness=compactWitness(g,best,[...bestInv.reverse(),...b.witness]);
  if(!replay(g,best,witness).won)throw Error('Invalid tightened certificate');
  return {level,seed,version:3,paths:best,witness};
}

// For a fresh Hard/Evil board, every strand must need another strand to move.
// This check uses only a necessary geometric condition, so timeouts cannot pass.
export function strictOpening(g,board){
  if(board.level!=='hard'&&board.level!=='evil')return true;
  const n=board.paths.length,depth=board.level==='evil'?3:2;
  return coordinationCore(g,board.paths,0).remaining.length===n&&Math.min(...board.paths.map(p=>clearLowerBound(g,p)))>=depth;
}

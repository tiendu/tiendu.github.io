// Shared constructive proposal for nine-ring Evil. Local witnesses are hints;
// a composition is never published unless the full game passes every live gate.
import {geometryFor} from '../engine/geometry.mjs';
import {createSearchCache,solve} from '../engine/engine.mjs';
import {admission,verifyAdmitted} from './live-quality.mjs';
import {canonicalKey,rng} from './factory.mjs';
import {edges,minimumLayoutDistance,MIN_LAYOUT_DISTANCE} from './diversity.mjs';
const pick=(a,random)=>a[Math.floor(random()*a.length)];
export function composeEvilProposal(g,core,shell,random){
 if(g.rings.length!==9||core?.d!=='hard'||shell?.d!=='evil'||!Array.isArray(core.moves)||!Array.isArray(shell.moves))return null;
 const rot=Math.floor(random()*8),sign=random()<.5?-1:1;
 const transform=p=>p.map(n=>{const ring=g.levels[g.nodes[n].ring-1],j=ring.indexOf(n);return ring[((sign*j+rot*ring.length/g.rings[0])%ring.length+ring.length)%ring.length];});
 const outer=shell.paths.map((p,i)=>({p,i})).filter(({p})=>p.every(n=>g.nodes[n].ring>=8));
 if(!outer.length||core.paths.some(p=>p.some(n=>g.nodes[n].ring>7)))return null;
 const paths=[...core.paths.map(p=>p.slice()),...outer.map(({p})=>transform(p))];
 const shellIds=new Map(outer.map(({i},k)=>[i,k+core.paths.length]));
 const hintA=core.moves.map(x=>x.id),hintB=shell.moves.filter(x=>shellIds.has(x.id)).map(x=>shellIds.get(x.id));
 const used=new Set(paths.flat());let bridges=0;
 // Extend tails across a vacant edge at the seam. Retain head direction and
 // strand indices for the inherited witness. Neither guarantees a solution.
 for(let pass=0;pass<3;pass++){
  const choices=paths.flatMap((p,i)=>g.near[p[0]].filter(n=>!used.has(n)&&Math.min(g.nodes[n].ring,g.nodes[p[0]].ring)===7&&Math.max(g.nodes[n].ring,g.nodes[p[0]].ring)===8).map(n=>({i,n})));
  if(!choices.length)break;const {i,n}=pick(choices,random);paths[i].unshift(n);used.add(n);bridges++;if(random()<.4)break;
 }
 if(!bridges)return null;
 for(let k=0;k<Math.floor(random()*5);k++){
  const p=pick(paths,random);
  if(p.length>3&&random()<.5&&p.slice(1).some(n=>g.nodes[n].ring!==g.nodes[p[1]].ring)){used.delete(p.shift());}
  else{const ns=g.near[p[0]].filter(n=>!used.has(n));if(ns.length){const n=pick(ns,random);p.unshift(n);used.add(n);}}
 }
 // Tail edits might remove a bridge; report the actual final geometry.
 bridges=paths.filter(p=>p.some(n=>g.nodes[n].ring<=7)&&p.some(n=>g.nodes[n].ring>=8)).length;
 if(!bridges)return null;
 return {paths,hintA,hintB,parents:[core.id,shell.id],bridges};
}
export function repairComposition(game,a,b,random,budget,shouldStop=()=>false){
 let state=game.initial,moves=[];
 const tryId=id=>{if(!Number.isInteger(id)||state[id]===undefined||state[id]<0)return;const m=game.tap(state,id);if(m.state!==state){state=m.state;moves.push({id,kind:m.kind});}};
 for(let k=0;k<6&&!game.solved(state);k++){
  const count=moves.length;let ia=0,ib=0;
  while(ia<a.length||ib<b.length){if(shouldStop())return null;const useA=ib===b.length||ia<a.length&&random()<.5;tryId(useA?a[ia++]:b[ib++]);if(game.solved(state))return moves;}
  if(count===moves.length)break;
 }
 if(shouldStop())return null;if(game.solved(state))return moves;
 // DFS is bounded independently of wall-clock deadlines; check before/after.
 const r=solve(game,{start:state,budget:Math.max(1,Math.floor(budget/3))});if(shouldStop())return null;if(r.status==='solved')return [...moves,...r.moves];
 const s=solve(game,{budget});return !shouldStop()&&s.status==='solved'?s.moves:null;
}
// Productive parent IDs are search priors, not exemptions from the gate. All
// catalogue Evil layouts plus known portable puzzles are novelty references.
export function generateEvilComposition(parents,{seed=1,attempts=300,budget=90,known=[],knownPaths=[],coreIds=[],shellIds=[],shouldStop=()=>false}={}){
 if(shouldStop())return null;
 const g=geometryFor('evil'),random=rng(seed),cache=createSearchCache(g),seen=new Set(known);
 const cores=parents.filter(b=>b.d==='hard'&&Array.isArray(b.moves)&&(!coreIds.length||coreIds.includes(b.id))),shells=parents.filter(b=>b.d==='evil'&&Array.isArray(b.moves)&&(!shellIds.length||shellIds.includes(b.id)));
 if(!cores.length||!shells.length)return null;
 const refs=[...parents.filter(b=>b.d==='evil').map(b=>b.paths),...knownPaths].map(edges);
 for(let i=0;i<attempts&&!shouldStop();i++){
  const c=composeEvilProposal(g,pick(cores,random),pick(shells,random),random);if(!c)continue;
  const key=canonicalKey(g,c.paths);if(seen.has(key))continue;seen.add(key);
  const distance=minimumLayoutDistance(g,c.paths,refs);if(distance<MIN_LAYOUT_DISTANCE-1e-9||shouldStop())continue;
  const a=admission('evil',c.paths,{cache});if(!a||shouldStop())continue;
  const moves=repairComposition(a.game,c.hintA,c.hintB,random,budget,shouldStop);if(!moves||moves.length<25||moves.length>512||shouldStop())continue;
  const metrics=verifyAdmitted(a,moves,{shouldStop});if(!metrics||shouldStop())continue;
  return {d:'evil',paths:c.paths,moves,metrics,key,distance,strategy:'composition',parents:c.parents};
 }
 return null;
}

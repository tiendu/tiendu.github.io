import {createEngine} from './src/engine.mjs';
import {rng} from './src/geometry.mjs';
import {plan,topologyCapacity,mutateReservations} from './planning.mjs';
import {carveOpening} from './opening-v23.mjs';
import {proxy} from './progressive.mjs';
import {relocate} from './density.mjs';
import {evaluate,merit,signature,transforms} from './src/elite.mjs';
import {fairness} from './src/gameplay.mjs';
import {GATE} from './constraints.mjs';
import {profile,objective,evaluateLineage} from './lineage.mjs';
// Research founder path from v0.40, with bounded search and explicit failure.
export function generate(seed,{budget=400}={}) {
 const {g}=createEngine('evil',{sparse:true}),r=rng(seed),p=g.peelPartition(g.hamilton(r),42,r);
 if(!p)return null;
 const score=c=>c.bestHidden*5+c.best*.1-2*c.forcedFree-3*c.unorientable;
 let best=null;
 for(let i=0;i<42;i++)for(const rev of [false,true]){
  const q=carveOpening(p,g,[],i,rev,.9);if(!q)continue;
  const c=topologyCapacity(q.paths,g);if(!best||score(c)>score(best.c))best={p:q.paths,c};
 }
 if(!best)return null;
 let cur=best,chosen=null;
 for(let k=0;k<=budget;k++){
  const q=k===0?cur.p:r()<.7?g.mutate(cur.p,r):relocate(cur.p,g,{weights:Array(24).fill(0)},r);
  if(!q)continue;try{g.validatePaths(q,42);}catch{continue;}
  const c=topologyCapacity(q,g),x={p:q,c};
  if(score(c)>score(best.c))best=x;
  if(score(c)>=score(cur.c)-r()*4)cur=x;
  if(k%40===0)cur=best;
  if(c.bestHidden!==42)continue;
  const s=plan(q,g,r,{unique:true,hidden:true});if(!s)continue;
  const v=proxy(s,g,440811,1).rankMin;
  if(!chosen||v>chosen.v)chosen={paths:s.paths,v};
 }
 return chosen?.paths??null;
}
// One objective, one operator, immutable prefix, cached checkpoint evaluations.
export function refine(paths,seed,{budget=40}={}) {
 const e=createEngine('evil',{sparse:true}),g=e.g,r=rng(seed),ts=transforms(g),cache=new Map();
 const measure=(p,s,n)=>evaluate(e.assess(p),g,n,s);
 const score=p=>{const m=evaluateLineage(p,measure,cache,441337,3),f=fairness(e.assess(p),g),last=m.at(-1),q=merit(last,GATE)-.06*Math.max(0,f.grazingHits+f.grazingMisses-2)-.5*Math.max(0,12-last.unlock)/12-.4*Math.max(0,last.trivial-.85);return objective(profile(m),q,'family');};
 let best=paths,value=score(paths),seen=new Set([signature(paths,ts)]),valid=0;
 for(let t=0;t<budget;t++){
  const lock=[6,12,18,28][Math.floor(r()*4)],q=mutateReservations(best,g,r,lock);if(!q)continue;
  const s=plan(q,g,r,{unique:true,hidden:true,core:best.slice(0,lock)});if(!s)continue;
  const key=signature(s.paths,ts);if(seen.has(key))continue;seen.add(key);valid++;
  const v=score(s.paths);if(v>value){best=s.paths;value=v;}
 }
 return {paths:best,score:value,valid,proposals:budget,cachedCheckpoints:cache.size};
}

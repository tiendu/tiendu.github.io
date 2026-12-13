// Offline strategic quality, independent of browser code and the witness solver.
import {createGame, replayState} from '../engine/engine.mjs';
import {rng, canonicalKey, certifyCandidate, propose} from './factory.mjs';
export const legalMoves=(game,state)=>state.flatMap((k,id)=>{
 if(k<0)return [];const m=game.tap(state,id);return m.state===state?[]:[m];
});
// One action DAG, bounded exploration of alternative winning terminal states.
// A positive result comes with two replayable witnesses, not a heuristic.
export function strategicProfile(game,witness,{budget=160}={}){
 if(!Number.isSafeInteger(budget)||budget<1)throw Error('Invalid strategic budget');
 const baseline=replayState(game,witness);if(!game.solved(baseline))throw Error('Invalid winning witness');
 const ids=game.models.flatMap((m,id)=>m.angular&&!m.isCircular(0)?[id]:[]);
 const goal=new Map(),initial=game.initial,seen=new Set();let visited=0,expanded=0,terminals=0;
 const stack=[{state:initial,moves:[]}];
 // Alternative search prefers terminal states unlike the supplied witness.
 const contrast=s=>ids.reduce((n,id)=>n+Number((baseline[id]<0)!==(s[id]<0)),0);
 while(stack.length&&visited<budget&&goal.size<ids.length){
  const {state,moves}=stack.pop(),key=game.key(state);if(seen.has(key))continue;seen.add(key);visited++;
  if(game.solved(state)){
   terminals++;
   for(const id of ids)if(!goal.has(id)&&(state[id]<0)!==(baseline[id]<0))goal.set(id,{id,baseline:baseline[id]<0?'removed':'retained',alternative:state[id]<0?'removed':'retained',moves});
   continue;
  }
  expanded++;
  const choices=legalMoves(game,state).filter(m=>!seen.has(game.key(m.state))).map(m=>({m,c:contrast(m.state),t:game.metrics(m.state).tangled,r:game.metrics(m.state).radial}));
  choices.sort((a,b)=>a.c-b.c||b.t-a.t||b.r-a.r||b.m.id-a.m.id);
  for(const {m} of choices)stack.push({state:m.state,moves:[...moves,{id:m.id,kind:m.kind}]});
 }
 // Ignore already-seen pending duplicates when distinguishing a complete search.
 const complete=!stack.some(x=>!seen.has(game.key(x.state)));
 return {eligible:ids.length,initialTangled:game.metrics(initial).tangled,initialRatio:game.metrics(initial).tangled/game.models.length,visited,expanded,terminals,status:complete?'exhausted':goal.size===ids.length?'covered':'budget',flexible:[...goal.values()].sort((a,b)=>a.id-b.id)};
}
// Coverage-preserving rewiring: orient two paths to meet at adjacent ends,
// concatenate, then split at a different point. May create radial bends at
// existing occupied nodes without requiring vacancies or adding strands.
export function rewire(g,paths,random){
 const pairs=[];
 for(let i=0;i<paths.length;i++)for(let j=i+1;j<paths.length;j++)for(const ar of [false,true])for(const br of [false,true]){
  const a=paths[i],b=paths[j],tail=ar?a[0]:a.at(-1),head=br?b.at(-1):b[0];
  if(g.edge(tail,head)!==undefined)pairs.push({i,j,ar,br});
 }
 if(!pairs.length)return null;
 const {i,j,ar,br}=pairs[Math.floor(random()*pairs.length)],a=paths[i].slice(),b=paths[j].slice();if(ar)a.reverse();if(br)b.reverse();
 const joined=a.concat(b),splits=Array.from({length:joined.length-3},(_,k)=>k+2).filter(k=>k!==a.length);
 if(!splits.length)return null;
 const split=splits[Math.floor(random()*splits.length)],p=paths.map(x=>x.slice());p[i]=joined.slice(0,split);p[j]=joined.slice(split);if(random()<.5)p[i].reverse();if(random()<.5)p[j].reverse();return p;
}
const score=c=>100*c.initial.tangled/c.paths.length+-50*c.freeEscapes/c.paths.length-80*Math.max(0,.70-c.occupancy,c.occupancy-.90)+2*Math.min(c.straightened,8)+Number(c.clearOnly==='exhausted')*5;
export function buildStrategic(g,seeds,{seed=42,attempts=120,budget=90,clearBudget=160,beam=6,familyCap=2}={}){
 if(!Number.isSafeInteger(attempts)||attempts<0||!Number.isSafeInteger(beam)||beam<1||!Number.isSafeInteger(familyCap)||familyCap<1)throw Error('Invalid strategic factory limits');
 const random=rng(seed),pool=[],seen=new Set(),newKeys=new Set();let evaluated=0,accepted=0;
 function offer(paths,witness=null,fresh=false,family=null){const key=canonicalKey(g,paths);if(seen.has(key))return;seen.add(key);evaluated++;
  const c=certifyCandidate(g,paths,{budget,clearBudget,witness});if(!c||!c.straightened||!c.terminal.remaining||c.initial.tangled<2)return;
  accepted++;if(fresh)newKeys.add(key);pool.push({...c,key,family:family??key});pool.sort((a,b)=>score(b)-score(a)||a.key.localeCompare(b.key));
  const counts=new Map();for(let i=0;i<pool.length;){const f=pool[i].family,n=counts.get(f)??0;if(n>=familyCap){pool.splice(i,1);continue;}counts.set(f,n+1);i++;}if(pool.length>beam)pool.length=beam;
 }
 for(const s of seeds)offer(s.paths,s.moves);
 for(let i=0;i<attempts&&pool.length;i++){
  const base=pool[Math.floor(random()*pool.length)],p=random()<.8?rewire(g,base.paths,random):propose(g,base.paths,random);if(!p)continue;
  // Allow space to open up; keep arrow counts near the parent via rewire.
  if(new Set(p.flat()).size/g.nodes.length<Math.min(.70,base.occupancy-.025))continue;offer(p,base.moves,true,base.family);
 }
 return {seed,attempts,evaluated,accepted,candidates:pool.filter(c=>newKeys.has(c.key)).map(({key,family,...c})=>c)};
}

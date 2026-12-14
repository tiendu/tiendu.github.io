// Offline strategic quality, independent of browser code and the witness solver.
import {createGame, replayState, solve} from '../engine/engine.mjs';
import {rng, canonicalKey, certifyCandidate, propose} from './factory.mjs';
export const legalMoves=(game,state)=>state.flatMap((k,id)=>{
 if(k<0)return [];const m=game.tap(state,id);return m.state===state?[]:[m];
});
// Compare winning first moves instead of retained terminal strands (all
// strands now disappear). Search budget exhaustion is reported separately.
export function strategicProfile(game,witness,{budget=160}={}){
 if(!Number.isSafeInteger(budget)||budget<1)throw Error('Invalid strategic budget');
 if(!replayState(game,witness).every(k=>k===-1)||!witness.length)throw Error('Invalid winning witness');
 const choices=legalMoves(game,game.initial),flexible=[],baseline=witness[0].id;let visited=0,expanded=0,terminals=0,unknown=0,exhausted=0;
 for(const m of choices){if(m.id===baseline)continue;if(visited>=budget){unknown++;continue;}
  const r=solve(game,{start:m.state,budget:budget-visited});visited+=r.visited;expanded++;
  if(r.status==='solved'){terminals++;flexible.push({id:m.id,baseline,alternative:m.id,moves:[{id:m.id,kind:m.kind},...r.moves]});}
  else if(r.status==='budget')unknown++;else exhausted++;
 }
 return {eligible:choices.length,initialTangled:game.metrics(game.initial).tangled,initialRatio:game.metrics(game.initial).tangled/game.models.length,visited,expanded,terminals,unknown,exhausted,status:unknown?'budget':'exhausted',flexible};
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
const score=c=>100*c.initial.tangled/c.paths.length+-50*c.freeClears/c.paths.length-80*Math.max(0,.65-c.occupancy,c.occupancy-.90)+2*Math.min(c.straightened,8)+Number(c.clearOnly==='exhausted')*5;
export function buildStrategic(g,seeds,{seed=42,attempts=120,budget=90,clearBudget=160,beam=6,familyCap=2}={}){
 if(!Number.isSafeInteger(attempts)||attempts<0||!Number.isSafeInteger(beam)||beam<1||!Number.isSafeInteger(familyCap)||familyCap<1)throw Error('Invalid strategic factory limits');
 const random=rng(seed),pool=[],seen=new Set(),newKeys=new Set();let evaluated=0,accepted=0;
 function offer(paths,witness=null,fresh=false,family=null){const key=canonicalKey(g,paths);if(seen.has(key))return;seen.add(key);evaluated++;
  const c=certifyCandidate(g,paths,{budget,clearBudget,witness});if(!c||!c.straightened||!c.shifts||c.initial.tangled<2)return;
  accepted++;if(fresh)newKeys.add(key);pool.push({...c,key,family:family??key});pool.sort((a,b)=>score(b)-score(a)||a.key.localeCompare(b.key));
  const counts=new Map();for(let i=0;i<pool.length;){const f=pool[i].family,n=counts.get(f)??0;if(n>=familyCap){pool.splice(i,1);continue;}counts.set(f,n+1);i++;}if(pool.length>beam)pool.length=beam;
 }
 for(const s of seeds)offer(s.paths,s.moves);
 for(let i=0;i<attempts&&pool.length;i++){
  const base=pool[Math.floor(random()*pool.length)],p=random()<.8?rewire(g,base.paths,random):propose(g,base.paths,random);if(!p)continue;
  // Allow space to open up; keep arrow counts near the parent via rewire.
  if(new Set(p.flat()).size/g.nodes.length<Math.min(.65,base.occupancy-.025))continue;offer(p,base.moves,true,base.family);
 }
 return {seed,attempts,evaluated,accepted,candidates:pool.filter(c=>newKeys.has(c.key)).map(({key,family,...c})=>c)};
}

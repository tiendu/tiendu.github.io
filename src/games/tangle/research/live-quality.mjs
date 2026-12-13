// Shared admission gates for the offline catalogue and bounded browser worker.
// A large population of already-straight strands is not a challenging tangle.
import {geometryFor} from '../engine/geometry.mjs';
import {createGame, solve} from '../engine/engine.mjs';
import {canonicalKey, rng, propose} from './factory.mjs';
import {rewire} from './quality.mjs';
import {edges,minimumLayoutDistance,MIN_LAYOUT_DISTANCE,graft,independentPartition,slideCut} from './diversity.mjs';
export const GATES=Object.freeze({easy:{ratio:.60,min:7,max:18,occupancy:.88},medium:{ratio:.70,min:12,max:24,occupancy:.88},hard:{ratio:.80,min:20,max:34,occupancy:.88},evil:{ratio:.80,min:30,max:46,occupancy:.86}});
// Evil bootstrap floor is .86, not the eventual .90 target. No claim about human difficulty.
export function admission(d,paths){
 const gate=GATES[d];if(!gate||!Array.isArray(paths)||paths.length<gate.min||paths.length>gate.max)return null;
 const g=geometryFor(d),used=new Set(paths.flat());if(used.size!==paths.reduce((n,p)=>n+p.length,0)||used.size/g.nodes.length<gate.occupancy)return null;
 // Cheap exact initial-shaft test: arcs on different radii require a radial edge.
 const tangled=paths.filter(p=>p.some(n=>g.nodes[n]?.ring!==g.nodes[p[0]]?.ring)).length;
 if(tangled/paths.length+1e-9<gate.ratio)return null;
 let game;try{game=createGame(g,paths);}catch{return null;}
 const m=game.metrics(game.initial);if(m.tangled/paths.length+1e-9<gate.ratio||game.solved(game.initial))return null;
 return {game,occupancy:used.size/g.nodes.length,initial:m};
}
export function verifyWitness(d,paths,moves){
 return verifyAdmitted(admission(d,paths),moves);
}
function verifyAdmitted(a,moves){
 if(!a||!Array.isArray(moves)||!moves.length||moves.length>2048)return null;
 let state=a.game.initial,shifted=0,straightened=0;
 for(const x of moves){if(!x||!Number.isInteger(x.id)||x.id<0||x.id>=state.length||a.game.solved(state))return null;const m=a.game.tap(state,x.id);if(m.state===state||m.kind!==x.kind)return null;if(m.kind==='shift'){shifted++;if(!a.game.models[x.id].isCircular(state[x.id])&&a.game.models[x.id].isCircular(m.to))straightened++;}state=m.state;}
 if(!a.game.solved(state)||!straightened||!a.game.metrics(state).remaining)return null;
 return {occupancy:a.occupancy,initial:a.initial,terminal:a.game.metrics(state),shifts:shifted,straightened};
}
// The old journal is a hint, not authority. Replay only actual effective moves
// and their new kinds, then try a bounded completion from the resulting state.
// A failed hint does not disqualify a geometry; search from the initial state.
function repairWitness(game,hint,budget){
 if(!hint)return null;let state=game.initial;const moves=[];
 for(const x of hint){if(game.solved(state))break;if(!Number.isInteger(x?.id)||x.id<0||x.id>=state.length||state[x.id]<0)continue;const m=game.tap(state,x.id);if(m.state!==state){moves.push({id:m.id,kind:m.kind});state=m.state;}}
 if(game.solved(state))return moves;
 if(!budget)return null;const tail=solve(game,{start:state,budget});return tail.status==='solved'?[...moves,...tail.moves]:null;
}
// Certified stepping stones let several small changes accumulate before a
// layout is published. They never bypass the novelty gate or enter the cache.
export const LIVE_DIVERSITY=Object.freeze({easy:{target:.10,floor:.10},medium:{target:.10,floor:.10},hard:{target:.08,floor:.05},evil:{target:.06,floor:.045}});
export function generateOne(d,parents,{seed=1,attempts=16,budget=100,known=[],knownPaths=[],strategy='mixed',strictDiversity=false,shouldStop=()=>false}={}){
 const g=geometryFor(d),random=rng(seed),seen=new Set(known),choices=parents.filter(b=>b.d===d&&Array.isArray(b.moves));
 const references=[...choices.map(p=>p.paths),...knownPaths].map(edges),bridges=[],{target,floor}=strictDiversity?{target:MIN_LAYOUT_DISTANCE,floor:MIN_LAYOUT_DISTANCE}:LIVE_DIVERSITY[d];
 for(const p of choices)seen.add(canonicalKey(g,p.paths));
 for(let i=0;i<attempts&&!shouldStop();i++){
  const original=choices[Math.floor(random()*choices.length)],base=bridges.length&&random()<.75?bridges[Math.floor(random()*bridges.length)]:original,donors=original?choices.filter(p=>p!==original):[];
  // Most attempts use small certified edits; some explore regional crossover
  // or a fresh ring partition with no inherited board.
  const mode=strategy==='mixed'?(!base||i%12===11?'independent':i%6===5&&donors.length?'graft':'local'):strategy;
  let paths,witness=null;
  if(mode==='independent'){
   const target=Math.round((GATES[d].min+GATES[d].max)/2);paths=independentPartition(g,target,random);
   const rank=p=>p.filter(a=>a.some(n=>g.nodes[n].ring!==g.nodes[a[0]].ring)).length;
   let score=rank(paths);for(let j=0;j<paths.length*5&&!shouldStop();j++){const p=rewire(g,paths,random);if(!p)continue;const v=rank(p);if(v>=score){paths=p;score=v;}}
  }else if(mode==='graft'){
   if(!original||!donors.length)continue;paths=graft(g,original.paths,donors[Math.floor(random()*donors.length)].paths,random);if(!paths)continue;
  }else{
   if(!base)continue;paths=base.paths;witness=base.moves;
   const count=2+Math.floor(random()*4);
   for(let j=0;j<count;j++){const op=random();paths=(op<.65?slideCut(g,paths,random):op<.92?rewire(g,paths,random):propose(g,paths,random))??paths;}
  }
  if(shouldStop())break;
  const key=canonicalKey(g,paths);if(seen.has(key))continue;seen.add(key);
  const distance=minimumLayoutDistance(g,paths,references);
  // Once a bridge exists, focus on geometrically progressive changes rather
  // than spending the solve budget on regressions or pure head reversals.
  if(distance<target-1e-9&&distance<=(mode==='local'?base?.distance??0:0)+1e-9)continue;
  const a=admission(d,paths);if(!a)continue;
  const near=distance>=floor*.75;
  let moves=repairWitness(a.game,witness,near?Math.max(1,Math.floor(budget/4)):0);
  // Full DFS is expensive on the large layouts. Try it for promising
  // candidates, or periodically to escape a bad inherited witness.
  if(!moves&&!shouldStop()&&(near||!witness||i%4===0)){const r=solve(a.game,{budget:near||!witness?budget:Math.min(20,budget)});if(r.status==='solved')moves=r.moves;}
  if(!moves||moves.length>512||moves.length<({easy:5,medium:10,hard:15,evil:25}[d]))continue;
  const metrics=verifyAdmitted(a,moves);if(!metrics)continue;
  const candidate={d,paths,moves,metrics,key,strategy:mode,distance};
  if(distance>=target-1e-9)return candidate;
  bridges.push(candidate);bridges.sort((a,b)=>b.distance-a.distance);if(bridges.length>5)bridges.pop();
 }
 // A smaller, but still structural, improvement is accepted only after the
 // search is spent. No exact-repeat or quality-gate bypass on exhaustion.
 return bridges[0]?.distance>=floor-1e-9?bridges[0]:null;
}

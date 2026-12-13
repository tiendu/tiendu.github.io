// Shared admission gates for the offline catalogue and bounded browser worker.
// A large population of already-straight strands is not a challenging tangle.
import {geometryFor} from '../engine/geometry.mjs';
import {createGame, replayState, solve} from '../engine/engine.mjs';
import {canonicalKey, rng, propose} from './factory.mjs';
import {rewire} from './quality.mjs';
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
 const a=admission(d,paths);if(!a||!Array.isArray(moves)||!moves.length||moves.length>2048)return null;
 let state=a.game.initial,shifted=0,straightened=0;
 for(const x of moves){if(!x||!Number.isInteger(x.id)||x.id<0||x.id>=state.length||a.game.solved(state))return null;const m=a.game.tap(state,x.id);if(m.state===state||m.kind!==x.kind)return null;if(m.kind==='shift'){shifted++;if(!a.game.models[x.id].isCircular(state[x.id])&&a.game.models[x.id].isCircular(m.to))straightened++;}state=m.state;}
 if(!a.game.solved(state)||!straightened||!a.game.metrics(state).remaining)return null;
 return {occupancy:a.occupancy,initial:a.initial,terminal:a.game.metrics(state),shifts:shifted,straightened};
}
// Seeded bounded proposals. Each accepted board is distinct (including common
// rotations/reflections) and has a complete replayed witness. Search may fail.
export function generateOne(d,parents,{seed=1,attempts=16,budget=100,known=[]}={}){
 const g=geometryFor(d),random=rng(seed),seen=new Set(known),choices=parents.filter(b=>b.d===d&&Array.isArray(b.moves));
 if(!choices.length)return null;for(const p of choices)seen.add(canonicalKey(g,p.paths));
 for(let i=0;i<attempts;i++){
  const base=choices[Math.floor(random()*choices.length)];let paths=base.paths;
  // Multiple local edits avoid serving a single-arrow flip as an entire new puzzle.
  const count=3+Math.floor(random()*4);
  for(let j=0;j<count;j++)paths=(random()<.65?rewire(g,paths,random):propose(g,paths,random))??paths;
  const old=new Set(base.paths.map(p=>p.join(',')));
  if(paths.filter(p=>!old.has(p.join(','))).length<Math.max(3,Math.ceil(paths.length*.12)))continue;
  const key=canonicalKey(g,paths);if(seen.has(key))continue;seen.add(key);
  const a=admission(d,paths);if(!a)continue;
  let moves=base.moves;try{if(!a.game.solved(replayState(a.game,moves)))moves=null;}catch{moves=null;}
  if(!moves){const r=solve(a.game,{budget});if(r.status!=='solved')continue;moves=r.moves;}
  if(moves.length<({easy:5,medium:10,hard:15,evil:25}[d]))continue;
  const metrics=verifyWitness(d,paths,moves);if(metrics)return {d,paths,moves,metrics,key};
 }
 return null;
}

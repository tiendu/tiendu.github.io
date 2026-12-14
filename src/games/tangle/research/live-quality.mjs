// Shared admission gates for the offline catalogue and bounded browser worker.
// Every starting strand must be tangled; only escape/straighten removes it.
import {progressionProfile,sustainedGate,progressionScore} from './progression.mjs';
import {evilChallenge,interactionProof,EVIL_CHALLENGE} from './interaction.mjs';
import {geometryFor} from '../engine/geometry.mjs';
import {createGame, createSearchCache, solve} from '../engine/engine.mjs';
import {canonicalKey, rng, propose, policyTrials} from './factory.mjs';
import {rewire} from './quality.mjs';
import {edges,minimumLayoutDistance,MIN_LAYOUT_DISTANCE,graft,independentPartition,slideCut,twistRegion} from './diversity.mjs';
export const GATES=Object.freeze({easy:{ratio:1,min:7,max:18,occupancy:.65,maxOccupancy:.90,freeClear:.25,clearRun:.45},medium:{ratio:1,min:10,max:24,occupancy:.65,maxOccupancy:.90,freeClear:.15,clearRun:.35},hard:{ratio:1,min:16,max:34,occupancy:.65,maxOccupancy:.90,freeClear:.08,clearRun:.25},evil:{ratio:1,min:22,max:46,occupancy:.60,maxOccupancy:.75,freeClear:.05,clearRun:.20}});
// Occupancy is an aesthetic range, not a difficulty score. Opening budgets
// use the actual engine, not the direction of the arrow alone.
// Admission is a property of the actual starting board, not an isolated strand.
// All immediate removals count, including straightening. With fixed routes,
// removing blockers cannot prevent an otherwise legal clear. The clear-only
// closure therefore proves whether shifts are necessary.
export function openingProfile(game){
 const state=game.initial,first=state.map((_,id)=>game.tap(state,id));
 const escapes=first.filter(m=>m.kind==='escape').length;
 const dissolves=first.filter(m=>m.kind==='straighten').length;
 const shifts=first.filter(m=>m.kind==='shift').length;
 let current=state,clearRun=0;
 while(!game.solved(current)){
  let move=null;
  for(let id=0;id<current.length;id++)if(current[id]>=0){const m=game.tap(current,id);if(m.kind==='escape'||m.kind==='straighten'){move=m;break;}}
  if(!move)break;current=move.state;clearRun++;
 }
 return {escapes,dissolves,shifts,clearRun,clearRatio:(escapes+dissolves)/state.length,clearRunRatio:clearRun/state.length};
}
export function initialTangle(game){return game.initial.every((k,i)=>k>=0&&!game.models[i].isCircular(k));}
export function outerExit(g,p){return g.nodes[p.at(-1)].ring===g.rings.length&&g.nodes[p.at(-2)].ring<g.rings.length;}
const crosses=(g,p)=>p.slice(1).reduce((n,v,i)=>n+Number(g.nodes[v].ring!==g.nodes[p[i]].ring),0);
// Soft proposal preference only: favor more radial crossings and distinct
// turn motifs. Never alter legality or reject an otherwise valid board merely
// because an L-shaped strand happens to be useful.
// A native nine-ring board must connect the outer region to the inner region
// rather than append an independent shell. Span is measured in ring intervals.
export function interweavingProfile(g,paths){
 const spans=paths.map(p=>{const r=p.map(n=>g.nodes[n].ring);return [Math.min(...r),Math.max(...r)];});
 return {deep:spans.filter(([a,b])=>b-a>=2).length,bridges:spans.filter(([a,b])=>a<=7&&b>=8).length};
}
function evilEdit(g,paths,random){
 const used=new Set(paths.flat()),choices=[];
 for(const [i,p] of paths.entries()){
  const tail=p[0],head=p.at(-1),angular=g.nodes[head].ring===g.nodes[p.at(-2)].ring;
  if(!angular&&g.nodes[tail].ring===g.nodes[p[1]].ring)choices.push({i,q:p.slice().reverse()});
  // Tail extension preserves the head direction; include general growth and
  // trimming to accumulate changes without reversing the entire witness.
  if(p.length>2&&p.slice(1).some(v=>g.nodes[v].ring!==g.nodes[p[1]].ring))choices.push({i,q:p.slice(1)});
  for(const v of g.near[tail])if(!used.has(v))choices.push({i,q:[v,...p]});
  // Prefer a radial bridge.
  for(const v of g.near[tail])if(!used.has(v)&&Math.min(g.nodes[v].ring,g.nodes[tail].ring)===7&&Math.max(g.nodes[v].ring,g.nodes[tail].ring)===8)choices.push({i,q:[v,...p]});
 }
 if(!choices.length)return null;const {i,q}=choices[Math.floor(random()*choices.length)],out=paths.slice();out[i]=q;return out;
}
export function shapePreference(g,paths){
 let mixed=0,complexity=0;const motifs=new Set();
 for(const p of paths){const radial=crosses(g,p);if(!radial)continue;mixed++;complexity+=Math.min(3,radial)+Math.min(2,new Set(p.map(n=>g.nodes[n].ring)).size-1);
  const turns=p.slice(1).map((v,i)=>{const a=g.nodes[p[i]],b=g.nodes[v],e=g.edges[g.edge(a.id,b.id)];return a.ring!==b.ring?(b.ring>a.ring?'O':'I'):(e.a===a.id?'C':'A');}).join('');
  const mirror=turns.replace(/[CA]/g,c=>c==='C'?'A':'C');motifs.add([turns,mirror].sort()[0]);
 }
 const deep=g.rings.length===9?interweavingProfile(g,paths):null;
 return (deep?Math.min(8,deep.deep)*.7+Math.min(4,deep.bridges)*2:0)+100*mixed/Math.max(1,paths.length)+(complexity+motifs.size)/Math.max(1,paths.length)-35*paths.filter(p=>outerExit(g,p)).length/Math.max(1,paths.length);
}
// Propose an endpoint edit that removes an outward-facing emergency exit,
// or opens breathing room in a dense region. Witness replay remains mandatory.
export function openingEdit(g,paths,random){
 const exits=paths.flatMap((p,i)=>outerExit(g,p)?[i]:[]),targets=exits.slice();
 // Target early clear chains, not just heads pointing off the board.
 try{const game=createGame(g,paths);let state=game.initial;for(let k=0;k<4;k++){
  const choices=state.flatMap((v,id)=>v<0?[]:[game.tap(state,id)]).filter(m=>m.to===-1&&m.state!==state);if(!choices.length)break;
  const m=choices[Math.floor(random()*choices.length)];targets.push(m.id);state=m.state;
 }}catch{}
 const i=targets.length&&random()<.8?targets[Math.floor(random()*targets.length)]:Math.floor(random()*paths.length),p=paths[i];
 if(!p)return null;const used=new Set(paths.flat()),variants=[];
 for(const q of [p,p.slice().reverse()]){
  if(q!==p)variants.push(q);
  for(let n=1;n<=Math.min(3,q.length-2);n++)variants.push(q.slice(n),q.slice(0,-n));
  for(const n of g.near[q.at(-1)])if(!used.has(n))variants.push([...q,n]);
 }
 const valid=variants.filter(q=>!outerExit(g,q)&&q.some(n=>g.nodes[n].ring!==g.nodes[q[0]].ring));
 if(!valid.length)return null;const out=paths.slice();out[i]=valid[Math.floor(random()*valid.length)];return out;
}
function preferredEdit(g,paths,random,make){
 const base=shapePreference(g,paths);let best=null,score=-Infinity;
 for(let i=0;i<3;i++){const p=make();if(!p)continue;const v=shapePreference(g,p);if(v>score){best=p;score=v;}}
 // Retain the ability to take a temporary step backward; admission is strict.
 return best&&(score>=base||random()<.15)?best:paths;
}
export function admission(d,paths,{cache=null}={}){
 const gate=GATES[d];if(!gate||!Array.isArray(paths)||paths.length<gate.min||paths.length>gate.max||paths.some(p=>!Array.isArray(p)||p.length<2))return null;
 const g=geometryFor(d),used=new Set(paths.flat()),occupancy=used.size/g.nodes.length;if(used.size!==paths.reduce((n,p)=>n+p.length,0)||[...used].some(n=>!Number.isInteger(n)||!g.nodes[n])||occupancy<gate.occupancy||occupancy>gate.maxOccupancy+1e-9)return null;
 if(d==='evil'){const p=interweavingProfile(g,paths);if(p.deep<4||p.bridges<1)return null;}
 const outerExits=paths.filter(p=>outerExit(g,p)).length;if(outerExits/paths.length>gate.freeClear+1e-9)return null;
 // Cheap exact initial-shaft test: arcs on different radii require a radial edge.
 const tangled=paths.filter(p=>p.some(n=>g.nodes[n]?.ring!==g.nodes[p[0]]?.ring)).length;
 if(tangled/paths.length+1e-9<gate.ratio)return null;
 let game;try{game=createGame(g,paths,{cache});}catch{return null;}
 const m=game.metrics(game.initial);if(m.tangled!==paths.length||game.solved(game.initial))return null;
 const opening=openingProfile(game);if(!(opening.escapes+opening.dissolves+opening.shifts)||opening.clearRatio>gate.freeClear+1e-9||opening.clearRunRatio>gate.clearRun+1e-9)return null;
 return {d,game,occupancy,initial:m,opening:{...opening,outerExits}};
}
export function verifyWitness(d,paths,moves){
 return verifyAdmitted(admission(d,paths),moves);
}
export function verifyAdmitted(a,moves,{preliminary=false,shouldStop=()=>false}={}){
 if(!a||!Array.isArray(moves)||!moves.length||moves.length>2048)return null;
 let state=a.game.initial,shifted=0,straightened=0;
 for(const x of moves){if(shouldStop()||!x||!Number.isInteger(x.id)||x.id<0||x.id>=state.length||a.game.solved(state))return null;const m=a.game.tap(state,x.id);if(m.state===state||m.kind!==x.kind)return null;if(m.kind==='shift')shifted++;if(m.kind==='straighten')straightened++;state=m.state;}
 if(!a.game.solved(state)||!straightened||!shifted)return null;
 const progression=progressionProfile(a.game,moves);if(!sustainedGate(a.d,progression))return null;
 // Require structural proof AND two independent seeded panels of all five bots.
 let challenge=null;
 if(a.d==='evil'){
  const proof=interactionProof(a.game,{shouldStop});if(!proof||proof.mandatoryDistinctShifts<EVIL_CHALLENGE.minimumCycles)return null;
  if(preliminary){
   // Search-only stepping stone; never returned or cached as a playable row.
   for(const policy of ['random','peeling','greedy']){const r=policyTrials(a.game,{policy,trials:4,seed:71343,stopAfterWins:2,shouldStop});if(r.incomplete||r.wins>1)return null;}
   challenge={proof,preliminary:true};
  }else{challenge=evilChallenge(a.game,{proof,shouldStop});if(!challenge)return null;}
 }
 return {progression,occupancy:a.occupancy,initial:a.initial,terminal:a.game.metrics(state),opening:a.opening,shifts:shifted,straightened,...(challenge?{challenge}:{})};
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
export const LIVE_DIVERSITY=Object.freeze({easy:{target:.10,floor:.10},medium:{target:.10,floor:.10},hard:{target:.08,floor:.05},evil:{target:.10,floor:.10}});
export function generateOne(d,parents,{seed=1,attempts=16,budget=100,known=[],knownPaths=[],strategy='mixed',strictDiversity=false,shouldStop=()=>false}={}){
 const g=geometryFor(d),random=rng(seed),seen=new Set(known),compatible=b=>b.d===d,choices=parents.filter(b=>compatible(b)&&Array.isArray(b.moves));
 const cache=createSearchCache(g),references=[...choices.map(p=>p.paths),...knownPaths].map(edges),bridges=[],{target,floor}=strictDiversity?{target:MIN_LAYOUT_DISTANCE,floor:MIN_LAYOUT_DISTANCE}:LIVE_DIVERSITY[d];
 for(const p of choices)seen.add(canonicalKey(g,p.paths));
 for(let i=0;i<attempts&&!shouldStop();i++){
  const original=choices[Math.floor(random()*choices.length)],base=bridges.length&&random()<.75?bridges[Math.floor(random()*bridges.length)]:original,donors=original?choices.filter(p=>p!==original):[];
  // Most attempts use small certified edits; some explore regional crossover
  // or a fresh ring partition with no inherited board.
  const mode=strategy==='mixed'?(!base||i%12===11?'independent':i%6===5&&donors.length?'graft':'local'):strategy;
  let paths,witness=null;
  if(mode==='independent'){
   const target=Math.round((GATES[d].min+GATES[d].max)/2);paths=independentPartition(g,target,random);
   const rank=p=>shapePreference(g,p)-100*Math.max(0,p.flat().length/g.nodes.length-GATES[d].maxOccupancy);
   let score=rank(paths);for(let j=0;j<paths.length*5&&!shouldStop();j++){const p=random()<.25?openingEdit(g,paths,random):rewire(g,paths,random);if(!p)continue;const v=rank(p);if(v>=score){paths=p;score=v;}}
  }else if(mode==='graft'){
   if(!original||!donors.length)continue;paths=graft(g,original.paths,donors[Math.floor(random()*donors.length)].paths,random);if(!paths)continue;
  }else{
   if(!base)continue;paths=base.paths;witness=base.moves;
   if(d==='evil'&&random()<.25)paths=twistRegion(g,paths,random)??paths;
   const count=d==='evil'?2+Math.floor(random()*8):2+Math.floor(random()*4);
   for(let j=0;j<count;j++)paths=d==='evil'&&random()<.45?(evilEdit(g,paths,random)??paths):random()<.25?(openingEdit(g,paths,random)??paths):preferredEdit(g,paths,random,()=>{const op=random();return op<.50?slideCut(g,paths,random):op<.85?rewire(g,paths,random):propose(g,paths,random);});
  }
  if(shouldStop())break;
  const key=canonicalKey(g,paths);if(seen.has(key))continue;seen.add(key);
  const distance=minimumLayoutDistance(g,paths,references);
  // Once a bridge exists, focus on geometrically progressive changes rather
  // than spending the solve budget on regressions or pure head reversals.
  if(distance<target-1e-9&&distance<=(mode==='local'?base?.distance??0:0)+1e-9)continue;
  const a=admission(d,paths,{cache});if(!a)continue;
  const near=distance>=floor*.75;
  let moves=repairWitness(a.game,witness,near?Math.max(1,Math.floor(budget/4)):0);
  // Full DFS is expensive on the large layouts. Try it for promising
  // candidates, or periodically to escape a bad inherited witness.
  if(!moves&&!shouldStop()&&(near||!witness||i%4===0)){const r=solve(a.game,{budget:near||!witness?budget:Math.min(20,budget)});if(r.status==='solved')moves=r.moves;}
  if(!moves||moves.length>512||moves.length<({easy:5,medium:10,hard:15,evil:25}[d]))continue;
  const metrics=verifyAdmitted(a,moves,{preliminary:d==='evil'&&distance<target-1e-9,shouldStop});if(!metrics)continue;
  const candidate={d,paths,moves,metrics,key,strategy:mode,distance};
  if(distance>=target-1e-9)return candidate;
  bridges.push(candidate);bridges.sort((a,b)=>b.distance-a.distance||progressionScore(b.metrics.progression)-progressionScore(a.metrics.progression));if(bridges.length>5)bridges.pop();
 }
 // A smaller, but still structural, improvement is accepted only after the
 // search is spent. No exact-repeat or quality-gate bypass on exhaustion.
 return d!=='evil'&&bridges[0]?.distance>=floor-1e-9?bridges[0]:null;
}

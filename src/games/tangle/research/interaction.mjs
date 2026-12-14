// A mutual initial blocking cycle cannot be removed in any order without
// shifting at least one of its members. Disjoint cycles therefore give a
// conservative lower bound on the number of distinct strands that MUST shift.
// The pairwise test uses the exact tap engine with every other strand absent.
export function interactionProof(game,{shouldStop=()=>false}={}){
 const n=game.initial.length,empty=game.initial.map(()=>-1),arcs=Array.from({length:n},()=>[]);
 for(let i=0;i<n;i++){
  if(shouldStop())return null;
  const alone=empty.slice();alone[i]=game.initial[i];
  if(game.tap(alone,i).to!==-1)continue;
  for(let j=0;j<n;j++)if(i!==j){if(shouldStop())return null;const pair=alone.slice();pair[j]=game.initial[j];if(game.tap(pair,i).to!==-1)arcs[i].push(j);}
 }
 const active=new Set(arcs.keys()),cycles=[];
 // Greedily pack shortest cycles. This is a LOWER bound, not an optimum.
 function shortest(){let best=null;for(const start of active){const queue=[[start]],seen=new Set([start]);for(let k=0;k<queue.length;k++){const p=queue[k];if(best&&p.length>=best.length)continue;for(const j of arcs[p.at(-1)])if(active.has(j)){if(j===start){best=p;break;}if(!seen.has(j)){seen.add(j);queue.push([...p,j]);}}}}return best;}
 for(let cycle;(cycle=shortest());){cycles.push(cycle);for(const i of cycle)active.delete(i);}
 return {cycles,mandatoryDistinctShifts:cycles.length,blockingEdges:arcs.reduce((n,a)=>n+a.length,0)};
}

import {POLICIES,policyTrials} from './factory.mjs';
export const EVIL_CHALLENGE=Object.freeze({minimumCycles:3,trials:24,maxWins:1,seeds:Object.freeze([901,71343])});
// The proof is independent of the witness. Bot trials are a deliberately
// separate empirical screen; the same deterministic panel is used offline
// and in the worker. Fail closed, and short-circuit on a failing policy.
export function evilChallenge(game,{shouldStop=()=>false,proof=interactionProof(game,{shouldStop})}={}){
 const gate=EVIL_CHALLENGE;
 if(!proof||proof.mandatoryDistinctShifts<gate.minimumCycles)return null;
 const panels=[];
 for(const seed of gate.seeds){const wins={};for(const policy of POLICIES){const r=policyTrials(game,{policy,seed,trials:gate.trials,stopAfterWins:gate.maxWins+1,shouldStop});if(r.incomplete||r.wins>gate.maxWins)return null;wins[policy]=r.wins;}panels.push({seed,trials:gate.trials,wins});}
 return {proof,panels};
}

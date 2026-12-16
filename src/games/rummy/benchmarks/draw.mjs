// Paired seats on each seed; fixed play policy, only draw policy changes.
import {create,observation,draw,apply,invariant,rng} from '../core/engine.mjs';
import {fastDraw,evaluatedDraw,fastPlay} from '../ai/ai.mjs';
import {performance} from 'node:perf_hooks';
const rounds=Number(process.argv[2]??40),offset=Number(process.argv[3]??0),styles=['balanced','aggressor','defender'];
for(const n of [2,4,6]){
 const out={seats:n,games:0,candidateWins:0,baselineWins:0,draws:0,candidateMs:0,baselineMs:0,candidateCalls:0,baselineCalls:0};
 for(let seed=0;seed<rounds;seed++)for(let flip=0;flip<2;flip++){
  const r=rng(121300+n*1000+seed+offset),g=create(n,r);
  while(g.winner===null&&!g.stalled){const i=g.turn,o=observation(g,i),candidate=(i+flip)%2===0,style=styles[(i+seed)%3],start=performance.now();const d=(candidate?evaluatedDraw:fastDraw)(o,style);out[candidate?'candidateMs':'baselineMs']+=performance.now()-start;out[candidate?'candidateCalls':'baselineCalls']++;draw(g,i,d,r);apply(g,i,fastPlay(observation(g,i),style),r);invariant(g);}
  out.games++;if(g.stalled)out.draws++;else out[(g.winner+flip)%2===0?'candidateWins':'baselineWins']++;
 }
 console.log(JSON.stringify(out));
}

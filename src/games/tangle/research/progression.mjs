// Difficulty evidence along a particular certified playthrough. No claim of
// optimality: alternative histories may reach easier states.
export function clearClosure(game,start){
 let state=start,removed=0;
 while(!game.solved(state)){
  let clear=null;
  for(let id=0;id<state.length;id++)if(state[id]>=0){const m=game.tap(state,id);if(m.to===-1&&m.state!==state){clear=m;break;}}
  if(!clear)break;state=clear.state;removed++;
 }
 return {removed,remaining:state.filter(k=>k>=0).length};
}
export function progressionProfile(game,moves){
 let state=game.initial,removed=0,straightens=0,shiftRun=0,maxShiftRun=0,unlockEvents=0,revisits=0;
 const n=state.length,phases=[0,0,0],shifted=new Set(),samples=[],cuts=[0,Math.ceil(n/3),Math.ceil(2*n/3),Math.ceil(3*n/4)];
 function sample(){while(samples.length<cuts.length&&removed>=cuts[samples.length]){const r=clearClosure(game,state);samples.push({removed,remaining:n-removed,closure:r.removed,requiresShift:r.remaining>0});}}
 sample();
 for(const x of moves){
  const m=game.tap(state,x.id);if(m.state===state||m.kind!==x.kind)throw Error('Invalid progression witness');
  if(m.kind==='shift'){
   phases[Math.min(2,Math.floor(removed*3/n))]++;shiftRun++;maxShiftRun=Math.max(shiftRun,maxShiftRun);shifted.add(x.id);
   // Count another strand's transition from non-clearable to clearable after a shift.
   for(let i=0;i<n;i++)if(i!==x.id&&state[i]>=0){const a=game.tap(state,i),b=game.tap(m.state,i);if(a.to!==-1&&b.to===-1)unlockEvents++;}
  }else{removed++;straightens+=Number(m.kind==='straighten');if(shifted.has(x.id))revisits++;shiftRun=0;}
  state=m.state;sample();
 }
 if(!game.solved(state))throw Error('Incomplete progression witness');
 return {straightenRatio:straightens/n,phaseShifts:phases,maxShiftRun,distinctShifted:shifted.size,unlockEvents,revisits,samples};
}
// Cheap profile for selection; proof at sampled states is stronger than simply
// counting shifts in a possibly inefficient witness.
export function progressionScore(p){return 3*p.straightenRatio+2*Number(p.samples[1]?.requiresShift)+3*Number(p.samples[2]?.requiresShift)+.25*Math.min(8,p.unlockEvents)+.15*Math.min(8,p.revisits);}
export function sustainedGate(d,p){
 const min={easy:.4,medium:.45,hard:.5,evil:.75}[d];
 return p.straightenRatio+1e-9>=min&&((d==='easy'||d==='medium')||p.samples[1]?.requiresShift&&p.unlockEvents>0&&(d!=='evil'||p.samples[2]?.requiresShift&&p.samples[3]?.requiresShift&&p.unlockEvents>=2&&p.maxShiftRun>=2));
}

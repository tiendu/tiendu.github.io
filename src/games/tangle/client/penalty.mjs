// Scoring only: the collision referee and puzzle seed contract are unchanged.
const MAX_STREAK=5;
const isCount=n=>Number.isSafeInteger(n)&&n>=0;
export const SCORING='P2';
export const newPenalty=()=>({total:0,streak:0,repeats:[]});
export function penaltyFor(streak){return Math.min(60000,5000*2**(Math.min(MAX_STREAK,Math.max(1,streak))-1))}
// Called only when a blocked shot is actually accepted by the animation queue.
export function blockedShot(state,id,blockers){
 const active=[...new Set(blockers)].sort((a,b)=>a-b);
 if(!active.length)throw Error('Blocked shot needs an active blocker');
 const prior=state.repeats.find(x=>x.id===id);
 const same=prior&&prior.blockers.length===active.length&&prior.blockers.every((b,i)=>b===active[i]);
 const count=Math.min(MAX_STREAK,(same?prior.count:0)+1);
 state.streak=Math.min(MAX_STREAK,state.streak+1);
 state.repeats=state.repeats.filter(x=>x.id!==id);
 state.repeats.push({id,blockers:active,count});
 const charge=penaltyFor(Math.max(state.streak,count));
 state.total+=charge;
 return charge;
}
// Unrelated successful shots reset the global streak, not a repeat offender.
export function clearShot(state,id){state.streak=0;state.repeats=state.repeats.filter(x=>x.id!==id&&!x.blockers.includes(id))}
// Reject malformed snapshots instead of silently resetting the escalation.
export function cleanPenalty(p,errors,left){
 if(!p||!isCount(errors)||!isCount(p.total)||p.total%5000||p.total<errors*5000||p.total>errors*60000||!isCount(p.streak)||p.streak>Math.min(MAX_STREAK,errors)||!Array.isArray(p.repeats))return null;
 const live=new Set(left),seen=new Set(),repeats=[];
 for(const x of p.repeats){
  if(!x||!live.has(x.id)||seen.has(x.id)||!isCount(x.count)||x.count<1||x.count>Math.min(MAX_STREAK,errors)||!Array.isArray(x.blockers)||!x.blockers.length||x.blockers.some(b=>!live.has(b)||b===x.id)||new Set(x.blockers).size!==x.blockers.length)return null;
  seen.add(x.id);repeats.push({id:x.id,count:x.count,blockers:x.blockers.slice().sort((a,b)=>a-b)});
 }
 if(repeats.reduce((n,x)=>n+x.count,0)>errors||p.streak>0&&!repeats.length)return null;
 return {total:p.total,streak:p.streak,repeats};
}

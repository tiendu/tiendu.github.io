import {geometry} from './geometry.mjs';
import {diagnostics} from './connectivity.mjs';
import {variants,distance} from './distance.mjs';
import {select as selectHard} from './selection.mjs';
// Easy/medium emphasize an approachable solve rhythm rather than connectivity.
// All candidates must already pass the same validator; no relaxed fallback.
export function selectLower(seed,e,cat,candidates,baseline){
 const {name,size:n,count}=e.profile;if(name==='hard')return selectHard(seed,e,cat,candidates,baseline);
 if(!['easy','medium'].includes(name))throw Error('Lower difficulty required');
 const refs=cat.map(a=>variants(a,n)),anchor=refs[(seed>>>0)%refs.length],geo=geometry(e.profile);
 const items=candidates.map(c=>{const v=variants(c.arrows,n),m=c.metrics,ds=refs.map(a=>distance(v,a)),novelty=Math.min(...ds),affinity=1-distance(v,anchor),burden=m.dependency.normalizedMean,search=m.retention.midSearch/count;
  const score=8*affinity+45*Math.min(.12,novelty)+(name==='easy'? -30*burden-15*search-7*m.profile.forced+1.1*m.geometry.free : -30*Math.abs(burden-.29)-10*Math.abs(search-.29)-6*Math.abs(m.profile.forced-.25));
  return {c,score,novelty};});
 items.sort((a,b)=>b.score-a.score||(a.c.fingerprint<b.c.fingerprint?-1:a.c.fingerprint>b.c.fingerprint?1:0));
 const chosen=items[0]?.c??baseline;e.validate(chosen.arrows);
 return {board:{arrows:chosen.arrows,metrics:chosen.metrics,fingerprint:chosen.fingerprint},source:items.length?'generated':'catalog-fallback',connectivity:diagnostics(chosen.arrows,geo),shortlist:items.length};
}

import {N,A,rng,orient,modify,measure,profile} from './geometry-v7.mjs';
import {metrics,exact} from './metrics-v7.mjs';
import {quick,staticV,dynamicV,pen,quality,prefer} from './quality-v7.mjs';
import {validate} from './validate-v7.mjs';
import {turns} from './puzzle.mjs';

// A bounded, deterministic joint geometry/direction search. The certified
// starting board is a safe fallback, not counted as a newly generated board.
export const ITERATIONS=1200;
export function improve(start,seed,iterations=ITERATIONS){
  const r=rng(seed),pathsOf=arrows=>arrows.map(a=>a.cells.map(([x,y])=>y*N+x));
  let best=null,score=-Infinity,searchBest=null,checks=0;
  const fingerprint=a=>JSON.stringify(a.map(x=>x.cells));
  const original=fingerprint(start);
  function evaluate(paths,previous,arrows){
    if(!paths||paths.length!==28||paths.some(p=>p.length<4||p.length>28||turns(p.map(v=>[v%N,v/N|0]))>21))return null;
    arrows??=r()<.8?prefer(paths,previous,r):orient(paths,r);
    if(!arrows)return null;
    checks++;
    const g=metrics(arrows),m=measure(arrows),p=profile(arrows,N,16,1234),q=quick(arrows,1234,12),a={...q,contact:q.ct,maxShock:q.burst};
    const sv=staticV(m,g),v={...sv,...dynamicV(p,a)},s=quality(m,g,p,a,v),obj={arrows,paths,s};
    if(!searchBest||s>searchBest.s)searchBest=obj;
    if(Object.values(sv).every(x=>x<=1e-9)&&pen(v)<=28&&fingerprint(arrows)!==original){
      const fp=profile(arrows,N,512,1234),ea=exact(arrows),vv={...sv,...dynamicV(fp,ea)},fs=quality(m,g,fp,ea,vv);
      if(fs>score&&Object.values(vv).every(x=>x<=1e-9)){
        best={arrows,metrics:validate(arrows)};score=fs;
      }
    }
    return obj;
  }
  let current=evaluate(pathsOf(start),start,start);
  for(let k=0;k<iterations;k++){
    if(k>0&&k%600===0)current=searchBest;
    const p=r()<.25?current.paths:modify(current.paths,r),candidate=evaluate(p,current.arrows);
    if(candidate&&(candidate.s>current.s||r()<Math.exp((candidate.s-current.s)/(.6+2*(1-(k%600)/600)))))current=candidate;
  }
  return {board:best,checks};
}

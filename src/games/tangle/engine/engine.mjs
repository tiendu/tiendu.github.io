// Untangle rules. A state stores one checkpoint per live arrow.
// Arc length (not node count) determines the trailing end of the moving rope.
import {SPEC, bbox, separation} from './physics.mjs';
const TAU=2*Math.PI, EPS=1e-8, STEP=.04, LOCAL=.70;
const add=(p,v,s)=>[p[0]+v[0]*s,p[1]+v[1]*s];
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
const part=(a,b,r=SPEC.shaft/2,e=0)=>({ps:[a,b],r,e,box:bbox([a,b])});
const bounds=parts=>bbox(parts.flatMap(p=>p.ps));
const distant=(a,b)=>a[0]>b[2]+.3||b[0]>a[2]+.3||a[1]>b[3]+.3||b[1]>a[3]+.3;
const fmt=p=>p.map(x=>Number(x.toFixed(6))).join(' ');
function line(a,b){const len=dist(a,b),v=b.map((x,i)=>(x-a[i])/len);return {len,at:s=>add(a,v,s),dir:()=>v,svg:'L',r:Infinity};}
function arc(r,a,delta){const len=r*Math.abs(delta),sign=Math.sign(delta);return {len,r,sign,at:s=>[r*Math.cos(a+sign*s/r),r*Math.sin(a+sign*s/r)],dir:s=>[-sign*Math.sin(a+sign*s/r),sign*Math.cos(a+sign*s/r)],svg:`A${r} ${r} 0 0 ${sign>0?1:0} `};}
function route(g,nodes){
 const pieces=[];let total=0;
 const push=p=>{if(p.len>EPS){pieces.push({...p,start:total,end:total+p.len});total+=p.len}};
 for(let i=1;i<nodes.length;i++){const a=g.nodes[nodes[i-1]],b=g.nodes[nodes[i]],e=g.edges[g.edge(a.id,b.id)];if(!e)throw Error('Nonadjacent path');push(e.kind==='arc'?arc(a.ring,a.a,(e.a===a.id?1:-1)*e.sw):line(a.p,b.p));}
 const length=total,head=g.nodes[nodes.at(-1)],last=pieces.at(-1),stops=[0];
 const direction=last.dir(last.len),angular=last.r!==Infinity;
 if(angular){const sign=Math.sign(head.p[0]*direction[1]-head.p[1]*direction[0]),n=g.rings[head.ring-1];for(let j=0;j<n;j++){push(arc(head.ring,head.a+sign*j*TAU/n,sign*TAU/n));stops.push(total-length);}}
 else {
  // A fine outer ray may skip a coarse ring with no node on that ray.
  // The centre is a virtual checkpoint, not a new node in the initial board.
  const end=2*g.rings.length+length+2,points=[];
  for(const p of [...g.nodes.map(x=>x.p),[0,0]]){const v=p.map((x,i)=>x-head.p[i]),s=v[0]*direction[0]+v[1]*direction[1];if(s>EPS&&dist(add(head.p,direction,s),p)<EPS)points.push(s);}
  points.sort((a,b)=>a-b);let prev=0;for(const s of [...points,end])if(s>prev+EPS){push(line(add(head.p,direction,prev),add(head.p,direction,s)));stops.push(total-length);prev=s;}
 }
 // Split the final sweep at the exact point where the trailing end enters
 // the last uninterrupted arc. Never inspect collisions beyond dissolution.
 if(angular){let begin=length;for(let i=pieces.length-1;i>=0;i--){const p=pieces[i];if(p.r!==head.ring||p.sign!==last.sign)break;begin=p.start;}
  if(begin>EPS&&begin<stops.at(-1)-EPS&&!stops.some(x=>Math.abs(x-begin)<=EPS)){stops.push(begin);stops.sort((a,b)=>a-b);}
 }
 function locate(s){s=clamp(s,0,total);const p=pieces.find(p=>s<p.end-EPS)??pieces.at(-1);return [p,clamp(s-p.start,0,p.len)];}
 function at(s){const [p,t]=locate(s);return p.at(t)}
 function dir(s){const [p,t]=locate(s);return p.dir(t)}
 // Only the shaft is curved; the small arrowhead/neck is rigid and tangent to
 // the local curve. This does not create a tangential escape trajectory.
 function headInk(offset){const s=length+offset,b=at(s),v=dir(s),n=[-v[1],v[0]],tip=add(b,v,SPEC.neck),w=k=>add(add(tip,v,-SPEC.headLength),n,k*SPEC.wing);return [part(b,tip),part(w(1),tip,SPEC.headStroke/2),part(tip,w(-1),SPEC.headStroke/2)];}
 function body(lo,hi){const out=[];for(const p of pieces){const a=Math.max(lo,p.start),b=Math.min(hi,p.end);if(b-a<=EPS)continue;const span=b-a,n=p.r===Infinity?1:Math.max(1,Math.ceil(span/(2*p.r*Math.acos(1-SPEC.arcError/p.r))));let x=p.at(a-p.start);for(let i=1;i<=n;i++){const y=p.at(a-p.start+span*i/n);out.push(part(x,y,SPEC.shaft/2,p.r===Infinity?0:p.r*(1-Math.cos(span/(2*n*p.r)))));x=y;}}return out;}
 function pose(offset){const lo=offset,hi=length+offset;let d='M'+fmt(at(lo));for(const p of pieces){const a=Math.max(lo,p.start),b=Math.min(hi,p.end);if(b-a>EPS)d+=p.svg+fmt(p.at(b-p.start));}const h=headInk(offset);d+='L'+fmt(h[0].ps[1]);return {d,head:'M'+fmt(h[1].ps[0])+'L'+fmt(h[1].ps[1])+'L'+fmt(h[2].ps[1])};}
 const staticCache=new Map(),boxCache=new Map(),sweepCache=new Map();
 function inkAt(o){return [...body(o,length+o),...headInk(o)];}
 function ink(k){if(!staticCache.has(k)){const o=stops[k];staticCache.set(k,inkAt(o));}return staticCache.get(k);}
 function inkBox(k){if(!boxCache.has(k))boxCache.set(k,bounds(ink(k)));return boxCache.get(k);}
 function sweep(k){if(sweepCache.has(k))return sweepCache.get(k);const a=stops[k],b=stops[k+1],n=Math.ceil((b-a)/STEP),samples=[];let self=Infinity,uncertain=Infinity;
  const dt=(b-a)/n,headSpeed=1+(angular?.5/head.ring:0),selfSpeed=headSpeed+1;
  const selfGap=t=>length>LOCAL?separation(headInk(t),body(t,length+t-LOCAL)):{lo:Infinity,hi:Infinity};
  // Both the rigid head and retained shaft move. A shaft interval slides
  // along a unit-speed route; its Hausdorff speed is at most one. Bound the
  // gap throughout an interval using the endpoints and subdivide near contact.
  function interval(t0,t1,g0,g1,depth=0){
   if(g0.hi < -1e-6||g1.hi < -1e-6)return 'certain';
   if(Math.max(g0.lo,g1.lo)>selfSpeed*(t1-t0)+1e-7||Math.min(g0.lo,g1.lo)>selfSpeed*(t1-t0)/2+1e-7)return 'clear';
   if(depth===5)return 'possible';
   const mid=(t0+t1)/2,gm=selfGap(mid),l=interval(t0,mid,g0,gm,depth+1);
   if(l==='certain')return l;
   const r=interval(mid,t1,gm,g1,depth+1);
   return r==='certain'?r:l==='possible'||r==='possible'?'possible':'clear';
  }
  let prior=selfGap(a);
  if(prior.hi < -1e-6)self=0;
  for(let i=0;i<=n;i++){const t=a+dt*i,h=headInk(t);const padding=dt*.5*headSpeed+1e-7;
   samples.push(h.map(p=>({...p,e:padding})));
   if(i&&self===Infinity){const next=selfGap(t),hit=interval(t-dt,t,prior,next);if(hit==='certain')self=i;else if(hit==='possible'&&uncertain===Infinity)uncertain=i;prior=next;}
  }
  const value={samples,self,uncertain,box:bounds(samples.flat())};sweepCache.set(k,value);return value;
 }
 // Retained shaft occupies [offset, offset + length].
 function radialLength(k){const o=stops[k];return pieces.reduce((sum,p)=>sum+(p.r===Infinity?Math.max(0,Math.min(p.end,o+length)-Math.max(p.start,o)):0),0);}
 function isCircular(k){
  if(!angular||!Number.isInteger(k)||k<0||k>=stops.length)return false;
  const lo=stops[k],hi=lo+length,sign=last.sign;
  // Test the entire retained interval, not its head or rounded radial metric.
  // A positive shaft interval must follow one radius and one direction.
  return pieces.every(p=>Math.min(p.end,hi)-Math.max(p.start,lo)<=EPS||
    p.r===head.ring&&p.sign===sign);
 }
 return {length,angular,ring:angular?head.ring:null,stops,at,dir,pose,ink,inkAt,inkBox,sweep,radialLength,isCircular};
}
function overlaps(A,B){return separation(A,B).lo<=0;}
// A short-lived search may reuse identical route geometry and collision pairs
// across candidate boards. Default gameplay remains isolated. IDs are never
// reused after eviction, and both maps have hard entry bounds.
export function createSearchCache(g,{maxModels=96,maxPairs=250000}={}){
 if(!Number.isSafeInteger(maxModels)||maxModels<1||!Number.isSafeInteger(maxPairs)||maxPairs<1)throw Error('Invalid search cache limits');
 const routes=new Map(),pairs=new Map();let serial=0;
 return {g,pairs,maxPairs,model(path){const key=path.join(',');let row=routes.get(key);if(row){routes.delete(key);routes.set(key,row);return row;}row={model:route(g,path),id:serial++};if(routes.size>=maxModels)routes.delete(routes.keys().next().value);routes.set(key,row);return row;},stats:()=>({models:routes.size,pairs:pairs.size})};
}
export function createGame(g,paths,{cache=null}={}){
 if(!Array.isArray(paths)||!paths.length||paths.some(p=>!Array.isArray(p)||p.length<2||new Set(p).size!==p.length||p.some(n=>!Number.isInteger(n)||!g.nodes[n])))throw Error('Invalid paths');
 if(cache&&cache.g!==g)throw Error('Search cache geometry mismatch');
 const rows=paths.map((p,i)=>cache?cache.model(p):{model:route(g,p),id:i}),models=rows.map(r=>r.model),initial=models.map(m=>m.isCircular(0)?-1:0),pairCache=cache?.pairs??new Map();
 for(let i=0;i<models.length;i++)for(let j=0;j<i;j++)if(overlaps(models[i].ink(0),models[j].ink(0)))throw Error('Initial ink overlap');
 function firstExternal(i,k,j,l,s){const key=`${rows[i].id}:${k}/${rows[j].id}:${l}`;if(!pairCache.has(key)){const ink=models[j].ink(l);let hit=Infinity;if(!distant(s.box,models[j].inkBox(l)))for(let x=0;x<s.samples.length;x++)if(overlaps(s.samples[x],ink)){hit=x;break}if(pairCache.size>=(cache?.maxPairs??250000))pairCache.clear();pairCache.set(key,hit);}return pairCache.get(key);}
 function tap(state,id){const start=state[id];if(!Number.isInteger(start)||start<0)return {state,kind:'noop',id,from:start,to:start,offset:0};const m=models[id];let k=start;
  while(k<m.stops.length-1){const s=m.sweep(k);let external=Infinity,blocker=null;for(let j=0;j<state.length;j++)if(j!==id&&state[j]>=0){const hit=firstExternal(id,k,j,state[j],s);if(hit<external){external=hit;blocker=j;}}
   if(external!==Infinity||s.self!==Infinity||s.uncertain!==Infinity){if(Math.min(s.self,s.uncertain)<external)blocker=id;if(k===start)return {state,kind:'blocked',id,blocker,from:start,to:k,offset:m.stops[k]};const next=state.slice();next[id]=k;return {state:next,kind:'shift',id,blocker,from:start,to:k,offset:m.stops[k]};}
   k++;
   if(m.isCircular(k)){const next=state.slice();next[id]=-1;return {state:next,kind:"straighten",id,from:start,to:-1,offset:m.stops[k]};}
  }
  if(m.angular){if(k===start)return {state,kind:"blocked",id,blocker:id,from:start,to:k,offset:m.stops[k]};const next=state.slice();next[id]=k;return {state:next,kind:"shift",id,blocker:id,from:start,to:k,offset:m.stops[k]};}
  const next=state.slice();next[id]=-1;return {state:next,kind:'escape',id,from:start,to:-1,offset:m.stops[k]};
 }
 const solved=s=>Array.isArray(s)&&s.length===models.length&&models.every((m,i)=>s[i]===-1);
 const metrics=s=>({remaining:s.filter(k=>k>=0).length,tangled:s.filter((k,i)=>k>=0&&!models[i].isCircular(k)).length,radial:s.reduce((sum,k,i)=>sum+(k>=0?models[i].radialLength(k):0),0)});
 // Raw movement remains available for targeted physics tests only.
 const advance=(state,id)=>solved(state)?{state,id,kind:'noop',from:state[id],to:state[id],offset:0}:tap(state,id);
 return {models,initial,tap:advance,physicsTap:tap,solved,metrics,key:s=>s.join(','),stats:()=>({cachedPairs:pairCache.size})};
}
// A bounded search is NOT a proof of unsolvability. All successful witnesses
// must replay through exactly the same tap function as the browser.
export function solve(game,{budget=500,policy='mixed',start=game.initial}={}){
 if(!Number.isSafeInteger(budget)||budget<1||!['mixed','clear-only'].includes(policy))throw Error('Invalid solver options');
 if(!Array.isArray(start)||start.length!==game.models.length||game.models.some((m,i)=>!Number.isInteger(start[i])||start[i]<-1||start[i]>=m.stops.length))throw Error('Invalid solver start');
 // A clear never adds occupancy. Any available clear remains available
 // after other clears, so the maximal clear-only closure is order independent.
 if(policy==='clear-only'){let state=start,moves=[],visited=0;
  while(visited<budget){visited++;if(game.solved(state))return {status:'solved',moves,visited};let next=null;
   for(let id=0;id<state.length;id++)if(state[id]>=0){const m=game.tap(state,id);if(m.to===-1&&m.state!==state){next=m;break;}}
   if(!next)return {status:'exhausted',moves:[],visited};moves.push({id:next.id,kind:next.kind});state=next.state;
  }return {status:game.solved(state)?'solved':'budget',moves:game.solved(state)?moves:[],visited};
 }
 const seen=new Set(),stack=[{state:start,moves:[]}];let visited=0;
 while(stack.length&&visited<budget){const {state,moves}=stack.pop(),key=game.key(state);if(seen.has(key))continue;seen.add(key);visited++;
  if(game.solved(state))return {status:'solved',moves,visited};
  const choices=[];for(let id=0;id<state.length;id++)if(state[id]>=0){const m=game.tap(state,id);if(m.state===state||seen.has(game.key(m.state)))continue;choices.push(m);}
  // Prefer removal; then try larger shifts first. DFS keeps witnesses small
  // and retains alternatives for escaping player-created deadlocks.
  for(const m of choices)m.rank=game.metrics(m.state);
  choices.sort((a,b)=>Number(game.solved(a.state))-Number(game.solved(b.state))||b.rank.tangled-a.rank.tangled||b.rank.radial-a.rank.radial||Number(a.to===-1)-Number(b.to===-1)||b.id-a.id);
  for(const m of choices)stack.push({state:m.state,moves:[...moves,{id:m.id,kind:m.kind}]});
 }
 return {status:stack.length?'budget':'exhausted',moves:[],visited};
}
export function replayState(game,moves){let s=game.initial;for(const x of moves){const m=game.tap(s,x.id);if(m.state===s||m.kind!==x.kind)throw Error('Invalid witness');s=m.state;}return s;}
export function replay(game,moves){return game.solved(replayState(game,moves));}

// The history stores whole checkpoint vectors, so Undo also resurrects an
// escaped or dissolved arrow. No-op taps never pollute the history.
export function createSession(game){
 let state=game.initial.slice(),history=[],actions=[],undoCount=0;
 return {get state(){return state},get moves(){return history.length},get undoCount(){return undoCount},
  move(id){const m=game.tap(state,id);if(m.state!==state){history.push(state);actions.push(id);state=m.state;}return m;},
  undo(){if(!history.length)return false;state=history.pop();actions.pop();undoCount++;return true;},
  restart(){state=game.initial.slice();history=[];actions=[];undoCount=0;},
  snapshot(){return {actions:actions.slice(),undoCount};},
  restore(saved){
   if(!saved||!Array.isArray(saved.actions)||!Number.isSafeInteger(saved.undoCount)||saved.undoCount<0||saved.actions.length>game.models.reduce((n,m)=>n+m.stops.length,0))throw Error('Invalid session');
   let next=game.initial.slice();const previous=[];
   for(const id of saved.actions){if(!Number.isInteger(id)||id<0||id>=next.length)throw Error('Invalid action');const m=game.tap(next,id);if(m.state===next)throw Error('Invalid action');previous.push(next);next=m.state;}
   state=next;history=previous;actions=saved.actions.slice();undoCount=saved.undoCount;
  }};
}

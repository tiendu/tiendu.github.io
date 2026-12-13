// Offline factory: replay-certified growth and local interweaving.
// Shared by offline tooling and the separately loaded generation worker.
// A search budget is not a proof.
import {createGame,solve,replayState} from '../engine/engine.mjs';
export function rng(seed){let s=seed>>>0;return ()=>{s=(Math.imul(s,1664525)+1013904223)>>>0;return s/0x100000000;};}

const pick=(a,r)=>a[Math.floor(r()*a.length)];
const occupancy=(g,paths)=>new Set(paths.flat()).size/g.nodes.length;
const copy=paths=>paths.map(p=>p.slice());
const neighbors=(g,n)=>g.near[n];
// Canonicalize the board's common lattice symmetries; arrow order is not
// part of identity. The nested layout permits rotations by 2π/inner ring count.
export function canonicalKey(g,paths){
 const indices=new Map(g.levels.flatMap((ring,r)=>ring.map((n,j)=>[n,[r,j]]))),keys=[];
 for(const sign of [1,-1])for(let k=0;k<g.levels[0].length;k++){
  keys.push(paths.map(p=>p.map(n=>{const [r,j]=indices.get(n),ring=g.levels[r],v=sign*j+k*ring.length/g.levels[0].length;return ring[((v%ring.length)+ring.length)%ring.length];}).join(',')).sort().join('|'));
 }
 return keys.sort()[0];
}
const effective=(game,s)=>s.flatMap((k,id)=>{if(k<0)return [];const m=game.tap(s,id);return m.state===s?[]:[m];});

export const POLICIES=['random','greedy','escape-first','straighten-first','peeling'];
export function policyTrials(game,{trials=32,seed=901,policy='random'}={}){
 if(!POLICIES.includes(policy)||!Number.isSafeInteger(trials)||trials<1)throw Error('Invalid policy');
 const random=rng(seed);let wins=0,deadEnds=0,moves=0,shifts=0,backslides=0,retained=0,actualStraightened=0;
 const angularDistance=(a,b)=>Math.abs(Math.atan2(Math.sin(a-b),Math.cos(a-b)));
 for(let t=0;t<trials;t++){
  let state=game.initial,focus=random()*2*Math.PI,straightened=new Set();
  while(!game.solved(state)){
   let choices=effective(game,state);if(!choices.length){deadEnds++;break;}
   const before=game.metrics(state);
   if(policy!=='random'){
    const scores=choices.map(m=>{const a=game.metrics(m.state),model=game.models[m.id],became=m.to>=0&&!model.isCircular(state[m.id])&&model.isCircular(m.to),h=model.at(model.length+model.stops[state[m.id]]);
     if(policy==='greedy')return a.tangled*1000+a.radial;
     if(policy==='escape-first')return (m.kind==='escape'?0:m.to<0?1:2)*100000+a.tangled*1000+a.radial;
     if(policy==='straighten-first')return Number(!became)*100000+a.tangled*1000+a.radial;
     return angularDistance(Math.atan2(h[1],h[0]),focus);
    });const best=Math.min(...scores);choices=choices.filter((_,i)=>Math.abs(scores[i]-best)<1e-8);
   }
   const m=pick(choices,random),model=game.models[m.id];if(game.metrics(m.state).radial>before.radial+1e-8)backslides++;
   if(m.kind==='shift'){shifts++;if(!model.isCircular(state[m.id])&&model.isCircular(m.to))straightened.add(m.id);}moves++;state=m.state;
  }
  if(game.solved(state)){wins++;retained+=game.metrics(state).remaining/game.models.length;actualStraightened+=[...straightened].filter(id=>state[id]>=0).length/game.models.length;}
 }
 return {trials,wins,deadEnds,moves,shifts,backslides,meanRetainedRatio:wins?retained/wins:null,meanNewlyStraightenedRatio:wins?actualStraightened/wins:null};
}

// Begin with separated, fully circular strands; leave gaps for reverse bends.
// Bending/adding a tail is a proposal, not an inverse physics move. Admission
// always requires the actual maximal-tap engine to replay a complete witness.
export function ringPartition(g,random){
 const paths=[];
 for(const ring of g.levels){
  const offset=Math.floor(random()*ring.length),nodes=ring.map((_,i)=>ring[(i+offset)%ring.length]);
  for(let i=0;i<nodes.length;){const n=Math.min(nodes.length-i,3+Math.floor(random()*5));if(n>=2){const p=nodes.slice(i,i+n);paths.push(random()<.5?p:p.reverse());}i+=n+1;}
 }
 return paths;
}

// Mutations preserve a disjoint simple lattice partition. No teleportation,
// special ring release or synthetic dependency is added to the game.
export function propose(g,paths,random){
 const p=copy(paths),used=new Set(p.flat()),op=Math.floor(random()*7),i=Math.floor(random()*p.length),a=p[i];
 if(!a)return null;
 const tail=random()<.5,endpoint=tail?a[0]:a.at(-1),free=neighbors(g,endpoint).filter(n=>!used.has(n));
 if(op===0||op===1){ // grow the head or bend/extend the tail
  if(!free.length)return null;const n=pick(free,random);tail?a.unshift(n):a.push(n);
 }else if(op===2){ // trim one end, opening a gap for other strands
  if(a.length<=2)return null;tail?a.shift():a.pop();
 }else if(op===3){a.reverse();}
 else if(op===4){ // fill a vacant path, biased toward unused radial connections
  const starts=g.nodes.filter(n=>!used.has(n.id)&&neighbors(g,n.id).some(v=>!used.has(v))).map(n=>n.id);if(!starts.length)return null;
  const q=[pick(starts,random)],limit=2+Math.floor(random()*5);
  while(q.length<limit){const options=neighbors(g,q.at(-1)).filter(n=>!used.has(n)&&!q.includes(n));if(!options.length)break;q.push(pick(options,random));}
  if(q.length<2)return null;p.push(q);
 }else if(op===5){ // move an endpoint across a radial edge or along a ring
  if(a.length<3)return null;const old=tail?a.shift():a.pop(),base=tail?a[0]:a.at(-1),options=neighbors(g,base).filter(n=>!used.has(n)&&n!==old);if(!options.length)return null;const n=pick(options,random);tail?a.unshift(n):a.push(n);
 }else{ // split a long strand; more interlocking choices, same coverage
  if(a.length<4)return null;const at=2+Math.floor(random()*(a.length-3)),b=a.splice(at);if(random()<.5)b.reverse();p.push(b);
 }
 return p;
}

// Bounded first-action recovery. Exhausted branches are proven bad within
// this model; an unfinished search stays unknown, never counted as deadlock.
export function firstActionRecovery(game,{budget=300}={}){
 const choices=effective(game,game.initial),r={total:choices.length,solved:0,exhausted:0,budget:0};
 for(const m of choices){const result=solve(game,{budget,start:m.state});r[result.status]++;}
 return r;
}
export function certifyCandidate(g,paths,{budget=600,clearBudget=1200,trials=0,seed=901,witness=null,recoveryBudget=0}={}){
 let game;try{game=createGame(g,paths);}catch{return null;}
 if(game.solved(game.initial))return null;
 let result=null,terminal;
 if(witness){try{terminal=replayState(game,witness);if(game.solved(terminal))result={status:'solved',moves:witness,visited:0};}catch{}}
 if(!result){result=solve(game,{budget});if(result.status!=='solved')return null;terminal=replayState(game,result.moves);}
 if(!game.solved(terminal))throw Error('Witness replay failed');
 const clear=solve(game,{budget:clearBudget,policy:'clear-only'}),initial=game.metrics(game.initial),end=game.metrics(terminal);
 let state=game.initial,straightened=0,shifts=0,backslides=0,maxRun=0,run=0,lastSector=-1;const sectors=new Set();
 for(const move of result.moves){const model=game.models[move.id],head=model.at(model.length+model.stops[state[move.id]]),angle=(Math.atan2(head[1],head[0])+2*Math.PI+1e-8)%(2*Math.PI),sector=Math.floor(angle/(Math.PI/4));sectors.add(sector);run=sector===lastSector?run+1:1;maxRun=Math.max(run,maxRun);lastSector=sector;
  const m=game.tap(state,move.id);if(m.kind==='shift'){shifts++;if(!model.isCircular(state[move.id])&&model.isCircular(m.to))straightened++;}if(game.metrics(m.state).radial>game.metrics(state).radial+1e-8)backslides++;state=m.state;}

 const freeEscapes=game.initial.filter((_,id)=>game.tap(game.initial,id).kind==='escape').length;
 const r={paths:copy(paths),moves:result.moves,occupancy:occupancy(g,paths),initial,terminal:end,shifts,straightened,clearOnly:clear.status,visited:result.visited,backslides,sectors:sectors.size,maxSectorRun:maxRun,freeEscapes};
 if(trials){for(const policy of POLICIES)r[policy]=policyTrials(game,{trials,seed,policy});}
 if(recoveryBudget)r.recovery=firstActionRecovery(game,{budget:recoveryBudget});
 return r;
}

// Selection rewards constrained openings, actual straightening and a proven need to shift.
// Coverage within the aesthetic range earns no extra reward.
// Counts and bot success are descriptive; they do not constitute human ratings.
function score(c,target){return -80*(c.freeEscapes/c.paths.length)-100*Math.max(0,.70-c.occupancy,c.occupancy-.90)+Math.min(c.initial.tangled,12)*.5+Math.min(c.straightened,6)*2+Number(c.clearOnly==='exhausted')*8+Math.min(c.terminal.remaining,6)*.5-Math.max(0,c.paths.length-target)*.8;}
function growVacancy(g,paths,random,target){
 const used=new Set(paths.flat()),extensions=paths.flatMap((p,i)=>[true,false].flatMap(tail=>neighbors(g,tail?p[0]:p.at(-1)).filter(n=>!used.has(n)).map(n=>({i,tail,n}))));
 if(!extensions.length||paths.length<target&&random()<.25){
  const starts=g.nodes.filter(n=>!used.has(n.id)&&neighbors(g,n.id).some(v=>!used.has(v))).map(n=>n.id);if(!starts.length)return null;
  const p=copy(paths),a=pick(starts,random),q=[a,pick(neighbors(g,a).filter(n=>!used.has(n)),random)];p.push(q);return p;
 }
 const {i,tail,n}=pick(extensions,random),p=copy(paths);tail?p[i].unshift(n):p[i].push(n);return p;
}
export function buildFactory(g,seeds,{seed=901,attempts=100,budget=500,clearBudget=1200,trials=32,target=12,beam=5}={}){
 if(!Number.isSafeInteger(attempts)||attempts<0||!Number.isSafeInteger(beam)||beam<1)throw Error('Invalid factory limits');
 const random=rng(seed),pool=[],seen=new Set();let evaluated=0,accepted=0;
 function offer(paths,witness=null){const key=canonicalKey(g,paths);if(seen.has(key))return;seen.add(key);evaluated++;
  const c=certifyCandidate(g,paths,{budget,clearBudget,witness});if(!c||c.initial.tangled<2||!c.straightened||!c.terminal.remaining)return;accepted++;pool.push(c);pool.sort((a,b)=>score(b,target)-score(a,target));if(pool.length>beam)pool.pop();}
 for(const s of seeds)offer(s.paths,s.moves);
 // Seed-free construction: bend several independent tails into free neighboring
 // rings. These are proposals, not certified inverse moves.
 for(let k=0;k<Math.min(12,Math.ceil(attempts/8));k++){
  const p=ringPartition(g,random),used=new Set(p.flat()),bent=new Set();
  for(let j=0;j<2+Math.floor(k/4);j++){
   const options=p.flatMap((a,i)=>bent.has(i)?[]:neighbors(g,a[0]).filter(n=>!used.has(n)&&g.nodes[n].ring!==g.nodes[a[0]].ring).map(n=>[i,n]));
   if(!options.length)break;const [i,n]=pick(options,random);p[i].unshift(n);used.add(n);bent.add(i);
  }
  if(bent.size>=2)offer(p);
 }
 for(let k=0;k<attempts;k++){
  if(!pool.length)break;const base=pick(pool,random);let p=base.occupancy<.80&&random()<.55?growVacancy(g,base.paths,random,target):propose(g,base.paths,random);if(!p)continue;
  if(random()<.2)p=propose(g,p,random)??p;offer(p,base.moves);
 }
 const candidates=pool.map(c=>certifyCandidate(g,c.paths,{budget,clearBudget,trials,seed,witness:c.moves}));
 return {seed,attempts,evaluated,accepted,candidates};
}

// Independent families: generate separated ring partitions, weave several
// tails through adjacent vacant nodes, then grow each accepted family alone.
// A family may fail its entire search budget; no admission without replay.
export function buildIndependent(g,{seed=8617,attempts=100,budget=80,clearBudget=300,trials=8,target=12,beam=5,growth=35}={}){
 const random=rng(seed),candidates=[],seen=new Set();let evaluated=0,accepted=0;
 for(let i=0;i<attempts&&candidates.length<beam;i++){
  const paths=ringPartition(g,random),used=new Set(paths.flat()),bent=new Set();
  for(let j=0;j<Math.min(target,3+i%3);j++){
   const opts=paths.flatMap((p,k)=>bent.has(k)?[]:g.near[p[0]].filter(n=>!used.has(n)&&g.nodes[p[0]].ring!==g.nodes[n].ring).map(n=>[k,n]));
   if(!opts.length)break;const [k,n]=pick(opts,random);paths[k].unshift(n);used.add(n);bent.add(k);
  }
  if(bent.size<3)continue;evaluated++;
  let c=certifyCandidate(g,paths,{budget,clearBudget:Math.min(clearBudget,100)});
  if(!c||c.moves.length<4||!c.straightened||!c.terminal.remaining)continue;
  for(let k=0;k<growth;k++){
   const p=propose(g,c.paths,random);if(!p||occupancy(g,p)<Math.min(.70,c.occupancy-.025))continue;evaluated++;
   const next=certifyCandidate(g,p,{budget:Math.min(budget,50),clearBudget:Math.min(clearBudget,80),witness:c.moves});
   if(next&&next.moves.length>=5&&next.straightened&&next.terminal.remaining&&next.initial.tangled>=3&&score(next,target)>=score(c,target))c=next;
  }
  c=certifyCandidate(g,c.paths,{budget,clearBudget,trials,seed,witness:c.moves});if(!c)continue;
  const key=canonicalKey(g,c.paths);if(seen.has(key))continue;seen.add(key);accepted++;candidates.push(c);
 }
 return {seed,attempts,evaluated,accepted,candidates};
}

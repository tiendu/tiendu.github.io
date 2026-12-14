// Bounded offline adversarial search, never writes the live catalogue.
// Keep solvable near-misses as parents, but publish only full gate passes.
import {readFileSync,writeFileSync} from 'node:fs';
import {geometryFor} from '../engine/geometry.mjs';
import {solve,createSearchCache} from '../engine/engine.mjs';
import {admission,verifyWitness,interweavingProfile} from './live-quality.mjs';
import {progressionProfile,sustainedGate} from './progression.mjs';
import {interactionProof,EVIL_CHALLENGE} from './interaction.mjs';
import {canonicalKey,rng,propose,policyTrials,POLICIES} from './factory.mjs';
import {rewire} from './quality.mjs';
import {edges,minimumLayoutDistance,slideCut,twistRegion} from './diversity.mjs';
const args={},files=[];
for(const x of process.argv.slice(2)){if(x.startsWith('--')){const m=x.match(/^--([^=]+)=(.*)$/);if(!m)throw Error('Use --name=value');args[m[1]]=m[2];}else files.push(x);}
const num=(k,d,min=1)=>{const n=Number(args[k]??d);if(!Number.isSafeInteger(n)||n<min)throw Error('Invalid '+k);return n;};
if(!args.output)throw Error('Provide --output=NEW_FILE');
const read=f=>JSON.parse(readFileSync(f,'utf8')),g=geometryFor('evil'),attempts=num('attempts',300),seed=num('seed',9011,0),budget=num('budget',100),limit=num('limit',12),random=rng(seed),pick=a=>a[Math.floor(random()*a.length)];
const catalogue=read(new URL('../data/catalog.json',import.meta.url)),certs=read(new URL('./certificates.json',import.meta.url)).boards;
const original=catalogue.filter(b=>b.d==='evil').map(b=>({...b,moves:certs.find(c=>c.id===b.id)?.moves}));
const proposals=files.flatMap(f=>read(f).filter(r=>r.d==='evil').flatMap(r=>r.candidates));
const cache=createSearchCache(g),source=[...original,...proposals],refs=original.map(b=>edges(b.paths)),seen=new Set(),pool=[],out=[];let evaluated=0,solved=0,profiled=0;
function repair(game,hint){let state=game.initial,moves=[];for(const x of hint??[]){if(game.solved(state))break;if(!Number.isInteger(x?.id)||state[x.id]===undefined||state[x.id]<0)continue;const m=game.tap(state,x.id);if(m.state!==state){moves.push({id:m.id,kind:m.kind});state=m.state;}}
 if(game.solved(state))return moves;const tail=solve(game,{start:state,budget:Math.max(1,Math.floor(budget/3))});if(tail.status==='solved')return [...moves,...tail.moves];const r=solve(game,{budget});return r.status==='solved'?r.moves:null;}
function offer(paths,hint){
 const a=admission('evil',paths,{cache});if(!a)return;const key=canonicalKey(g,paths);if(seen.has(key))return;seen.add(key);evaluated++;
 const moves=repair(a.game,hint);if(!moves)return;solved++;
 const progression=progressionProfile(a.game,moves);if(!sustainedGate('evil',progression))return;profiled++;
 const proof=interactionProof(a.game),gate=EVIL_CHALLENGE,train=Object.fromEntries(POLICIES.map(policy=>[policy,policyTrials(a.game,{policy,seed:gate.seeds[1],trials:gate.trials}).wins]));
 const distance=minimumLayoutDistance(g,paths,refs);
 const score=3*train.random+3*train.peeling+train.greedy+train['escape-first']+train['straighten-first']+6*Math.max(0,gate.minimumCycles-proof.mandatoryDistinctShifts)-.1*proof.mandatoryDistinctShifts-.03*progression.distinctShifted-.04*progression.maxShiftRun-.2*interweavingProfile(g,paths).bridges-24*Math.min(.32,distance);
 const c={d:'evil',paths,moves,occupancy:a.occupancy,progression,proof,train,score};pool.push(c);pool.sort((a,b)=>a.score-b.score);if(pool.length>25)pool.pop();
 if(proof.mandatoryDistinctShifts<gate.minimumCycles||Math.max(...Object.values(train))>gate.maxWins||distance<.10-1e-9)return;
 const v=verifyWitness('evil',paths,moves);if(!v)return;out.push({...c,challenge:v.challenge});refs.push(edges(paths));console.log(JSON.stringify({accepted:out.length,score,proof:proof.mandatoryDistinctShifts,train}));
}
for(const b of source){if(out.length>=limit)break;offer(b.paths,b.moves);}
for(let i=0;i<attempts&&out.length<limit;i++){
 const base=pool.length&&random()<.9?pick(pool.slice(0,random()<.8?8:25)):pick(source);if(!base)break;let paths=base.paths.map(p=>p.slice()),hint=base.moves;
 if(random()<.25)paths=twistRegion(g,paths,random)??paths;
 const count=1+Math.floor(random()*6);for(let j=0;j<count;j++){
  const op=random();if(op<.4){const k=Math.floor(random()*paths.length),p=paths[k];if(p.length>2&&random()<.55){const q=random()<.5?p.slice(1):p.slice(0,-1);if(q.some(n=>g.nodes[n].ring!==g.nodes[q[0]].ring))paths[k]=q;}else if(random()<.65)paths[k]=p.slice().reverse();else if(paths.length>22){paths=paths.filter((_,i)=>i!==k);hint=hint?.filter(x=>x.id!==k).map(x=>({...x,id:x.id-(x.id>k)}));}}
  else if(op<.7)paths=rewire(g,paths,random)??paths;else if(op<.88)paths=slideCut(g,paths,random)??paths;else paths=propose(g,paths,random)??paths;
 }
 offer(paths,hint);
}
writeFileSync(args.output,JSON.stringify([{d:'evil',seed,attempts,evaluated,solved,profiled,candidates:out}],null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({evaluated,solved,profiled,accepted:out.length}));

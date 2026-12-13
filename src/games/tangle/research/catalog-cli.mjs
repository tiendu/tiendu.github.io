// Offline catalogue builder. Usage: node .../catalog-cli.mjs --catalog=... --certificates=... report.json ...
// Reports are untrusted proposals. Re-certify every selected board before export.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {geometryFor} from '../engine/geometry.mjs';
import {createGame,replayState} from '../engine/engine.mjs';
import {canonicalKey,certifyCandidate} from './factory.mjs';
import {GATES,verifyWitness} from './live-quality.mjs';
const opts={},files=[];for(const arg of process.argv.slice(2)){if(arg.startsWith('--')){const at=arg.indexOf('=');if(at<0)throw Error('Use --name=value');opts[arg.slice(2,at)]=arg.slice(at+1);}else files.push(arg);}
const integer=(name,def,min=1)=>{const x=Number(opts[name]??def);if(!Number.isSafeInteger(x)||x<min)throw Error(`Invalid ${name}`);return x;};
const levels=['easy','medium','hard','evil'],tags=['E','M','H','X'],perLevel=integer('per-level',2),budget=integer('budget',600),clearBudget=integer('clear-budget',2000),trials=integer('trials',50),seed=integer('seed',901,0),recoveryBudget=integer('recovery-budget',120,0),min=Number(opts['min-occupancy']??.8);
if((!files.length&&opts['include-current']!=='true')||!opts.catalog||!opts.certificates||!Number.isFinite(min)||min<0||min>1)throw Error('Provide reports, output paths and valid occupancy');
const minTangledRatio=Number(opts['min-tangled-ratio']??0),minTangled=integer('min-tangled',0,0);
if(!Number.isFinite(minTangledRatio)||minTangledRatio<0||minTangledRatio>1)throw Error('Invalid minimum tangled ratio');
const benchmarkHash=createHash('sha256');for(const file of ['../engine/engine.mjs','../engine/geometry.mjs','../engine/physics.mjs','./factory.mjs'])benchmarkHash.update(file+'\0').update(readFileSync(new URL(file,import.meta.url))).update('\0');const benchmarkSignature=benchmarkHash.digest('hex');
const existing=[],reuse=opts['reuse-current-certificates']==='true';
if(reuse&&opts['include-current']!=='true')throw Error('Certificate reuse requires include-current');
const input=files.flatMap(f=>JSON.parse(readFileSync(f,'utf8')).flatMap(r=>r.candidates.map(c=>({...c,d:r.d}))));
if(opts['include-current']==='true'){const current=JSON.parse(readFileSync(new URL('../data/catalog.json',import.meta.url),'utf8')),source=JSON.parse(readFileSync(new URL('./certificates.json',import.meta.url),'utf8')),witnesses=source.boards;if(reuse&&source.policy.benchmarkSignature!==benchmarkSignature)throw Error('Certificate reuse requires matching engine and benchmark source; recertify without reuse');if(reuse&&Object.entries({trials,seed,budget,clearBudget,recoveryBudget}).some(([k,v])=>source.policy[k]!==v))throw Error('Certificate reuse requires matching benchmark options');for(const b of current){const c=witnesses.find(x=>x.id===b.id);if(!c)throw Error('Missing witness '+b.id);existing.push({...c,...b});}}
const catalog=[],certificates=[];
const edges=paths=>new Set(paths.flatMap(p=>p.slice(1).map((n,i)=>`${Math.min(p[i],n)}:${Math.max(p[i],n)}`)));
const distance=(a,b)=>1-[...a].filter(x=>b.has(x)).length/new Set([...a,...b]).size;
function edgeSymmetries(g,paths){
 const indices=new Map(g.levels.flatMap((ring,r)=>ring.map((n,j)=>[n,[r,j]]))),all=[];
 for(const sign of [1,-1])for(let k=0;k<g.levels[0].length;k++)all.push(edges(paths.map(p=>p.map(n=>{const [r,j]=indices.get(n),ring=g.levels[r],v=sign*j+k*ring.length/g.levels[0].length;return ring[((v%ring.length)+ring.length)%ring.length];}))));
 return all;
}
// Optional, deliberately coarse bot screen for new admissions only. Published
// IDs are grandfathered. This is not a substitute for human calibration.
function passesScreen(c,d){
 const rates=['random','greedy','escape-first','straighten-first','peeling'].map(p=>c[p].wins/c[p].trials);
 if(d==='easy')return rates[1]>=.5;
 if(d==='medium')return Math.min(...rates)<1;
 return Math.max(...rates)<=.75;
}
function rank(c,d){const random=c.random?.trials?c.random.wins/c.random.trials:0,greedy=c.greedy?.trials?c.greedy.wins/c.greedy.trials:0;return c.occupancy*100+(opts['strategic-rank']==='true'?100*(c.initial?.tangled??0)/c.paths.length:0)+(d==='easy'?random*35+greedy*15:d==='medium'?random*12+greedy*8:0);}
for(const [j,d] of levels.entries()){
 const g=geometryFor(d),seen=new Set(),selected=[],published=existing.filter(c=>c.d===d);
 if(published.length>perLevel)throw Error(`Quota ${perLevel} would drop existing ${d} seeds`);
 const candidates=[...published,...input.filter(c=>c.d===d&&c.occupancy>=min).sort((a,b)=>rank(b,d)-rank(a,d))];
 for(const proposal of candidates){if(selected.length>=perLevel)break;
  const keep=published.includes(proposal),key=canonicalKey(g,proposal.paths);
  if(seen.has(key)){if(keep)throw Error(`Duplicate published geometry: ${proposal.id}`);continue;}
  const e=edges(proposal.paths),variants=edgeSymmetries(g,proposal.paths);
  if(!keep&&selected.some(s=>variants.some(v=>distance(s.edges,v)<.10)))continue;
  let c;if(keep&&reuse){const game=createGame(g,proposal.paths),end=replayState(game,proposal.moves);if(game.solved(game.initial)||!game.solved(end)||JSON.stringify(game.metrics(end))!==JSON.stringify(proposal.terminal)||JSON.stringify(game.metrics(game.initial))!==JSON.stringify(proposal.initial)||proposal.occupancy!==new Set(proposal.paths.flat()).size/g.nodes.length)throw Error(`Published certificate replay mismatch: ${proposal.id}`);const {id,d:level,...metrics}=proposal;c=metrics;}else c=certifyCandidate(g,proposal.paths,{budget,clearBudget,trials,seed,witness:proposal.moves,recoveryBudget});
  if(!c||c.occupancy<min||!c.straightened||!c.terminal.remaining||c.initial.tangled<2||(!keep&&(c.moves.length<({easy:5,medium:10,hard:15,evil:25}[d])||opts['require-shift-proof']==='true'&&c.clearOnly!=='exhausted'))){if(keep)throw Error(`Published seed cannot be recertified under these options: ${proposal.id}`);continue;}
  // A changed witness is allowed, but existing paths and their order are not.
  if(!verifyWitness(d,c.paths,c.moves)){if(keep)throw Error(`Published puzzle failed live admission: ${proposal.id}`);continue;}
  if(!keep&&(c.initial.tangled<minTangled||c.initial.tangled/c.paths.length<Math.max(minTangledRatio,GATES[d].ratio)))continue;
  if(!keep&&opts['screen-difficulty']==='true'&&!passesScreen(c,d))continue;
  const canonicalId=`${tags[j]}-${createHash('sha256').update(key).digest('hex').slice(0,12)}`;
  const id=keep?proposal.id:canonicalId;
  if(catalog.some(b=>b.id===id))throw Error(`Catalogue ID collision: ${id}`);
  seen.add(key);
  const {paths,...metrics}=c;catalog.push({id,d,paths});certificates.push({id,d,...metrics});selected.push({edges:e});console.log(JSON.stringify({id,d,arrows:paths.length,occupancy:c.occupancy,shifts:c.shifts,straightened:c.straightened,clearOnly:c.clearOnly,random:c.random,greedy:c.greedy,recovery:c.recovery}));
 }
 if(selected.length<published.length)throw Error(`Missing published ${d} seeds`);
 if(!selected.length)throw Error(`No certified ${d} board; no catalogue written`);
}
writeFileSync(opts.catalog,JSON.stringify(catalog)+'\n');writeFileSync(opts.certificates,JSON.stringify({policy:{trials,seed,budget,clearBudget,recoveryBudget,minOccupancy:min,newAdmissionDifficultyScreen:opts['screen-difficulty']==='true',minNewTangled:minTangled,minNewTangledRatio:minTangledRatio,strategicRank:opts['strategic-rank']==='true',reusedPublishedBenchmarks:reuse,benchmarkSignature},boards:certificates},null,2)+'\n');

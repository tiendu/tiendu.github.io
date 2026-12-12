import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import catalog from '../data/catalog.mjs';
import {geometryFor} from '../engine/geometry.mjs';
import {LEVELS} from '../engine/profiles.mjs';
import {buildBank,assemble} from './bank.mjs';
import {certify,improve} from './mutation.mjs';
import {rng} from './rng.mjs';
import {exactFocus,greedyFocus} from '../research/focus.mjs';
import {evaluate} from '../research/information.mjs';

// Offline only. One pipeline, four profiles. Candidates are never installed
// automatically: the anti-peeling/observation proxies lack human calibration.
export function scoreCandidate(g,b){const focus=exactFocus(g,b.paths,b.deps);const greedy=greedyFocus(g,b.paths,b.deps);const observation=evaluate(g,b.paths,b.deps);return {focus:focus.minimum,focusLowerBound:focus.lowerBound,greedyVisits:greedy.visits,greedyMaxRun:greedy.maxRun,queries:observation.queries,forced:observation.forced,noUnlock:observation.noUnlock,multiUnlock:observation.multiUnlock,effort:Math.min(b.challenge.effort,b.challenge2.effort),traceEffort:Math.min(b.challenge.traceEffort,b.challenge2.traceEffort)}}
export function generate({bank,level,seed=1,attempts=20,budget=120}){
 if(!Object.hasOwn(LEVELS,level)||!Number.isSafeInteger(seed)||!Number.isInteger(attempts)||attempts<1||!Number.isInteger(budget)||budget<1)throw Error('Invalid factory options');
 const roots=bank.boards.filter(b=>b.d===level);if(!roots.length)throw Error('Empty level bank');const g=geometryFor(level),random=rng(seed),seen=new Set(roots.map(b=>b.fingerprint)),out=[];let assembled=0,mutated=0;
 for(let i=0;i<attempts;i++){const host=roots[Math.floor(random()*roots.length)];const raw=assemble(bank,host,random);let b=raw?certify(g,level,raw):null;if(b&&!seen.has(b.fingerprint)){assembled++}else{b=improve(g,level,host.paths,Math.floor(random()*0x100000000),{budget,shortlist:6,exclude:[...seen]}).board;if(b&&!seen.has(b.fingerprint))mutated++}
  if(!b||seen.has(b.fingerprint))continue;const scores=scoreCandidate(g,b);seen.add(b.fingerprint);out.push({d:level,paths:b.paths,family:`factory-${seed}-${i}`,source:host.id??host.family,fingerprint:b.fingerprint,metrics:b.metrics,scores});
 }
 // Keep several objectives visible. Sorting is provisional; no auto promotion.
 out.sort((a,b)=>b.scores.traceEffort-a.scores.traceEffort||b.scores.focusLowerBound-a.scores.focusLowerBound||b.scores.queries-a.scores.queries);
 return {level,seed,attempts,budget,assembled,mutated,candidates:out};
}
async function cli(){const [level='evil',seed='1',attempts='20',output='tangle-candidates.json',budget='120']=process.argv.slice(2);const extra=JSON.parse(await readFile(new URL('../research/candidates.json',import.meta.url),'utf8'));const bank=buildBank([...catalog,...extra]);const result=generate({bank,level,seed:Number(seed),attempts:Number(attempts),budget:Number(budget)});const index={boards:bank.boards.length,modules:[...bank.modules.values()].reduce((s,x)=>s+x.length,0),pieces:bank.pieces.size,rejected:bank.rejected,duplicates:bank.duplicates};await writeFile(output,JSON.stringify({index,...result},null,2)+'\n');console.log(JSON.stringify({index,level:result.level,assembled:result.assembled,mutated:result.mutated,candidates:result.candidates.length}));}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await cli();

// Reproduce the frozen selected holdout outputs, not a new optimization search.
// Usage: node scripts/benchmark-unarrow-v8.mjs [--all] [--jobs=4]
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {performance} from 'node:perf_hooks';
import {isMainThread,Worker,parentPort,workerData} from 'node:worker_threads';
import {buildPuzzle,difficultyForSeed} from '../src/games/unarrow/puzzle-v8.mjs';
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
function check(row){
  const t=performance.now(),p=buildPuzzle(row.seed),ms=performance.now()-t;
  const actual={source:p.source,arrows:sha(p.arrows),metrics:sha(p.metrics),connectivity:sha(p.connectivity)};
  const mismatch=Object.keys(actual).filter(k=>actual[k]!==row[k]);
  return {seed:row.seed,source:p.source,ms,mismatch,passed:p.metrics.passed&&mismatch.length===0};
}
if(!isMainThread){for(const row of workerData){try{parentPort.postMessage(check(row));}catch(e){parentPort.postMessage({seed:row.seed,passed:false,error:String(e)});}}}
else{
  const {rows}=JSON.parse(readFileSync(new URL('../src/games/unarrow/benchmarks/u8-holdout-golden.json',import.meta.url),'utf8'));
  const all=process.argv.includes('--all'),selected=all?rows:Object.keys({easy:1,medium:1,hard:1,evil:1}).map(d=>rows.find(r=>difficultyForSeed(r.seed)===d));
  const arg=process.argv.find(s=>s.startsWith('--jobs=')),jobs=arg?Number(arg.slice(7)):1;
  if(!Number.isInteger(jobs)||jobs<1||jobs>16)throw Error('Invalid jobs');
  const results=[],started=performance.now();
  await Promise.all(Array.from({length:Math.min(jobs,selected.length)},(_,i)=>new Promise((resolve,reject)=>{
    const worker=new Worker(new URL(import.meta.url),{workerData:selected.filter((_,j)=>j%jobs===i)});
    worker.on('message',r=>{results.push(r);console.log(JSON.stringify(r));});worker.on('error',reject);worker.on('exit',code=>code===0?resolve():reject(Error('Worker exited '+code)));
  })));
  const summary={tested:results.length,passed:results.filter(r=>r.passed).length,wallMs:performance.now()-started,jobs,byDifficulty:{}};
  for(const d of ['easy','medium','hard','evil']){const r=results.filter(x=>difficultyForSeed(x.seed)===d),ms=r.map(x=>x.ms).filter(Number.isFinite).sort((a,b)=>a-b);summary.byDifficulty[d]={tested:r.length,passed:r.filter(x=>x.passed).length,medianMs:ms[Math.floor(ms.length/2)],p95Ms:ms[Math.ceil(ms.length*.95)-1]};}
  console.log(JSON.stringify(summary));if(summary.passed!==selected.length||summary.tested!==selected.length)process.exitCode=1;
}

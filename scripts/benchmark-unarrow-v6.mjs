// Usage: node scripts/benchmark-unarrow-v6.mjs [count] [offset]
import { performance } from 'node:perf_hooks';
import { buildPuzzle } from '../src/games/unarrow/puzzle-v6.mjs';
import { validate } from '../src/games/unarrow/validate-v6.mjs';
const count=Number(process.argv[2]??20),offset=Number(process.argv[3]??0),rows=[];
for(let i=offset;i<offset+count;i++){
  const seed=`U6-B${String(i).padStart(5,'0')}`,t=performance.now(),p=buildPuzzle(seed),ms=performance.now()-t;
  validate(p.arrows);rows.push({seed,source:p.source,ms,...p.metrics});
}
console.log(JSON.stringify(rows,null,2));

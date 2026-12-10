// Usage: node scripts/benchmark-unarrow-v7.mjs [count] [offset]
import { performance } from 'node:perf_hooks';
import { buildPuzzle } from '../src/games/unarrow/puzzle-v7.mjs';
import { validate } from '../src/games/unarrow/validate-v7.mjs';
const count=Number(process.argv[2]??10),offset=Number(process.argv[3]??0),rows=[];
if(!Number.isSafeInteger(count)||count<1||!Number.isSafeInteger(offset)||offset<0||offset+count>100000)throw Error('Invalid count/offset');
for(let i=offset;i<offset+count;i++){
  const seed=`U7-B${String(i).padStart(5,'0')}`,t=performance.now(),p=buildPuzzle(seed),ms=performance.now()-t;
  validate(p.arrows);rows.push({seed,source:p.source,ms,...p.metrics});
}
console.log(JSON.stringify(rows,null,2));

import { performance } from 'node:perf_hooks';
import * as v3 from '../src/games/unarrow/puzzle-v3.mjs';
import * as v4 from '../src/games/unarrow/puzzle-v4.mjs';
const args=process.argv.slice(2), samples=Number(args.includes('--samples')?args[args.indexOf('--samples')+1]:1000),version=args.includes('--compare')?['U3','U4']:['U4'];
if(!Number.isInteger(samples)||samples<1||samples>100000)throw Error('Use --samples 1..100000');
const alphabet='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
function code(i){let x=(Math.imul(i+1,2654435761)>>>0)&0x3fffffff,s='';for(let j=0;j<6;j++){s=alphabet[x&31]+s;x>>>=5;}return s;}
for(const v of version){const generator=v==='U3'?v3:v4,rows=[],times=[];let qualified=0,solved=0;
  for(let i=0;i<samples;i++){const start=performance.now(),p=generator.buildPuzzle(`${v}-${code(i)}`);times.push(performance.now()-start);const m=v4.analyze(p.arrows);rows.push({...m,freeRatio:m.free/m.count});if(generator.accepted(p.metrics))qualified++;if(v4.solve(p.arrows,12)?.length===p.arrows.length)solved++;else throw Error(`Unsolvable ${p.seed}`);}
  times.sort((a,b)=>a-b);const mean=k=>+(rows.reduce((s,r)=>s+r[k],0)/samples).toFixed(4);
  const metrics=Object.fromEntries(['count','coverage','avgTurns','freeRatio','depth','width','meanBranch','blockers','interlock','contacts','pockets','holes','diversity','top3','directionSpread'].map(k=>[k,mean(k)]));
  const histogram=k=>rows.reduce((sum,r)=>r[k].map((x,i)=>x+(sum[i]||0)),[]);
  console.log(JSON.stringify({version:v,samples,solved,qualified,meanMs:+(times.reduce((s,x)=>s+x,0)/samples).toFixed(2),p95Ms:+times[Math.ceil(samples*.95)-1].toFixed(2),metrics,curveHistogram:histogram('curves'),lengthHistogram:histogram('lengths')},null,2));
}

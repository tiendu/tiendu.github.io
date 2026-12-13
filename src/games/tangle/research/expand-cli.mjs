// One command for bounded offline expansion. Never overwrite the live catalogue.
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
const args=Object.fromEntries(process.argv.slice(2).map(x=>{if(!/^--[^=]+=/.test(x))throw Error('Use --name=value');return x.slice(2).split(/=(.*)/s).slice(0,2);}));
const num=(k,d,min=1)=>{const v=Number(args[k]??d);if(!Number.isSafeInteger(v)||v<min)throw Error(`Invalid ${k}`);return v;};
if(!args.output)throw Error('Provide a new --output directory');
const dir=resolve(args.output),rounds=num('rounds',3),attempts=num('attempts',120),seed=num('seed',73319,0),perLevel=num('per-level',40),budget=num('budget',100),qualityBudget=num('quality-budget',160);
// mkdir with no recursive/overwrite behavior: never write into a previous run or source tree.
mkdirSync(dir);
const run=(name,argv)=>execFileSync(process.execPath,[fileURLToPath(new URL(name,import.meta.url)),...argv],{stdio:'inherit'});
const reports=[];
for(let r=0;r<rounds;r++)for(const strategy of ['independent','strategic']){
 const path=join(dir,`${strategy}-${r}.json`);reports.push(path);
 run('./factory-cli.mjs',['--level=all',`--strategy=${strategy}`,`--seed=${(seed+r*1009)>>>0}`,`--attempts=${attempts}`,`--budget=${budget}`,'--clear-budget=160','--trials=0','--beam=12','--growth=12','--family-cap=2',`--output=${path}`]);
}
const catalog=join(dir,'catalog.json'),certificates=join(dir,'certificates.json'),old=JSON.parse(readFileSync(new URL('./certificates.json',import.meta.url),'utf8')).policy;
run('./catalog-cli.mjs',['--include-current=true','--reuse-current-certificates=true',`--catalog=${catalog}`,`--certificates=${certificates}`,`--per-level=${perLevel}`,'--min-occupancy=.84','--min-tangled=4','--min-tangled-ratio=.60','--strategic-rank=true',`--trials=${old.trials}`,`--seed=${old.seed}`,`--budget=${old.budget}`,`--clear-budget=${old.clearBudget}`,`--recovery-budget=${old.recoveryBudget}`,'--screen-difficulty=true',...reports]);
run('./quality-cli.mjs',[`--catalog=${catalog}`,`--certificates=${certificates}`,`--budget=${qualityBudget}`,`--output=${join(dir,'strategic-audit.json')}`]);
run('./audit-cli.mjs',[`--catalog=${catalog}`,`--certificates=${certificates}`,'--step=.12',`--output=${join(dir,'motion-audit.json')}`]);
const boards=JSON.parse(readFileSync(catalog,'utf8')),counts=Object.fromEntries(['easy','medium','hard','evil'].map(d=>[d,boards.filter(b=>b.d===d).length]));
const summary={rounds,attempts,seed,perLevel,counts,total:boards.length,complete:Object.values(counts).every(n=>n>=perLevel)};
writeFileSync(join(dir,'summary.json'),JSON.stringify(summary,null,2)+'\n');console.log(JSON.stringify(summary));

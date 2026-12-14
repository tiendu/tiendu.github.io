import {readFileSync,writeFileSync} from 'node:fs';
import {geometryFor} from '../engine/geometry.mjs';
import {buildFactory,buildIndependent} from './factory.mjs';
import {buildStrategic} from './quality.mjs';
import {generateOne,verifyWitness} from './live-quality.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(x=>{if(!x.startsWith('--')||!x.includes('='))throw Error('Use --name=value');return x.slice(2).split(/=(.*)/s).slice(0,2);}));
const num=(name,def,min=1)=>{const n=Number(args[name]??def);if(!Number.isSafeInteger(n)||n<min)throw Error(`Invalid ${name}`);return n;};
const targets={easy:12,medium:18,hard:28,evil:34},levels=args.level&&args.level!=='all'?[args.level]:Object.keys(targets);
const catalogue=JSON.parse(readFileSync(new URL('../data/catalog.json',import.meta.url),'utf8'));
const certs=JSON.parse(readFileSync(new URL('./certificates.json',import.meta.url),'utf8')).boards;
const seeds=args.input?JSON.parse(readFileSync(args.input,'utf8')):catalogue.map(b=>({...b,moves:certs.find(c=>c.id===b.id)?.moves}));
const strategy=args.strategy??(args.independent==='true'?'independent':'growth');
if(!['growth','independent','strategic','diverse'].includes(strategy))throw Error('Invalid strategy');
if(!Array.isArray(seeds)||levels.some(d=>!Object.hasOwn(targets,d)))throw Error('Invalid input or level');
function diverse(d,seeds,options){
 const parents=seeds.filter(b=>b.d===d&&Array.isArray(b.moves)),candidates=[];
 // The budget applies to each requested family. Published parents remain
 // immutable, and the CLI enforces the full offline distance target.
 for(let i=0;i<options.beam;i++){
  const r=generateOne(d,seeds,{seed:(options.seed+i*1009)>>>0,attempts:options.attempts,budget:options.budget,strictDiversity:true,knownPaths:candidates.map(c=>c.paths),strategy:i%3===1?'graft':i%3===2?'independent':'mixed'});
  if(r)candidates.push({...r,occupancy:r.metrics.occupancy,initial:r.metrics.initial});
 }
 return {seed:options.seed,attempts:options.attempts,candidates};
}
const report=[];for(const d of levels){const t=performance.now(),options={seed:num('seed',901,0),attempts:num('attempts',100,0),budget:num('budget',500),clearBudget:num('clear-budget',1200),trials:num('trials',32,0),beam:num('beam',5),target:targets[d],growth:num('growth',35,0),familyCap:num('family-cap',2)},r=strategy==='diverse'?diverse(d,seeds,options):strategy==='independent'?buildIndependent(geometryFor(d),options):strategy==='strategic'?buildStrategic(geometryFor(d),seeds.filter(b=>b.d===d),options):buildFactory(geometryFor(d),seeds.filter(b=>b.d===d),options);
 r.candidates=r.candidates.flatMap(c=>{const v=verifyWitness(d,c.paths,c.moves);return v?[{...c,progression:v.progression}]:[];});
 const row={d,...r,ms:Math.round(performance.now()-t)};report.push(row);console.log(JSON.stringify({...row,candidates:r.candidates.map(({paths,moves,...c})=>({...c,arrows:paths.length,witnessMoves:moves.length}))}));}
 if(args.output)writeFileSync(args.output,JSON.stringify(report,null,2)+'\n');

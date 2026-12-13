import {readFileSync,writeFileSync} from 'node:fs';
import {geometryFor} from '../engine/geometry.mjs';
import {buildFactory,buildIndependent} from './factory.mjs';
import {buildStrategic} from './quality.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(x=>{if(!x.startsWith('--')||!x.includes('='))throw Error('Use --name=value');return x.slice(2).split(/=(.*)/s).slice(0,2);}));
const num=(name,def,min=1)=>{const n=Number(args[name]??def);if(!Number.isSafeInteger(n)||n<min)throw Error(`Invalid ${name}`);return n;};
const targets={easy:12,medium:18,hard:28,evil:42},levels=args.level&&args.level!=='all'?[args.level]:Object.keys(targets);
const catalogue=JSON.parse(readFileSync(new URL('../data/catalog.json',import.meta.url),'utf8'));
const certs=JSON.parse(readFileSync(new URL('./certificates.json',import.meta.url),'utf8')).boards;
const seeds=args.input?JSON.parse(readFileSync(args.input,'utf8')):catalogue.map(b=>({...b,moves:certs.find(c=>c.id===b.id)?.moves}));
const strategy=args.strategy??(args.independent==='true'?'independent':'growth');
if(!['growth','independent','strategic'].includes(strategy))throw Error('Invalid strategy');
if(!Array.isArray(seeds)||levels.some(d=>!Object.hasOwn(targets,d)))throw Error('Invalid input or level');
const report=[];for(const d of levels){const t=performance.now(),options={seed:num('seed',901,0),attempts:num('attempts',100,0),budget:num('budget',500),clearBudget:num('clear-budget',1200),trials:num('trials',32,0),beam:num('beam',5),target:targets[d],growth:num('growth',35,0),familyCap:num('family-cap',2)},r=strategy==='independent'?buildIndependent(geometryFor(d),options):strategy==='strategic'?buildStrategic(geometryFor(d),seeds.filter(b=>b.d===d),options):buildFactory(geometryFor(d),seeds.filter(b=>b.d===d),options);
 const row={d,...r,ms:Math.round(performance.now()-t)};report.push(row);console.log(JSON.stringify({...row,candidates:r.candidates.map(({paths,moves,...c})=>({...c,arrows:paths.length,witnessMoves:moves.length}))}));}
 if(args.output)writeFileSync(args.output,JSON.stringify(report,null,2)+'\n');

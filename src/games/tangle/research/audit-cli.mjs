import {readFileSync,writeFileSync} from 'node:fs';
import {auditWitness} from './audit.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(x=>{if(!/^--[^=]+=/.test(x))throw Error('Use --name=value');return x.slice(2).split(/=(.*)/s).slice(0,2);}));
const catalog=JSON.parse(readFileSync(args.catalog??new URL('../data/catalog.json',import.meta.url),'utf8'));
const certs=JSON.parse(readFileSync(args.certificates??new URL('./certificates.json',import.meta.url),'utf8')).boards;
const byId=new Map(certs.map(c=>[c.id,c]));if(byId.size!==certs.length||new Set(catalog.map(b=>b.id)).size!==catalog.length||certs.length!==catalog.length)throw Error('Catalogue/certificate ID mismatch');
const step=Number(args.step??.12),boards=[];
for(const b of catalog){const c=byId.get(b.id);if(!c)throw Error('Missing certificate '+b.id);if(args.level&&b.d!==args.level)continue;const r=auditWitness(b,c,{step});boards.push(r);console.log(JSON.stringify(r));}
if(!boards.length)throw Error('No matching boards');
const result={step,boards,total:{boards:boards.length,moves:boards.reduce((n,b)=>n+b.moves,0),samples:boards.reduce((n,b)=>n+b.samples,0),comparisons:boards.reduce((n,b)=>n+b.comparisons,0)}};
if(args.output)writeFileSync(args.output,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result.total));

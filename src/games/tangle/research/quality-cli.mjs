import {readFileSync,writeFileSync} from 'node:fs';
import {createGame} from '../engine/engine.mjs';
import {geometryFor} from '../engine/geometry.mjs';
import {strategicProfile} from './quality.mjs';
const args=Object.fromEntries(process.argv.slice(2).map(x=>{if(!/^--[^=]+=/.test(x))throw Error('Use --name=value');return x.slice(2).split(/=(.*)/s).slice(0,2);}));
const num=(k,d,min=1)=>{const v=Number(args[k]??d);if(!Number.isSafeInteger(v)||v<min)throw Error(`Invalid ${k}`);return v;};
const cat=JSON.parse(readFileSync(args.catalog??new URL('../data/catalog.json',import.meta.url),'utf8'));
const cert=JSON.parse(readFileSync(args.certificates??new URL('./certificates.json',import.meta.url),'utf8')).boards;
const byId=new Map(cert.map(c=>[c.id,c]));if(byId.size!==cert.length||cat.length!==cert.length||new Set(cat.map(b=>b.id)).size!==cat.length||cat.some(b=>!byId.has(b.id)))throw Error('Catalogue/certificate mismatch');
const levels=['easy','medium','hard','evil'].filter(d=>!args.level||args.level==='all'||d===args.level);if(!levels.length)throw Error('Invalid level');
let out=[];
for(const d of levels){const g=geometryFor(d),boards=cat.filter(b=>b.d===d);
 for(const b of boards){const r=strategicProfile(createGame(g,b.paths),byId.get(b.id).moves,{budget:num('budget',160)});out.push({id:b.id,d,...r});console.log(JSON.stringify({id:b.id,d,initialRatio:r.initialRatio,eligible:r.eligible,flexible:r.flexible.length,status:r.status,visited:r.visited}));}
}
if(args.output)writeFileSync(args.output,JSON.stringify(out,null,2)+'\n');

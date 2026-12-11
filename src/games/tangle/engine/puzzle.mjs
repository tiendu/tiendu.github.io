import {createEngine} from './src/engine.mjs';
import {signature,transforms} from './src/elite.mjs';
import catalog from './data/catalog.mjs';
export const LEVELS={easy:12,medium:18,hard:28,evil:42};
const tags={easy:'E',medium:'M',hard:'H',evil:'X'}, byTag=Object.fromEntries(Object.entries(tags).map(([k,v])=>[v,k]));
const groups=Object.fromEntries(Object.keys(LEVELS).map(d=>[d,catalog.boards.filter(b=>b.d===d)]));
const engines=new Map();
export function engine(lattice){if(!engines.has(lattice))engines.set(lattice,createEngine(lattice,{sparse:true}));return engines.get(lattice)}
export function seedFor(d,kind,n){if(!Object.hasOwn(tags,d)||!['C','G'].includes(kind)||!Number.isInteger(n)||n<0||n>0xffffffff)throw Error('Invalid seed');return `T1-${tags[d]}-${kind}${n.toString(16).toUpperCase().padStart(8,'0')}`}
export function parseSeed(raw){let s=String(raw??'').trim();if(s.length>2048)return null;if(/^https?:\/\//i.test(s)){try{s=new URL(s).searchParams.get('seed')??''}catch{return null}}const m=/^T1-([EMHX])-([CG])([0-9A-F]{8})$/i.exec(s);if(!m)return null;const d=byTag[m[1].toUpperCase()],kind=m[2].toUpperCase(),n=parseInt(m[3],16);if(kind==='C'&&n>=groups[d].length)return null;return {d,kind,n,seed:seedFor(d,kind,n)}}
export const catalogSize=d=>groups[d].length;
export function catalogSeed(d,exclude=new Set(),random=Math.random){const all=groups[d].map((_,i)=>seedFor(d,'C',i)),fresh=all.filter(s=>!exclude.has(s));return (fresh.length?fresh:all)[Math.floor(random()*(fresh.length||all.length))]}
export function makePuzzle(record,seed){const lattice=record.lattice??record.d,e=engine(lattice),g=e.g,p=record.paths;g.validatePaths(p,LEVELS[record.d]);const b=e.assess(p);if(!b)throw Error('Invalid graph');const ts=transforms(g),fingerprint=`${lattice}:${signature(p,ts)}`,family=record.lineage??`${lattice}:${signature(p.slice(0,6),ts)}`;return {seed,d:record.d,lattice,paths:p,radius:g.rings.length,arrows:p.map((q,i)=>({id:i,nodes:q,deps:b.deps[i]})),fingerprint,family,status:record.status??'catalogue'};}
export function fromCatalog(raw){const s=parseSeed(raw);if(!s||s.kind!=='C')throw Error('Not a catalogue seed');return makePuzzle(groups[s.d][s.n],s.seed)}
export function legal(a,alive){return !a.deps.some(i=>alive.has(i))}
export function reachable(board,left){if(!Array.isArray(left)||!left.length||new Set(left).size!==left.length||left.some(i=>!Number.isInteger(i)||!board.arrows[i]))return false;const keep=new Set(left);return board.arrows.every(a=>keep.has(a.id)||a.deps.every(i=>!keep.has(i)))}
export function tutorial(){const p=fromCatalog(seedFor('easy','C',0)),g=engine(p.lattice).g;const chosen=new Set();const blocked=p.arrows.find(a=>a.deps.length===1);if(blocked){chosen.add(blocked.id);chosen.add(blocked.deps[0])}for(const a of p.arrows){if(chosen.size>=6)break;chosen.add(a.id)}const paths=p.paths.filter((_,i)=>chosen.has(i));g.validatePaths(paths,paths.length);const b=engine(p.lattice).assess(paths);if(!b)throw Error('Tutorial graph');return {seed:'tutorial',d:'easy',lattice:p.lattice,paths,radius:p.radius,arrows:paths.map((q,i)=>({id:i,nodes:q,deps:b.deps[i]})),family:'tutorial',fingerprint:'tutorial'}}

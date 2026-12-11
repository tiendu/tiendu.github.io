import catalog from './catalog.mjs';
import founders from './founders.mjs';
import {geometryFor} from './layouts.mjs';
import {PROFILES,SPEC} from '../strict/physics.mjs';
import {audit,LEVELS,rng} from '../strict/generator.mjs';
import {metrics,gate} from './balance.mjs';
import {canonical} from './canonical.mjs';
import {improve} from './search.mjs';
import {quality,objective} from './quality.mjs';
const tags={easy:'E',medium:'M',hard:'H',evil:'X'},byTag=Object.fromEntries(Object.entries(tags).map(([k,v])=>[v,k]));
const groups=Object.fromEntries(Object.keys(LEVELS).map(d=>[d,catalog.filter(b=>b.d===d)])), roots=Object.fromEntries(Object.keys(LEVELS).map(d=>[d,founders.filter(b=>b.d===d)]));
export function seedFor(d,kind,n){if(!Object.hasOwn(tags,d)||!['C','R'].includes(kind)||!Number.isInteger(n)||n<0||n>0xffffffff)throw Error('Invalid seed');return `T2B-${tags[d]}-${kind}${n.toString(16).toUpperCase().padStart(8,'0')}`}
export function parseSeed(raw){let s=String(raw??'').trim();if(s.length>2048)return null;if(/^https?:\/\//i.test(s)){try{s=new URL(s).searchParams.get('seed')??''}catch{return null}}const m=/^T2B-([EMHX])-([CR])([0-9a-f]{8})$/i.exec(s);if(!m)return null;const d=byTag[m[1].toUpperCase()],kind=m[2].toUpperCase(),n=parseInt(m[3],16);if(kind==='C'&&n>=groups[d].length)return null;return {d,kind,n,seed:seedFor(d,kind,n)}}
export function catalogSize(d){return groups[d].length}
export function catalogSeed(d,exclude=new Set(),random=Math.random,avoidFamily=null){const all=groups[d].map((b,i)=>({seed:seedFor(d,'C',i),family:b.family})),other=all.filter(x=>x.family!==avoidFamily),pool=other.length?other:all,fresh=pool.filter(x=>!exclude.has(x.seed)),choices=fresh.length?fresh:pool;return choices[Math.floor(random()*choices.length)].seed}
function board(d,paths,seed,family,practice=false){const g=geometryFor(d),a=audit(g,paths,PROFILES.strict);if(!a.pass||new Set(paths.flat()).size!==paths.flat().length||a.deps.some((ds,i)=>ds.some(j=>j<=i))||(!practice&&(paths.length!==LEVELS[d]||!gate(metrics(g,paths)))))throw Error('Invalid balanced graph');return {seed,d,lattice:d,paths,radius:g.rings.length,arrows:paths.map((nodes,id)=>({id,nodes,deps:a.deps[id]})),fingerprint:`${d}:${canonical(g,paths)}`,family,status:'balanced strict'}}
export function fromCatalog(raw){const s=parseSeed(raw);if(!s||s.kind!=='C')throw Error('Not a balanced catalogue seed');const b=groups[s.d][s.n];return board(s.d,b.paths,s.seed,b.family)}
// R is a deterministic bounded neighborhood search over immutable v0.65 founders.
// No admission relaxation; failures return null, never a different seed or sparse board.
export function generatePuzzle(raw){const s=parseSeed(raw);if(!s||s.kind!=='R')return null;const r=rng(s.n),root=roots[s.d][Math.floor(r()*roots[s.d].length)],g=geometryFor(s.d),exclude=roots[s.d].map(b=>canonical(g,b.paths));const z=improve(g,s.d,root.paths,s.n^690069,{budget:240,shortlist:12,exclude});const base=audit(g,root.paths,PROFILES.strict),floor=objective(quality(g,root.paths,base.deps,{runs:24}),s.d);return z.board&&z.board.score>=floor?board(s.d,z.board.paths,s.seed,root.family):null}
export function legal(a,alive){return !a.deps.some(i=>alive.has(i))}
export function reachable(b,left){if(!Array.isArray(left)||!left.length||new Set(left).size!==left.length||left.some(i=>!Number.isInteger(i)||!b.arrows[i]))return false;const keep=new Set(left);return b.arrows.every(a=>keep.has(a.id)||a.deps.every(i=>!keep.has(i)))}
export function tutorial(){const p=fromCatalog(seedFor('easy','C',0)),chosen=new Set(),blocked=p.arrows.find(a=>a.deps.length===1)??p.arrows.find(a=>a.deps.length);if(blocked){chosen.add(blocked.id);chosen.add(blocked.deps[0])}for(const a of p.arrows){if(chosen.size>=6)break;chosen.add(a.id)}return board('easy',p.paths.filter((_,i)=>chosen.has(i)),'tutorial','tutorial',true)}
export {geometryFor,LEVELS,SPEC};

import catalog from './catalog.mjs';
import {lattice,PROFILES,shape,SPEC} from './physics.mjs';
import {generate,audit,difficulty,LATTICES,LEVELS} from './generator.mjs';
import {challenge} from './challenge.mjs';
import {admit} from './gates.mjs';
// Preserve the v0.59 T2S generated recipe and provisional admission for replay.
export const RECIPE=Object.freeze({layout:'expanded',profile:'strict',budget:120,short:true,strategy:'targeted',target:42});
const tags={easy:'E',medium:'M',hard:'H',evil:'X'},byTag=Object.fromEntries(Object.entries(tags).map(([k,v])=>[v,k]));
const groups=Object.fromEntries(Object.keys(LEVELS).map(d=>[d,catalog.filter(b=>b.d===d)]));
let cached;
export function geometryFor(){if(!cached){const g=lattice(LATTICES.expanded);for(const e of g.edges){e.r=g.nodes[e.a].ring;e.start=g.nodes[e.a].a;e.sweep=e.sw}g.pathEdges=p=>p.slice(1).map((v,i)=>g.edge(p[i],v));g.ray=p=>{const a=shape(g,p);return {head:p.at(-1),d:a.o.dir,kind:a.o.kind}};cached=g}return cached}
export function seedFor(d,kind,n){if(!Object.hasOwn(tags,d)||!['C','G','R'].includes(kind)||!Number.isInteger(n)||n<0||n>0xffffffff)throw Error('Invalid seed');return `T2S-${tags[d]}-${kind}${n.toString(16).toUpperCase().padStart(8,'0')}`}
export function parseSeed(raw){let s=String(raw??'').trim();if(s.length>2048)return null;if(/^https?:\/\//i.test(s)){try{s=new URL(s).searchParams.get('seed')??''}catch{return null}}const m=/^T2S-([EMHX])-([CGR])([0-9a-f]{8})$/i.exec(s);if(!m)return null;const d=byTag[m[1].toUpperCase()],kind=m[2].toUpperCase(),n=parseInt(m[3],16);if(kind==='C'&&n>=groups[d].length)return null;return {d,kind,n,seed:seedFor(d,kind,n)}}
export function canonical(g,paths){const loc=g.nodes.map(n=>[n.ring-1,Math.round(n.a*g.rings[n.ring-1]/(2*Math.PI))]),keys=[];for(let k=0;k<g.rings[0];k++)for(const sign of [-1,1])keys.push(paths.map(p=>p.map(i=>{const [r,j]=loc[i],n=g.rings[r],q=((sign*j+k*n/g.rings[0])%n+n)%n;return g.levels[r][q]}).join(',')).sort().join(';'));return keys.sort()[0]}
export function catalogSize(d){return groups[d].length}
export function catalogSeed(d,exclude=new Set(),random=Math.random){const all=groups[d].map((_,i)=>seedFor(d,'C',i)),fresh=all.filter(s=>!exclude.has(s));return (fresh.length?fresh:all)[Math.floor(random()*(fresh.length||all.length))]}
function board(d,paths,seed){const g=geometryFor();if(g.pairCache.size>150000)g.pairCache.clear();const a=audit(g,paths,PROFILES.strict);if(!a.pass||a.deps.some((ds,i)=>ds.some(j=>j<=i)))throw Error('Invalid Strict graph');return {seed,d,lattice:'expanded',paths,radius:g.rings.length,arrows:paths.map((nodes,id)=>({id,nodes,deps:a.deps[id]})),fingerprint:canonical(g,paths),family:canonical(g,paths.slice(0,6)),status:'strict'}}
export function fromCatalog(raw){const s=parseSeed(raw);if(!s||s.kind!=='C')throw Error('Not a Strict catalogue seed');return board(s.d,groups[s.d][s.n].paths,s.seed)}
function priorGate(d,m){const limits={easy:[0,.7],medium:[.65,1.35],hard:[1.15,2.1],evil:[1.7,Infinity]}[d];return m.hardness>=limits[0]&&m.hardness<limits[1]&&m.kinds>=3&&(d!=='evil'||m.free<=8)}
export function generatePuzzle(raw){const s=parseSeed(raw);if(!s||s.kind==='C')return null;const result=generate(s.n,RECIPE),n=LEVELS[s.d];if(result.paths.length<n)return null;const paths=result.paths.slice(0,n),g=geometryFor(),a=audit(g,paths,PROFILES.strict);if(!a.pass)return null;const ok=s.kind==='G'?priorGate(s.d,difficulty(g,paths,a.deps)):admit(s.d,challenge(g,paths,a.deps,3,63001))&&admit(s.d,challenge(g,paths,a.deps,3,63199));return ok?board(s.d,paths,s.seed):null}
export function legal(a,alive){return !a.deps.some(i=>alive.has(i))}
export function reachable(b,left){if(!Array.isArray(left)||!left.length||new Set(left).size!==left.length||left.some(i=>!Number.isInteger(i)||!b.arrows[i]))return false;const keep=new Set(left);return b.arrows.every(a=>keep.has(a.id)||a.deps.every(i=>!keep.has(i)))}
export function tutorial(){const p=fromCatalog(seedFor('easy','C',0)),chosen=new Set(),blocked=p.arrows.find(a=>a.deps.length===1);if(blocked){chosen.add(blocked.id);chosen.add(blocked.deps[0])}for(const a of p.arrows){if(chosen.size>=6)break;chosen.add(a.id)}const b=board('easy',p.paths.filter((_,i)=>chosen.has(i)),'tutorial');return b}
export {LEVELS,SPEC};

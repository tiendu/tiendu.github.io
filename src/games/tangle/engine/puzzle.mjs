import catalog from '../data/catalog.mjs';
import {geometryFor} from './geometry.mjs';
import {SPEC} from './physics.mjs';
import {certifyGeometry} from './certify.mjs';
import {LEVELS} from './profiles.mjs';
const tags={easy:'E',medium:'M',hard:'H',evil:'X'},byTag=Object.fromEntries(Object.entries(tags).map(([k,v])=>[v,k]));
const groups=Object.fromEntries(Object.keys(LEVELS).map(d=>[d,catalog.filter(b=>b.d===d)]));
export function seedFor(d,kind,n){if(!Object.hasOwn(tags,d)||kind!=='C'||!Number.isInteger(n)||n<0||n>0xffffffff)throw Error('Invalid seed');return `T3-${tags[d]}-${kind}${n.toString(16).toUpperCase().padStart(8,'0')}`}
export function parseSeed(raw){let s=String(raw??'').trim();if(s.length>2048)return null;if(/^https?:\/\//i.test(s)){try{s=new URL(s).searchParams.get('seed')??''}catch{return null}}const m=/^T3-([EMHX])-(C)([0-9a-f]{8})$/i.exec(s);if(!m)return null;const d=byTag[m[1].toUpperCase()],kind=m[2].toUpperCase(),n=parseInt(m[3],16);if(kind==='C'&&n>=groups[d].length)return null;return {d,kind,n,seed:seedFor(d,kind,n)}}
export function catalogSize(d){return groups[d].length}
export function catalogSeed(d,exclude=new Set(),random=Math.random,avoidFamily=null,lastSeed=null){const all=groups[d].map((b,i)=>({seed:seedFor(d,'C',i),family:b.family})),other=all.filter(x=>x.seed!==lastSeed),pool=other.length?other:all,fresh=pool.filter(x=>!exclude.has(x.seed)),eligible=fresh.length?fresh:pool,diverse=eligible.filter(x=>x.family!==avoidFamily),choices=diverse.length?diverse:eligible;return choices[Math.floor(random()*choices.length)].seed}
function board(d,paths,seed,family,practice=false){const g=geometryFor(d),a=certifyGeometry(d,paths,{practice});if(!a||a.deps.some((ds,i)=>ds.some(j=>j<=i)))throw Error('Invalid strict graph');return {seed,d,lattice:d,paths:paths.map(p=>p.slice()),radius:g.rings.length,arrows:paths.map((nodes,id)=>({id,nodes:nodes.slice(),deps:a.deps[id]})),fingerprint:`${d}:${a.fingerprint}`,family,status:'strict'}}
export function fromCatalog(raw){const s=parseSeed(raw);if(!s||s.kind!=='C')throw Error('Invalid T3 catalogue seed');const b=groups[s.d][s.n];return board(s.d,b.paths,s.seed,b.family)}
export function legal(a,alive){return !a.deps.some(i=>alive.has(i))}
export function reachable(b,left){if(!Array.isArray(left)||!left.length||new Set(left).size!==left.length||left.some(i=>!Number.isInteger(i)||!b.arrows[i]))return false;const keep=new Set(left);return b.arrows.every(a=>keep.has(a.id)||a.deps.every(i=>!keep.has(i)))}
export function tutorial(){const p=fromCatalog(seedFor('easy','C',0)),chosen=new Set(),blocked=p.arrows.find(a=>a.deps.length===1)??p.arrows.find(a=>a.deps.length);if(blocked){chosen.add(blocked.id);chosen.add(blocked.deps[0])}for(const a of p.arrows){if(chosen.size>=6)break;chosen.add(a.id)}return board('easy',p.paths.filter((_,i)=>chosen.has(i)),'tutorial','tutorial',true)}
export {geometryFor,LEVELS,SPEC};

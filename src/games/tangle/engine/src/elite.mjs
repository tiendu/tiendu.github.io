import {featuresFor} from './gameplay.mjs';
import {BOT_NAMES,play,mean} from './player.mjs';
import {observations,memoryPlay} from './memory-player.mjs';
import {grazes} from './observations.mjs';
export function transforms(g){return Array.from({length:16},(_,i)=>g.nodes.map(n=>g.levels[n.ring-1][(((i<8?1:-1)*n.j+(i%8)*g.rings[n.ring-1]/8)%g.rings[n.ring-1]+g.rings[n.ring-1])%g.rings[n.ring-1]]));}
export function signature(paths,ts){return ts.map(t=>paths.map(p=>p.map(i=>t[i]).join(',')).sort().join(';')).sort()[0];}
export function edges(paths,g,ts){return ts.map(t=>new Set(paths.flatMap(p=>p.slice(1).map((v,i)=>g.edge(t[p[i]],t[v])))));}
export function distance(a,b){const x=a[0];return 1-Math.max(...b.map(y=>{let n=0;for(const k of x)if(y.has(k))n++;return n/x.size;}));}
export const BLIND=BOT_NAMES.filter(x=>!['oracle','random'].includes(x));
export const MEMORY=['memoryTrace','followTrace'];
export function evaluate(b,g,reps=4,offset=0){const f=featuresFor(b,g),v=observations(b,g),ref=(i,a)=>b.deps[i].every(j=>!a.has(j));const blind=Object.fromEntries([...BLIND,'random'].map(k=>[k,mean(Array.from({length:reps},(_,i)=>play(f,ref,k,0x124ad+i*7919+offset).errors))]));const mem=Object.fromEntries(MEMORY.map(k=>{const runs=Array.from({length:reps},(_,i)=>memoryPlay(f,v,ref,k,9371+i*1031+offset));return [k,Object.fromEntries(['floor','inspections','earlyTrivial','trace','longest'].map(q=>[q,mean(runs.map(x=>x[q]))]))];}));const absolute=Math.min(...BLIND.map(k=>blind[k]))/b.paths.length,floor=Math.min(...MEMORY.map(k=>mem[k].floor)),trivial=Math.max(...MEMORY.map(k=>mem[k].earlyTrivial));return {absolute,floor,trivial,blind,mem,relative:absolute*b.paths.length/Math.max(1,blind.random),grazing:grazes(b,g),unlock:b.mean*(b.paths.length-1)};}
export function merit(m,gate){return Math.min(m.absolute/gate.absolute,m.floor/gate.floor)+.25*(m.absolute/gate.absolute+m.floor/gate.floor)-.15*m.trivial;}
export function passes(m,gate){return m.absolute>=gate.absolute&&m.floor>=gate.floor&&m.grazing<=2&&m.unlock>=gate.unlock;}

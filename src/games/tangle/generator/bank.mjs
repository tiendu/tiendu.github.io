import {geometryFor} from '../engine/geometry.mjs';
import {certifyGeometry} from '../engine/certify.mjs';
import {shape} from '../engine/physics.mjs';

// One index, with per-level/layer/sector views, never separate physics engines.
// An arrow belongs to the innermost band it touches; bridge paths stay intact.
export function spatialSlot(g,p){
 const nodes=p.map(v=>g.nodes[v]);const anchor=nodes.reduce((a,b)=>a.ring<b.ring||a.ring===b.ring&&a.id<b.id?a:b);
 const band=Math.min(2,Math.floor(3*(anchor.ring-1)/g.rings.length));
 const sector=Math.floor((anchor.a+1e-9)/(Math.PI/4))%8;
 return {band,sector};
}
export function buildBank(records){
 const boards=[],modules=new Map(),pieces=new Map(),seen=new Set();let rejected=0,duplicates=0;
 for(const row of records){
  const {d,paths}=row,a=certifyGeometry(d,paths);if(!a){rejected++;continue}
  const key=d+':'+a.fingerprint;if(seen.has(key)){duplicates++;continue}seen.add(key);
  const g=geometryFor(d),index=boards.length,groups=new Map();
  paths.forEach((p,i)=>{const {band,sector}=spatialSlot(g,p),slot=band*8+sector;const ids=groups.get(slot)??[];ids.push(i);groups.set(slot,ids);
   const pathKey=d+':'+p.join(',');if(!pieces.has(pathKey)){const o=shape(g,p).o;pieces.set(pathKey,{d,path:p,band,sector,span:[Math.min(...p.map(v=>g.nodes[v].ring)),Math.max(...p.map(v=>g.nodes[v].ring))],direction:o.kind,tip:o.tip,ray:o.dir})}});
  const parts=[];
  for(const [slot,ids] of [...groups].sort((a,b)=>a[0]-b[0])){const set=new Set(ids),ps=ids.map(i=>paths[i]),footprint=ps.flat().sort((a,b)=>a-b).join(','),ports=[];
   for(const i of ids){for(const j of a.deps[i])if(!set.has(j))ports.push({kind:'requires',path:paths[i],other:paths[j]});for(let j=0;j<paths.length;j++)if(!set.has(j)&&a.deps[j].includes(i))ports.push({kind:'supplies',path:paths[i],other:paths[j]})}
   const m={slot,d,paths:ps,footprint,ports,source:index,family:row.family};parts.push(m);const k=`${d}:${slot}:${ps.length}:${footprint}`,bucket=modules.get(k)??[];const signature=ps.map(p=>p.join(',')).sort().join(';');if(!bucket.some(x=>x.signature===signature))bucket.push({...m,signature});modules.set(k,bucket);
  }
  boards.push({...row,parts,fingerprint:a.fingerprint,deps:a.deps});
 }
 return {boards,modules,pieces,rejected,duplicates};
}
// Spatial assembly is constrained by footprint: no orphan nodes, no truncated
// arrows. Recompute all dependencies at closure; ports are witnesses, not truth.
export function assemble(bank,host,random){
 let changed=0;const paths=[];
 for(const m of host.parts){const key=`${m.d}:${m.slot}:${m.paths.length}:${m.footprint}`,options=bank.modules.get(key)??[];
  const alternatives=options.filter(x=>x.signature!==m.paths.map(p=>p.join(',')).sort().join(';'));
  if(alternatives.length&&random()<.45){const chosen=alternatives[Math.floor(random()*alternatives.length)];paths.push(...chosen.paths);changed++}else paths.push(...m.paths);
 }
 return changed?paths:null;
}

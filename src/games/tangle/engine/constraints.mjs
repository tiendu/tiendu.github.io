import {passes} from './src/elite.mjs';
export const GATE={absolute:1.7,floor:1.15,unlock:12};
export const opening=b=>b.deps.flatMap((ds,i)=>ds.length?[]:[i]);
export function forcedPrefix(b){const alive=new Set(b.paths.map((_,i)=>i)),out=[];while(alive.size){const legal=[...alive].filter(i=>b.deps[i].every(j=>!alive.has(j)));if(legal.length!==1)break;out.push(legal[0]);alive.delete(legal[0]);}return out;}
export const difficultyOK=(m,f)=>passes(m,GATE)&&m.trivial<=.85&&f.grazingHits+f.grazingMisses<=2;

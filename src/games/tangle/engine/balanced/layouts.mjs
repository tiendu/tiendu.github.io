import {lattice,shape} from '../strict/physics.mjs';
export const LAYOUTS=Object.freeze({easy:[8,16,16,32],medium:[8,16,16,32,32],hard:[8,16,16,32,32,32,64],evil:[8,16,16,32,32,32,64,64,64]});
const cache=new Map();
export function geometryFor(level='evil'){if(!LAYOUTS[level])throw Error('Unknown balanced layout');if(!cache.has(level)){const g=lattice(LAYOUTS[level]);for(const e of g.edges){e.r=g.nodes[e.a].ring;e.start=g.nodes[e.a].a;e.sweep=e.sw}g.pathEdges=p=>p.slice(1).map((v,i)=>g.edge(p[i],v));g.ray=p=>{const a=shape(g,p);return {head:p.at(-1),d:a.o.dir,kind:a.o.kind}};cache.set(level,g)}const g=cache.get(level);if(g.pairCache.size>200000)g.pairCache.clear();return g}

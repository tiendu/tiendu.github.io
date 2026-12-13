import {lattice} from './physics.mjs';
export const LAYOUTS=Object.freeze({easy:[8,16,16,32],medium:[8,16,16,32,32],hard:[8,16,16,32,32,32,64],evil:[8,16,16,32,32,32,64,64,64]});
const cache=new Map();
export function geometryFor(level='evil'){if(!Object.hasOwn(LAYOUTS,level))throw Error('Unknown layout');if(!cache.has(level))cache.set(level,lattice(LAYOUTS[level]));return cache.get(level);}

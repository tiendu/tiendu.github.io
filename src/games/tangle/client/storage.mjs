// Local storage is optional. Never make a failed write interrupt a move.
import {isPortable} from './portable.mjs';
const prefix='tangle:1:';
export function readLocal(key,fallback=null){try{return JSON.parse(localStorage.getItem(prefix+key))??fallback;}catch{return fallback;}}
export function writeLocal(key,value){try{localStorage.setItem(prefix+key,JSON.stringify(value));}catch{}}
export function recordBest(stats,id,elapsed,moves,undos){
 const next={...stats};const old=next[id];if(!old||elapsed<old.elapsed||elapsed===old.elapsed&&moves<old.moves)next[id]={elapsed,moves,undos};return next;
}

// Treat persisted JSON as untrusted. In particular, arrays, scalar values and
// inherited property names are not a statistics table.
export function readStats(ids){
 const raw=readLocal('stats',{}),out=Object.create(null);
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return out;
 for(const id of new Set([...ids,...Object.keys(raw).filter(isPortable)])){if(!Object.hasOwn(raw,id))continue;const v=raw[id];
  if(v&&Number.isFinite(v.elapsed)&&v.elapsed>=0&&Number.isSafeInteger(v.moves)&&v.moves>0&&Number.isSafeInteger(v.undos)&&v.undos>=0)out[id]={elapsed:v.elapsed,moves:v.moves,undos:v.undos};
 }return out;
}
// Shared URLs select a puzzle, not a fresh run. A matching saved journal is
// preferred; another puzzle's journal must never be replayed against this one.
export function resumeForSeed(id,saved){return saved&&saved.id===id?saved:null;}

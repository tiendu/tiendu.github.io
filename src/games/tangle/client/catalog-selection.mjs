import {catalogSeed,fromCatalog,parseSeed} from '../engine/puzzle.mjs';
const KEY='tangle:t3:recent', LIMIT=64;
export function createSelection({storage,random=Math.random}={}){
 let recent=[];try{storage??=globalThis.localStorage;const saved=JSON.parse(storage?.getItem(KEY)??'[]');if(Array.isArray(saved))recent=saved.filter(x=>parseSeed(x?.seed)&&typeof x.family==='string').slice(-LIMIT)}catch{}
 function remember(b){recent=[...recent.filter(x=>x.seed!==b.seed),{seed:b.seed,family:b.family}].slice(-LIMIT);try{storage?.setItem(KEY,JSON.stringify(recent))}catch{}return b}
 return {next(d){const last=recent.at(-1);return remember(fromCatalog(catalogSeed(d,new Set(recent.map(x=>x.seed)),random,last?.family,last?.seed)))},open(raw){return remember(fromCatalog(raw))}};
}

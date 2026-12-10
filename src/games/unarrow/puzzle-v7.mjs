// U7 seed contract. Freeze all modules, catalogue order, and search budget.
import * as v6 from './puzzle-v6.mjs';
import {N} from './geometry-v7.mjs';
import {CATALOG} from './catalog-v7.mjs';
import {validate} from './validate-v7.mjs';
import {improve} from './generate-v7.mjs';
export {occupancy,canEscape,blockers,solve,PENALTY,TUTORIAL,isTutorial} from './puzzle-v6.mjs';
const ABC='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function normalizeSeed(raw){
  let s=String(raw??'').trim();if(s.length>2048)return null;
  if(/^https?:\/\//i.test(s)){try{s=new URL(s).searchParams.get('seed')||'';}catch{return null;}}
  s=s.trim().toUpperCase();
  if(/^U7-D\d{8}$/.test(s))return v6.normalizeSeed('U6'+s.slice(2))?s:null;
  if(/^(?:U7|7)-/.test(s)){const code=s.replace(/^(?:U7|7)-/,'').replace(/[- ]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1');return code.length===6&&[...code].every(c=>ABC.includes(c))?`U7-${code}`:null;}
  return v6.normalizeSeed(s);
}
export const displaySeed=s=>/^U7-[0-9A-HJKMNP-TV-Z]{6}$/.test(s)?`7-${s.slice(3)}`:v6.displaySeed(s);
export const newSeed=()=>v6.newSeed().replace('U6-','U7-');
// Preserve the existing U4 and U6 daily mappings through December 11 UTC.
export const dailySeed=(date=new Date())=>{const s=v6.dailySeed(date);return s.slice(4)<'20261212'?s:s.replace('U6-','U7-');};
function hash(s){let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return h>>>0;}
function indexOfCode(s){return /^U7-0000[0-9A-HJKMNP-TV-Z]{2}$/.test(s)?ABC.indexOf(s[7])*32+ABC.indexOf(s[8]):-1;}
const codeFor=i=>`U7-0000${ABC[i>>>5]}${ABC[i&31]}`;
export function starterSeed(exclude){let i=crypto.getRandomValues(new Uint32Array(1))[0]%CATALOG.length;if(codeFor(i)===exclude)i=(i+1)%CATALOG.length;return codeFor(i);}
export function isImmediate(seed){return seed.startsWith('U7-')?indexOfCode(seed)>=0&&indexOfCode(seed)<CATALOG.length:v6.isImmediate(seed);}
function fromCatalog(index,symmetry=0){
  const transform=([x,y])=>{if(symmetry&4)x=N-1-x;for(let i=0;i<(symmetry&3);i++)[x,y]=[N-1-y,x];return [x,y];};
  return CATALOG[index].map((path,id)=>{const cells=path.map(v=>transform([v%N,Math.floor(v/N)]));return {id,cells,direction:cells.at(-1).map((v,k)=>v-cells.at(-2)[k])};});
}
export function buildPuzzle(raw){
  const seed=normalizeSeed(raw);if(!seed)throw Error('Invalid puzzle seed');
  if(!seed.startsWith('U7-'))return v6.buildPuzzle(seed);
  const index=indexOfCode(seed),h=hash(seed),reserved=index>=0&&index<CATALOG.length;
  const arrows=fromCatalog(reserved?index:h%CATALOG.length,reserved?0:(h>>>16)&7);
  if(!reserved){const {board}=improve(arrows,h);if(board)return {seed,size:N,...board,source:'generated'};}
  return {seed,size:N,arrows,metrics:validate(arrows),source:reserved?'catalog':'catalog-fallback'};
}

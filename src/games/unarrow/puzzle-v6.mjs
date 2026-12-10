// Published U6 seed contract. Do not change geometry, catalogue order, or
// the fixed search budget after release; introduce a new version instead.
import * as v4 from './puzzle-v4.mjs';
import { N, experiment } from './geometry-v6.mjs';
import { validate } from './validate-v6.mjs';
import { CATALOG } from './catalog-v6.mjs';
export { occupancy, canEscape, blockers, solve, PENALTY } from './puzzle-v4.mjs';
export const TUTORIAL='U6-T';
export const isTutorial=s=>s===TUTORIAL||v4.isTutorial(s);
const ABC='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export function normalizeSeed(raw){
  let s=String(raw??'').trim();if(s.length>2048)return null;
  if(/^https?:\/\//i.test(s)){try{s=new URL(s).searchParams.get('seed')||'';}catch{return null;}}
  s=s.trim().toUpperCase();if(s===TUTORIAL)return s;
  if(/^U6-D\d{8}$/.test(s))return v4.normalizeSeed('U4'+s.slice(2))?s:null;
  if(/^(?:U6|6)-/.test(s)){const code=s.replace(/^(?:U6|6)-/,'').replace(/[- ]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1');return code.length===6&&[...code].every(c=>ABC.includes(c))?`U6-${code}`:null;}
  return v4.normalizeSeed(s);
}
export const displaySeed=s=>/^U6-[0-9A-HJKMNP-TV-Z]{6}$/.test(s)?`6-${s.slice(3)}`:v4.displaySeed(s);
export const newSeed=()=>v4.newSeed().replace('U4-','U6-');
export const dailySeed=(date=new Date())=>{const seed=v4.dailySeed(date);return seed.slice(4)<'20261211'?seed:seed.replace('U4-','U6-');};
function hash(s){let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return h>>>0;}
function indexOfCode(seed){if(!/^U6-0000[0-9A-HJKMNP-TV-Z]{2}$/.test(seed))return -1;return ABC.indexOf(seed[7])*32+ABC.indexOf(seed[8]);}
const codeFor=i=>`U6-0000${ABC[i>>>5]}${ABC[i&31]}`;
export function starterSeed(exclude){const n=CATALOG.length;let i=crypto.getRandomValues(new Uint32Array(1))[0]%n;if(codeFor(i)===exclude)i=(i+1)%n;return codeFor(i);}
export function isImmediate(seed){return !seed.startsWith('U6-')||seed===TUTORIAL||(indexOfCode(seed)>=0&&indexOfCode(seed)<CATALOG.length);}
function arrowsFrom(paths,size,transform=p=>p){return paths.map((path,id)=>{const cells=path.map(v=>transform([v%size,Math.floor(v/size)]));return {id,cells,direction:cells.at(-1).map((v,k)=>v-cells.at(-2)[k])};});}
function catalogPuzzle(seed,index,symmetry=0,source='catalog'){
  const transform=([x,y])=>{if(symmetry&4)x=N-1-x;for(let i=0;i<(symmetry&3);i++)[x,y]=[N-1-y,x];return [x,y];};
  const arrows=arrowsFrom(CATALOG[index],N,transform);
  return {seed,size:N,arrows,metrics:validate(arrows),source};
}
function tutorial(){
  // Preserve the six-arrow onboarding lesson, spread it across a 12x12 board.
  const old=v4.buildPuzzle('U3-T'),arrows=old.arrows.map(a=>{let cells=[];for(const [i,[x,y]] of a.cells.entries()){const p=[1+x*2,1+y*2];if(i){const last=cells.at(-1);cells.push([(last[0]+p[0])/2,(last[1]+p[1])/2]);}cells.push(p);}return {...a,cells};});
  return {seed:TUTORIAL,size:12,arrows,metrics:{count:arrows.length}};
}
export function buildPuzzle(raw){
  const seed=normalizeSeed(raw);if(!seed)throw Error('Invalid puzzle seed');
  if(!seed.startsWith('U6-'))return v4.buildPuzzle(seed);
  if(seed===TUTORIAL)return tutorial();
  const index=indexOfCode(seed);if(index>=0&&index<CATALOG.length)return catalogPuzzle(seed,index);
  const h=hash(seed);
  for (const attempt of [h, (h^0x9e3779b9)>>>0, (h^0x85ebca6b)>>>0]) {
    const {board}=experiment(attempt,4,1000);
    if(board){const {arrows}=board;return {seed,size:N,arrows,metrics:validate(arrows),source:'generated'};}
  }
  // Bounded search never returns a below-standard puzzle. Deterministic
  // catalogue fallback is part of the seed mapping, on every device.
  // Different seeds may therefore represent the same maze (or a symmetry).
  return catalogPuzzle(seed,h%CATALOG.length,(h>>>16)&7,'catalog-fallback');
}

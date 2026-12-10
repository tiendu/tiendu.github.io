// Frozen U8 seed contract. Change catalogue order, PRNG, search or selection
// only under a new seed version. UI code must use this facade, not search().
import * as legacy from './puzzle-v7.mjs';
import {createEngine, fromPaths, fingerprint, PROFILES} from './engine-v8/index.mjs';
import {CATALOGUE} from './engine-v8/catalogue.mjs';
import {geometry} from './engine-v8/geometry.mjs';
import {diagnostics} from './engine-v8/connectivity.mjs';
import {select} from './engine-v8/selection.mjs';
import {selectLower} from './engine-v8/lower-selection.mjs';
export {occupancy, canEscape, blockers, solve, PENALTY, TUTORIAL, isTutorial} from './puzzle-v7.mjs';
const ABC = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const TAG = Object.freeze({easy:'E', medium:'M', hard:'H', evil:'X'});
const NAME = Object.freeze({E:'easy', M:'medium', H:'hard', X:'evil'});
const LIMIT = 2 ** 30;
export const DIFFICULTIES = Object.freeze(Object.fromEntries(Object.keys(TAG).map(name => {
  const {size,count} = PROFILES[name];
  return [name,Object.freeze({name,size,count,code:TAG[name],catalogueSize:CATALOGUE[name].length})];
})));
const OPTIONS = Object.freeze(Object.fromEntries(Object.keys(TAG).map(name => [name,Object.freeze({
  iterations:{easy:600,medium:900,hard:1200,evil:1200}[name],
  mode:name==='hard'||name==='evil'?'static':'baseline',regional:true,strategy:'pool',collect:true
})])));
function requireDifficulty(name) {
  if(!Object.hasOwn(TAG,name)) throw Error('Unknown difficulty: '+name);
  return name;
}
// Numeric seed is the six Crockford-base32 digits, not a second hash.
export function seedFromNumber(difficulty, number) {
  requireDifficulty(difficulty);
  if(!Number.isSafeInteger(number)||number<0||number>=LIMIT) throw Error('Invalid U8 seed number');
  let code=''; for(let i=0;i<6;i++){code=ABC[number%32]+code;number=Math.floor(number/32);}
  return `U8-${TAG[difficulty]}-${code}`;
}
export function normalizeSeed(raw) {
  let s=String(raw??'').trim(); if(s.length>2048)return null;
  if(/^https?:\/\//i.test(s)) { try {s=new URL(s).searchParams.get('seed')||'';}catch{return null;} }
  s=s.trim().toUpperCase();
  const match=/^(?:U8|8)-([EMHX])-(.+)$/.exec(s);
  if(match) {
    const code=match[2].replace(/[- ]/g,'').replace(/O/g,'0').replace(/[IL]/g,'1');
    if(code.length===6&&[...code].every(c=>ABC.includes(c)))return `U8-${match[1]}-${code}`;
  }
  // A malformed explicit U8 seed is never a legacy seed. Short aliases may
  // also be valid six-character U3 codes (e.g. 8-E-ABCD); preserve those.
  if(/^U8(?:-|$)/.test(s))return null;
  return legacy.normalizeSeed(raw);
}
function parse(seed) {
  return seed?.startsWith('U8-')?{difficulty:NAME[seed[3]],number:[...seed.slice(5)].reduce((n,c)=>n*32+ABC.indexOf(c),0)}:null;
}
export function difficultyForSeed(raw) { return parse(normalizeSeed(raw))?.difficulty??null; }
export function displaySeed(raw) {
  const seed=normalizeSeed(raw);return parse(seed)?seed.slice(1):legacy.displaySeed(seed??String(raw??''));
}
export function isImmediate(raw) {
  const seed=normalizeSeed(raw);if(!seed)return false;
  const info=parse(seed);return info?info.number<CATALOGUE[info.difficulty].length:legacy.isImmediate(seed);
}
export function newSeed(difficulty) {
  requireDifficulty(difficulty);
  let n;do{n=crypto.getRandomValues(new Uint32Array(1))[0]&0x3fffffff;}while(n<CATALOGUE[difficulty].length);
  return seedFromNumber(difficulty,n);
}
// Reserved codes are immediate starter boards, one per frozen catalogue entry.
export function starterSeed(difficulty, exclude=null) {
  requireDifficulty(difficulty);
  const count=CATALOGUE[difficulty].length;
  let i=crypto.getRandomValues(new Uint32Array(1))[0]%count;
  if(seedFromNumber(difficulty,i)===normalizeSeed(exclude))i=(i+1)%count;
  return seedFromNumber(difficulty,i);
}
export function buildPuzzle(raw) {
  const seed=normalizeSeed(raw);if(!seed)throw Error('Invalid puzzle seed');
  const info=parse(seed);if(!info)return legacy.buildPuzzle(seed);
  const {difficulty,number}=info,engine=createEngine(difficulty),{size}=engine.profile;
  // Fresh arrow objects every call: gameplay may mutate the returned board.
  const cat=CATALOGUE[difficulty].map(paths=>fromPaths(paths,size));
  if(number<cat.length) {
    const arrows=cat[number];return {seed,size,difficulty,arrows,metrics:engine.validate(arrows),fingerprint:fingerprint(arrows,size),source:'catalog',connectivity:diagnostics(arrows,geometry(engine.profile))};
  }
  const r=engine.generate(number,cat,OPTIONS[difficulty]);
  const selected=(difficulty==='evil'?select:selectLower)(number,engine,cat,r.certified,r.board);
  return {seed,size,difficulty,...selected.board,source:selected.source,connectivity:selected.connectivity};
}

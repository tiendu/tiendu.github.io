import { normalizeSeed, difficultyForSeed, isTutorial, canEscape, occupancy, PENALTY } from '../puzzle-v8.mjs';
export const SESSION='unarrow:v4:session';
const OLD_SAVE='unarrow:v3:round', OLD_STATS='unarrow:v3:stats';
export const LEVELS=Object.freeze(['easy','medium','hard','evil','legacy']);
export const category=seed=>difficultyForSeed(seed)??'legacy';
function read(key){try{return JSON.parse(localStorage.getItem(key));}catch{return null;}}
const finite=n=>Number.isFinite(n)&&n>=0;
const count=n=>Number.isSafeInteger(n)&&n>=0;
export function cleanStats(s){return {clears:count(s?.clears)?s.clears:0,total:finite(s?.total)?s.total:0,perfect:count(s?.perfect)?s.perfect:0,fastest:finite(s?.fastest)?s.fastest:null,recent:Array.isArray(s?.recent)?s.recent.filter(finite).slice(-10):[]};}
function cleanRound(s){
  const seed=normalizeSeed(s?.seed);
  if(!seed||isTutorial(seed)||!Array.isArray(s.left)||!s.left.length||!s.left.every(count)||new Set(s.left).size!==s.left.length||!count(s.errors)||!finite(s.elapsedMs))return null;
  return {seed,left:s.left.slice(),errors:s.errors,elapsedMs:s.elapsedMs};
}
export function writeSession(s){try{localStorage.setItem(SESSION,JSON.stringify(s));}catch{/* storage unavailable; in-memory session remains usable */}}
export function readSession(){
  const s=read(SESSION), stats=Object.fromEntries(LEVELS.map(k=>[k,cleanStats(s?.stats?.[k])]));
  if(s?.version===4)return {version:4,round:cleanRound(s.round),stats};
  // Old absolute timestamps cannot distinguish time away. Recover only the
  // last confirmed shot, never charge the user for time since their last visit.
  const old=read(OLD_SAVE);stats.legacy=cleanStats(read(OLD_STATS));
  const round=old?.finish==null&&Number.isFinite(old?.start)?cleanRound({...old,elapsedMs:Number.isFinite(old.lastShot)?Math.max(0,old.lastShot-old.start):0}):null;
  const migrated={version:4,round,stats};
  // V3 persisted the last accepted shot before its animation recorded a clear.
  // Recover that pending result once; completed V3 results are already counted.
  const seed=normalizeSeed(old?.seed);
  if(seed&&!isTutorial(seed)&&old?.finish===null&&Array.isArray(old.left)&&!old.left.length&&Number.isFinite(old.start)&&Number.isFinite(old.lastShot)&&old.lastShot>=old.start&&count(old.errors)){
    const score=old.lastShot-old.start+old.errors*PENALTY;
    // V3 statistics were aggregate even for U8 boards.
    accumulate(stats.legacy,score,old.errors);
  }
  writeSession(migrated);return migrated;
}
export function validSave(s,p){
  const round=cleanRound(s);if(!round||round.seed!==p.seed||!round.left.every(id=>p.arrows.some(a=>a.id===id)))return false;
  // A saved subset must be reachable by legal removals, not just valid IDs.
  const left=new Set(round.left);let remaining=p.arrows.slice();
  while(remaining.length>left.size){const occ=occupancy(remaining,p.size),a=remaining.find(a=>!left.has(a.id)&&canEscape(a,occ,p.size));if(!a)return false;remaining=remaining.filter(x=>x!==a);}
  return true;
}
function accumulate(s,score,errors){s.clears++;s.total+=score;s.perfect+=errors===0?1:0;s.fastest=s.fastest===null?score:Math.min(s.fastest,score);s.recent=[...s.recent,score].slice(-10);}
export function addClear(session,seed,score,errors){
  accumulate(session.stats[category(seed)],score,errors);
  // Single storage write commits stats and removes the unfinished round.
  session.round=null;writeSession(session);
}

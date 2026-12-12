import {cleanPenalty} from './penalty.mjs';
const KEY='tangle:t2b:p2:session';
const finite=n=>Number.isFinite(n)&&n>=0;
const count=n=>Number.isSafeInteger(n)&&n>=0;
const cleanStats=x=>({clears:count(x?.clears)?x.clears:0,perfect:count(x?.perfect)?Math.min(x.perfect,count(x?.clears)?x.clears:0):0,fastest:finite(x?.fastest)?x.fastest:null,
 // Older T1 saves have no total. Track the new samples without fabricating an average.
 timedClears:count(x?.timedClears)&&finite(x?.total)?Math.min(x.timedClears,count(x?.clears)?x.clears:0):0,total:count(x?.timedClears)&&x.timedClears>0&&finite(x?.total)?x.total:0});
function cleanRound(r){
 if(!(typeof r?.seed==='string'&&/^T2B-[EMHX]-[CR][0-9A-F]{8}$/.test(r.seed)&&Array.isArray(r.left)&&r.left.length>0&&r.left.every(count)&&new Set(r.left).size===r.left.length&&count(r.errors)&&finite(r.elapsed)))return null;
 const penalty=cleanPenalty(r.penalty,r.errors,r.left);
 return penalty?{seed:r.seed,left:r.left.slice(),errors:r.errors,elapsed:r.elapsed,penalty}:null;
}
export function readSession(storage){try{storage??=globalThis.localStorage;const x=JSON.parse(storage.getItem(KEY));if(x?.version===1){const stats={},best={};for(const d of ['easy','medium','hard','evil'])if(x.stats?.[d])stats[d]=cleanStats(x.stats[d]);for(const [k,v] of Object.entries(x.best??{}).slice(-250))if(/^T2B-[EMHX]-[CR][0-9A-F]{8}$/.test(k)&&finite(v))best[k]=v;return {version:1,round:cleanRound(x.round),stats,best,sound:x.sound===true}}}catch{}let sound=false;for(const key of ['tangle:t2b:session','tangle:t2s:session','tangle:t1:session']){try{const old=JSON.parse(storage?.getItem(key)??'null');if(typeof old?.sound==='boolean'){sound=old.sound;break}}catch{}}return {version:1,round:null,stats:{},best:{},sound}}
export function saveSession(s,storage){try{storage??=globalThis.localStorage;storage.setItem(KEY,JSON.stringify(s))}catch{}}
export function recordClear(s,board,ms,errors){const d=board.d,x=cleanStats(s.stats[d]);x.clears++;x.perfect+=+(errors===0);x.fastest=x.fastest===null?ms:Math.min(x.fastest,ms);x.timedClears++;x.total+=ms;s.stats[d]=x;const best=Math.min(s.best[board.seed]??Infinity,ms);delete s.best[board.seed];s.best[board.seed]=best;for(const key of Object.keys(s.best).slice(0,Math.max(0,Object.keys(s.best).length-250)))delete s.best[key];s.round=null;saveSession(s)}

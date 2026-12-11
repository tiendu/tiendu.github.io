import {openingProfile} from './opening-v23.mjs';
import {fromBoard} from './density-challenger.mjs';
import {rollout,delayHorizon} from './traps.mjs';
import {rng} from './src/geometry.mjs';
import {graphModel} from './src/engine.mjs';
export const band=x=>x<.65?'easy':x<1.3?'medium':x<1.7?'hard':'evil';
export function stableBand(scores){if(!scores.length||scores.some(x=>!Number.isFinite(x)||x<0))throw Error('invalid scores');const a=new Set(scores.map(band));return a.size===1?[...a][0]:null;}
export function openingGate(b,g){const op=openingProfile(b,g);const unique=!!op&&op.kind!=='out'&&g.nodes[b.paths[op.id].at(-1)].ring<Math.max(...b.paths.flat().map(v=>g.nodes[v].ring));const min=op?Math.min(...Object.values(op.ranks).map(x=>x.errors)):0;return {unique,pass:unique&&min>0,min,op};}
export function reachable(b,remaining){const alive=new Set(remaining);return b.deps.every((ds,i)=>alive.has(i)||ds.every(j=>!alive.has(j)));}
export function verifyTrap(b,g,models,w,seeds){if(!reachable(b,w.state))return null;const data=fromBoard(b,g),alive=new Set(w.state);if(w.a===w.b||![w.a,w.b].every(i=>alive.has(i)&&data.ref(i,alive)))return null;let pass=0,minH=Infinity,minDiff=Infinity,first=null;for(const seed of seeds){const r=rng(seed),priority=Array.from({length:data.n},()=>r()),runs=[w.a,w.b].map(v=>models.map(m=>rollout(data,m,w.state.filter(j=>j!==v),v,priority))),diffs=runs[0].map((x,i)=>x.total-runs[1][i].total),h=delayHorizon(...runs);if(!first)first={diffs,h};minH=Math.min(minH,h);minDiff=Math.min(minDiff,...diffs);pass+=+(Math.min(...diffs)>0&&h>=4);}return {...w,pass,replays:seeds.length,minH,minDiff,first};}
export function reachableStates(b,cap=100000){const m=graphModel(b.deps),seen=new Set([m.full]),q=[m.full];for(let k=0;k<q.length;k++){for(const i of m.valid(q[k])){const v=q[k]^m.bits[i];if(!seen.has(v)){if(q.length>=cap)return {complete:false,states:q.map(s=>m.bits.flatMap((x,j)=>s&x?[j]:[]))};seen.add(v);q.push(v);}}}return {complete:true,states:q.map(s=>m.bits.flatMap((x,j)=>s&x?[j]:[]))};}

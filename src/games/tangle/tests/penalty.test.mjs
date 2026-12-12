import test from 'node:test';
import assert from 'node:assert/strict';
import {newPenalty,blockedShot,clearShot,cleanPenalty} from '../client/penalty.mjs';
import {readSession,saveSession,recordClear} from '../client/session.mjs';
const seed='T2B-E-C00000000', key='tangle:t2b:p2:session';
const storage=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v)}};
test('consecutive distinct blocked shots escalate and cap at 60 seconds',()=>{
 const p=newPenalty();assert.deepEqual(Array.from({length:8},(_,id)=>blockedShot(p,id,[99])),[5000,10000,20000,40000,60000,60000,60000,60000]);assert.equal(p.total,315000);
});
test('unrelated success resets global streak but not repeat streak',()=>{
 const p=newPenalty();assert.equal(blockedShot(p,1,[3,2]),5000);clearShot(p,9);assert.equal(blockedShot(p,1,[2,3]),10000);clearShot(p,8);assert.equal(blockedShot(p,1,[2,3]),20000);clearShot(p,7);assert.equal(blockedShot(p,4,[5]),5000);
});
test('clearing one actual blocker resets repeat counter, not accumulated time',()=>{
 const p=newPenalty();blockedShot(p,1,[2,3]);blockedShot(p,1,[2,3]);clearShot(p,2);assert.equal(p.total,15000);assert.equal(blockedShot(p,1,[3]),5000);assert.equal(p.total,20000);clearShot(p,3);clearShot(p,1);assert.deepEqual(p.repeats,[]);
});
test('higher of repeat and global streak is charged, not their sum',()=>{
 const p=newPenalty();blockedShot(p,1,[3]);blockedShot(p,1,[3]);clearShot(p,9);blockedShot(p,2,[3]);assert.equal(blockedShot(p,1,[3]),20000);assert.equal(blockedShot(p,2,[3]),20000);
});
test('reload preserves accumulated time and both streaks',()=>{
 const store=storage(),s=readSession(store),p=newPenalty();blockedShot(p,1,[2,3]);blockedShot(p,1,[2,3]);s.round={seed,left:[1,2,3,4],errors:2,elapsed:1200,penalty:p};saveSession(s,store);const r=readSession(store).round;assert.deepEqual(r.penalty,p);assert.equal(blockedShot(r.penalty,1,[2,3]),20000);clearShot(r.penalty,4);assert.equal(blockedShot(r.penalty,1,[2,3]),40000);
});
test('legacy records and round remain untouched, sound preference migrates',()=>{
 const store=storage(),old=JSON.stringify({version:1,round:{seed,left:[1,2],errors:3,elapsed:1000},stats:{easy:{clears:12}},best:{[seed]:1000},sound:true});store.setItem('tangle:t2b:session',old);const s=readSession(store);assert.equal(s.sound,true);assert.equal(s.round,null);assert.deepEqual(s.best,{});assert.deepEqual(s.stats,{});recordClear(s,{seed,d:'easy'},15000,1);saveSession(s,store);assert.equal(store.getItem('tangle:t2b:session'),old);assert.equal(readSession(store).best[seed],15000);s.sound=false;saveSession(s,store);assert.equal(readSession(store).sound,false);
});
test('reject malformed penalty snapshots without silently forgiving penalties',()=>{
 const p=newPenalty();blockedShot(p,1,[2]);assert.equal(cleanPenalty({...p,total:0},1,[1,2]),null);assert.equal(cleanPenalty(p,1,[1]),null);assert.equal(cleanPenalty({...p,streak:6},1,[1,2]),null);assert.equal(cleanPenalty({...p,repeats:[...p.repeats,...p.repeats]},1,[1,2]),null);assert.deepEqual(cleanPenalty(newPenalty(),0,[1]),newPenalty());const store=storage();store.setItem(key,JSON.stringify({version:1,round:{seed,left:[1,2],errors:1,elapsed:0},sound:true}));assert.equal(readSession(store).round,null);
});
test('long capped streaks survive snapshot validation',()=>{
 const p=newPenalty();for(let i=0;i<100;i++)blockedShot(p,1,[2]);assert.deepEqual(cleanPenalty(p,100,[1,2]),p);assert.equal(p.total,5835000);
});

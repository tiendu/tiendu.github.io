import test from 'node:test';
import assert from 'node:assert/strict';
import {readStats,resumeForSeed,readLocal,writeLocal,recordBest} from '../client/storage.mjs';
function withStorage(run){const old=globalThis.localStorage,data=new Map();globalThis.localStorage={getItem:k=>data.get(k)??null,setItem:(k,v)=>data.set(k,v)};try{run(data);}finally{if(old===undefined)delete globalThis.localStorage;else globalThis.localStorage=old;}}
test('seed URLs restore only the matching journal, including a finished round',()=>{
 const s={id:'E-1',actions:[0,2],undoCount:1,elapsed:1000};
 assert.strictEqual(resumeForSeed('E-1',s),s);assert.equal(resumeForSeed('E-2',s),null);assert.equal(resumeForSeed('E-1',null),null);
});
test('invalid statistics JSON and unknown IDs are ignored; valid scores remain',()=>withStorage(data=>{
 for(const v of ['null','1','[]','not JSON']){data.set('tangle:1:stats',v);assert.deepEqual(Object.keys(readStats(['E-1'])),[]);}
 const valid={elapsed:40,moves:4,undos:0};writeLocal('stats',{'E-1':valid,'E-2':{elapsed:-1,moves:3,undos:0},'unknown':valid,'E-3':{elapsed:0,moves:0,undos:0}});
 const stats=readStats(['E-1','E-2','E-3']);assert.deepEqual(Object.keys(stats),['E-1']);assert.deepEqual(stats['E-1'],valid);assert.equal(recordBest(stats,'E-1',50,1,0)['E-1'].elapsed,40);
}));
test('blocked or unavailable local storage does not throw',()=>withStorage(()=>{
 globalThis.localStorage={getItem(){throw Error('denied');},setItem(){throw Error('denied');}};
 assert.equal(readLocal('session'),null);assert.deepEqual(Object.keys(readStats(['E-1'])),[]);assert.doesNotThrow(()=>writeLocal('session',{}));
}));

import test from 'node:test';
import assert from 'node:assert/strict';
import {Worker as NodeWorker} from 'node:worker_threads';
import {createPuzzleBuffer} from '../client/puzzle-buffer.mjs';
import {buildPuzzle,difficultyForSeed,isImmediate,seedFromNumber} from '../puzzle-v8.mjs';
const seed=(d,i=100)=>seedFromNumber(d,i);
function mocked(run){
  const prior=Object.getOwnPropertyDescriptor(globalThis,'Worker'),workers=[],buffers=[];
  let throwCreate=false,throwPost=false;
  class MockWorker{
    constructor(){if(throwCreate)throw Error('create failed');workers.push(this);}
    postMessage(s){this.seed=s;if(throwPost)throw Error('post failed');}
    terminate(){this.closed=true;}
    reply(data){this.onmessage({data});}
    succeed(){const d=difficultyForSeed(this.seed);const p=buildPuzzle(seed(d,0));this.reply({seed:this.seed,puzzle:{...p,seed:this.seed}});}
  }
  Object.defineProperty(globalThis,'Worker',{value:MockWorker,writable:true,configurable:true});
  const make=d=>{const b=createPuzzleBuffer(d);buffers.push(b);return b;};
  try{run({make,workers,live:()=>workers.filter(w=>!w.closed),throws:(c,p)=>{throwCreate=c;throwPost=p;}});}finally{
    for(const b of buffers)b.cancel();if(prior)Object.defineProperty(globalThis,'Worker',prior);else delete globalThis.Worker;
  }
}
const unexpected=e=>assert.fail(String(e));
test('prefetch is bounded, excludes current board, and consumes exact cached seed',()=>mocked(({make,live})=>{
  const b=make('evil');let loaded;b.load(seed('evil',0),p=>{loaded=p;},unexpected);assert.equal(loaded.size,18);
  assert.equal(live().length,1);const first=live()[0];assert.equal(difficultyForSeed(first.seed),'evil');first.succeed();const second=live()[0];assert.notEqual(second.seed,first.seed);second.succeed();assert.equal(live().length,0);
  assert.equal(b.next(loaded.seed),first.seed);b.load(first.seed,p=>{loaded=p;},unexpected);assert.equal(loaded.seed,first.seed);assert.equal(live().length,1);assert.equal(b.next(loaded.seed),second.seed);
}));
test('in-flight prefetch is promoted instead of restarting a worker',()=>mocked(({make,workers,live})=>{
  const b=make('medium');let loaded;b.load(seed('medium',0),p=>{loaded=p;},unexpected);const first=live()[0];const next=b.next(loaded.seed);assert.equal(next,first.seed);
  b.load(next,p=>{loaded=p;},unexpected);assert.equal(workers.length,1);first.succeed();assert.equal(loaded.seed,next);assert.equal(live().length,1);
}));
test('difficulty switch discards cached and in-flight boards, stale callbacks ignored',()=>mocked(({make,live})=>{
  const b=make('evil');b.fill();live()[0].succeed();const stale=live()[0];let calls=0;
  b.setDifficulty('easy');assert.ok(stale.closed);stale.succeed();assert.equal(live().length,0);
  b.load(seed('easy'),()=>calls++,unexpected);const current=live()[0];assert.equal(current.seed,seed('easy'));current.succeed();assert.equal(calls,1);assert.equal(difficultyForSeed(b.next()),'easy');
}));
test('foreground supersedes unrelated prefetch and earlier foreground',()=>mocked(({make,live})=>{
  const b=make('evil');b.fill();const bg=live()[0];let calls=[];b.load(seed('evil'),p=>calls.push(p.seed),unexpected);const old=live()[0];assert.ok(bg.closed);
  b.load(seed('hard'),p=>calls.push(p.seed),unexpected);const now=live()[0];assert.ok(old.closed);bg.succeed();old.succeed();assert.deepEqual(calls,[]);now.succeed();assert.deepEqual(calls,[seed('hard')]);assert.equal(live().length,1);
}));
test('cancel stops both production and foreground; late events cannot refill',()=>mocked(({make,live})=>{
  const b=make('hard');b.fill();const bg=live()[0];b.cancel();bg.succeed();assert.equal(live().length,0);
  b.load(seed('hard'),unexpected,unexpected);const fg=live()[0];b.cancel();fg.succeed();fg.onerror();assert.equal(live().length,0);
}));
test('malformed replies and worker errors never replace the requested board',()=>mocked(({make,live})=>{
  const b=make('evil');let errors=0;
  const fail=e=>{assert.ok(e instanceof Error);errors++;};
  for(const bad of [null,{seed:seed('easy'),puzzle:{}},{seed:seed('evil'),puzzle:{...buildPuzzle(seed('easy',0)),seed:seed('evil')}},{seed:seed('evil'),error:'failed'}]){b.load(seed('evil'),unexpected,fail);live()[0].reply(bad);assert.equal(live().length,0);}
  b.load(seed('evil'),unexpected,fail);live()[0].onmessageerror();assert.equal(errors,5);assert.ok(isImmediate(b.next(seed('evil'))));
  b.load(b.next(seed('evil')),p=>assert.equal(p.difficulty,'evil'),unexpected);assert.equal(live().length,1); // retry producer after successful starter
}));
test('constructor and postMessage failures have starter recovery',()=>mocked(({make,live,throws})=>{
  const b=make('easy');let failures=0;
  throws(true,false);b.load(seed('easy'),unexpected,()=>failures++);assert.equal(failures,1);assert.ok(isImmediate(b.next(seed('easy'))));
  throws(false,true);b.load(seed('easy'),unexpected,()=>failures++);assert.equal(failures,2);assert.equal(live().length,0);
}));
test('watchdog rejects stalled worker and clears pending timeout',()=>mocked(({make,live})=>{
  const st=globalThis.setTimeout,ct=globalThis.clearTimeout;let fire,cleared=false;
  globalThis.setTimeout=fn=>{fire=fn;return 42;};globalThis.clearTimeout=id=>{if(id===42)cleared=true;};
  try{const b=make('hard');let error;b.load(seed('hard'),unexpected,e=>{error=e;});const w=live()[0];fire();assert.match(error.message,/timed out/);assert.ok(w.closed);assert.ok(cleared);assert.equal(live().length,0);}finally{globalThis.setTimeout=st;globalThis.clearTimeout=ct;}
}));
test('no Worker: Next uses immediate catalogue and preserves difficulty',()=>{
  const prev=Object.getOwnPropertyDescriptor(globalThis,'Worker');delete globalThis.Worker;
  try{const b=createPuzzleBuffer('evil');let p;b.load(b.next(),v=>{p=v;},unexpected);assert.equal(p.size,18);assert.ok(isImmediate(p.seed));assert.notEqual(b.next(p.seed),p.seed);b.setDifficulty('easy');assert.equal(difficultyForSeed(b.next()),'easy');b.cancel();}finally{if(prev)Object.defineProperty(globalThis,'Worker',prev);}
});
test('real worker entrypoint: generated U8 board and legacy seed match synchronous facade',async()=>{
  // Node worker_threads shim for the browser WorkerGlobalScope. No mocked generation.
  const entry=new URL('../client/puzzle-worker.mjs',import.meta.url).href;
  const source=`import {parentPort} from 'node:worker_threads';globalThis.self={postMessage:data=>parentPort.postMessage(data)};await import(${JSON.stringify(entry)});parentPort.on('message',data=>self.onmessage({data}));`;
  const worker=new NodeWorker(new URL('data:text/javascript,'+encodeURIComponent(source)),{type:'module'});
  const request=s=>new Promise((resolve,reject)=>{worker.once('message',resolve);worker.once('error',reject);worker.postMessage(s);});
  try{for(const s of [seed('easy'),seed('medium'),seed('hard'),seed('evil'),'U7-000000','invalid']){const data=await request(s);assert.equal(data.seed,s);if(s==='invalid'){assert.ok(data.error);continue;}assert.deepEqual(data.puzzle,buildPuzzle(s));}}finally{await worker.terminate();}
});

test('no Worker: expensive shared seed fails without running generation or substituting another seed',()=>{
  const prev=Object.getOwnPropertyDescriptor(globalThis,'Worker');delete globalThis.Worker;
  try{const b=createPuzzleBuffer('evil');let error;b.load(seed('evil'),unexpected,e=>{error=e;});assert.match(error.message,/Web Workers/);assert.ok(isImmediate(b.next(seed('evil'))));b.cancel();}finally{if(prev)Object.defineProperty(globalThis,'Worker',prev);}
});

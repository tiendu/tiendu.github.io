import test from 'node:test';
import assert from 'node:assert/strict';
import * as v4 from '../puzzle-v4.mjs';
import * as u6 from '../puzzle-v6.mjs';
import { CATALOG } from '../catalog-v6.mjs';
import { validate } from '../validate-v6.mjs';
import { createPuzzleBuffer } from '../client/puzzle-buffer.mjs';

const abc='0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const code=i=>`U6-0000${abc[i>>>5]}${abc[i&31]}`;
test('U6 seed versioning, UTC daily cutover, old seed output unchanged',()=>{
  for(const s of ['U2-1234ABCD','U2-T1','U3-7K9M2X','U3-T','U4-7K9M2X','U4-D20261210','7K9M-2X']){
    assert.equal(u6.normalizeSeed(s),v4.normalizeSeed(s));assert.deepEqual(u6.buildPuzzle(s),v4.buildPuzzle(s));
  }
  assert.equal(u6.normalizeSeed('https://tiendu.github.io/games/unarrow/?seed=6-7k9m2x'),'U6-7K9M2X');
  assert.equal(u6.normalizeSeed('6-7K9M2X'),'U6-7K9M2X');
  assert.equal(u6.displaySeed('U6-7K9M2X'),'6-7K9M2X');
  assert.equal(u6.normalizeSeed('U6-D20260230'),null);
  assert.equal(u6.dailySeed(new Date('2026-12-10T23:59:59Z')),'U4-D20261210');
  assert.equal(u6.dailySeed(new Date('2026-12-11T00:00:00Z')),'U6-D20261211');
  const p=u6.buildPuzzle(u6.TUTORIAL);assert.equal(p.size,12);assert.equal(p.arrows.length,6);assert.deepEqual(u6.solve(p.arrows,12),[1,4,3,5,2,0]);
});
test('all offline U6 boards pass full validator, no clustered identical prerequisites',()=>{
  for(let i=0;i<CATALOG.length;i++){
    const p=u6.buildPuzzle(code(i)),m=validate(p.arrows);
    assert.equal(p.size,14);assert.equal(m.coverage,1);assert.equal(m.pairs,0);assert.equal(m.short,0);assert.equal(p.source,'catalog');assert.deepEqual(p,u6.buildPuzzle(p.seed));
    const broken=structuredClone(p.arrows);broken[0].cells[0]=broken[1].cells[0];assert.throws(()=>validate(broken));
  }
});
test('normal U6 seed is deterministic and passes all quality gates',()=>{
  const p=u6.buildPuzzle('U6-B00000');assert.equal(p.size,14);assert.deepEqual(p,u6.buildPuzzle('6-B00000'));assert.deepEqual(validate(p.arrows),p.metrics);
});
test('prefetch buffers two boards, foreground navigation cancels stale replies',()=>{
  const old=globalThis.Worker,workers=[];
  class FakeWorker{constructor(){workers.push(this);}postMessage(seed){this.seed=seed;}terminate(){this.terminated=true;}reply(){this.onmessage({data:{seed:this.seed,puzzle:{seed:this.seed}}});}}
  globalThis.Worker=FakeWorker;
  try{
    const b=createPuzzleBuffer();b.fill();assert.equal(workers.length,1);workers[0].reply();assert.equal(workers.length,2);workers[1].reply();assert.equal(workers.length,2);
    const got=[];b.load(b.next(),p=>got.push(p.seed),assert.fail);assert.equal(got[0],workers[0].seed);assert.equal(workers.length,3);
    b.load('U6-B12345',p=>got.push(p.seed),assert.fail);const stale=workers.at(-1);
    b.load('U6-B12346',p=>got.push(p.seed),assert.fail);const current=workers.at(-1);assert.equal(stale.terminated,true);
    stale.reply();assert.equal(got.length,1);current.reply();assert.deepEqual(got,[workers[0].seed,'U6-B12346']);
  }finally{if(old===undefined)delete globalThis.Worker;else globalThis.Worker=old;}
});

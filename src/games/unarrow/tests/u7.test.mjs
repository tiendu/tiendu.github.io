import test from 'node:test';
import assert from 'node:assert/strict';
import * as v6 from '../puzzle-v6.mjs';
import * as v7 from '../puzzle-v7.mjs';
import { CATALOG } from '../catalog-v7.mjs';
import { validate } from '../validate-v7.mjs';
import { improve } from '../generate-v7.mjs';
import { metrics } from '../metrics-v7.mjs';

const code=i=>`U7-00000${i}`;
test('U7 preserves tutorial, earlier seeds and explicit date-coded seeds',()=>{
  for(const s of ['U2-1234ABCD','U3-7K9M2X','U4-7K9M2X','U6-000000','U6-T']){
    assert.equal(v7.normalizeSeed(s),v6.normalizeSeed(s));assert.deepEqual(v7.buildPuzzle(s),v6.buildPuzzle(s));
  }
  assert.equal(v7.normalizeSeed('https://example.test/games/unarrow/?seed=7-7k9m2x'),'U7-7K9M2X');
  assert.equal(v7.displaySeed('U7-7K9M2X'),'7-7K9M2X');assert.equal(v7.normalizeSeed('U7-D20260230'),null);
  for(const s of ['U2-D20261210','U3-D20261210','U4-D20261210','U6-D20261211','U7-D20261212']){
    assert.equal(v7.normalizeSeed(s),s);
    assert.equal(v7.normalizeSeed(`https://example.test/games/unarrow/?seed=${s}`),s);
    assert.equal(v7.normalizeSeed(v7.displaySeed(s)),s);
  }
  assert.equal('dailySeed' in v7,false);
});
test('catalogue boards pass complete U7 validator; invalid geometry rejected',()=>{
  for(let i=0;i<CATALOG.length;i++){
    const p=v7.buildPuzzle(code(i)),m=validate(p.arrows);
    assert.equal(p.source,'catalog');assert.equal(p.size,14);assert.equal(p.arrows.length,28);
    assert.equal(m.coverage,1);assert.equal(m.pairs,0);assert.equal(m.dependency.weakLong,0);assert.equal(m.dependency.violations,0);assert.ok(m.deepNormalized>=.15);
    assert.ok(m.retention.w1>=.70);assert.ok(m.retention.w2>=.45);assert.ok(m.retention.contact>=.40);assert.ok(m.retention.maxShock<=3);
    assert.deepEqual(m,p.metrics);
    const broken=structuredClone(p.arrows);broken[0].cells[0]=broken[1].cells[0];assert.throws(()=>validate(broken));
  }
});
test('graph metrics: transitive cost, width and essential edges',()=>{
  const make=(id,cells)=>({id,cells,direction:cells.at(-1).map((x,i)=>x-cells.at(-2)[i])});
  const arrows=[make(0,[[6,3],[6,4],[6,5],[6,6]]),make(1,[[9,3],[9,4],[9,5],[9,6]]),make(2,[[3,7],[3,6],[4,6],[5,6]]),make(3,[[4,2],[4,3],[4,4],[4,5]])];
  const m=metrics(arrows);assert.deepEqual(m.cost,[0,0,2,3]);assert.deepEqual(m.widths,[0,0,2,2]);assert.deepEqual(m.essOut,[1,1,1,0]);
});
test('fixed-budget mutation is deterministic and never admits a failed validator',()=>{
  const p=v7.buildPuzzle(code(0));const a=improve(p.arrows,1234,80),b=improve(p.arrows,1234,80);assert.deepEqual(a,b);
  if(a.board)assert.deepEqual(validate(a.board.arrows),a.board.metrics);
});
test('non-catalogue seed is reproducible and passes all gates',()=>{
  const p=v7.buildPuzzle('U7-B00000');assert.deepEqual(p,v7.buildPuzzle('7-B00000'));assert.deepEqual(p.metrics,validate(p.arrows));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import * as p from '../puzzle-v8.mjs';
import * as legacy from '../puzzle-v7.mjs';
import {CATALOGUE} from '../engine-v8/catalogue.mjs';
import {createEngine,fromPaths,fingerprint,PROFILES,StateLimitError} from '../engine-v8/index.mjs';
import {geometry} from '../engine-v8/geometry.mjs';
import {exact} from '../engine-v8/audit.mjs';
import {variants,distance} from '../engine-v8/distance.mjs';
import {select} from '../engine-v8/selection.mjs';
import {selectLower} from '../engine-v8/lower-selection.mjs';
import {minUnlock} from '../engine-v8/profiles.mjs';
import {CATALOG as U7} from '../catalog-v7.mjs';
import {validate as validateV7} from '../validate-v7.mjs';
const ref=JSON.parse(readFileSync(new URL('../benchmarks/u8-holdout-golden.json',import.meta.url),'utf8'));
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const names=['easy','medium','hard','evil'];
const cat=d=>CATALOGUE[d].map(paths=>fromPaths(paths,PROFILES[d].size));
const rotate=(arrows,n)=>arrows.map(a=>({...a,cells:a.cells.map(([x,y])=>[n-1-y,x]),direction:[-a.direction[1],a.direction[0]]}));
test('frozen profile contract',()=>{
 assert.deepEqual(names.map(d=>[p.DIFFICULTIES[d].size,p.DIFFICULTIES[d].count,p.DIFFICULTIES[d].catalogueSize]),[[8,12,12],[10,18,12],[14,28,12],[18,42,18]]);
 assert.throws(()=>{PROFILES.easy.free[0]=0;},TypeError);assert.throws(()=>{CATALOGUE.evil[0][0][0]=999;},TypeError);
 assert.throws(()=>{p.DIFFICULTIES.hard.size=99;},TypeError);assert.throws(()=>createEngine('unknown'),/Unknown difficulty/);
});
for(const d of names){
 test(`${d}: every reserved seed matches the original catalogue, passes strict validation and preserves diversity`,()=>{
  const {size,count,catalogueSize}=p.DIFFICULTIES[d], e=createEngine(d), v=[];
  for(let i=0;i<catalogueSize;i++){
   const seed=p.seedFromNumber(d,i),b=p.buildPuzzle(seed);assert.equal(b.seed,seed);assert.equal(b.difficulty,d);assert.equal(b.size,size);assert.equal(b.arrows.length,count);assert.equal(b.source,'catalog');assert.equal(p.isImmediate(seed),true);assert.equal(sha(b.arrows),ref.catalogueHashes[d][i]);assert.equal(e.validate(b.arrows).passed,true);assert.equal(p.solve(b.arrows,size).length,count);v.push(variants(b.arrows,size));
  }
  for(let i=0;i<v.length;i++)for(let j=0;j<i;j++)assert.ok(distance(v[i],v[j])>=.08);
 });
 test(`${d}: public seed format, alias, URL, reserved ranges and random generation`,()=>{
  const seed=p.seedFromNumber(d,2**30-1);assert.equal(p.normalizeSeed(seed.toLowerCase()),seed);assert.equal(p.normalizeSeed(p.displaySeed(seed)),seed);assert.equal(p.normalizeSeed('https://example.test/unarrow/?seed='+encodeURIComponent(seed)),seed);assert.equal(p.difficultyForSeed(seed),d);assert.equal(p.isImmediate(seed),false);
  for(let i=0;i<20;i++){const s=p.newSeed(d);assert.equal(p.difficultyForSeed(s),d);assert.equal(p.isImmediate(s),false);const starter=p.starterSeed(d);assert.ok(p.isImmediate(starter));assert.notEqual(p.starterSeed(d,starter),starter);}
  const first=p.buildPuzzle(p.seedFromNumber(d,0)),original=sha(first.arrows);first.arrows[0].cells[0][0]=-1;first.arrows.pop();assert.equal(sha(p.buildPuzzle(first.seed).arrows),original);
 });
 test(`${d}: exhausted search falls back to a certified board; empty shortlist preserves it`,()=>{
  const e=createEngine(d),c=cat(d).slice(0,1),r=e.generate(42,c,{iterations:0,collect:true});assert.equal(r.source,'catalog-fallback');assert.equal(r.certified.length,0);assert.equal(e.validate(r.board.arrows).passed,true);
  const selected=(d==='evil'?select:selectLower)(42,e,c,r.certified,r.board);assert.equal(selected.source,'catalog-fallback');assert.deepEqual(selected.board,r.board);
 });
 test(`${d}: selected holdout reproducible from the public seed`,()=>{
  const row=ref.rows.find(r=>p.difficultyForSeed(r.seed)===d),b=p.buildPuzzle(row.seed);
  assert.equal(b.source,row.source);assert.equal(sha(b.arrows),row.arrows);assert.equal(sha(b.metrics),row.metrics);assert.equal(sha(b.connectivity),row.connectivity);assert.equal(b.metrics.passed,true);
 });
}
test('invalid U8 seeds do not silently generate a board',()=>{
 for(const raw of [null,'','U8','U8-Z-000000','U8-X-12345','U8-X-1234567','U8-X-00000U','U8-E-ABC?DE','U8-E-000000'.repeat(200)]){assert.equal(p.normalizeSeed(raw),null);assert.equal(p.isImmediate(raw),false);assert.throws(()=>p.buildPuzzle(raw),/Invalid puzzle seed/);}
 for(const n of [-1,2**30,NaN,Infinity,.5])assert.throws(()=>p.seedFromNumber('easy',n),/Invalid U8 seed number/);
 assert.throws(()=>p.newSeed('unknown'),/Unknown difficulty/);assert.equal(p.normalizeSeed('U8-E-OOO-OIL'),'U8-E-000011');
});
test('legacy normalization and build dispatch remain unchanged, including ambiguous U3 short codes',()=>{
 for(const raw of ['8-ABCDE','8-E-ABCD','U2-01234567','U3-T','U6-T','U4-000000','U6-000000','U7-000000','U7-D20261210','https://example.test/?seed=7-000000']){
  assert.equal(p.normalizeSeed(raw),legacy.normalizeSeed(raw));assert.equal(p.difficultyForSeed(raw),null);const s=legacy.normalizeSeed(raw);assert.equal(p.isImmediate(raw),legacy.isImmediate(s));assert.equal(p.displaySeed(raw),legacy.displaySeed(s));
 }
 for(const raw of ['U2-01234567','U3-T','U6-T','U4-000000','U6-000000','U7-000000','U7-000008','U7-123456'])assert.deepEqual(p.buildPuzzle(raw),legacy.buildPuzzle(raw));
 assert.equal(p.TUTORIAL,legacy.TUTORIAL);assert.equal(p.PENALTY,legacy.PENALTY);assert.equal(p.isTutorial(p.TUTORIAL),true);
});
test('U8 Hard preserves all nine U7 catalogue dependency metrics',()=>{
 const e=createEngine('hard');for(const paths of U7){const a=fromPaths(paths,14),old=validateV7(a),now=e.validate(a);assert.deepEqual(now.dependency,old.dependency);for(const k of ['w1','w2','contact','maxShock','midSearch','midLocal'])assert.ok(Math.abs(now.retention[k]-old.retention[k])<1e-9,k);assert.equal(now.retention.states,old.retention.states+1);}
});
test('geometry rejects overlap, broken paths, wrong IDs and wrong directions',()=>{
 const e=createEngine('hard'),base=cat('hard')[0];for(const mutate of [a=>{a[0].cells[0]=a[1].cells[0];},a=>{a[0].direction=[0,0];},a=>{a[0].cells[0]=[-1,0];},a=>{a[0].id=5;},a=>{a.pop();}]){const a=structuredClone(base);mutate(a);assert.throws(()=>e.validate(a));}
});
test('42-arrow exact BigInt audit rejects exhausted state cap',()=>{
 const a=cat('evil')[0],r=exact(a,geometry(PROFILES.evil));assert.equal(r.stages.length,43);assert.equal(r.stages[42].min,0);assert.throws(()=>exact(a,geometry(PROFILES.evil),5),StateLimitError);
});
test('fingerprint symmetry and ID independence',()=>{
 const a=cat('evil')[0],fp=fingerprint(a,18);assert.equal(fingerprint(rotate(a,18),18),fp);assert.equal(fingerprint(a.slice().reverse(),18),fp);const altered=structuredClone(a);altered[0].cells.reverse();assert.notEqual(fingerprint(altered,18),fp);
});
test('length thresholds and fresh-search rejection',()=>{
 assert.deepEqual([4,7,8,14,15,20,21,28].map(l=>minUnlock(l,28)),[0,0,3,3,8,8,14,14]);assert.deepEqual([4,8,15,21].map(l=>minUnlock(l,42)),[0,5,13,22]);
 const e=createEngine('medium'),r=e.search(1,{initialAttempts:0,iterations:0});assert.equal(r.board,null);assert.equal(r.checks,0);assert.throws(()=>e.generate(42,[]),/catalogue/);
});
test('interleaved fresh searches remain deterministic',()=>{
 const e=createEngine('easy'),options={iterations:100,initialAttempts:120},r=e.search(71323,options);createEngine('evil').validate(cat('evil')[0]);assert.deepEqual(e.search(71323,options),r);assert.ok(r.board);
});

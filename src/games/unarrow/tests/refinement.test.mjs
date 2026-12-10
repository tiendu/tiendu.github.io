import test from 'node:test';
import assert from 'node:assert/strict';
import * as old from '../puzzle.mjs';
import {normalizeSeed,displaySeed,newSeed,dailySeed,buildPuzzle,accepted,solve,TUTORIAL} from '../puzzle-v3.mjs';
import {segment,roundedPath,sweep,readyJobs,overlaps} from '../motion.mjs';
import {validSave,time} from '../client/main.mjs';
test('short seed round trip, aliases, URL and calendar validation',()=>{
  assert.equal(normalizeSeed('7k9m-2x'),'U3-7K9M2X');assert.equal(displaySeed('U3-7K9M2X'),'7K9M-2X');
  assert.equal(normalizeSeed('https://tiendu.github.io/games/unarrow/?seed=7K9M-2X'),'U3-7K9M2X');
  assert.equal(normalizeSeed('oil-123'),'U3-011123');assert.equal(normalizeSeed('U3-D20260230'),null);
  assert.equal(dailySeed(new Date('2026-12-11T00:00:00Z')),'U3-D20261211');
  for(let i=0;i<100;i++){const s=newSeed();assert.equal(normalizeSeed(displaySeed(s)),s);}
});
test('U2 puzzle generation remains exactly unchanged',()=>{
  for(const s of ['U2-1234ABCD','U2-D20261210','U2-T1','U2-T5'])assert.deepEqual(buildPuzzle(s),old.buildPuzzle(s));
});
test('one tutorial has blocked and free arrows and is solvable',()=>{
  const p=buildPuzzle(TUTORIAL);assert.equal(p.size,5);assert.equal(p.arrows.length,6);assert.equal(solve(p.arrows,p.size).length,6);const occ=old.occupancy(p.arrows,5);assert.ok(p.arrows.some(a=>old.canEscape(a,occ,5)));assert.ok(p.arrows.some(a=>!old.canEscape(a,occ,5)));
});
test('200 V3 boards: deterministic, no overlap, solvable; report balance',()=>{
  let qualified=0,holes=0;const start=performance.now();for(let i=0;i<200;i++){
    const seed=`U3-${String(i).padStart(6,'0')}`,p=buildPuzzle(seed),used=new Set();
    for(const a of p.arrows){assert.ok(old.turns(a.cells)<=4);assert.ok(a.cells.length>=2&&a.cells.length<=7);for(const [j,[x,y]] of a.cells.entries()){assert.ok(x>=0&&y>=0&&x<12&&y<12);const k=y*12+x;assert.ok(!used.has(k));used.add(k);if(j){const prev=a.cells[j-1];assert.equal(Math.abs(prev[0]-x)+Math.abs(prev[1]-y),1);}}}
    assert.equal(solve(p.arrows,12).length,p.arrows.length);if(accepted(p.metrics))qualified++;if(!p.metrics.holes)holes++;
    if(i%40===0)assert.deepEqual(p,buildPuzzle(seed));
  }console.log(`V3 ${qualified}/200 balance, ${holes}/200 no 2x2 holes; ${(performance.now()-start)/200} ms/seed incl validation`);assert.ok(qualified>=170);assert.ok(holes>=180);
});
test('motion preserves centerline length and independent jobs can start together',()=>{
  const a={cells:[[0,1],[0,0],[1,0]],direction:[1,0]},b={cells:[[2,2],[2,1]],direction:[0,-1]},c={cells:[[1,3],[2,3]],direction:[1,0]};
  for(const offset of [0,.1,.9,1,1.5,2,3,9]){const p=segment(a,offset),len=p.slice(1).reduce((s,v,i)=>s+Math.hypot(v[0]-p[i][0],v[1]-p[i][1]),0);assert.ok(Math.abs(len-2)<1e-8);assert.ok(!roundedPath(p).includes('NaN'));}
  const jobs=[a,b,c].map(a=>({a,sweep:sweep(a,4)}));assert.ok(overlaps(jobs[0].sweep,jobs[1].sweep));assert.deepEqual(readyJobs(jobs,[]),[jobs[0],jobs[2]]);assert.deepEqual(readyJobs(jobs.slice(1),[jobs[0].sweep]),[jobs[2]]);
});
test('resume rejects invalid IDs and duplicate IDs; time format',()=>{
  const p=buildPuzzle(TUTORIAL),s={seed:p.seed,left:[0,1],errors:2,start:100,finish:null};assert.ok(validSave(s,p));assert.ok(!validSave({...s,left:[0,0]},p));assert.ok(!validSave({...s,left:[99]},p));assert.ok(!validSave({...s,finish:200},p));assert.equal(time(62345),'01:02.34');
});

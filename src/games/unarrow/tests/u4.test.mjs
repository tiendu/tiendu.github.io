import test from 'node:test';
import assert from 'node:assert/strict';
import * as v3 from '../puzzle-v3.mjs';
import * as v4 from '../puzzle-v4.mjs';
import { turns } from '../puzzle.mjs';
import { collisionTravel, segment } from '../motion.mjs';

test('U4 seeds are unambiguous and legacy puzzles are frozen',()=>{
  for(const seed of ['7K9M-2X','U3-7K9M2X','U3-D20261210','U2-1234ABCD','U2-D20261210','U3-T']){
    assert.equal(v4.normalizeSeed(seed),v3.normalizeSeed(seed));
    assert.deepEqual(v4.buildPuzzle(seed),v3.buildPuzzle(seed));
  }
  assert.equal(v4.normalizeSeed('4-7k9m2x'),'U4-7K9M2X');
  assert.equal(v4.displaySeed('U4-7K9M2X'),'4-7K9M2X');
  assert.equal(v4.normalizeSeed('https://tiendu.github.io/games/unarrow/?seed=4-7K9M2X'),'U4-7K9M2X');
  assert.equal(v4.normalizeSeed('U4-D20260230'),null);
  assert.equal(v4.dailySeed(new Date('2026-12-10T23:59:59Z')),'U4-D20261210');
  assert.equal(v4.dailySeed(new Date('2026-12-11T00:00:00Z')),'U4-D20261211');
  for(let i=0;i<50;i++){const s=v4.newSeed();assert.equal(v4.normalizeSeed(v4.displaySeed(s)),s);}
});
test('canonical shape ignores translation, rotation, reflection and arrow reversal',()=>{
  const a=[[0,0],[1,0],[2,0],[2,1],[3,1],[3,2]];
  for(const b of [a.map(([x,y])=>[x+7,y-5]),a.map(([x,y])=>[-y,x]),a.map(([x,y])=>[-x,y]),a.slice().reverse()])assert.equal(v4.signature(a),v4.signature(b));
  assert.notEqual(v4.signature(a),v4.signature([[0,0],[1,0],[2,0],[3,0],[3,1],[3,2]]));
});
test('100 U4 boards: valid geometry, solvable DAG, stable outputs and denser interlock',()=>{
  let coverage=0,avgTurns=0,freeRatio=0,blockers=0,deep=0,long=0,curvy=0,oldCoverage=0,oldBlockers=0,oldTurns=0,oldFree=0;
  for(let i=0;i<100;i++){
    const code=String(i).padStart(6,'0'),p=v4.buildPuzzle(`U4-${code}`),m=p.metrics,occ=v4.occupancy(p.arrows,12),seen=new Set();
    assert.equal(p.size,12);assert.equal(v4.solve(p.arrows,12)?.length,p.arrows.length);assert.equal(m.branch.length,p.arrows.length);assert.ok(m.branch.every(n=>n>0));
    for(const [id,a] of p.arrows.entries()){
      assert.equal(a.id,id);assert.ok(a.cells.length>=2&&a.cells.length<=12);assert.ok(turns(a.cells)<=7);assert.ok(!v4.blockers(a,occ,12).includes(id));
      assert.deepEqual(a.direction,a.cells.at(-1).map((v,j)=>v-a.cells.at(-2)[j]));
      for(const [j,[x,y]] of a.cells.entries()){
        assert.ok(Number.isInteger(x)&&Number.isInteger(y)&&x>=0&&x<12&&y>=0&&y<12);assert.ok(!seen.has(y*12+x));seen.add(y*12+x);
        if(j)assert.equal(Math.abs(x-a.cells[j-1][0])+Math.abs(y-a.cells[j-1][1]),1);
      }
      if(a.cells.length>=9)long++;if(turns(a.cells)>=5)curvy++;
    }
    assert.equal(m.coverage,seen.size/144);assert.ok(Number.isFinite(m.depth));coverage+=m.coverage;avgTurns+=m.avgTurns;freeRatio+=m.free/m.count;blockers+=m.blockers;deep+=m.depth;
    if(i%20===0)assert.deepEqual(p,v4.buildPuzzle(p.seed));
    const old=v4.analyze(v3.buildPuzzle(`U3-${code}`).arrows);oldCoverage+=old.coverage;oldBlockers+=old.blockers;oldTurns+=old.avgTurns;oldFree+=old.free/old.count;
  }
  assert.ok(coverage/100>=.93);assert.ok(avgTurns/100>=2.5);assert.ok(freeRatio/100<=.27);assert.ok(blockers>oldBlockers);assert.ok(coverage>oldCoverage);assert.ok(avgTurns>oldTurns);assert.ok(freeRatio<oldFree);assert.ok(long>100&&curvy>100);
  console.log({coverage:coverage/100,avgTurns:avgTurns/100,freeRatio:freeRatio/100,blockers:blockers/100,depth:deep/100,long,curvy});
});
test('collision motion stops short of a blocker and respects reservations',()=>{
  const a={cells:[[0,0],[1,0]],direction:[1,0]},occ=new Int16Array(36).fill(-1);occ[0]=0;occ[1]=0;occ[4]=1;
  assert.equal(collisionTravel(a,occ,6),2.15);assert.equal(collisionTravel(a,occ,6,[new Set([2])]),.15000000000000002);
  assert.ok(Math.abs(segment(a,2.15).at(-1)[0]-3.15)<1e-8);
});

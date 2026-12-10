import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPuzzle, accepted, solve, occupancy, canEscape, turns, normalizeSeed, dailySeed, tutorialSeed } from '../puzzle.mjs';
function validate(puzzle) {
  const {arrows,size}=puzzle;
  const seen=new Set();
  for(const [id,a] of arrows.entries()) {
    assert.equal(a.id,id);
    assert.ok(a.cells.length>=2 && a.cells.length<=7);
    assert.ok(turns(a.cells)<=4);
    for(const [i,[x,y]] of a.cells.entries()) {
      assert.ok(x>=0&&x<size&&y>=0&&y<size);
      const key=`${x},${y}`; assert.ok(!seen.has(key));seen.add(key);
      if(i)assert.equal(Math.abs(x-a.cells[i-1][0])+Math.abs(y-a.cells[i-1][1]),1);
    }
    const [x,y]=a.cells.at(-1),[px,py]=a.cells.at(-2);
    assert.deepEqual(a.direction,[x-px,y-py]);
  }
  assert.equal(solve(arrows,size)?.length,arrows.length);
  // Reverse insertion is always a valid solution, independent of the greedy solver.
  const rest=arrows.slice();
  while(rest.length){const a=rest.at(-1);assert.ok(canEscape(a,occupancy(rest,size),size));rest.pop();}
}
test('seed syntax and UTC date',()=>{
  assert.equal(normalizeSeed(' u2-abcdef01 '),'U2-ABCDEF01');
  assert.equal(normalizeSeed('old-seed'),null);
  assert.equal(dailySeed(new Date('2026-12-10T23:59:59Z')),'U2-D20261210');
  assert.equal(dailySeed(new Date('2026-12-11T00:00:00Z')),'U2-D20261211');
});
test('tutorial sizes and valid solutions',()=>{
  for(let i=1;i<=5;i++){const p=buildPuzzle(tutorialSeed(i));assert.equal(p.size,2+i*2);validate(p);}
});
test('stable seeded board',()=>{
  const a=buildPuzzle('U2-1234ABCD');assert.deepEqual(a,buildPuzzle('U2-1234ABCD'));
  assert.notDeepEqual(a.arrows,buildPuzzle('U2-1234ABCE').arrows);
});
test('200 standard seeds are solvable and at least 95% meet difficulty targets',()=>{
  let qualified=0;
  for(let i=0;i<200;i++){
    const p=buildPuzzle(`U2-${i.toString(16).toUpperCase().padStart(8,'0')}`);
    validate(p);if(accepted(p.metrics))qualified++;
  }
  assert.ok(qualified>=190,`${qualified}/200 met difficulty targets`);
});

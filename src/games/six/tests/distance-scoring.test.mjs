import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, guess, currentPlayer, allowedGameChoice, stealableReward, botChoice } from '../core/rules.mjs';

const total = g => Object.values(g.scores).reduce((a,b)=>a+b,0);

test('neutral opening and mirrored rewards on every supported die', () => {
  for (const sides of [6,12,20]) {
    for (let p=1;p<=sides;p++) for(let n=p+1;n<=sides;n++) {
      const a=createGame(['a','b'],p,10,sides);
      const b=createGame(['a','b'],sides+1-p,10,sides);
      assert.equal(total(a),0);
      assert.equal(currentPlayer(a),'a');
      assert.equal(stealableReward(a),0);
      guess(a,'a','higher',n);
      guess(b,'a','lower',sides+1-n);
      assert.equal(a.scores.a,n-p);
      assert.equal(b.scores.a,n-p);
    }
    for(let i=0;i<50;i++) assert.ok(createGame(['a','b'],undefined,10,sides).previous<=sides);
  }
});

test('theft transfers the last gain only, including a chained theft', () => {
  const g=createGame(['a','b','c'],3);
  guess(g,'a','higher',7);
  guess(g,'b','higher',9);
  guess(g,'c','lower',5);
  guess(g,'a','higher',8);
  assert.equal(g.scores.a,7);
  const before=total(g);
  guess(g,'b','tie',8);
  assert.deepEqual(g.scores,{a:4,b:5,c:4});
  assert.equal(g.last.stolenFrom,'a');
  assert.equal(g.last.stolenAmount,3);
  assert.equal(total(g),before);
  guess(g,'c','tie',8);
  assert.deepEqual(g.scores,{a:4,b:2,c:7});
  assert.equal(total(g),before);
});

test('failed tie preserves scores, updates the reference, and cannot be repeated immediately', () => {
  const g=createGame(['a','b','c'],5);
  guess(g,'a','higher',9);
  const before={...g.scores};
  guess(g,'b','tie',6);
  assert.deepEqual(g.scores,before);
  assert.equal(g.previous,6);
  assert.equal(stealableReward(g),0);
  const snapshot=JSON.stringify(g);
  assert.throws(()=>guess(g,'c','tie',6),/unavailable/);
  assert.equal(JSON.stringify(g),snapshot);
});

test('stealing can take a player to zero, not eliminate them', () => {
  const g=createGame(['a','b','c'],2);
  guess(g,'a','higher',8);
  guess(g,'b','tie',8);
  assert.equal(g.scores.a,0);
  assert.ok(g.alive.includes('a'));
  guess(g,'c','tie',8);
  assert.deepEqual(g.scores,{a:0,b:0,c:6});
  assert.equal(g.round,2);
});

test('a zero-score player can miss a tie after round one without elimination', () => {
  const g=createGame(['a','b','c'],4);
  guess(g,'a','lower',6);
  guess(g,'b','lower',7);
  guess(g,'c','lower',3);
  guess(g,'a','tie',9);
  assert.equal(g.scores.a,0);
  assert.ok(g.alive.includes('a'));
  assert.equal(g.previous,9);
});

test('equal rolls cost one; reaching exactly zero is not elimination', () => {
  const g=createGame(['a','b'],5);
  guess(g,'a','higher',6);
  guess(g,'b','higher',7);
  guess(g,'a','lower',7);
  assert.equal(g.last.delta,-1);
  assert.equal(g.scores.a,0);
  assert.ok(g.alive.includes('a'));
  guess(g,'b','lower',6);
  guess(g,'a','higher',5);
  assert.equal(g.winner,'b');
});

test('bot values opponent damage and always selects a legal move', () => {
  const g=createGame(['a','b'],1);
  guess(g,'a','higher',7);
  g.scores.b=10;g.round=2;
  assert.equal(botChoice(7,10,10,12,g),'tie');
  for(const sides of [6,12,20]) {
    const game=createGame(['a','b','c'],sides,10,sides);
    for(let i=0;!game.over;i++) {
      const id=currentPlayer(game);
      const choice=botChoice(game.previous,game.scores[id],Math.max(...game.alive.map(p=>game.scores[p])),sides,game);
      assert.ok(allowedGameChoice(game,choice));
      guess(game,id,choice,i%sides+1);
      assert.ok(game.alive.every(p=>game.scores[p]>=0));
    }
  }
});

test('legacy D12 and pre-polyhedral D6 snapshots keep their original payouts', () => {
  const legacy = (n,sides)=>({ids:['a','b'],maxRounds:10,dieSides:sides,scores:{a:n,b:0},alive:['a','b'],previous:n,turn:1,moves:0,round:1,over:false,winner:null,last:{player:'a',roll:n,opening:true,delta:n}});
  const g=legacy(6,12);guess(g,'b','tie',6);assert.equal(g.scores.b,36);assert.equal(g.scores.a,6);
  const old=legacy(5,6);delete old.dieSides;guess(old,'b','tie',5);assert.equal(old.scores.b,10);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, guess, currentPlayer, rollDie, botChoice, allowedChoice, TIE_JACKPOTS, DEFAULT_SIDES } from '../core/rules.mjs';
import { dieSvg } from '../client/dice.mjs';
import { roomDieSides, roomRounds, setRoomSettings } from '../server/settings.mjs';

// Explicit old in-flight snapshot, not a new game with a field deleted.
function legacyGame(n, sides) {
  return { ids:['a','b'], maxRounds:10, dieSides:sides, scores:{a:n,b:0}, alive:['a','b'], previous:n,
    turn:1, moves:0, round:1, over:false, winner:null, last:{player:'a',roll:n,opening:true,delta:n} };
}

test('new matches default to D12 and all dice roll strictly within their faces', () => {
  assert.equal(DEFAULT_SIDES, 12);
  assert.equal(createGame(['a','b']).dieSides, 12);
  for (const sides of [6, 12, 20]) {
    const observed = new Set(Array.from({length: 300}, () => rollDie(sides)));
    assert.ok([...observed].every(n => Number.isInteger(n) && n >= 1 && n <= sides));
    assert.ok(observed.size > 4);
  }
  for (const invalid of [0, 4, 8, 10, 21, '12', null]) assert.throws(() => rollDie(invalid));
});

test('legacy fixed jackpots are independent of the value that tied', () => {
  for (const [sides, jackpot] of [[6,12], [12,36], [20,80]]) {
    assert.equal(TIE_JACKPOTS[sides], jackpot);
    for (const n of [1, Math.floor(sides/2), sides]) {
      const game = legacyGame(n, sides);
      guess(game, 'b', 'tie', n);
      assert.equal(game.scores.b, jackpot, `D${sides} tie at ${n}`);
      assert.equal(game.previous, n);
      assert.equal(game.last.delta, jackpot);
    }
  }
});

test('wrong predictions lose the absolute difference and still update the reference', () => {
  for (const sides of [6,12,20]) {
    const game = createGame(['a','b'], 2, 4, sides);
    guess(game, 'a', 'higher', 4);
    guess(game, 'b', 'higher', 1);  // First round miss: no elimination.
    guess(game, 'a', 'higher', 2);
    const before = game.scores.b;
    guess(game, 'b', 'higher', 1);  // Miss costs one, B eliminated.
    assert.equal(game.scores.b, 0);
    assert.equal(game.previous, 1);
    assert.equal(game.last.delta, 0); // clamped at zero on elimination
    assert.ok(game.over);
    assert.equal(before, 0);
  }
});

test('higher/lower are unavailable at the die limits for every mode', () => {
  for (const sides of [6,12,20]) {
    assert.equal(allowedChoice(sides, 'higher', sides), false);
    assert.equal(allowedChoice(1, 'lower', sides), false);
    assert.equal(allowedChoice(sides, 'lower', sides), true);
    assert.equal(allowedChoice(1, 'tie', sides), true);
    assert.equal(allowedChoice(1, 'higher', sides), true);
    const g = createGame(['a','b'], sides, 10, sides);
    assert.throws(() => guess(g, 'a', 'higher', sides), /unavailable/);
    assert.equal(g.moves, 0); // Invalid guess must not change state.
    assert.equal(botChoice(sides, 0, 1, sides) !== 'higher', true);
    assert.equal(botChoice(1, 0, 1, sides) !== 'lower', true);
  }
});

test('selectable modes preserve the round limit, multiplayer and rematch configuration', () => {
  for (const sides of [6,12,20]) {
    const ids = Array.from({ length:20 },(_,i)=>`p${i}`);
    const g = createGame(ids, Math.floor(sides/2), 1, sides);
    for (let n=0; n<20; n++) {
      const next = g.previous === sides ? 1 : sides;
      const choice = next > g.previous ? 'higher' : 'lower';
      guess(g, currentPlayer(g), choice, next);
    }
    assert.equal(g.over, true);
    assert.equal(g.maxRounds, 1);
    assert.equal(g.dieSides, sides);
    assert.equal(g.moves, 20);
  }
});

test('host-only dice settings are broadcast-safe, atomic and locked during play', () => {
  const room = { host:'host',game:null,rounds:10,dieSides:12 };
  assert.equal(roomDieSides(room),12);
  assert.equal(roomRounds(room),10);
  setRoomSettings(room,'host',{dieSides:20});
  assert.equal(roomDieSides(room),20);
  assert.equal(roomRounds(room),10);
  setRoomSettings(room,'host',{rounds:5});
  assert.equal(roomRounds(room),5);
  assert.throws(()=>setRoomSettings(room,'guest',{dieSides:6}),/Only the host/);
  for(const bad of [{dieSides:8},{dieSides:'20'},{rounds:999,dieSides:6},{dieSides:6,bad:true},{}])
    assert.throws(()=>setRoomSettings(room,'host',bad));
  assert.equal(roomDieSides(room),20); // Invalid patch does not mutate either field.
  assert.equal(roomRounds(room),5);
  room.game=createGame(['host','guest'],8,roomRounds(room),roomDieSides(room));
  assert.throws(()=>setRoomSettings(room,'host',{dieSides:6}),/during a match/);
  assert.equal(room.game.dieSides,20);
  room.game.over=true;
  setRoomSettings(room,'host',{dieSides:6});
  assert.equal(roomDieSides(room),6);
  assert.equal(room.game.dieSides,20); // Previous result is immutable.
  assert.equal(roomDieSides({}),12); // New configuration for old idle rooms.
});

test('legacy active rooms without dieSides continue using D6', () => {
  const g=legacyGame(5,6);
  delete g.dieSides;
  assert.throws(()=>guess(g,'b','higher',9),/Invalid roll/);
  guess(g,'b','tie',5);
  assert.equal(g.scores.b,10); // Existing in-progress D6 scoring remains variable ×2.
});

test('D12 and D20 SVG faces are numbered and distinct; D6 retains familiar pips', () => {
  for (const sides of [6,12,20]) {
    for(const face of [1,sides]) {
      const svg=dieSvg(face,sides);
      assert.match(svg,/<svg /);
      assert.match(svg,new RegExp(`data-sides="${sides}"`));
      if (sides===6) assert.match(svg,/<circle /);
      else { assert.match(svg,/<polygon /); assert.ok(svg.includes(`>${face}</text>`)); }
    }
  }
  assert.equal(dieSvg(21,20),'');
  assert.equal(dieSvg(0,6),'');
});

test('regular D12 and D20 render unique numbers on visible facets', () => {
  for (const sides of [12, 20]) {
    const encountered = new Set();
    for (let value = 1; value <= sides; value++) {
      const svg = dieSvg(value, sides);
      const labels = [...svg.matchAll(/<g class="six-poly-face(?: six-poly-current)?" data-face="(\d+)">/g)]
        .map(match => Number(match[1]));
      assert.ok(labels.length >= (sides === 12 ? 5 : 8));
      assert.equal(new Set(labels).size, labels.length, 'A number cannot occupy two faces');
      assert.ok(labels.every(label => label >= 1 && label <= sides));
      assert.ok(labels.includes(value), 'The rolled face must be visible');
      const current = svg.match(new RegExp(`<g class="six-poly-face six-poly-current" data-face="${value}">([\\s\\S]*?)<\\/g>`));
      assert.ok(current, 'Exactly one front-facing face should be highlighted');
      assert.ok(current[1].includes(`>${value}</text>`), 'The result must remain legible on its face');
      assert.equal((svg.match(/six-poly-current/g) || []).length, 1);
      labels.forEach(label => encountered.add(label));
    }
    assert.deepEqual([...encountered].sort((a,b) => a-b), Array.from({length:sides},(_,i)=>i+1));
  }
});

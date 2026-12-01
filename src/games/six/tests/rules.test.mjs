import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame, guess, currentPlayer, botChoice, allowedGameChoice} from '../core/rules.mjs';
test('neutral opening gives neither player points', () => {const g=createGame(['a','b'],4);assert.deepEqual(g.scores,{a:0,b:0});assert.equal(currentPlayer(g),'a');assert.equal(g.last.player,null);assert.equal(g.moves,0);assert.equal(allowedGameChoice(g,'tie'),false);});
test('first round protects both players from elimination', () => {const g=createGame(['a','b'],4);guess(g,'a','higher',2);guess(g,'b','lower',5);assert.deepEqual(g.scores,{a:0,b:0});assert.equal(g.round,2);assert.deepEqual(g.alive,['a','b']);});
test('wrong guess eliminates only when below zero after opening round', () => {const g=createGame(['a','b'],6);guess(g,'a','higher',9);guess(g,'b','higher',3);guess(g,'a','higher',1);assert.equal(g.scores.a,1);guess(g,'b','higher',1);assert.equal(g.over,true);assert.equal(g.winner,'a');});
test('twenty players admitted, twenty one rejected',()=>{assert.equal(createGame(Array.from({length:20},(_,i)=>String(i)),3).ids.length,20);assert.throws(()=>createGame(Array.from({length:21},(_,i)=>String(i)),3));});
test('bot returns a legal choice',()=>assert.ok(['higher','lower','tie'].includes(botChoice(5,4,12))));

// The configurable round limit is checked in rounds-settings.test.mjs.

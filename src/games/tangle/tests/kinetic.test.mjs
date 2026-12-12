import test from 'node:test';
import assert from 'node:assert/strict';
import {panFor,pitchFor,ASSEMBLY_MS} from '../client/kinetic.mjs';
test('spatial mapping is symmetric and bounded',()=>{assert.equal(panFor(0,9),0);assert.equal(panFor(-9,9),-.85);assert.equal(panFor(100,9),.85);assert.equal(panFor(2,9),-panFor(-2,9))});
test('radius maps to five consonant pitches with fixed assembly budget',()=>{assert.equal(pitchFor(1,9),523.25);assert.equal(pitchFor(9,9),880);assert.equal(new Set(Array.from({length:10},(_,i)=>pitchFor(i,9))).size,5);assert.equal(ASSEMBLY_MS,440)});

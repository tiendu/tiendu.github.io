import test from "node:test";
import assert from "node:assert/strict";
import { createAquarium, addFish, feed, quality } from "../model.mjs";
import { createHabitat, cleanHabitat, restoreHabitat } from "../habitat.mjs";
import { TankMotion, MAX_VISIBLE_WASTE } from "../client/motion.mjs";

const T = 1760000000000;
function replay(motion, state, seconds) {
  for (let i = 0; i < seconds * 20; i++) motion.step(state, 0.05, T);
}

test("resident waste is animated but never adds to the ecology or serialized state", () => {
  const state = createHabitat(T, 52), motion = new TankMotion();
  const original = structuredClone(state);
  motion.sync(state);
  let falling = false;
  for (let i = 0; i < 1200; i++) {
    motion.step(state, 0.05, T);
    falling ||= motion.waste.some(p => p.kind === "fish" && p.resting === 0);
    assert.ok(motion.waste.length <= MAX_VISIBLE_WASTE);
    for (const p of motion.waste) {
      assert.ok(Number.isFinite(p.x) && p.x >= 0 && p.x <= 1);
      assert.ok(Number.isFinite(p.y) && p.y >= 0 && p.y <= 1);
    }
  }
  assert.ok(falling, "at least one fish should visibly excrete waste");
  assert.ok([...motion.fish.values()].every(p => p.wasteCount > 0));
  assert.deepEqual(state, original, "visual activity does not change hunger, waste, RNG or any save field");
});

test("waste sinks, settles, merges into the substrate, and stays bounded without residents", () => {
  const state = createHabitat(T, 52), motion = new TankMotion();
  state.fish = [];
  motion.setGrid(36, 26);
  motion.dropWaste(0.5, 0.3, 4);
  const p = motion.waste[0];
  replay(motion, state, 1);
  assert.ok(p.y > 0.3 && p.resting === 0);
  replay(motion, state, 9);
  assert.ok(p.resting > 0, "particle reaches the substrate");
  replay(motion, state, 5);
  assert.equal(motion.waste.length, 0, "landed particle expires; detritus still persists in ecology");
  for (let i = 0; i < MAX_VISIBLE_WASTE * 2; i++) motion.dropWaste(0.5, 0.2, i);
  assert.equal(motion.waste.length, MAX_VISIBLE_WASTE);
  replay(motion, state, 25);
  assert.equal(motion.waste.length, 0);
});

test("an uneaten pellet becomes brown debris and incurs pollution only once", () => {
  const state = createAquarium(T, 52), motion = new TankMotion();
  state.fish = [];
  addFish(state, "guppy", T).hunger = 0;
  feed(state, 0.5, T);
  motion.sync(state);
  const pellets = state.food.length, waste = state.waste, detritus = state.ecology.detritus;
  for (const p of motion.food.values()) { p.y = 0.93; p.resting = 5.1; }
  assert.equal(motion.step(state, 0.05, T), true);
  assert.equal(state.food.length, 0);
  assert.equal(motion.waste.filter(p => p.kind === "food").length, pellets);
  assert.ok(Math.abs(state.waste - (waste + pellets * 2.3)) < 1e-9);
  assert.ok(Math.abs(state.ecology.detritus - (detritus + pellets * 2.4)) < 1e-9);
  const polluted = quality(state), saved = structuredClone(state);
  replay(motion, state, 20);
  assert.equal(quality(state), polluted);
  assert.deepEqual(state, saved);
});

test("successful cleaning immediately removes transient debris even when motion is paused", () => {
  const state = createHabitat(T, 52), motion = new TankMotion();
  state.ecology.detritus = 80;
  motion.sync(state);
  replay(motion, state, 10);
  motion.dropWaste(0.4, 0.4, 5);
  assert.ok(motion.waste.length > 0);
  const elapsed = motion.elapsed;
  assert.equal(cleanHabitat(state), true);
  motion.sync(state);
  assert.equal(motion.waste.length, 0);
  assert.equal(motion.elapsed, elapsed, "cleaning does not need an animation frame");
  assert.ok(state.ecology.detritus < 30 && state.ecology.detritus > 0);
  replay(motion, state, 1);
  assert.equal(motion.waste.length, 0, "no immediate new drop after cleaning");
  const restored = restoreHabitat(JSON.parse(JSON.stringify(state)), T);
  assert.equal(restored.ecology.detritus, state.ecology.detritus);
  assert.equal(new TankMotion().waste.length, 0);
});

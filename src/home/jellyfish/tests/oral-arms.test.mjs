import test from "node:test";
import assert from "node:assert/strict";
import { oralArmPlanAt, oralArmSizeLimit, MAX_ORAL_ARM_RATIO } from "../oral-arms.mjs";
import { JellyWorld } from "../world.mjs";
import { restoreWorld, saveWorld, snapshotWorld, STORAGE_KEY } from "../persistence.mjs";

const arms = world => world.jelly.chains.filter(item => item.arm);
const ratio = (item, jelly) => (item.chain.count - 1) * item.chain.segmentLength / (jelly.baseSize * jelly.aspect);
const storage = () => {
  const map = new Map();
  return { getItem: key => map.get(key), setItem: (key, value) => map.set(key, value) };
};

test("four oral arms have distinct lengths and bounded resolution", () => {
  for (const variation of [0, 0.5, 1]) {
    const plans = Array.from({ length: 4 }, (_, i) => oralArmPlanAt(i, variation, 0.5));
    assert.equal(new Set(plans.map(p => p.ratio)).size, 4);
    assert.ok(plans.every(p => p.ratio >= 1.19 && p.ratio <= MAX_ORAL_ARM_RATIO + 1e-12));
    assert.ok(plans.every(p => p.segments >= 60 && p.segments <= 106));
    assert.ok(plans.reduce((n, p) => n + p.segments, 0) < 360);
  }
});

test("whole specimen scales to fit the longest relaxed arm", () => {
  for (const height of [180, 270, 420, 700, 1080]) {
    const home = height * 0.30;
    const size = oralArmSizeLimit(height, home);
    assert.ok(size * 1.02 * 1.19 * MAX_ORAL_ARM_RATIO <= (height - home) * 0.88 + 1e-9);
  }
});

test("oral-arm proportions and material state survive viewport rotation", () => {
  const world = new JellyWorld(1200, 760, 991);
  const before = arms(world).map(item => ({ ratio: ratio(item, world.jelly), count: item.chain.count }));
  assert.equal(before.length, 4);
  assert.equal(world.jelly.chains.filter(item => !item.arm).length, 24);
  for (const [w, h] of [[844, 180], [390, 700], [1200, 760]]) {
    world.resize(w, h);
    arms(world).forEach((item, i) => {
      assert.equal(item.chain.count, before[i].count);
      assert.equal(item.surface.roll.length, item.chain.count);
      assert.equal(item.frill.u.length, item.chain.count * 5);
      assert.ok(Math.abs(ratio(item, world.jelly) - before[i].ratio) < 1e-9);
    });
  }
  const store = storage();
  assert.ok(saveWorld(world, store));
  const snapshot = snapshotWorld(world);
  assert.equal(snapshot.version, 4);
  assert.deepEqual(snapshotWorld(restoreWorld(1200, 760, store)), snapshot);
  // Old topology is deliberately incompatible, not silently reassigned.
  store.setItem(STORAGE_KEY, JSON.stringify({ ...snapshot, version: 3,
    trails: [...snapshot.trails, ...snapshot.trails.slice(0, 6)] }));
  assert.equal(restoreWorld(1200, 760, store), null);
});

test("long oral arms stay finite through calm, current reversal and touch", () => {
  const world = new JellyWorld(390, 700, 991);
  let flow = 0;
  world.ocean.sample = (_x, _y, _t, sensitivity = 1) => ({ x: flow * sensitivity, y: 0 });
  world.ocean.weatherAt = () => ({ x: flow, y: 0, strength: Math.abs(flow) });
  for (let i = 0; i < 360; i++) {
    if (i === 90) flow = 8;
    if (i === 180) { flow = -8; world.disturb(world.jelly.x, world.jelly.y + 30, 50, -25, 0.3); }
    if (i === 270) world.resize(844, 270);
    world.step();
    for (const item of arms(world)) {
      const chain = item.chain;
      for (const key of ["x", "y", "z", "px", "py", "pz"]) assert.ok(chain[key].every(Number.isFinite));
      assert.ok(chain.maxConstraintError() < 0.8);
      assert.ok(item.surface.roll.every(Number.isFinite));
    }
  }
});

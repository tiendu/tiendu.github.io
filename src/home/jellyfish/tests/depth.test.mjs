import test from "node:test";
import assert from "node:assert/strict";
import { VerletChain } from "../physics.mjs";
import { buildContactForces } from "../interaction.mjs";
import { depthAcceleration, rootDepth, depthShade } from "../depth.mjs";
import { JellyWorld } from "../world.mjs";
import { restoreWorld, saveWorld, snapshotWorld, STORAGE_KEY } from "../persistence.mjs";

function chainAt(z, x = 0) {
  const chain = new VerletChain({ anchorX: x, anchorY: 0,
    segments: 24, segmentLength: 4, gravity: 0 });
  chain.enableDepth(z);
  return chain;
}

test("3D links include depth and retain a fixed root", () => {
  const chain = chainAt(2);
  for (let i = 0; i < 180; i++) {
    chain.step(1 / 60, 0, 0, (_, __, t) => ({ x: 0, y: 0, z: 15 * t }), 6, 2);
  }
  assert.equal(chain.z[0], 2);
  assert.ok(chain.z.at(-1) > 2.1);
  assert.ok(chain.z.every(Number.isFinite));
  assert.ok(chain.maxConstraintError() < 0.8);
  chain.scaleAround(0, 0, 0.5, 2);
  assert.equal(chain.z[0], 2);
  assert.ok(chain.maxConstraintError() < 0.4);
});

test("projected overlaps only interact when physically close in depth", () => {
  const a = { chain: chainAt(0), arm: false, layer: -1 };
  const b = { chain: chainAt(0.5), arm: false, layer: 1 };
  const peak = body => Math.max(...body.z.map(Math.abs));
  let forces = buildContactForces([a, b]);
  assert.ok(peak(forces.get(a.chain)) > 0.1);
  assert.ok(forces.get(a.chain).z[12] < 0);
  assert.ok(forces.get(b.chain).z[12] > 0);
  b.chain.z.fill(20);
  forces = buildContactForces([a, b]);
  assert.equal(peak(forces.get(a.chain)), 0);
  assert.equal(peak(forces.get(b.chain)), 0);
});

test("depth flow is coherent, bounded and damped by relative velocity", () => {
  const chain = chainAt(0);
  const a = depthAcceleration(chain, 0.5, 50, 90, { x: 3 }, 2, 1 / 60, 1);
  const b = depthAcceleration(chain, 0.5, 51, 91, { x: 3 }, 2.01, 1 / 60, 1);
  assert.ok(Math.abs(a - b) < 0.2);
  chain.pz[12] = -1;
  const moving = depthAcceleration(chain, 0.5, 50, 90, { x: 3 }, 2, 1 / 60, 1);
  assert.ok(moving < a && Math.abs(moving) <= 12);
});

test("world retains spatial appendages across touch, resize and persistence", () => {
  const world = new JellyWorld(390, 700, 991, 1200);
  const members = () => world.jelly.chains.flatMap(item => [item, ...item.branches]);
  assert.equal(world.jelly.chains.length, 31);
  assert.equal(members().length, 34);
  assert.ok(new Set(world.jelly.chains.map(item => rootDepth(world.jelly, item))).size > 12);
  for (let i = 0; i < 180; i++) {
    if (i === 60) world.disturb(world.jelly.x, world.jelly.y + 20, 80, -30, 0.4);
    if (i === 120) world.resize(844, 270);
    world.step();
    for (const item of members()) {
      assert.ok(item.chain.z.every(Number.isFinite));
      assert.ok(item.chain.pz.every(Number.isFinite));
      assert.ok(item.chain.maxConstraintError() < 0.8);
    }
    for (const item of world.jelly.chains) for (const branch of item.branches) {
      assert.ok(Math.abs(branch.chain.z[0] - item.chain.z[branch.anchorIndex]) < 0.001);
    }
  }
  assert.ok(members().some(({ chain }) => Math.abs(chain.z.at(-1) - chain.z[0]) > 0.05));
  const data = new Map();
  const storage = { getItem: k => data.get(k), setItem: (k, v) => data.set(k, v) };
  assert.ok(saveWorld(world, storage));
  const snapshot = snapshotWorld(world);
  assert.deepEqual(snapshotWorld(restoreWorld(world.width, world.height, storage)), snapshot);
  const legacy = { ...snapshot, version: 1,
    trails: snapshot.trails.map(t => ({ ...t, points: t.points.slice(0, 4) })) };
  storage.setItem(STORAGE_KEY, JSON.stringify(legacy));
  const migrated = restoreWorld(world.width, world.height, storage);
  assert.ok(migrated);
  assert.ok(migrated.jelly.chains.every(item => item.chain.z.every(Number.isFinite)));
});

test("depth shading stays bounded and follows local displacement", () => {
  const chain = chainAt(0);
  const jelly = { bellWidth: () => 200 };
  const item = { chain };
  assert.equal(depthShade(jelly, item, 0.5), 1);
  chain.z[12] = 40;
  assert.ok(depthShade(jelly, item, 0.5) > 1);
  chain.z[12] = -40;
  assert.ok(depthShade(jelly, item, 0.5) < 1);
});

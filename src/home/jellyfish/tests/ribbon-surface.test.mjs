import test from "node:test";
import assert from "node:assert/strict";
import { VerletChain } from "../physics.mjs";
import { initRibbon, ribbonDirector, ribbonProjectionAt, ribbonRollAt,
  ribbonDragScale, stepRibbon, trailRuns } from "../ribbon-surface.mjs";

function fixture(count = 32, phase = 0.7) {
  const x = Float64Array.from({ length: count }, (_, i) => i * 0.4);
  const y = Float64Array.from({ length: count }, (_, i) => i * 4);
  const z = Float64Array.from({ length: count }, (_, i) => i * 0.7);
  const item = { arm: true, phase, width: 4, branches: [], chain: {
    count, x, y, z, px: x.slice(), py: y.slice(), pz: z.slice(), segmentLength: 4,
  } };
  initRibbon(item);
  return item;
}
const still = () => ({ x: 0, y: 0, z: 0 });

test("material directors remain unit length and perpendicular to the 3D tangent", () => {
  const { chain } = fixture();
  for (let i = 0; i < chain.count; i++) {
    const a = ribbonDirector(chain, i, i * 0.4);
    assert.ok(Math.abs(Math.hypot(a.x, a.y, a.z) - 1) < 1e-12);
    assert.ok(Math.abs(a.x * 0.4 + a.y * 4 + a.z * 0.7) < 1e-12);
  }
});

test("calm water does not rotate an unstressed physical ribbon", () => {
  const item = fixture();
  const rest = [...item.surface.roll];
  for (let i = 0; i < 600; i++) stepRibbon(item, 1 / 60, still);
  assert.deepEqual([...item.surface.roll], rest);
  assert.ok(item.surface.omega.every(v => v === 0));
});

test("flow rotates tissue gradually and damping restores its resting shape", () => {
  const item = fixture();
  const initial = ribbonRollAt(item, 0.5);
  for (let i = 0; i < 240; i++) stepRibbon(item, 1 / 60, () => ({ x: 16, y: 1, z: 4 }));
  const moved = Math.abs(ribbonRollAt(item, 0.5) - initial);
  assert.ok(moved > 0.04, `roll change ${moved}`);
  assert.equal(item.surface.roll[0], item.surface.rest[0]);
  for (let i = 0; i < 600; i++) stepRibbon(item, 1 / 60, still);
  assert.ok(Math.abs(ribbonRollAt(item, 0.5) - initial) < moved * 0.1);
});

test("alternating strong currents keep adjacent material frames bounded", () => {
  const item = fixture(42);
  for (let i = 0; i < 1200; i++) {
    stepRibbon(item, 1 / 60, () => ({ x: i % 120 < 60 ? 120 : -120, y: 10, z: -45 }));
    assert.ok(item.surface.roll.every(Number.isFinite));
    assert.ok(item.surface.omega.every(v => Math.abs(v) <= 1.6));
    for (let j = 1; j < item.chain.count; j++) {
      assert.ok(Math.abs(item.surface.roll[j] - item.surface.roll[j - 1]) < 0.5);
    }
  }
});

test("branch attachment inherits the parent material angle without a startup snap", () => {
  const parent = fixture(), child = fixture(15, 5.2);
  const anchor = parent.surface.roll[13] + 0.32;
  initRibbon(child, anchor);
  assert.equal(child.surface.roll[0], anchor);
  stepRibbon(child, 1 / 60, still, anchor + 0.01);
  assert.equal(child.surface.roll[0], anchor + 0.01);
  assert.ok(Math.abs(child.surface.roll[1] - child.surface.rest[1]) < 0.02);
});

test("edge-on material projects narrower and presents more cross-current drag", () => {
  const item = fixture();
  item.chain.x.fill(0); item.chain.z.fill(0);
  item.chain.px.fill(0); item.chain.pz.fill(0);
  const flow = { x: 10, y: 0 };
  item.surface.roll.fill(0);
  const broad = ribbonProjectionAt(item, 0.5);
  const lowDrag = ribbonDragScale(item, 0.5, flow, 1 / 60);
  item.surface.roll.fill(Math.PI / 2);
  const edge = ribbonProjectionAt(item, 0.5);
  const highDrag = ribbonDragScale(item, 0.5, flow, 1 / 60);
  assert.ok(broad.span > 0.99 && edge.span < 1e-10);
  assert.ok(highDrag > lowDrag);
});

test("depth runs cover every link once, including branches, and preserve parent projection", () => {
  const a = fixture(5), b = fixture(5), child = fixture(4);
  a.chain.z.set([-10, -10, 0, 10, 10]);
  b.chain.z.set([10, 10, 0, -10, -10]);
  child.chain.z.set([3, 3, -2, -2]);
  a.branches.push(child);
  const runs = trailRuns({ baseSize: 250, chains: [a, b] });
  const seen = new Map([[a, []], [b, []], [child, []]]);
  let previous = -Infinity;
  for (const run of runs) {
    assert.ok(run.bin >= previous); previous = run.bin;
    if (run.item === child) { assert.equal(run.parent, a); assert.equal(run.branch, true); }
    for (let i = run.start; i < run.end; i++) seen.get(run.item).push(i);
  }
  for (const [item, indices] of seen) {
    assert.deepEqual(indices.sort((x, y) => x - y), Array.from({ length: item.chain.count - 1 }, (_, i) => i));
  }
});


test("elastic strip couples to the spatial Verlet chain through current reversals", () => {
  const chain = new VerletChain({ anchorX: 0, anchorY: 0, segments: 32,
    segmentLength: 4, gravity: 12, maxBendAngle: 1.05, maxTotalTurn: 3.4 });
  chain.enableDepth(3);
  const item = { arm: true, chain, phase: 0.8, width: 4 };
  initRibbon(item);
  for (let n = 0; n < 600; n++) {
    const dt = 1 / 60, flow = { x: 12 * Math.sin(n / 65), y: -1, z: 2 * Math.cos(n / 70) };
    chain.step(dt, Math.sin(n / 100) * 3, 0, (_x, _y, t) => {
      const drag = ribbonDragScale(item, t, flow, dt);
      return { x: flow.x * drag, y: flow.y * drag, z: flow.z * t };
    }, 6, 3);
    chain.clipTrailEnvelope(Math.sin(n / 100) * 3, 0, { maxRise: 20, maxSide: 90, maxDrop: 140 });
    stepRibbon(item, dt, () => flow);
    assert.ok(chain.maxConstraintError() < 0.8);
    assert.ok(chain.z.every(Number.isFinite));
    assert.ok(item.surface.roll.every(Number.isFinite));
    assert.equal(chain.z[0], 3);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { VerletChain } from '../physics.mjs';
import { dampTentacleMotion, motionRoughness } from '../tentacle-damping.mjs';
import { exceedsRelativeMotion, relaxTrail } from '../repair.mjs';
import { relaxTentacleLength } from '../swimming.mjs';

const dt = 1 / 60;
function chain(stabilizeMotion = true, gravity = 13) {
  const c = new VerletChain({anchorX: 0, anchorY: 0, segments: 72, segmentLength: 4,
    gravity, seed: 5, damping: 0.991, tipDrag: 0.018, bend: 0.35,
    bendStiffness: 0.014, maxBendAngle: 0.5, maxTotalTurn: 2.6,
    bendLimitStiffness: 0.78, totalTurnStiffness: 0.83, stabilizeMotion});
  c.enableDepth(-12);
  return c;
}

test('velocity diffusion suppresses local x/y/z vibration without changing the pose', () => {
  const c = chain();
  for (let i = 1; i < c.count; i++) {
    const v = i % 2 ? -0.5 : 0.5;
    c.px[i] = c.x[i] - v;
    c.py[i] = c.y[i] - 0.5 * v;
    c.pz[i] = c.z[i] + 0.8 * v;
  }
  const pose = [c.x.slice(), c.y.slice(), c.z.slice()];
  const e = motionRoughness(c);
  dampTentacleMotion(c, dt);
  assert.ok(motionRoughness(c) < e * 0.04);
  assert.deepEqual([c.x, c.y, c.z], pose);
  assert.equal(c.px[0], c.x[0]); assert.equal(c.py[0], c.y[0]); assert.equal(c.pz[0], c.z[0]);
});

test('coherent translation and broad waves survive selective damping', () => {
  const c = chain();
  for (let i = 1; i < c.count; i++) {
    c.px[i] = c.x[i] - 0.375;
    c.py[i] = c.y[i] + 0.25;
    c.pz[i] = c.z[i] - 0.125;
  }
  const original = [c.px.slice(), c.py.slice(), c.pz.slice()];
  dampTentacleMotion(c, dt);
  for (const [axis, values] of [c.px, c.py, c.pz].entries())
    assert.ok(values.every((v, i) => Math.abs(v - original[axis][i]) < 1e-6));
  for (let i = 1; i < c.count; i++) c.px[i] = c.x[i] - Math.sin(i * Math.PI / 36);
  const energy = () => c.x.reduce((sum, x, i) => sum + (x - c.px[i])**2, 0);
  const before = energy();
  dampTentacleMotion(c, dt);
  assert.ok(energy() > before * 0.99);
});

test('depth-only displacement is measured relative to the moving root', () => {
  const c = chain(); c.beforeX.set(c.x); c.beforeY.set(c.y); c.beforeZ.set(c.z); c.hasBefore = true;
  c.anchorZ += 9; for (let i = 0; i < c.count; i++) c.z[i] += 9;
  assert.equal(exceedsRelativeMotion(c, c.x[0], c.y[0], 1.5), false);
  c.z[15] += 7;
  assert.equal(exceedsRelativeMotion(c, c.x[0], c.y[0], 1.5), true);
  c.z[15] = NaN;
  assert.equal(exceedsRelativeMotion(c, c.x[0], c.y[0], 1.5), true);
});

test('fallback recovery reconstructs depth as well as the planar pose', () => {
  const c = chain(); c.beforeX.set(c.x); c.beforeY.set(c.y); c.beforeZ.set(c.z); c.hasBefore = true;
  c.anchorZ += 3; c.repairX.set(c.x); c.repairY.set(c.y); c.repairZ.set(c.z);
  c.repairZ.fill(c.anchorZ); c.repairZ[20] += 80; c.z.fill(1000);
  assert.equal(relaxTrail(c, c.x[0], c.y[0], () => !exceedsRelativeMotion(c,c.x[0],c.y[0],0.7)), true);
  assert.equal(c.z[0], c.anchorZ); assert.ok(c.z.every(Number.isFinite));
  assert.ok(Math.max(...c.z.map(z => Math.abs(z - c.anchorZ))) < 3);
});

test('disabled active shortening returns gently to nominal length and stays there', () => {
  const c = {segmentLength: 4 * 0.968};
  for (let i = 0; i < 600; i++) {
    const previous = c.segmentLength;
    relaxTentacleLength(c, 4, {phase: 0}, i * dt, dt, false);
    assert.ok(c.segmentLength >= previous && c.segmentLength <= 4);
    assert.ok(c.segmentLength - previous <= 4 * 0.035 * dt + 1e-9);
  }
  assert.equal(c.segmentLength, 4);
});

function stress(stabilizeMotion) {
  const c = chain(stabilizeMotion);
  let e = 0, maxError = 0, repairs = 0, travel = 0;
  const initial = c.x[45];
  for (let i = 0; i < 900; i++) {
    const t = i * dt, x = 4 * Math.sin(t * 1.2), y = -3 * Math.sin(t * 1.4), z = -12 + 3 * Math.sin(t * 0.9);
    c.step(dt, x, y, (_px, _py, along) => ({
      x: 18 * Math.sin(t * 0.9) * along + (i < 150 ? 35 * Math.cos(along * 72 * Math.PI) : 0),
      y: 2 * Math.cos(t) * along, z: 6 * Math.sin(t * 0.8 + along) * along,
    }), 10, z);
    c.clipTrailEnvelope(x, y, {maxRise: 35, maxSide: 170, maxDrop: 304});
    e += motionRoughness(c); maxError = Math.max(maxError, c.maxConstraintError()); repairs += Number(c.lastRepair);
    travel = Math.max(travel, Math.abs(c.x[45] - initial));
    assert.ok(c.x.every(Number.isFinite) && c.y.every(Number.isFinite) && c.z.every(Number.isFinite));
    assert.ok(Math.abs(c.z[0] - z) < 1e-5);
  }
  return {meanRoughness: e / 900, maxError, repairs, travel};
}

test('long rear-rooted strand remains mobile under pulse-like root movement and reversing current', () => {
  const baseline = stress(false), stabilized = stress(true);
  console.log({baseline, stabilized});
  assert.ok(stabilized.maxError < 0.8);
  assert.ok(stabilized.travel > 5);
  assert.ok(stabilized.meanRoughness < baseline.meanRoughness * 0.8);
});

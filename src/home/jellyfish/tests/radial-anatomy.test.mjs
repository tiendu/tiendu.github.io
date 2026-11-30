import test from "node:test";
import assert from "node:assert/strict";
import { radialPhaseFor, OCTANT, MARGIN_STEP, MARGIN_RADIUS, rhopaliumAngle,
  tentacleAngle, oralArmAngle, lappetAngle, lappetAt, marginPointAt, frontRimAt,
  mouthLipAt, innerSheetAt, septumAngle, gonadPointAt, manubriumPointAt } from "../radial-anatomy.mjs";
const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test("each of eight sectors contains three tentacles and four lappets between sensory clefts", () => {
  for (const seedPhase of [0, 1, 3.7, 6.1]) {
    const phase = radialPhaseFor(seedPhase);
    for (let sector = 0; sector < 8; sector++) {
      const start = rhopaliumAngle(phase, sector);
      const end = start + OCTANT;
      near(lappetAt(start, phase), 0);
      for (let i = 0; i < 3; i++) {
        const angle = tentacleAngle(phase, sector * 3 + i);
        assert.ok(angle > start && angle < end);
        near(angle - start, (i + 1) * MARGIN_STEP);
        near(lappetAt(angle, phase), 0);
      }
      for (let i = 0; i < 4; i++) near(lappetAt(lappetAngle(phase, sector * 4 + i), phase), 1);
    }
  }
});

test("margin roots occupy a circle in the anatomical x/z plane and share the projected near rim", () => {
  const phase = radialPhaseFor(2.1);
  for (const pulse of [0, 0.5, 1]) for (let i = 0; i < 360; i++) {
    const theta = i * Math.PI / 180;
    const p = marginPointAt(theta, phase, pulse);
    near(Math.hypot(p.u, p.z), MARGIN_RADIUS);
    if (p.z >= 0) near(p.v, frontRimAt(p.u, phase, pulse));
    else assert.ok(p.v <= frontRimAt(p.u, phase, pulse) + 0.020001);
  }
});

test("sixteen septa alternate narrower rhopalar and broader tentacular pouches", () => {
  const phase = radialPhaseFor(2);
  for (let i = 0; i < 8; i++) {
    const left = septumAngle(phase, 2 * i, 1), right = septumAngle(phase, 2 * i + 1, 1);
    const next = i === 7 ? septumAngle(phase, 0, 1) + 2 * Math.PI : septumAngle(phase, 2 * i + 2, 1);
    near((left + right) / 2, rhopaliumAngle(phase, i));
    near(septumAngle(phase, 2*i+1, 0.24)-septumAngle(phase, 2*i, 0.24), OCTANT/2);
    assert.ok(right - left > 0 && next - right > right - left);
  }
});

test("inner bell shell connects central stomach to the margin and four gonads stay inside it", () => {
  const phase = radialPhaseFor(1.2);
  for (const pulse of [0, 0.5, 1]) for (let i = 0; i < 4; i++) {
    const theta = oralArmAngle(phase, i);
    const a = innerSheetAt(1, theta, phase, pulse), b = marginPointAt(theta, phase, pulse);
    near(a.u, b.u); near(a.v, b.v); near(a.z, b.z);
    assert.ok(innerSheetAt(0, theta, phase, pulse).v < -0.4);
    for (let j = 0; j <= 20; j++) {
      const p = gonadPointAt(phase, i, j / 20, pulse);
      assert.ok(p.v < -0.2 && Math.hypot(p.u, p.z) < 0.5);
    }
  }
});

test("four manubrial sides terminate exactly at the four primary oral-arm lips", () => {
  const phase = radialPhaseFor(3.1);
  for (const pulse of [0, 0.5, 1]) for (let i = 0; i < 4; i++) {
    const p = manubriumPointAt(phase, i, 1, pulse);
    const lip = mouthLipAt(oralArmAngle(phase, i), pulse);
    near(p.u, lip.u); near(p.v, lip.v); near(p.z, lip.z);
    const next = mouthLipAt(oralArmAngle(phase, (i + 1) % 4), pulse);
    near(p.u * next.u + p.z * next.z, 0);
    assert.ok(manubriumPointAt(phase, i, 0, pulse).v < 0 && p.v > 0);
  }
});

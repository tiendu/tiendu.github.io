import test from "node:test";
import assert from "node:assert/strict";
import { JellyWorld } from "../world.mjs";
import { anatomicalAnchorFor, visibleAttachmentFor, skirtRimAt } from "../geometry.mjs";
import { rootDepth } from "../depth.mjs";
import { tentacleAngle, oralArmAngle } from "../radial-anatomy.mjs";
import { drawRadialInterior, drawRadialMargin, drawManubrium } from "../radial-bell.mjs";
import { JELLY_PALETTE } from "../config.mjs";

const near = (a, b, eps = 0.001) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test("anatomical anchors, physical roots and visual roots agree during pulse, current and resize", () => {
  const world = new JellyWorld(390, 700, 991, 1200);
  const j = world.jelly, phase = j.radialPhase;
  const tentacles = j.chains.filter(item => !item.arm), arms = j.chains.filter(item => item.arm);
  assert.equal(tentacles.length, 24); assert.equal(arms.length, 4);
  tentacles.forEach((item, i) => near(item.azimuth, tentacleAngle(phase, i), 1e-9));
  arms.forEach((item, i) => near(item.azimuth, oralArmAngle(phase, i), 1e-9));
  for (let step = 0; step < 240; step++) {
    if (step === 80) world.disturb(j.x, j.y + 30, 50, -25, 0.3);
    if (step === 160) world.resize(844, 270);
    world.step();
    assert.equal(j.radialPhase, phase);
    for (const item of j.chains) {
      const p = anatomicalAnchorFor(j, item), c = item.chain;
      near(c.x[0], p.x); near(c.y[0], p.y); near(c.z[0], p.z);
      near(rootDepth(j, item), p.z);
      const visible = visibleAttachmentFor(j, item, world.time);
      near(visible.rootX, p.x); near(visible.rootY, p.y);
      if (!item.arm && p.z >= 0) near(p.v, skirtRimAt(j, p.u, world.time), 1e-9);
      assert.ok(c.x.every(Number.isFinite) && c.y.every(Number.isFinite) && c.z.every(Number.isFinite));
      assert.ok(c.maxConstraintError() < 0.8);
    }
  }
});

test("internal and marginal anatomy emits finite ASCII marks and restores canvas state", () => {
  for (const pulse of [0, 0.5, 1]) {
    const marks = [];
    const ctx = { globalAlpha: 0.8, shadowBlur: 2, shadowColor: "#fff", fillStyle: "#ccc",
      fillText(glyph, x, y) { marks.push({ glyph, x, y, style: this.fillStyle }); } };
    const frame = { ctx, cellW: 3.18, cellH: 5.48, shadowScale: 1 };
    const jelly = { x: 195, y: 200, pulse, tilt: 0.12, twist: 1.2, anatomyPhase: 2.1,
      radialPhase: 0.57, bellWidth: () => 220 * (1 - pulse * 0.18),
      bellHeight: () => 95 * (1 + pulse * 0.19), palette: JELLY_PALETTE };
    for (const draw of [drawRadialInterior, drawRadialMargin, drawManubrium]) {
      const before = marks.length;
      draw(frame, jelly, 2);
      assert.ok(marks.length > before + 20);
      assert.equal(ctx.globalAlpha, 0.8); assert.equal(ctx.shadowBlur, 2);
      assert.equal(ctx.shadowColor, "#fff"); assert.equal(ctx.fillStyle, "#ccc");
    }
    assert.ok(marks.length < 1400);
    assert.ok(marks.every(m => m.glyph.length === 1 && Number.isFinite(m.x) && Number.isFinite(m.y)));
  }
});

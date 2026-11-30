import { bellPoint, bellProfileAt, skirtRimAt } from "./geometry.mjs";
import { drawGlyph } from "./glyph-atlas.mjs";
import { glyphSeedAt, mixColor, MATERIAL_GLYPHS, materialGlyphAt } from "./glyphs.mjs";
import { clamp, lerp, TAU } from "./math.mjs";
import { bellOptics } from "./optics.mjs";
import { radialPhaseFor, innerSheetAt, septumAngle, gonadPointAt,
  lappetAngle, rhopaliumAngle, marginPointAt, manubriumPointAt, MARGIN_STEP } from "./radial-anatomy.mjs";

const phaseOf = jelly => jelly.radialPhase ?? radialPhaseFor(jelly.anatomyPhase);

// All marks are in the same bell-local coordinates as the appendage roots.
// Clip inner marks against the outer membrane before projecting. Use only
// fine ASCII tissue glyphs, not outlines, so the new organs stay translucent.
function mark(frame, jelly, time, p, id, lane, color, alpha, inside = true) {
  if (inside && (Math.abs(p.u) > bellProfileAt(p.v, jelly.pulse, jelly.anatomyPhase)
    || p.v > skirtRimAt(jelly, p.u, time))) return;
  const depth = clamp(0.62 + p.z * 0.40, 0.35, 0.95);
  const point = bellPoint(jelly, p.u, p.v);
  const optical = inside ? bellOptics(p.u, p.v,
    bellProfileAt(p.v, jelly.pulse, jelly.anatomyPhase), jelly.pulse) : null;
  const visibility = optical ? 1.35 * Math.sqrt(optical.transmission) : 1;
  frame.ctx.fillStyle = mixColor(jelly.palette.armDark, color, 0.52 + depth * 0.28,
    clamp(alpha * depth * visibility, 0, 1));
  const seed = glyphSeedAt(id, lane, jelly.anatomyPhase);
  drawGlyph(frame, materialGlyphAt(0.12 + seed * 0.20, seed, MATERIAL_GLYPHS.membrane), point.x, point.y, false);
}

export function drawRadialInterior(frame, jelly, time) {
  const phase = phaseOf(jelly), pulse = jelly.pulse;
  const ctx = frame.ctx;
  const previous = [ctx.globalAlpha, ctx.shadowBlur, ctx.shadowColor, ctx.fillStyle];
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  // Sparse inner mesogleal/subumbrellar interface, drawn under the existing
  // outer bell membrane. Avoid a solid second outline or a false ring canal.
  for (let i = 0; i < 48; i++) {
    const theta = phase + i * TAU / 48;
    for (let j = 0; j < 5; j++) {
      const r = 0.20 + 0.15 * j + glyphSeedAt(i, j, phase) * 0.09;
      mark(frame, jelly, time, innerSheetAt(r, theta, phase, pulse), i, j,
        jelly.palette.bellGlass, 0.18);
    }
  }
  // Sixteen gastric partitions connect the central stomach to the margin.
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 15; j++) {
      const r = lerp(0.24, 0.96, j / 14);
      const angle = septumAngle(phase, i, r);
      const p = innerSheetAt(r, angle, phase, pulse);
      mark(frame, jelly, time, p, i + 64, j, jelly.palette.bellSoft, 0.32);
    }
  }
  // Four folded gonadal masses: material-stable scatter around a horseshoe,
  // not four bright solid circles (the camera sees a side projection).
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 26; j++) {
      const t = j / 25;
      const p = gonadPointAt(phase, i, t, pulse);
      for (let k = 0; k < 3; k++) {
        const seed = glyphSeedAt(j, k + i * 3, phase);
        const point = { ...p, u: p.u + (seed - 0.5) * 0.040,
          v: p.v + (glyphSeedAt(k, j, phase) - 0.5) * 0.055 };
        mark(frame, jelly, time, point, 100 + i * 26 + j, k,
          jelly.palette.armAccent, 0.48);
      }
    }
  }
  [ctx.globalAlpha, ctx.shadowBlur, ctx.shadowColor, ctx.fillStyle] = previous;
}

export function drawRadialMargin(frame, jelly, time) {
  const phase = phaseOf(jelly), pulse = jelly.pulse;
  const ctx = frame.ctx;
  const previous = [ctx.globalAlpha, ctx.shadowBlur, ctx.shadowColor, ctx.fillStyle];
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  // 32 shallow scallops and 8 small sensory clubs at the clefts. Rear
  // structures are dim; only the near margin should read as a lappet edge.
  for (let i = 0; i < 32; i++) {
    const theta = lappetAngle(phase, i);
    for (let j = 0; j < 3; j++) {
      const p = marginPointAt(theta + (j - 1) * MARGIN_STEP * 0.20, phase, pulse);
      p.v -= 0.007;
      mark(frame, jelly, time, p, i, j, jelly.palette.rimHot,
        p.z >= 0 ? 0.38 : 0.12, false);
    }
  }
  for (let i = 0; i < 8; i++) {
    const p = marginPointAt(rhopaliumAngle(phase, i), phase, pulse);
    // Sensory organs are tiny, partially embedded clubs, not eyes or lamps.
    for (let j = 0; j < 3; j++) {
      const point = { ...p, v: p.v - 0.012 + j * 0.009 };
      mark(frame, jelly, time, point, 32 + i, j, jelly.palette.bellHot,
        p.z >= 0 ? 0.58 : 0.18, false);
    }
  }
  [ctx.globalAlpha, ctx.shadowBlur, ctx.shadowColor, ctx.fillStyle] = previous;
}

export function drawManubrium(frame, jelly, time) {
  const phase = phaseOf(jelly), pulse = jelly.pulse;
  const ctx = frame.ctx;
  const previous = [ctx.globalAlpha, ctx.shadowBlur, ctx.shadowColor, ctx.fillStyle];
  ctx.globalAlpha = 1;
  ctx.shadowBlur = 0;
  ctx.shadowColor = "transparent";
  // Four sides extend from the stomach to the four lip/arm attachment sites.
  // The stomach-side sections are muted by the bell; the lower lobes open
  // into the oral arms. Keep the central lumen sparse rather than filled.
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j <= 16; j++) {
      const t = j / 16;
      const a = manubriumPointAt(phase, i, t, pulse);
      const b = manubriumPointAt(phase, (i + 1) % 4, t, pulse);
      for (let k = 0; k < 5; k++) {
        const q = (k + glyphSeedAt(j, k, phase) * 0.6) / 5;
        const p = { u: lerp(a.u, b.u, q), v: lerp(a.v, b.v, q), z: lerp(a.z, b.z, q) };
        const inBell = p.v < skirtRimAt(jelly, p.u, time);
        mark(frame, jelly, time, p, i * 17 + j, k, jelly.palette.armHot,
          inBell ? 0.16 : 0.48, inBell);
      }
    }
  }
  [ctx.globalAlpha, ctx.shadowBlur, ctx.shadowColor, ctx.fillStyle] = previous;
}

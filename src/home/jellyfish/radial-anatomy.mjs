import { clamp, lerp, smoothstep, TAU } from "./math.mjs";

// A Chrysaora-inspired adult medusa. Angles are in the bell's local frame:
// cos(theta) is horizontal, sin(theta) is positive towards the observer.
// 8 octants, each with 3 tentacles between 2 neighboring rhopalia, and
// 4 marginal lappets. There is no peripheral gastrovascular ring canal.
export const OCTANT = TAU / 8;
export const MARGIN_STEP = TAU / 32;
export const MARGIN_RADIUS = 0.74; // units of relaxed/contracted half-width
export const MOUTH_RADIUS = 0.30;
export const radialPhaseFor = phase => 0.565 + 0.115 * Math.sin(phase ?? 0);
export const rhopaliumAngle = (phase, i) => phase + i * OCTANT;
export const tentacleAngle = (phase, i) => phase + (Math.floor(i / 3) * 4 + 1 + i % 3) * MARGIN_STEP;
export const lappetAngle = (phase, i) => phase + (i + 0.5) * MARGIN_STEP;
export const oralArmAngle = (phase, i) => phase + i * TAU / 4;

export function lappetAt(theta, phase) {
  // A rounded lobe between each neighboring pair of clefts. Exactly zero
  // at sensory and tentacular attachment sites; no independent sine skirt.
  const t = (theta - phase) / MARGIN_STEP;
  const f = t - Math.floor(t);
  return Math.sin(Math.PI * f) ** 2;
}

// Normalized bell coordinates: u and z are in half-width units, v in bell
// height units. The shallow ellipse gives rear roots a smaller projected y.
export function marginPointAt(theta, phase, pulse = 0) {
  const x = Math.cos(theta), z = Math.sin(theta);
  const lobe = lappetAt(theta, phase);
  const v = 0.010 + 0.014 * z * z + 0.030 * z
    + lobe * (0.020 - 0.004 * pulse) - pulse * 0.006;
  return { u: MARGIN_RADIUS * x, v, z: MARGIN_RADIUS * z };
}

export function frontRimAt(u, phase, pulse = 0) {
  return marginPointAt(Math.acos(clamp(u / MARGIN_RADIUS, -1, 1)), phase, pulse).v;
}

export function mouthLipAt(theta, pulse = 0) {
  const z = Math.sin(theta);
  const radius = MOUTH_RADIUS * (1 - 0.08 * pulse);
  return { u: radius * Math.cos(theta), v: 0.082 + 0.024 * z + 0.018 * pulse,
    z: radius * z };
}

export function rootCoordinates(arm, theta, phase, pulse = 0) {
  return arm ? mouthLipAt(theta, pulse) : marginPointAt(theta, phase, pulse);
}

// The subumbrella rises into the bell, leaving a distinct mesogleal volume
// between the inner digestive structures and the exumbrella. This is an
// analytical projection, not a volumetric optical or elastic bell solver.
export function innerSheetAt(radius, theta, phase, pulse = 0) {
  const r = clamp(radius, 0, 1), edge = marginPointAt(theta, phase, pulse);
  const dome = -0.49 - 0.025 * pulse;
  const rise = r * r;
  return { u: edge.u * r, v: lerp(dome, edge.v, rise), z: edge.z * r };
}

// Two septa per octant surround a narrower rhopalar pouch; neighboring
// pairs bound the broader tentacular pouch. Equal width near the stomach,
// unequal at the margin (a stylized form of the distal septal curvature).
export function septumAngle(phase, index, radius) {
  const side = index % 2 === 0 ? -1 : 1;
  const offset = lerp(0.25, 0.16, smoothstep((radius - 0.35) / 0.58));
  return rhopaliumAngle(phase, Math.floor(index / 2)) + side * OCTANT * offset;
}

export function gonadPointAt(phase, index, t, pulse = 0) {
  // Four folded horseshoes on the subumbrellar stomach wall. Slight radial
  // frilling is stable material geometry, not a time-dependent animation.
  const center = phase + (index + 0.5) * TAU / 4;
  const angle = center + (t - 0.5) * 1.10;
  const radius = 0.32 + 0.15 * Math.sin(Math.PI * t)
    + 0.022 * Math.sin(t * TAU * 5 + index * 1.7);
  return innerSheetAt(radius, angle, phase, pulse);
}

export function manubriumPointAt(phase, index, t, pulse = 0) {
  const theta = oralArmAngle(phase, index);
  const lip = mouthLipAt(theta, pulse);
  const radius = lerp(0.11, 1, smoothstep(t));
  return { u: lip.u * radius, z: lip.z * radius,
    v: lerp(-0.43 - pulse * 0.025, lip.v, t) };
}

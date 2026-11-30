import { clamp, lerp } from "./math.mjs";

// Stylized sea-nettle anatomy: four unbranched, ruffled oral arms.
// Ratios use relaxed bell diameter, never the animated contraction width.
const RATIOS = Object.freeze([1.42, 1.88, 1.24, 1.65]);
export const MAX_ORAL_ARM_RATIO = 1.92;

export function oralArmPlanAt(index, variation, resolution) {
  const ratio = RATIOS[index] + lerp(-0.04, 0.04, clamp(variation, 0, 1));
  // Increase resolution with length, not the length of each physical link.
  // Counts depend on seed/anatomy only, so resize never changes topology.
  const segments = Math.round(ratio * lerp(51, 55, clamp(resolution, 0, 1)));
  return { ratio, segments };
}

export function oralArmSizeLimit(height, homeY) {
  // Worst-case aspect (1.19) and seeded size jitter (1.02). Leave room
  // beneath the extended arms for the longer marginal filaments and drift.
  return Math.max(1, (height - homeY) * 0.88 / (MAX_ORAL_ARM_RATIO * 1.19 * 1.02));
}

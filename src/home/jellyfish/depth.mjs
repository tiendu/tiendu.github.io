import { clamp } from "./math.mjs";
import { rootCoordinates } from "./radial-anatomy.mjs";

// Depth uses world-space units, not the old dimensionless layer label.
// Keep the projected attachment layout and place roots on an elliptical
// cross-section of the subumbrella/marginal attachment band.
export function rootDepth(jelly, item) {
  if (Number.isFinite(item.azimuth) && Number.isFinite(jelly.radialPhase)) {
    return rootCoordinates(item.arm, item.azimuth, jelly.radialPhase, jelly.pulse).z * jelly.bellWidth() * 0.5;
  }
  const radius = jelly.bellWidth() * (item.arm ? 0.18 : 0.43);
  const layer = clamp(item.layer, -1, 1);
  if (item.arm) return radius * layer;
  return radius * Math.sqrt(Math.max(0, 1 - item.offset ** 2)) * layer;
}

// Shared depth velocity proxy for both the spine and material surface.
// The coherent field is analytical, not a 3D fluid solver.
export function depthWaterVelocity(x, y, z, flow, time, scale) {
  const length = Math.max(20, 150 * scale);
  return scale * (2.8 * Math.sin(x / length + y / length * 0.7 + time * 0.12)
    + 1.2 * Math.cos(y / length - z / length + time * 0.075))
    + flow.x * 0.18 * Math.sin(z / length + y / length);
}

export function depthAcceleration(chain, along, x, y, flow, time, dt, scale) {
  const i = Math.round(clamp(along, 0, 1) * (chain.count - 1));
  const z = chain.z[i];
  const velocity = (z - chain.pz[i]) / Math.max(dt, 1e-4);
  const crossFlow = Number.isFinite(flow.z) ? flow.z
    : depthWaterVelocity(x, y, z, flow, time, scale);
  const freedom = 0.22 + 0.78 * along;
  return clamp((crossFlow - velocity) * 0.85 * freedom
    - (z - chain.z[0]) * 0.025, -12 * scale, 12 * scale);
}

export function meanDepth(item) {
  const z = item.chain.z;
  if (!z) return item.layer ?? 0;
  // Do not let the faint, extra-long tips dominate the body draw order.
  return (z[0] + z[Math.floor(z.length * 0.25)] + z[Math.floor(z.length * 0.55)]) / 3;
}

export function depthShade(jelly, item, along) {
  const { z, count } = item.chain;
  if (!z) return 1;
  const i = Math.round(clamp(along, 0, 1) * (count - 1));
  const radius = Math.max(1, jelly.bellWidth() * 0.43);
  return clamp(1 + (z[i] - z[0]) / radius * 0.65, 0.68, 1.30);
}

import { clamp, lerp, smoothstep, TAU } from "./math.mjs";

// Normalized bell cavity proxy from the existing radial deformation. The
// coefficient normalizes a complete contraction to one displaced fraction.
const volume = p => (1 - 0.18 * p) ** 2 * (1 + 0.19 * p);
const CAPACITY = 1 - volume(1);
export function displacedFraction(previous, current) {
  return (volume(clamp(previous, 0, 1)) - volume(clamp(current, 0, 1))) / CAPACITY;
}

// Positive shed circulation near the bell contributes a bounded recovery
// impulse. No new energy is generated when the bell is motionless.
export function recoveryWeight(wake, bell) {
  const width = Math.max(1, bell.bellWidth());
  let weight = 0;
  for (const p of wake.packets) {
    if (!(p.strength > 0)) continue;
    const x = p.x - bell.x, y = p.y - bell.y;
    const axial = (-x * Math.sin(bell.tilt) + y * Math.cos(bell.tilt)) / width;
    const lateral = (x * Math.cos(bell.tilt) + y * Math.sin(bell.tilt)) / width;
    if (axial < 0 || axial > 1.15 || Math.abs(lateral) > 0.72) continue;
    weight += smoothstep(1 - axial / 1.15) * smoothstep(1 - Math.abs(lateral) / 0.72)
      * smoothstep(1 - p.age / 2.2) * 0.55;
  }
  return clamp(weight, 0, 1);
}

export function swimmingImpulse(bell, previous, pulse, wake) {
  const d = displacedFraction(previous, pulse);
  const addedMass = 1 + 0.12 * (1 - pulse);
  const power = Math.max(0, d) * 0.96;
  const recovery = Math.max(0, -d) * 0.22 * recoveryWeight(wake, bell);
  const impulse = bell.thrust * (power + recovery) / addedMass;
  return { x: Math.sin(bell.tilt) * impulse, y: -Math.cos(bell.tilt) * impulse };
}

// Relative bell drag. Preserve the empirical viewport-scale damping budget
// while adding a modest quadratic contribution at large relative speeds.
export function bellDrag(vx, vy, flow, dt) {
  const wx = clamp(flow.x * 0.13, -4, 4), wy = clamp(flow.y * 0.13, -4, 4);
  const dx = vx - wx, dy = vy - wy;
  const k = Math.min(0.10, Math.hypot(dx, dy) * 0.006);
  return { x: wx + dx * Math.exp(-(0.20 + k) * dt),
    y: wy + dy * Math.exp(-(0.10 + k) * dt) };
}

// A few seeded marginal tentacles shorten slowly and independently. The
// equilibrium length is derived from viewport anatomy, never accumulated.
export function tentacleRestFactor(item, time) {
  const phase = item.phase ?? 0;
  const active = Math.sin(phase * 4.1 + 0.7) > 0.15;
  if (!active) return 1;
  const period = 15 + 9 * (0.5 + 0.5 * Math.sin(phase));
  const cycle = 0.5 + 0.5 * Math.sin(TAU * time / period + phase * 2.7);
  return 1 - 0.032 * smoothstep((cycle - 0.58) / 0.42);
}

export function relaxTentacleLength(chain, nominal, item, time, dt, active = true) {
  if (!(nominal > 0 && dt > 0)) return;
  const target = nominal * (active ? tentacleRestFactor(item, time) : 1);
  chain.segmentLength += clamp(target - chain.segmentLength, -nominal * 0.035 * dt, nominal * 0.035 * dt);
}

export function tentacleTaper(along) {
  return lerp(1, 0.32, smoothstep(clamp(along, 0, 1)));
}

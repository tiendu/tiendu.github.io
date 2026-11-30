import { clamp, lerp, smoothstep } from "./math.mjs";
import { initFrill, stepFrill, frillMaterialAt, frillHalfWidth } from "./frilled-surface.mjs";

// Reduced elastic strip: every centerline node carries a material director
// and angular velocity. The two edges are constrained to +/- half-width.
// This is a rod/strip approximation, not an independent cloth mesh.
export function initRibbon(item, rootRoll) {
  const count = item.chain.count;
  const phase = item.twistPhase ?? item.phase ?? 0;
  const rest = Float64Array.from({ length: count }, (_, i) => {
    const t = i / Math.max(1, count - 1);
    return phase + (item.side ?? 1) * (2.1 + 0.35 * Math.sin(phase)) * t
      + 0.42 * Math.sin(t * Math.PI * 2 + phase) * Math.sin(Math.PI * t);
  });
  if (Number.isFinite(rootRoll)) {
    const shift = rootRoll - rest[0];
    for (let i = 0; i < count; i++) rest[i] += shift;
    rest[0] = rootRoll;
  }
  item.surface = { rest, roll: rest.slice(), omega: new Float64Array(count),
    next: new Float64Array(count) };
  if (item.oralArmRatio !== undefined) initFrill(item);
  return item.surface;
}

// Local orthonormal frame: side lies in the image plane, binormal points
// primarily along depth. Together they are perpendicular to the 3D tangent.
export function stripFrame(chain, i, segment = false) {
  const lo = Math.max(0, segment ? i : i - 1), hi = Math.min(chain.count - 1, i + 1);
  const dx = chain.x[hi] - chain.x[lo], dy = chain.y[hi] - chain.y[lo];
  const dz = (chain.z?.[hi] ?? 0) - (chain.z?.[lo] ?? 0);
  const planar = Math.hypot(dx, dy), length = Math.hypot(dx, dy, dz);
  if (length < 1e-6) return { sx: 1, sy: 0, bx: 0, by: 0, bz: 1 };
  if (planar < 1e-6) return { sx: 1, sy: 0, bx: 0, by: Math.sign(dz), bz: 0 };
  const sx = -dy / planar, sy = dx / planar;
  return { sx, sy, bx: -dz * dx / (length * planar),
    by: -dz * dy / (length * planar), bz: planar / length };
}

export function ribbonDirector(chain, i, roll, frame = stripFrame(chain, i)) {
  const f = frame, c = Math.cos(roll), s = Math.sin(roll);
  return { x: f.sx * c + f.bx * s, y: f.sy * c + f.by * s, z: f.bz * s };
}

export function ribbonRollAt(item, along) {
  const roll = item.surface?.roll;
  if (!roll) return null;
  const p = clamp(along, 0, 1) * (roll.length - 1), i = Math.floor(p);
  return lerp(roll[i], roll[Math.min(i + 1, roll.length - 1)], p - i);
}

// Force input remains the existing empirical water acceleration proxy;
// the response-time factor approximates a water velocity in CSS px/s.
// The same relative flow drives torque and exposed-area resistance.
function crossFlow(chain, i, dt, flow) {
  const f = stripFrame(chain, i), h = Math.max(dt, 1e-4);
  const x = flow.x - (chain.x[i] - chain.px[i]) / h;
  const y = flow.y - (chain.y[i] - chain.py[i]) / h;
  const z = (flow.z ?? 0) - ((chain.z?.[i] ?? 0) - (chain.pz?.[i] ?? 0)) / h;
  return { u: x * f.sx + y * f.sy, v: x * f.bx + y * f.by + z * f.bz };
}

export function ribbonDragScale(item, along, flow, dt) {
  if (!item.surface) return 1;
  const i = Math.round(clamp(along, 0, 1) * (item.chain.count - 1));
  const { u, v } = crossFlow(item.chain, i, dt, flow);
  const a = item.surface.roll[i], speed = Math.hypot(u, v);
  if (speed < 1e-5) return 1;
  const exposed = Math.abs(-Math.sin(a) * u + Math.cos(a) * v) / speed;
  // Bounded correction: do not double-count the existing relative drag.
  return lerp(1, 0.74 + 0.40 * exposed, smoothstep(along * 3));
}

export function stepRibbon(item, dt, sample, rootRoll) {
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  const state = item.surface ?? initRibbon(item);
  const { rest, roll, omega, next } = state, chain = item.chain;
  const flowU = state.flowU ??= new Float64Array(chain.count);
  const flowV = state.flowV ??= new Float64Array(chain.count);
  const h = Math.min(dt, 1 / 30), last = roll.length - 1;
  const damping = Math.exp(-2.4 * h);
  const anchor = rootRoll ?? rest[0];
  const shift = anchor - rest[0];
  roll[0] = next[0] = anchor; omega[0] = 0;
  // Read one old pose; elastic torsion propagates between neighboring
  // sections without an explicit traveling sine-wave animation.
  for (let i = 1; i <= last; i++) {
    const t = i / last, a = roll[i];
    const { u, v } = crossFlow(chain, i, h, sample(chain.x[i], chain.y[i], t));
    flowU[i] = u; flowV[i] = v;
    const c = Math.cos(a), s = Math.sin(a);
    const parallel = c * u + s * v, normal = -s * u + c * v;
    const torque = clamp(parallel * normal * 0.035, -3.8, 3.8) * smoothstep(t * 4);
    const left = roll[i - 1] - rest[i - 1];
    const right = i < last ? roll[i + 1] - rest[i + 1] : a - rest[i];
    const deviation = a - rest[i];
    const elastic = 18 * (left + right - 2 * deviation) - 1.3 * (deviation - shift);
    omega[i] = clamp((omega[i] + (torque + elastic) * h) * damping, -1.6, 1.6);
    next[i] = clamp(a + omega[i] * h, rest[i] + shift - 1.2, rest[i] + shift + 1.2);
  }
  // Keep adjacent cross-sections from turning inside out. This is a
  // compliant angular projection, not a full cloth/XPBD constraint solve.
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i <= last; i++) {
      const delta = next[i] - next[i - 1], excess = delta - clamp(delta, -0.42, 0.42);
      if (i === 1) next[i] -= excess;
      else { next[i - 1] += excess * 0.5; next[i] -= excess * 0.5; }
    }
  }
  for (let i = 1; i <= last; i++) omega[i] = clamp((next[i] - roll[i]) / h, -1.6, 1.6);
  roll.set(next);
  if (item.frill) stepFrill(item, h, i => {
    const u = flowU[i], v = flowV[i];
    const c = Math.cos(roll[i]), s = Math.sin(roll[i]);
    return { u: u * c + v * s, v: -u * s + v * c };
  });
}

// Painter's algorithm on small depth bins. Coalesce neighboring links in
// each bin to preserve mask continuity and avoid a Canvas save per glyph.
export function trailRuns(jelly, include = () => true) {
  const binSize = Math.max(1.5, jelly.baseSize * 0.012);
  const bins = new Map();
  const append = (parent, item, branch) => {
    if (!include(item)) return;
    const { chain } = item;
    for (let i = 0; i < chain.count - 1; i++) {
      const z = chain.z ? (chain.z[i] + chain.z[i + 1]) * 0.5 : (item.layer ?? 0) * jelly.baseSize * 0.25;
      if (!Number.isFinite(z)) continue;
      const bin = Math.floor(z / binSize);
      let runs = bins.get(bin);
      if (!runs) bins.set(bin, runs = []);
      const previous = runs.at(-1);
      if (previous?.item === item && previous.end === i) previous.end++;
      else runs.push({ parent, item, branch, start: i, end: i + 1, bin });
    }
  };
  for (const item of jelly.chains) {
    append(item, item, false);
    for (const branch of item.branches ?? []) append(item, branch, true);
  }
  return [...bins.keys()].sort((a, b) => a - b).flatMap(bin => bins.get(bin));
}

// Interpolate actual material directors at adjacent nodes. The normalized
// projected axis (not an invented screen-space twist) draws both edges.
export function ribbonProjectionAt(item, along) {
  const roll = item.surface?.roll;
  if (!roll) return null;
  const p = clamp(along, 0, 1) * (roll.length - 1), i = Math.floor(p);
  const j = Math.min(i + 1, roll.length - 1), t = p - i;
  const a = ribbonDirector(item.chain, i, roll[i]);
  const b = ribbonDirector(item.chain, j, roll[j]);
  const x = lerp(a.x, b.x, t), y = lerp(a.y, b.y, t), z = lerp(a.z, b.z, t);
  const length = Math.hypot(x, y, z) || 1;
  const span = Math.hypot(x, y) / length;
  const side = Math.cos(lerp(roll[i], roll[j], t)) < 0 ? -1 : 1;
  const planar = Math.hypot(x, y);
  return { span, axisX: planar > 1e-6 ? side * x / planar : null,
    axisY: planar > 1e-6 ? side * y / planar : null, edgeDepth: side * z / length };
}

// Project the actual curved cross-section, including depth, from the same
// material frame used by the hydrodynamic response.
export function frillPointAt(item, along, q) {
  const chain = item.chain, p = clamp(along, 0, 1) * (chain.count - 1);
  const i = Math.floor(p), j = Math.min(i + 1, chain.count - 1), t = p - i;
  const at = k => {
    const f = stripFrame(chain, k), a = item.surface.roll[k];
    const d = ribbonDirector(chain, k, a, f), n = ribbonDirector(chain, k, a + Math.PI / 2, f);
    const { u, v } = frillMaterialAt(item, k / (chain.count - 1), q);
    const w = frillHalfWidth(item);
    return { x: chain.x[k] + w * (d.x * u + n.x * v),
      y: chain.y[k] + w * (d.y * u + n.y * v),
      z: (chain.z?.[k] ?? 0) + w * (d.z * u + n.z * v) };
  };
  const a = at(i), b = at(j);
  return { x: lerp(a.x, b.x, t), y: lerp(a.y, b.y, t), z: lerp(a.z, b.z, t) };
}

// Exact node cross-section: compute the material frame once for all five
// vertices instead of interpolating each point through two separate frames.
export function frillRowAt(item, i) {
  const {chain, frill, surface} = item;
  const frame = stripFrame(chain, i), a = surface.roll[i];
  const d = ribbonDirector(chain, i, a, frame);
  const n = ribbonDirector(chain, i, a + Math.PI / 2, frame);
  const w = frillHalfWidth(item), z = chain.z?.[i] ?? 0;
  return Array.from({length:5}, (_,j) => {
    const k = i * 5 + j, u = frill.u[k] * w, v = frill.v[k] * w;
    return {x:chain.x[i]+d.x*u+n.x*v, y:chain.y[i]+d.y*u+n.y*v,
      z:z+d.z*u+n.z*v};
  });
}

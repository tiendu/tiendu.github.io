import { clamp, lerp, smoothstep, TAU } from "./math.mjs";

const COLS = 5;
const CENTER = 2;
const PASSES = 4;
const HISTORY = [["u", "pu", "ru"], ["v", "pv", "rv"]];
// The spine is the existing spatial Verlet chain. Four free vertices per
// cross-section move in its material plane. The axial coordinate is supplied
// by the spine: this is a reduced shell, not a free 3D cloth simulation.
export function frillHalfWidth(item) {
  return Math.max(0.2, 3.18 * item.width);
}

function restPoint(item, t, j) {
  const q = (j - CENTER) / CENTER, edge = Math.abs(q);
  const phase = item.phase ?? 0;
  const taper = (0.70 + 0.42 * Math.sin(Math.PI * t))
    * lerp(1, 0.15, smoothstep((t - 0.60) / 0.40));
  const gate = smoothstep(t / 0.12) * (1 - 0.55 * smoothstep((t - 0.78) / 0.22));
  // Material-space corrugations are fixed rest geometry, not time animation.
  // The marginal path is longer than the spine and each side has a different
  // fold phase. This gives the shell actual excess material to buckle with.
  const a = t * TAU * 5.2 + phase + (q < 0 ? 1.7 : 0);
  const b = t * TAU * 9.4 - phase * 0.7 + (q < 0 ? 0.8 : 2.3);
  const ruffle = (0.28 * Math.sin(a) + 0.12 * Math.sin(b)) * gate * edge ** 2;
  return [q * taper * (1 + ruffle), taper * (0.34 * edge + gate * edge ** 2 * (0.48 * Math.cos(a) + 0.14 * Math.sin(b)))];
}

export function initFrill(item) {
  const n = item.chain.count, size = n * COLS;
  const u = new Float64Array(size), v = new Float64Array(size);
  const inverse = new Float64Array(size);
  for (let i = 0; i < n; i++) for (let j = 0; j < COLS; j++) {
    const k = i * COLS + j;
    [u[k], v[k]] = restPoint(item, i / (n - 1), j);
    inverse[k] = i === 0 || j === CENTER ? 0 : (j === 0 || j === 4 ? 1 : 0.46);
  }
  const state = { u, v, pu: u.slice(), pv: v.slice(), ru: u.slice(), rv: v.slice(), inverse, links: [], metric: 0 };
  item.frill = state;
  return state;
}

function prepareLinks(item, s, axial) {
  if (Math.abs(s.metric - axial) < 1e-7) return;
  s.metric = axial;
  s.links.length = 0;
  const add = (a, b, rowDelta, compliance) => {
    const dz = rowDelta * axial;
    const rest = Math.hypot(s.ru[b] - s.ru[a], s.rv[b] - s.rv[a], dz);
    s.links.push({ a, b, dz2: dz * dz, rest, compliance, lambda: 0 });
  };
  for (let i = 0; i < item.chain.count; i++) for (let j = 0; j < COLS; j++) {
    const k = i * COLS + j;
    if (j < COLS - 1) add(k, k + 1, 0, 0.000025);
    if (i + 1 < item.chain.count) {
      add(k, k + COLS, 1, 0.00012);
      if (j < COLS - 1) add(k, k + COLS + 1, 1, 0.00035);
      if (j > 0) add(k, k + COLS - 1, 1, 0.00035);
    }
    if (i + 2 < item.chain.count && j !== CENTER) add(k, k + COLS * 2, 2, 0.0015);
  }
}

// XPBD distance projection in normalized material coordinates. The fixed
// axial separation is carried by the centerline; compliance is in these units.
function solve(s, link, h) {
  const { a, b, rest, dz2, compliance } = link;
  const du = s.u[b] - s.u[a], dv = s.v[b] - s.v[a];
  const length = Math.sqrt(du * du + dv * dv + dz2);
  if (!(length > 1e-8)) return;
  const wa = s.inverse[a], wb = s.inverse[b];
  if (wa + wb === 0) return;
  const alpha = compliance / (h * h);
  const gradient2 = (du * du + dv * dv) / (length * length);
  const dl = (-(length - rest) - alpha * link.lambda) / ((wa + wb) * gradient2 + alpha);
  link.lambda += dl;
  const x = dl * du / length, y = dl * dv / length;
  s.u[a] -= wa * x; s.v[a] -= wa * y;
  s.u[b] += wb * x; s.v[b] += wb * y;
}

// `sample` returns relative water in material axes, in the existing proxy
// units. The center and root are pinned; margin vertices have more freedom.
export function stepFrill(item, dt, sample) {
  if (!(dt > 0) || !Number.isFinite(dt)) return;
  const s = item.frill ?? initFrill(item), n = item.chain.count;
  const h = Math.min(dt, 1 / 30), width = frillHalfWidth(item);
  prepareLinks(item, s, item.chain.segmentLength / width);
  const retention = Math.exp(-4.5 * h);
  for (let i = 1; i < n; i++) {
    const flow = sample(i), u = Number.isFinite(flow.u) ? flow.u : 0, v = Number.isFinite(flow.v) ? flow.v : 0;
    const gate = smoothstep(i / (n - 1) * 5);
    for (let j = 0; j < COLS; j++) {
      const k = i * COLS + j, w = s.inverse[k];
      if (!w) continue;
      const side = Math.sign(j - CENTER);
      const x = s.u[k], y = s.v[k];
      const ax = -12 * (x - s.ru[k]) + clamp(u / width * 0.7, -4, 4) * gate * w;
      const ay = -9 * (y - s.rv[k]) + clamp(v / width * 1.6 + u / width * side * 0.5, -7, 7) * gate * w;
      s.u[k] = x + (x - s.pu[k]) * retention + ax * h * h;
      s.v[k] = y + (y - s.pv[k]) * retention + ay * h * h;
      s.pu[k] = x; s.pv[k] = y;
    }
  }
  for (const link of s.links) link.lambda = 0;
  for (let pass = 0; pass < PASSES; pass++) for (const link of s.links) solve(s, link, h);
  for (let k = 0; k < s.u.length; k++) {
    if (!Number.isFinite(s.u[k] + s.v[k])) { s.u[k] = s.pu[k] = s.ru[k]; s.v[k] = s.pv[k] = s.rv[k]; }
    // A soft-shell guard prevents a damaged marginal point from turning the
    // rendered sheet inside out. Restrict excursions, not its rest corrugation.
    for (const [key, prev, rest] of HISTORY) {
      const x = clamp(s[key][k], s[rest][k] - 0.48, s[rest][k] + 0.48);
      s[prev][k] = x - clamp(x - s[prev][k], -0.045, 0.045);
      s[key][k] = x;
    }
  }
}

export function frillMaterialAt(item, along, q) {
  const s = item.frill, p = clamp(along, 0, 1) * (item.chain.count - 1);
  const i = Math.floor(p), next = Math.min(i + 1, item.chain.count - 1);
  const c = clamp(q, 0, 1) * (COLS - 1), j = Math.floor(c), right = Math.min(j + 1, COLS - 1);
  const value = a => lerp(lerp(a[i * COLS + j], a[i * COLS + right], c - j),
    lerp(a[next * COLS + j], a[next * COLS + right], c - j), p - i);
  return { u: value(s.u), v: value(s.v) };
}

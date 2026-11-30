import { clamp, lerp, smoothstep } from "./math.mjs";

// Optical depth is dimensionless. This is a thin translucent material model,
// not ray tracing: alpha represents extinction of the background ink.
export function transmission(thickness, cosine = 1) {
  return Math.exp(-Math.max(0, thickness) / Math.max(0.22, Math.abs(cosine)));
}

export function bellOptics(u, v, silhouette, pulse) {
  const r = clamp(u / Math.max(0.075, silhouette), -1, 1);
  const chord = Math.sqrt(Math.max(0, 1 - r * r));
  const lower = smoothstep((v + 0.60) / 0.60);
  const thickness = lerp(0.56, 0.19, lower) * (1 + 0.12 * pulse) * chord;
  const transmit = transmission(thickness);
  return { transmission: transmit, opacity: 0.68 + 0.32 * (1 - lower),
    scatter: (1 - transmit) * 0.10 };
}

export function frillOptics(face, margin, along) {
  const f = clamp(face, 0, 1);
  const thickness = (margin ? 0.15 : 0.28) * lerp(1, 0.38, smoothstep(along));
  const transmit = transmission(thickness, f);
  // Foreshortened samples fade rather than being deleted/repositioned.
  const visibility = smoothstep(f / 0.24);
  const rim = (1 - f) ** 2;
  return { transmission: transmit, visibility,
    veil: (1 - transmit) * visibility * 0.45,
    light: clamp(0.46 + 0.24 * f + 0.22 * rim, 0, 1) };
}

// Stable rest-material sample budget. Only a viewport resize (not a moving
// surface) changes the number of samples. Glyph identity is also fixed.
export function panelInkCount(segmentLength, halfWidth, along, cellW, cellH) {
  const taper = (0.70 + 0.42 * Math.sin(Math.PI * along))
    * lerp(1, 0.15, smoothstep((along - 0.60) / 0.40));
  return clamp(Math.ceil(segmentLength * halfWidth * taper * 0.62
    / Math.max(1, cellW * cellH * 0.46)), 1, 8);
}
